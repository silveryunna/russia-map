import '../shared/base.css';
import './plan.css';
import './friend.css';
// 心得与笔记页（原朋友投稿页重构，Phase 1 起直连 Node /api/v1/posts）：
// - 即发即见，没有投稿审核链；可见性只有 public（任何人含游客可看）与 private（仅本人可读）两级。
// - 游客也能浏览公开帖子；登录成员可发布/修改可见性/删除，作者本人可删、admin 有删除处置权。

import { apiFetch } from '../shared/http.js';
import { readToken, saveSession, clearSession } from '../shared/auth-session.js';
import { renderMarkdown } from '../domain/markdown.js';
import { registerSW } from '../shared/sw-register.js';
import { loadRegions, visiblePoints } from '../shared/regions.js';

const $app = document.getElementById('friend-app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let me = null;
let points = [];
let pointById = new Map();
let posts = [];
let total = 0;
let filter = 'all'; // all | moment | note | mine
let pointFilter = new URLSearchParams(location.search).get('pointId') || '';
let showLoginForm = false;
const PAGE_SIZE = 50;

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'plan-toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 20);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 3200);
}

const fmtTime = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function ratingText(r) {
  if (typeof r === 'number') return `⭐ ${r}`;
  if (r && typeof r === 'object') {
    const parts = Object.entries(r).map(([k, v]) => `${k} ${v}`);
    if (parts.length) return `⭐ ${parts.join(' · ')}`;
  }
  return '';
}

function renderLoginCard(container) {
  const box = document.createElement('div');
  box.className = 'card fr-login';
  box.style.marginBottom = '12px';
  box.innerHTML = `
    <h3 style="margin:0 0 8px">登录后发布</h3>
    <label>账号 <input id="fl-user" autocomplete="username"></label>
    <label>密码 <input id="fl-pass" type="password" autocomplete="current-password"></label>
    <div style="display:flex;gap:8px;margin-top:8px">
      <button class="pl-btn primary" id="fl-go">登录</button>
      <button class="pl-btn small" id="fl-cancel">取消</button>
    </div>
    <div class="fr-err" id="fl-err"></div>`;
  container.appendChild(box);
  document.getElementById('fl-cancel').onclick = () => { showLoginForm = false; render(); };
  const go = async () => {
    const err = document.getElementById('fl-err');
    err.textContent = '';
    try {
      const j = await apiFetch('/api/v1/auth/login', {
        method: 'POST',
        body: { username: document.getElementById('fl-user').value.trim(), password: document.getElementById('fl-pass').value },
        token: '',
      });
      saveSession(j.token, j.user);
      me = j.user;
      showLoginForm = false;
      await loadPosts(true);
      render();
      toast('登录成功 ✓');
    } catch (e) { err.textContent = e.message; }
  };
  document.getElementById('fl-go').onclick = go;
  document.getElementById('fl-pass').onkeydown = (e) => { if (e.key === 'Enter') go(); };
}

async function loadPosts(reset = false) {
  if (reset) { posts = []; total = 0; }
  const offset = reset ? 0 : posts.length;
  const qs = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
  if (filter === 'moment' || filter === 'note') qs.set('kind', filter);
  if (filter === 'mine') qs.set('mine', '1');
  if (pointFilter) qs.set('pointId', pointFilter);
  const j = await apiFetch(`/api/v1/posts?${qs.toString()}`, { timeoutMs: 15000 });
  const list = j.posts || [];
  posts = reset ? list : [...posts, ...list];
  total = Number(j.total || posts.length);
}

