// 「笔记与心得」可复用区块（嵌入 notes.html，也可独立使用）：
// - 游客可读全部公开帖；登录成员即发即见发布 note/moment、切换可见性、删除自己的帖（admin 可删任意帖）；
// - 点位心得 moment 支持离线入当前用户 Outbox（联网自动上传、客户端 UUID 幂等），页面显示「待同步」乐观条目；
// - 长文 note 离线时明确提示联网发布（符合离线写入白名单边界）。
import { apiFetch } from '../../shared/http.js';
import { readToken, saveSession, clearSession } from '../../shared/auth-session.js';
import { renderMarkdown } from '../../domain/markdown.js';
import '../../shared/ui/text-tabs.css';
import { createPostsApi } from '../api/modules/posts.js';
import { createPhotosApi } from '../api/modules/photos.js';
import { openPhotoPicker } from './photo-picker-sheet.js';
import { photoMarkdownSnippet } from '../media/photo-url.js';
import { unwrapSyncEngine, loadUserSyncEngine } from './sync-engine-ref.js';
import { openLocalDatabase } from '../storage/local-db.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const fmtTime = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function createPostsSection(mountEl, { points = [], initialPointId = '', onToast, onAuthChange } = {}) {
  const toast = onToast || ((msg) => globalThis.alert?.(msg));
  const postsApi = createPostsApi();
  const pointById = new Map(points.map((p) => [p.id, p]));

  let me = null;
  let posts = [];
  let total = 0;
  let filter = 'all';
  let pointFilter = initialPointId || '';
  let showLoginForm = false;
  let offlineQueue = []; // 引擎未就绪前的暂存提示
  let engineUnsub = null;
  let hadPendingOffline = false;
  const PAGE_SIZE = 50;

  async function loadPosts(reset = false) {
    if (reset) { posts = []; total = 0; }
    const offset = reset ? 0 : posts.length;
    const qs = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (filter === 'moment' || filter === 'note') qs.set('kind', filter);
    if (filter === 'mine') qs.set('mine', '1');
    if (pointFilter) qs.set('pointId', pointFilter);
    const j = await apiFetch(`/api/v1/posts?${qs.toString()}`, { timeoutMs: 15000 });
    posts = reset ? (j.posts || []) : [...posts, ...(j.posts || [])];
    total = Number(j.total || posts.length);
  }

  async function refreshPendingFromEngine() {
    if (!me) { offlineQueue = []; return; }
    try {
      const eng = unwrapSyncEngine(await loadUserSyncEngine().catch(() => null));
      if (!eng || typeof eng.subscribe !== 'function' || typeof eng.getPendingMoments !== 'function') return;
      if (!engineUnsub) {
        engineUnsub = eng.subscribe((st) => {
          try {
            const p = eng.getPendingMoments() || [];
            offlineQueue = p.map((i) => ({ id: `ob-${i.id}`, raw: i, pointId: i.data?.pointId || '' }));
            if (hadPendingOffline && st && st.pendingCount === 0) {
              hadPendingOffline = false;
              loadPosts(true).then(renderList).catch(() => {});
            }
            if (st && st.pendingCount > 0) hadPendingOffline = true;
            renderPendingStrip();
          } catch { /* 待同步条局部异常不扩散 */ }
        });
      }
      offlineQueue = (eng.getPendingMoments() || []).map((i) => ({ id: `ob-${i.id}`, raw: i, pointId: i.data?.pointId || '' }));
      renderPendingStrip();
    } catch { /* 离线同步引擎未就绪不阻断心得列表与打卡足迹 */ }
  }

  function renderLoginCard(container) {
    container.innerHTML = `
      <div class="card fr-login">
        <h3 style="margin:0 0 8px">登录后发布笔记与心得</h3>
        <label>账号 <input id="ps-user" autocomplete="username"></label>
        <label>密码 <input id="ps-pass" type="password" autocomplete="current-password"></label>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button class="pl-btn primary" id="ps-login-go">登录</button>
          <button class="pl-btn small" id="ps-login-cancel">取消</button>
        </div>
        <div class="fr-err" id="ps-login-err"></div>
      </div>`;
    mountEl.querySelector('#ps-login-cancel').onclick = () => { showLoginForm = false; render(); };
    const go = async () => {
      const err = mountEl.querySelector('#ps-login-err');
      err.textContent = '';
      try {
        const j = await apiFetch('/api/v1/auth/login', {
          method: 'POST',
          body: { username: mountEl.querySelector('#ps-user').value.trim(), password: mountEl.querySelector('#ps-pass').value },
          token: '',
        });
        saveSession(j.token, j.user);
        me = j.user;
        showLoginForm = false;
        await loadPosts(true).catch(() => {});
        render();
        if (onAuthChange) onAuthChange(me);
        toast('登录成功');
      } catch (e) { err.textContent = e.message; }
    };
    mountEl.querySelector('#ps-login-go').onclick = go;
    mountEl.querySelector('#ps-pass').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }

  function renderPendingStrip() {
    const strip = mountEl.querySelector('#ps-pending-strip');
    if (!strip) return;
    if (!me || !offlineQueue.length) { strip.innerHTML = ''; return; }
    strip.innerHTML = `<div class="card" style="margin-bottom:10px"><b>待同步心得（${offlineQueue.length}）</b><div class="fr-note">以下心得已保存在本机队列，联网后自动上传（客户端幂等，不会重复发帖）：</div>` +
      offlineQueue.map((q) => `<div style="margin-top:6px;font-size:13px">[待同步] ${esc(q.raw.data?.body || '')}</div>`).join('') + '</div>';
  }

  function render() {
    const pointFilterObj = pointFilter ? pointById.get(pointFilter) : null;
    mountEl.innerHTML = `
      <div class="fr-top">
        <span>${me ? `你好，<b>${esc(me.display || me.username)}</b>` : '<b>公开广场</b>（不登录也能看公开内容）'}</span>
        ${me
          ? `<span style="display:flex;gap:8px"><a class="pl-btn small" href="./account.html" style="text-decoration:none">我的账号</a><button class="pl-btn small" id="ps-out">退出</button></span>`
          : `<button class="pl-btn small primary" id="ps-show-login">${showLoginForm ? '收起登录' : '登录 / 发布'}</button>`}
      </div>
      <div id="ps-top-slot"></div>

      ${me ? `
      <div class="card fr-form" style="margin-bottom:12px">
        <div class="ad-sec-title">发布新内容（即发即见，无需审核）</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <select id="ps-kind" style="flex:1;min-width:130px">
            <option value="moment">点位心得 / 实况</option>
            <option value="note">旅行笔记（支持 Markdown）</option>
          </select>
          <select id="ps-vis" style="flex:1;min-width:190px">
            <option value="private" selected>仅自己可见（默认 · 连管理员也不读正文）</option>
            <option value="team">团队可见（仅登录成员可读）</option>
            <option value="public">公开（任何人含游客可看，需显式选择）</option>
          </select>
        </div>
        <div class="fr-note" id="ps-vis-hint" style="margin-top:4px">私人内容只有你自己能读到——即使管理员也看不到正文。</div>
        <input id="ps-point" list="ps-dl" placeholder="关联点位（可选，输入名称选择，如 红场）" value="${esc(pointFilterObj ? pointFilterObj.name : '')}" autocomplete="off">
        <datalist id="ps-dl">${points.filter((p) => !p.pending).map((p) => `<option value="${esc(p.name)}">${esc(p.city)}</option>`).join('')}</datalist>
        <input id="ps-title" maxlength="120" placeholder="标题（笔记建议填，心得可留空）">
        <textarea id="ps-body" rows="4" placeholder="正文…（点位心得支持离线暂存，联网自动上传）"></textarea>
        <div class="fr-note" style="display:flex;justify-content:flex-end;margin-top:4px"><button type="button" class="pl-btn small" id="ps-insert-photo">插入照片</button></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="ps-rating" type="number" min="1" max="5" step="0.5" placeholder="我的评分 1–5（可选，存私人米其林）" style="flex:1;min-width:120px">
          <input id="ps-tags" placeholder="标签逗号分隔（可选）" style="flex:2;min-width:160px">
        </div>
        <button class="pl-btn primary big" id="ps-pub">发布</button>
      </div>` : ''}

      <div class="text-tabs" role="group" aria-label="心得列表筛选">
        ${[['all', '全部'], ['moment', '实况心得'], ['note', '笔记'], ...(me ? [['mine', '只看我的']] : [])]
          .map(([k, n]) => `<button type="button" class="text-tab${filter === k ? ' is-on' : ''}" data-f="${k}" aria-pressed="${filter === k}">${n}</button>`).join('')}
      </div>
      ${pointFilter ? `<div style="margin:8px 0"><button class="pl-btn small" id="ps-clear-pt">点位筛选：${esc(pointFilterObj ? pointFilterObj.name : pointFilter)} ✕ 取消</button></div>` : ''}
      <div id="ps-pending-strip"></div>
      <div id="ps-list"></div>`;

    if (showLoginForm) renderLoginCard(mountEl.querySelector('#ps-top-slot'));
    renderPendingStrip();

    const outBtn = mountEl.querySelector('#ps-out');
    if (outBtn) outBtn.onclick = async () => {
      try { await apiFetch('/api/v1/auth/logout', { method: 'POST', body: {} }); } catch { /* ignore */ }
      clearSession();
      me = null;
      offlineQueue = [];
      filter = 'all';
      await loadPosts(true).catch(() => {});
      render();
      if (onAuthChange) onAuthChange(null);
    };
    const showLoginBtn = mountEl.querySelector('#ps-show-login');
    if (showLoginBtn) showLoginBtn.onclick = () => { showLoginForm = !showLoginForm; render(); };

    mountEl.querySelectorAll('[data-f]').forEach((b) => {
      b.onclick = async () => {
        filter = b.dataset.f;
        await loadPosts(true).catch((e) => toast(e.message));
        render();
      };
    });
    const clearPt = mountEl.querySelector('#ps-clear-pt');
    if (clearPt) clearPt.onclick = async () => { pointFilter = ''; await loadPosts(true).catch(() => {}); render(); };

    if (me) bindPublish();
    renderList();
  }

  function bindPublish() {
    const kindSel = mountEl.querySelector('#ps-kind');
    const visSel = mountEl.querySelector('#ps-vis');
    const hint = mountEl.querySelector('#ps-vis-hint');
    const syncHint = () => {
      hint.textContent = visSel.value === 'public'
        ? '公开后任何人（含未登录游客）都能看到这条内容。'
        : visSel.value === 'team'
          ? '团队可见：仅登录的小团队成员可读，游客与外部公开页看不到。'
          : '私人内容只有你自己能读到——即使管理员也看不到正文。';
    };
    visSel.onchange = syncHint;
    syncHint();

    const insPhotoBtn = mountEl.querySelector('#ps-insert-photo');
    if (insPhotoBtn) insPhotoBtn.onclick = () => {
      openPhotoPicker({
        api: createPhotosApi(), multi: true, title: '插入照片到正文',
        onPick: (chosen) => {
          const ta = mountEl.querySelector('#ps-body');
          if (!ta || !chosen.length) return;
          const snippet = chosen.map((p) => photoMarkdownSnippet(p.id, p.note || '照片')).join('\n\n');
          const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
          const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : ta.value.length;
          const before = ta.value.slice(0, start), after = ta.value.slice(end);
          const padBefore = before && !before.endsWith('\n') ? '\n\n' : '';
          const padAfter = after && !after.startsWith('\n') ? '\n\n' : '';
          ta.value = before + padBefore + snippet + padAfter + after;
          ta.focus();
          if (kindSel && kindSel.value === 'moment') {
            kindSel.value = 'note';
            toast('已切换为「笔记」格式以显示插入的照片');
          }
        },
      });
    };

    mountEl.querySelector('#ps-pub').onclick = async () => {
      const btn = mountEl.querySelector('#ps-pub');
      const kind = kindSel.value;
      const title = mountEl.querySelector('#ps-title').value.trim();
      const body = mountEl.querySelector('#ps-body').value.trim();
      const ptName = mountEl.querySelector('#ps-point').value.trim();
      const pt = points.find((p) => p.name === ptName);
      const rRaw = mountEl.querySelector('#ps-rating').value.trim();
      const rating = rRaw === '' ? null : Number(rRaw);
      const tags = mountEl.querySelector('#ps-tags').value.split(/[,，]/).map((s) => s.trim()).filter(Boolean).slice(0, 10);
      const visibility = visSel.value;
      const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

      if (kind === 'moment' && !body) return toast('心得正文不能为空');
      if (kind === 'note' && !body && !title) return toast('请填写标题或正文');
      if (rating !== null && (!Number.isFinite(rating) || rating < 1 || rating > 5)) return toast('评分需在 1–5 之间（0.5 步进）');
      if (rating !== null && !pt) return toast('填写评分时需先从下拉列表选择关联点位（评分独立存入私人米其林）');
      if (ptName && !pt) return toast('请从下拉列表中选择有效点位名（或留空不关联点位）');
      if (!onlineNow && kind === 'note') return toast('当前离线：长文笔记请联网后发布；点位心得可离线暂存自动同步');

      const payload = { kind, visibility, title, body, pointId: pt ? pt.id : '', tags };
      btn.disabled = true;
      try {
        // 评分与帖子解耦：先独立写入本地 placeRatings（成员自动同事务入 Outbox 走统一同步）
        if (rating !== null && pt) {
          const st = await openLocalDatabase();
          const sr = await st.savePlaceRating({ placeId: pt.id, overall: rating, visibility });
          if (!sr.ok) throw new Error(sr.error || '评分保存失败');
          if (onlineNow) void loadUserSyncEngine().then((b) => (b && b.engine ? b.engine.syncNow() : null)).catch(() => {});
        }
        if (kind === 'moment' && !onlineNow) {
          const eng = unwrapSyncEngine(await loadUserSyncEngine());
          if (!eng || typeof eng.enqueueOfflineMoment !== 'function') throw new Error('离线同步队列不可用');
          await eng.enqueueOfflineMoment(payload);
          toast('当前离线：心得已存入本机待同步队列，联网后自动发布');
          await refreshPendingFromEngine();
          render();
          return;
        }
        await postsApi.createPost(payload);
        toast('已发布');
        filter = 'all';
        pointFilter = '';
        await loadPosts(true);
        render();
      } catch (e) {
        // 弱网/请求超时（非 HTTP 4xx 拒绝）时，心得自动降级进离线队列不丢稿
        if (kind === 'moment' && (e.status === 0)) {
          try {
            const eng = unwrapSyncEngine(await loadUserSyncEngine());
            if (!eng || typeof eng.enqueueOfflineMoment !== 'function') throw new Error('离线同步队列不可用');
            await eng.enqueueOfflineMoment(payload);
            toast('网络不稳定：心得已存入本机待同步队列，联网后自动补发');
            await refreshPendingFromEngine();
            render();
            return;
          } catch { /* 入队失败落到通用报错 */ }
        }
        toast('发布失败：' + e.message);
        btn.disabled = false;
      }
    };
  }

  function renderList() {
    const list = mountEl.querySelector('#ps-list');
    if (!list) return;
    const cards = posts.map((p) => {
      const isOwner = !!me && p.ownerId === me.id;
      const canDelete = isOwner || (me && me.role === 'admin');
      const visBadge = p.visibility === 'private' ? '[仅自己]' : (p.visibility === 'team' ? '[团队可见]' : '[公开]');
      const pointName = p.pointId ? (pointById.get(p.pointId)?.name || p.pointId) : '';
      const bodyHtml = p.kind === 'note'
        ? `<div class="fr-post-md">${renderMarkdown(p.body || '')}</div>`
        : `<div style="white-space:pre-wrap;line-height:1.6">${esc(p.body)}</div>`;
      return `
        <div class="card" style="margin-bottom:10px">
          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
            <b>${p.kind === 'note' ? '笔记' : '心得'} · ${esc(p.title || (p.kind === 'moment' ? '' : '无标题'))}</b>
            <span class="fr-note">${visBadge} ${esc(p.author)} · ${fmtTime(p.createdAt)}</span>
          </div>
          <div style="margin-top:8px">${bodyHtml}</div>
          ${(p.tags && p.tags.length) || pointName ? `
            <div class="fr-note" style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              ${(p.tags || []).map((t) => `<span>#${esc(t)}</span>`).join('')}
              ${pointName ? `<button class="pl-btn small" data-pt="${esc(p.pointId)}">${esc(pointName)}</button>` : ''}
            </div>` : ''}
          ${(isOwner || canDelete) ? `
            <div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap">
              ${isOwner ? `<label class="fr-note" style="display:flex;gap:4px;align-items:center">可见范围
                <select data-vis-id="${esc(p.id)}" style="min-height:32px;padding:2px 6px">
                  <option value="private" ${p.visibility === 'private' ? 'selected' : ''}>仅自己可见</option>
                  <option value="team" ${p.visibility === 'team' ? 'selected' : ''}>团队可见（登录成员）</option>
                  <option value="public" ${p.visibility === 'public' ? 'selected' : ''}>公开（任何人含游客）</option>
                </select>
              </label>` : ''}
              ${canDelete ? `<button class="pl-btn small danger" data-dp="${esc(p.id)}">删除</button>` : ''}
            </div>` : ''}
        </div>`;
    }).join('');

    list.innerHTML = (cards || '<div class="pl-empty">还没有内容，来写第一条笔记或心得吧</div>') +
      (posts.length < total ? `<button class="pl-btn big" id="ps-more" style="width:100%;margin-bottom:16px">加载更多（已看 ${posts.length}/${total}）</button>` : '');

    const more = mountEl.querySelector('#ps-more');
    if (more) more.onclick = async () => {
      more.disabled = true;
      try { await loadPosts(false); renderList(); } catch (e) { toast(e.message); more.disabled = false; }
    };
    list.querySelectorAll('[data-pt]').forEach((b) => {
      b.onclick = async () => { pointFilter = b.dataset.pt; await loadPosts(true).catch(() => {}); render(); };
    });
    list.querySelectorAll('[data-vis-id]').forEach((sel) => {
      sel.onchange = async () => {
        sel.disabled = true;
        try {
          await postsApi.updatePost(sel.dataset.visId, { visibility: sel.value });
          await loadPosts(true);
          renderList();
          toast(sel.value === 'public' ? '已设为互联网公开（任何人可看）' : (sel.value === 'team' ? '已设为团队可见' : '已设为仅自己可见'));
        } catch (e) {
          toast('修改失败：' + e.message);
          renderList();
        }
      };
    });
    list.querySelectorAll('[data-dp]').forEach((b) => {
      b.onclick = async () => {
        if (!globalThis.confirm('删除这条内容？删除后不可恢复。')) return;
        try {
          await postsApi.deletePost(b.dataset.dp);
          posts = posts.filter((x) => x.id !== b.dataset.dp);
          total = Math.max(0, total - 1);
          renderList();
          toast('已删除');
        } catch (e) { toast('删除失败：' + e.message); }
      };
    });
  }

  // 初始化登录态与首屏数据（调用方负责调 mount()）
  async function mount() {
    if (readToken()) {
      try {
        const j = await apiFetch('/api/v1/auth/me');
        me = j.user;
        saveSession(readToken(), me);
      } catch { clearSession(); me = null; }
    }
    await loadPosts(true).catch(() => {});
    render();
    if (me) await refreshPendingFromEngine().catch(() => {});
  }

  return {
    mount,
    async reload() { await loadPosts(true); render(); if (me) await refreshPendingFromEngine(); },
    setPointFilter(pid) { pointFilter = pid || ''; filter = 'all'; },
    destroy() { if (engineUnsub) { try { engineUnsub(); } catch { /* ignore */ } engineUnsub = null; } },
  };
}