function render() {
  const pointFilterObj = pointFilter ? pointById.get(pointFilter) : null;
  $app.innerHTML = `
    <div class="fr-top">
      <span>${me ? `你好，<b>${esc(me.display || me.username)}</b>` : '<b>公开广场</b>（游客可见全部公开帖子）'}</span>
      ${me
        ? `<span style="display:flex;gap:8px"><a class="pl-btn small" href="./account.html" style="text-decoration:none">我的账号</a><button class="pl-btn small" id="fp-out">退出</button></span>`
        : `<button class="pl-btn small primary" id="fp-show-login">${showLoginForm ? '收起登录' : '登录 / 发布'}</button>`}
    </div>

    <div id="fp-top-slot"></div>

    ${me ? `
    <div class="card fr-form" style="margin-bottom:12px">
      <div class="ad-sec-title">发布新内容（即发即见，无需审核）</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <select id="fp-kind" style="flex:1;min-width:130px">
          <option value="moment">📍 点位心得 / 实况</option>
          <option value="note">📝 旅行笔记（支持 Markdown）</option>
        </select>
        <select id="fp-vis" style="flex:1;min-width:180px">
          <option value="public">🌐 公开（任何人含游客可看）</option>
          <option value="private">🔒 私人（仅我自己可看）</option>
        </select>
      </div>
      <div class="fr-note" id="fp-vis-hint" style="margin-top:4px">公开后任何人（含未登录游客）都能看到这条内容。</div>
      <input id="fp-point" list="fp-dl" placeholder="关联点位（可选，输入名称选择，如 红场）" autocomplete="off">
      <datalist id="fp-dl">${points.filter((p) => !p.pending).map((p) => `<option value="${esc(p.name)}">${esc(p.city)}</option>`).join('')}</datalist>
      <input id="fp-title" maxlength="120" placeholder="标题（笔记建议填，心得可留空）">
      <textarea id="fp-body" rows="4" placeholder="正文…"></textarea>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input id="fp-rating" type="number" min="0" max="5" step="0.1" placeholder="评分 0–5（可选）" style="flex:1;min-width:120px">
        <input id="fp-tags" placeholder="标签逗号分隔（可选）" style="flex:2;min-width:160px">
      </div>
      <button class="pl-btn primary big" id="fp-pub">发布</button>
    </div>` : ''}

    <div class="fr-tabs" style="flex-wrap:wrap">
      ${[['all', '全部'], ['moment', '📍 实况心得'], ['note', '📝 笔记'], ...(me ? [['mine', '只看我的']] : [])]
        .map(([k, n]) => `<button class="fr-tab ${filter === k ? 'on' : ''}" data-f="${k}">${n}</button>`).join('')}
    </div>
    ${pointFilter ? `<div style="margin:8px 0"><button class="pl-btn small" id="fp-clear-pt">📍 点位：${esc(pointFilterObj ? pointFilterObj.name : pointFilter)} ✕ 取消筛选</button></div>` : ''}
    <div id="fp-list"></div>`;

  if (showLoginForm) renderLoginCard(document.getElementById('fp-top-slot'));

  const outBtn = document.getElementById('fp-out');
  if (outBtn) outBtn.onclick = async () => {
    try { await apiFetch('/api/v1/auth/logout', { method: 'POST', body: {} }); } catch { /* 忽略 */ }
    clearSession();
    me = null;
    filter = 'all';
    await loadPosts(true);
    render();
  };
  const showLoginBtn = document.getElementById('fp-show-login');
  if (showLoginBtn) showLoginBtn.onclick = () => { showLoginForm = !showLoginForm; render(); };

  $app.querySelectorAll('[data-f]').forEach((b) => {
    b.onclick = async () => {
      if (b.dataset.f === 'mine' && !me) return;
      filter = b.dataset.f;
      await loadPosts(true).catch((e) => toast(e.message));
      render();
    };
  });
  const clearPt = document.getElementById('fp-clear-pt');
  if (clearPt) clearPt.onclick = async () => {
    pointFilter = '';
    await loadPosts(true).catch(() => {});
    render();
  };

  if (me) bindPublishForm();
  renderList();
}

function bindPublishForm() {
  const kindSel = document.getElementById('fp-kind');
  const visSel = document.getElementById('fp-vis');
  const hint = document.getElementById('fp-vis-hint');
  const syncHint = () => {
    hint.textContent = visSel.value === 'public'
      ? '⚠️ 公开后任何人（含未登录游客）都能看到这条内容。'
      : '🔒 私人内容只有你自己能读到——即使管理员也看不到正文。';
  };
  visSel.onchange = syncHint;
  syncHint();

  document.getElementById('fp-pub').onclick = async () => {
    const btn = document.getElementById('fp-pub');
    const kind = kindSel.value;
    const title = document.getElementById('fp-title').value.trim();
    const body = document.getElementById('fp-body').value.trim();
    const ptName = document.getElementById('fp-point').value.trim();
    const pt = points.find((p) => p.name === ptName);
    const rRaw = document.getElementById('fp-rating').value.trim();
    const rating = rRaw === '' ? null : Number(rRaw);
    const tags = document.getElementById('fp-tags').value.split(/[,，]/).map((s) => s.trim()).filter(Boolean).slice(0, 10);

    if (kind === 'moment' && !body) return toast('心得正文不能为空');
    if (kind === 'note' && !body && !title) return toast('请填写标题或正文');
    if (rating !== null && (!Number.isFinite(rating) || rating < 0 || rating > 5)) return toast('评分需在 0–5 之间');
    if (ptName && !pt) return toast('请从下拉列表中选择有效点位名（或留空不关联点位）');

    btn.disabled = true;
    try {
      await apiFetch('/api/v1/posts', {
        method: 'POST',
        body: { kind, visibility: visSel.value, title, body, pointId: pt ? pt.id : '', rating, tags },
      });
      toast('已发布 ✓');
      filter = 'all';
      pointFilter = '';
      await loadPosts(true);
      render();
    } catch (e) {
      toast('发布失败：' + e.message);
      btn.disabled = false;
    }
  };
}

function renderList() {
  const list = document.getElementById('fp-list');
  if (!list) return;
  const cards = posts.map((p) => {
    const isOwner = !!me && p.ownerId === me.id;
    const canDelete = isOwner || (me && me.role === 'admin');
    const visBadge = p.visibility === 'private' ? '🔒 仅自己' : '🌐 公开';
    const pointName = p.pointId ? (pointById.get(p.pointId)?.name || p.pointId) : '';
    const bodyHtml = p.kind === 'note'
      ? `<div class="fr-post-md">${renderMarkdown(p.body || '')}</div>`
      : `<div style="white-space:pre-wrap;line-height:1.6">${esc(p.body)}</div>`;
    return `
      <div class="card" style="margin-bottom:10px" data-pid="${esc(p.id)}">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center">
          <b>${p.kind === 'note' ? '📝' : '📍'} ${esc(p.title || (p.kind === 'moment' ? '心得' : '无标题笔记'))}</b>
          <span class="fr-note">${visBadge} · ${esc(p.author)} · ${fmtTime(p.createdAt)}</span>
        </div>
        <div style="margin-top:8px">${bodyHtml}</div>
        ${(p.rating !== null && p.rating !== undefined) || (p.tags && p.tags.length) || pointName ? `
          <div class="fr-note" style="margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
            ${p.rating !== null && p.rating !== undefined ? `<span>${esc(ratingText(p.rating))}</span>` : ''}
            ${(p.tags || []).map((t) => `<span>#${esc(t)}</span>`).join('')}
            ${pointName ? `<button class="pl-btn small" data-pt="${esc(p.pointId)}">📍 ${esc(pointName)}</button>` : ''}
          </div>` : ''}
        ${(isOwner || canDelete) ? `
          <div style="display:flex;gap:8px;margin-top:8px">
            ${isOwner ? `<button class="pl-btn small" data-toggle-vis="${esc(p.id)}" data-next="${p.visibility === 'public' ? 'private' : 'public'}">${p.visibility === 'public' ? '转为私人' : '转为公开'}</button>` : ''}
            ${canDelete ? `<button class="pl-btn small danger" data-del-post="${esc(p.id)}">删除</button>` : ''}
          </div>` : ''}
      </div>`;
  }).join('');

  list.innerHTML = (cards || '<div class="pl-empty">还没有内容，来写第一条心得吧</div>') +
    (posts.length < total ? `<button class="pl-btn big" id="fp-more" style="width:100%;margin-bottom:16px">加载更多（已看 ${posts.length}/${total}）</button>` : '');

  const more = document.getElementById('fp-more');
  if (more) more.onclick = async () => {
    more.disabled = true;
    try { await loadPosts(false); renderList(); }
    catch (e) { toast(e.message); more.disabled = false; }
  };

  list.querySelectorAll('[data-pt]').forEach((b) => {
    b.onclick = async () => { pointFilter = b.dataset.pt; await loadPosts(true).catch(() => {}); render(); };
  });
  list.querySelectorAll('[data-toggle-vis]').forEach((b) => {
    b.onclick = async () => {
      try {
        await apiFetch(`/api/v1/posts/${b.dataset.toggleVis}`, { method: 'PATCH', body: { visibility: b.dataset.next } });
        await loadPosts(true);
        renderList();
        toast('可见性已更新 ✓');
      } catch (e) { toast('修改失败：' + e.message); }
    };
  });
  list.querySelectorAll('[data-del-post]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('删除这条帖子？删除后不可恢复。')) return;
      try {
        await apiFetch(`/api/v1/posts/${b.dataset.delPost}`, { method: 'DELETE' });
        posts = posts.filter((x) => x.id !== b.dataset.delPost);
        total = Math.max(0, total - 1);
        renderList();
        toast('已删除');
      } catch (e) { toast('删除失败：' + e.message); }
    };
  });
}

(async () => {
  try {
    const [pts] = await Promise.all([fetch('./data/points.json').then((r) => r.json())]);
    const regionIndex = await loadRegions().catch(() => null);
    points = regionIndex ? visiblePoints(pts, regionIndex) : pts;
    pointById = new Map(points.map((p) => [p.id, p]));
  } catch {
    points = [];
  }

  if (readToken()) {
    try {
      const j = await apiFetch('/api/v1/auth/me');
      me = j.user;
      saveSession(readToken(), me);
    } catch {
      clearSession();
      me = null;
    }
  }
  try {
    await loadPosts(true);
  } catch (e) {
    toast('加载帖子失败：' + e.message);
  }
  render();
})();

registerSW();
