// 「笔记」广场与发布区块（嵌入 notes.html）——状态驱动重构版：
// - 草稿单向流：表单输入实时写入闭包 draft state 并自动持久化到 localStorage（按用户隔离），任何筛选切换/收起/重绘绝不丢稿；
// - 离线长文笔记也可写：生成客户端 UUID 存本机待发布队列，联网/上线自动经服务端 UUID 幂等补发（4xx 业务错误标失败不阻塞其它条，可手动重试/移除）；
// - 小红书式稳定双列分桶瀑布流（旧卡分配列缓存不随「加载更多」重排跳动）+ 全屏笔记阅读/编辑页；
// - 收藏接 SyncCore 多端同步（note_fav），支持「收藏」Tab；卡片关联点位按钮恢复按点位筛选笔记；
// - 保留原有全部 #ps-* 表单 id、#ps-out 登出契约、moment 离线 Outbox 与离线入队解包契约。
import { apiFetch } from '../../shared/http.js';
import { readToken, saveSession, clearSession } from '../../shared/auth-session.js';
import '../../shared/ui/text-tabs.css';
import { createPostsApi } from '../api/modules/posts.js';
import { createPhotosApi } from '../api/modules/photos.js';
import { openPhotoPicker } from './photo-picker-sheet.js';
import { photoMarkdownSnippet } from '../media/photo-url.js';
import { unwrapSyncEngine, loadUserSyncEngine } from './sync-engine-ref.js';
import { openLocalDatabase } from '../storage/local-db.js';
import { openNoteReader, closeNoteReader } from './note-reader.js';
import { noteCardHtml } from './note-card.js';
import { extractNoteImages } from '../../domain/note/summary.js';
import { subscribeNoteFav, getFavoriteNoteIds, isNoteFavorite, toggleFavoriteNote } from '../storage/note-fav-store.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function makeUuid() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    return (ch === 'x' ? r : ((r & 0x3) | 0x8)).toString(16);
  });
}

const defaultDraft = () => ({ kind: 'note', visibility: 'private', pointName: '', title: '', body: '', tagsText: '', rating: '' });

export function createPostsSection(mountEl, { points = [], initialPointId = '', onToast, onAuthChange } = {}) {
  const onCoverImgError = (ev) => {
    const t = ev.target;
    if (t && t.tagName === 'IMG' && t.closest && t.closest('.xhs-card-cover')) t.classList.add('is-broken');
  };
  mountEl.addEventListener('error', onCoverImgError, true);
  const toast = onToast || ((msg) => globalThis.alert?.(msg));
  const postsApi = createPostsApi();
  const pointById = new Map(points.map((p) => [p.id, p]));

  let me = null;
  let posts = [];
  let total = 0;
  let filter = 'all';
  let pointFilter = initialPointId || '';
  let showLoginForm = false;
  let composeOpen = false;
  let draft = defaultDraft();
  let draftDirtyFromStore = false;
  let offlineQueue = []; // SyncCore moment 离线 Outbox 提示
  let noteQueue = []; // 本机长文 note 离线/弱网待发布队列
  let noteQueueFlushing = false;
  let engineUnsub = null;
  let favUnsub = null;
  let hadPendingOffline = false;
  let draftTimer = null;
  let destroyed = false;
  const PAGE_SIZE = 50;

  // 双列稳定分桶：已分配卡片固定列号，加载更多只往当前较矮列追加新卡，绝不重排已在阅读的旧卡
  const colAssign = new Map();
  const colHeight = [0, 0];
  function resetColumns() { colAssign.clear(); colHeight[0] = 0; colHeight[1] = 0; }
  function colOf(p) {
    if (colAssign.has(p.id)) return colAssign.get(p.id);
    const estH = extractNoteImages(p.body || '').length ? 300 : 165;
    const col = colHeight[0] <= colHeight[1] ? 0 : 1;
    colAssign.set(p.id, col);
    colHeight[col] += estH;
    return col;
  }

  const uidPart = () => (me && me.id ? String(me.id) : 'guest');
  const draftKey = () => `note.draft.v1:${uidPart()}`;
  const queueKey = () => `note.outbox.v1:${uidPart()}`;

  function loadDraftFromStore() {
    draft = defaultDraft();
    draftDirtyFromStore = false;
    try {
      const raw = localStorage.getItem(draftKey());
      if (raw) {
        const j = JSON.parse(raw);
        if (j && typeof j === 'object') {
          draft = {
            kind: j.kind === 'moment' ? 'moment' : 'note',
            visibility: ['private', 'team', 'public'].includes(j.visibility) ? j.visibility : 'private',
            pointName: typeof j.pointName === 'string' ? j.pointName : '',
            title: typeof j.title === 'string' ? j.title : '',
            body: typeof j.body === 'string' ? j.body : '',
            tagsText: typeof j.tagsText === 'string' ? j.tagsText : '',
            rating: typeof j.rating === 'string' ? j.rating : '',
          };
          draftDirtyFromStore = !!(draft.title || draft.body);
        }
      }
    } catch { /* 损坏草稿忽略 */ }
  }

  function saveDraftNow() {
    if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
    try {
      const hasContent = draft.title.trim() || draft.body.trim() || draft.tagsText.trim();
      if (!hasContent) { localStorage.removeItem(draftKey()); draftDirtyFromStore = false; return; }
      localStorage.setItem(draftKey(), JSON.stringify({ ...draft, savedAt: Date.now() }));
      draftDirtyFromStore = true;
      const st = mountEl.querySelector('#ps-draft-status');
      if (st) st.textContent = '草稿已自动保存在本机';
    } catch { /* 配额满不阻断输入 */ }
  }

  function scheduleDraftSave() {
    draftDirtyFromStore = true;
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(saveDraftNow, 350);
  }

  function clearDraft() {
    draft = defaultDraft();
    draftDirtyFromStore = false;
    if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
    try { localStorage.removeItem(draftKey()); } catch { /* ignore */ }
  }

  function loadNoteQueue() {
    try {
      const j = JSON.parse(localStorage.getItem(queueKey()) || '[]');
      noteQueue = Array.isArray(j) ? j.filter((x) => x && x.id && x.payload) : [];
    } catch { noteQueue = []; }
  }

  function saveNoteQueue() {
    try { localStorage.setItem(queueKey(), JSON.stringify(noteQueue)); } catch { /* ignore */ }
    renderPendingStrip();
  }

  function enqueueLocalNote(payload, errNote = '') {
    const item = {
      id: payload.id,
      payload,
      queuedAt: Date.now(),
      ...(errNote ? { failed: false, lastNote: errNote } : { failed: false }),
    };
    noteQueue.push(item);
    saveNoteQueue();
  }

  async function flushNoteQueue({ manual = false } = {}) {
    if (noteQueueFlushing || !me || !noteQueue.length) return { sent: 0 };
    const onlineNow = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!onlineNow) { if (manual) toast('当前离线：恢复网络后会自动补发'); return { sent: 0 }; }
    noteQueueFlushing = true;
    let sent = 0;
    try {
      for (const item of [...noteQueue]) {
        if (destroyed) break;
        if (item.failed && !manual) continue; // 已标业务失败的不在自动循环里反复撞，等手动重试
        if (manual) item.failed = false;
        try {
          await postsApi.createPost(item.payload); // payload 含客户端 UUID id，服务端幂等（duplicate:true 不重复建帖）
          noteQueue = noteQueue.filter((x) => x.id !== item.id);
          sent += 1;
          saveNoteQueue();
        } catch (e) {
          const status = e && e.status;
          if (status && status >= 400 && status < 500) {
            item.failed = true;
            item.lastNote = e.message || '内容被服务端拒绝';
            saveNoteQueue();
            continue; // 不阻塞后续其它可发布项
          }
          // 网络错误（status=0 / 无 status）：保留队列停止本轮自动重试，联网或手动再试
          break;
        }
      }
    } finally {
      noteQueueFlushing = false;
      saveNoteQueue();
    }
    if (sent > 0) {
      await loadPosts(true).catch(() => {});
      resetColumns();
      renderList();
      toast(`已补发 ${sent} 篇离线暂存笔记`);
    } else if (manual && noteQueue.length) {
      const firstFailed = noteQueue.find((x) => x.failed);
      if (firstFailed) toast('部分笔记发布失败：' + (firstFailed.lastNote || '请检查内容后重试或移除'));
    }
    return { sent };
  }

  async function loadFavPosts() {
    const ids = getFavoriteNoteIds().slice(0, 80);
    const out = [];
    for (let i = 0; i < ids.length; i += 8) {
      const batch = ids.slice(i, i + 8);
      const rows = await Promise.all(batch.map((id) => postsApi.getPost(id).catch(() => null)));
      for (const p of rows) if (p && p.id) out.push(p);
    }
    out.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    posts = out;
    total = out.length;
  }

  async function loadPosts(reset = false) {
    if (filter === 'fav') { await loadFavPosts(); return; }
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
    if (!me) { offlineQueue = []; renderPendingStrip(); return; }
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
              loadPosts(true).then(() => { resetColumns(); renderList(); }).catch(() => {});
            }
            if (st && st.pendingCount > 0) hadPendingOffline = true;
            renderPendingStrip();
          } catch { /* 待同步条局部异常不扩散 */ }
        });
      }
      offlineQueue = (eng.getPendingMoments() || []).map((i) => ({ id: `ob-${i.id}`, raw: i, pointId: i.data?.pointId || '' }));
      renderPendingStrip();
    } catch { /* 离线同步引擎未就绪不阻断列表 */ }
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
        loadDraftFromStore();
        loadNoteQueue();
        await loadPosts(true).catch(() => {});
        resetColumns();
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
    if (!me || (!offlineQueue.length && !noteQueue.length)) { strip.innerHTML = ''; return; }
    const totalPend = offlineQueue.length + noteQueue.length;
    const momentRows = offlineQueue.map((q) => `<div class="ps-pend-row"><span>[心得·待同步] ${esc((q.raw.data?.body || '').slice(0, 60))}</span></div>`).join('');
    const noteRows = noteQueue.slice(0, 20).map((q) => `<div class="ps-pend-row"><span>[笔记·${q.failed ? '待处理' : '待发布'}] ${esc((q.payload.title || q.payload.body || '').slice(0, 50))}${q.failed && q.lastNote ? `（${esc(q.lastNote)}）` : ''}</span><button type="button" class="xhs-out-link" data-ps-drop-note-q="${esc(q.id)}" title="从待发布队列移除（丢弃此草稿）">移除</button></div>`).join('');
    strip.innerHTML = `<div class="card ps-pend-box">
      <div class="xhs-compose-head"><b>待同步/待发布内容（${totalPend}）</b><button type="button" class="pl-btn small" data-ps-flush-queue>立即重试</button></div>
      <div class="fr-note">已保存在本机，联网后自动上传（客户端 UUID 幂等，不会重复发帖）。</div>
      ${momentRows}${noteRows}
    </div>`;
    const flushBtn = strip.querySelector('[data-ps-flush-queue]');
    if (flushBtn) flushBtn.onclick = () => {
      void flushNoteQueue({ manual: true });
      loadUserSyncEngine().then((b) => { const e = unwrapSyncEngine(b); if (e && e.syncNow) return e.syncNow(); return null; }).catch(() => {});
    };
    strip.querySelectorAll('[data-ps-drop-note-q]').forEach((b) => {
      b.onclick = () => {
        if (!globalThis.confirm('移除这条本机待发布笔记？（尚未上传到服务器，移除后不可恢复）')) return;
        const id = b.getAttribute('data-ps-drop-note-q');
        noteQueue = noteQueue.filter((x) => x.id !== id);
        saveNoteQueue();
      };
    });
  }

  const TABS = [
    ['all', '最新'], ['moment', '实况'], ['note', '笔记'], ['fav', '收藏'],
    ...(me ? [['mine', '我的']] : []),
  ];

  function render() {
    const pointFilterObj = pointFilter ? pointById.get(pointFilter) : null;
    mountEl.innerHTML = `
      <div class="fr-top" style="margin-bottom:var(--sp-2)">
        <span class="fr-note">${me ? `你好，<b>${esc(me.display || me.username)}</b>` : '<b>公开笔记广场</b> · 不登录也能看'}</span>
        <span style="display:flex;gap:var(--sp-2);align-items:center">
          ${me ? `<a class="pl-btn small" href="./account.html" style="text-decoration:none">我的</a>` : ''}
          ${me
            ? `<button type="button" class="pl-btn small" id="ps-out">退出</button>`
            : `<button type="button" class="pl-btn small" id="ps-show-login">${showLoginForm ? '收起登录' : '登录'}</button>`}
        </span>
      </div>
      <div id="ps-top-slot"></div>

      <div class="xhs-toolbar">
        <div class="xhs-tabs" role="group" aria-label="心得列表筛选">
          ${TABS.map(([k, n]) => `<button type="button" class="xhs-tab${filter === k ? ' is-on' : ''}" data-f="${k}" aria-pressed="${filter === k}">${n}</button>`).join('')}
        </div>
        <div class="xhs-toolbar-right">
          ${me
            ? `<button type="button" class="xhs-compose-btn" data-ps-compose-toggle>${composeOpen ? '收起' : '+ 发布'}</button>`
            : `<button type="button" class="xhs-compose-btn" data-ps-login-pub>${showLoginForm ? '收起登录' : '登录发布'}</button>`}
        </div>
      </div>

      ${me ? `
      <div id="ps-compose-panel" class="xhs-compose-panel"${composeOpen ? '' : ' hidden'}>
      <div class="card fr-form" style="margin-bottom:var(--sp-3)">
        <div class="xhs-compose-head">
          <span class="xhs-compose-title">发布新笔记 / 心得</span>
          <div style="display:flex;align-items:center;gap:var(--sp-2)">
            <span class="fr-note" id="ps-draft-status">${draftDirtyFromStore ? '草稿已自动保存在本机' : ''}</span>
            <button type="button" class="xhs-compose-close" data-ps-compose-close>收起</button>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <select id="ps-kind" style="flex:1;min-width:130px">
            <option value="note"${draft.kind === 'note' ? ' selected' : ''}>旅行笔记（支持图文 Markdown）</option>
            <option value="moment"${draft.kind === 'moment' ? ' selected' : ''}>点位心得 / 实况</option>
          </select>
          <select id="ps-vis" style="flex:1;min-width:190px">
            <option value="private"${draft.visibility === 'private' ? ' selected' : ''}>仅自己可见（默认 · 连管理员也不读正文）</option>
            <option value="team"${draft.visibility === 'team' ? ' selected' : ''}>团队可见（仅登录成员可读）</option>
            <option value="public"${draft.visibility === 'public' ? ' selected' : ''}>公开（任何人含游客可看，需显式选择）</option>
          </select>
        </div>
        <div class="fr-note" id="ps-vis-hint" style="margin-top:4px">私人内容只有你自己能读到——即使管理员也看不到正文。</div>
        <input id="ps-point" list="ps-dl" placeholder="关联点位（可选，输入名称选择，如 红场）" value="${esc(draft.pointName)}" autocomplete="off">
        <datalist id="ps-dl">${points.filter((p) => !p.pending).map((p) => `<option value="${esc(p.name)}">${esc(p.city)}</option>`).join('')}</datalist>
        <input id="ps-title" maxlength="120" placeholder="标题（笔记建议填，心得可留空）" value="${esc(draft.title)}">
        <textarea id="ps-body" rows="6" placeholder="正文…支持 Markdown 标题、加粗与图片原位混排；离线也能暂存，联网自动发布">${esc(draft.body)}</textarea>
        <div class="fr-note" style="display:flex;justify-content:space-between;align-items:center;margin-top:4px">
          <span>离线写好的笔记会暂存在本机队列，联网自动补发</span>
          <button type="button" class="pl-btn small" id="ps-insert-photo">插入照片</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="ps-rating" type="number" min="1" max="5" step="0.5" placeholder="我的评分 1–5（可选，存私人米其林）" value="${esc(draft.rating)}" style="flex:1;min-width:120px">
          <input id="ps-tags" placeholder="标签逗号分隔（可选）" value="${esc(draft.tagsText)}" style="flex:2;min-width:160px">
        </div>
        <button class="pl-btn primary big" id="ps-pub">发布</button>
      </div>
      </div>` : ''}

      ${pointFilter ? `<div style="margin:var(--sp-2) 0"><button class="pl-btn small" id="ps-clear-pt">点位筛选：${esc(pointFilterObj ? pointFilterObj.name : pointFilter)} 取消</button></div>` : ''}
      <div id="ps-pending-strip"></div>
      <div id="ps-list"></div>`;

    if (showLoginForm) renderLoginCard(mountEl.querySelector('#ps-top-slot'));
    renderPendingStrip();

    const outBtn = mountEl.querySelector('#ps-out');
    if (outBtn) outBtn.onclick = async () => {
      saveDraftNow();
      try { await apiFetch('/api/v1/auth/logout', { method: 'POST', body: {} }); } catch { /* ignore */ }
      clearSession();
      me = null;
      offlineQueue = [];
      noteQueue = [];
      filter = 'all';
      loadDraftFromStore();
      closeNoteReader('logout');
      await loadPosts(true).catch(() => {});
      resetColumns();
      render();
      if (onAuthChange) onAuthChange(null);
    };
    const showLoginBtn = mountEl.querySelector('#ps-show-login');
    if (showLoginBtn) showLoginBtn.onclick = () => { showLoginForm = !showLoginForm; render(); };
    const loginPubBtn = mountEl.querySelector('[data-ps-login-pub]');
    if (loginPubBtn) loginPubBtn.onclick = () => { showLoginForm = !showLoginForm; render(); };

    const composeToggle = mountEl.querySelector('[data-ps-compose-toggle]');
    if (composeToggle) composeToggle.onclick = () => {
      composeOpen = !composeOpen;
      if (composeOpen) saveDraftNow();
      render();
      if (composeOpen) { const t = mountEl.querySelector('#ps-title'); if (t) t.focus(); }
    };
    const composeClose = mountEl.querySelector('[data-ps-compose-close]');
    if (composeClose) composeClose.onclick = () => { composeOpen = false; saveDraftNow(); render(); };

    mountEl.querySelectorAll('[data-f]').forEach((b) => {
      b.onclick = async () => {
        saveDraftNow();
        filter = b.dataset.f;
        closeNoteReader('filter');
        await loadPosts(true).catch((e) => toast(e.message));
        if (destroyed) return;
        resetColumns();
        render();
      };
    });
    const clearPt = mountEl.querySelector('#ps-clear-pt');
    if (clearPt) clearPt.onclick = async () => {
      saveDraftNow();
      pointFilter = '';
      await loadPosts(true).catch(() => {});
      resetColumns();
      render();
    };

    if (me) bindPublish();
    renderList();
  }

  function bindPublish() {
    const kindSel = mountEl.querySelector('#ps-kind');
    const visSel = mountEl.querySelector('#ps-vis');
    const hint = mountEl.querySelector('#ps-vis-hint');
    const syncDraftField = () => {
      draft.kind = kindSel ? kindSel.value : draft.kind;
      draft.visibility = visSel ? visSel.value : draft.visibility;
      draft.pointName = mountEl.querySelector('#ps-point')?.value ?? draft.pointName;
      draft.title = mountEl.querySelector('#ps-title')?.value ?? draft.title;
      draft.body = mountEl.querySelector('#ps-body')?.value ?? draft.body;
      draft.rating = mountEl.querySelector('#ps-rating')?.value ?? draft.rating;
      draft.tagsText = mountEl.querySelector('#ps-tags')?.value ?? draft.tagsText;
    };
    const syncHint = () => {
      hint.textContent = visSel.value === 'public'
        ? '公开后任何人（含未登录游客）都能看到这条内容。'
        : visSel.value === 'team'
          ? '团队可见：仅登录的小团队成员可读，游客与外部公开页看不到。'
          : '私人内容只有你自己能读到——即使管理员也看不到正文。';
    };
    visSel.onchange = () => { syncDraftField(); syncHint(); scheduleDraftSave(); };
    kindSel.onchange = () => { syncDraftField(); scheduleDraftSave(); };
    for (const id of ['#ps-point', '#ps-title', '#ps-body', '#ps-rating', '#ps-tags']) {
      const inp = mountEl.querySelector(id);
      if (inp) inp.oninput = () => { syncDraftField(); scheduleDraftSave(); };
    }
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
            toast('已切换为「笔记」格式以支持图文混排');
          }
          syncDraftField();
          saveDraftNow();
        },
      });
    };

    mountEl.querySelector('#ps-pub').onclick = async () => {
      const btn = mountEl.querySelector('#ps-pub');
      syncDraftField();
      const kind = kindSel.value;
      const title = draft.title.trim();
      const body = draft.body.trim();
      const ptName = draft.pointName.trim();
      const pt = points.find((p) => p.name === ptName);
      const rRaw = draft.rating.trim();
      const rating = rRaw === '' ? null : Number(rRaw);
      const tags = draft.tagsText.split(/[,，]/).map((s) => s.trim()).filter(Boolean).slice(0, 10);
      const visibility = visSel.value;
      const onlineNow = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

      if (kind === 'moment' && !body) return toast('心得正文不能为空');
      if (kind === 'note' && !body && !title) return toast('请填写标题或正文');
      if (rating !== null && (!Number.isFinite(rating) || rating < 1 || rating > 5)) return toast('评分需在 1–5 之间（0.5 步进）');
      if (rating !== null && !pt) return toast('填写评分时需先从下拉列表选择关联点位（评分独立存入私人米其林）');
      if (ptName && !pt) return toast('请从下拉列表中选择有效点位名（或留空不关联点位）');

      const payload = { id: makeUuid(), kind, visibility, title, body, pointId: pt ? pt.id : '', tags };
      btn.disabled = true;
      try {
        // 评分与帖子解耦：独立写入本地 placeRatings（成员自动同事务入 Outbox 走统一同步）
        if (rating !== null && pt) {
          const st = await openLocalDatabase();
          const sr = await st.savePlaceRating({ placeId: pt.id, overall: rating, visibility });
          if (!sr.ok) throw new Error(sr.error || '评分保存失败');
          if (onlineNow) void loadUserSyncEngine().then((b) => (b && b.engine ? b.engine.syncNow() : null)).catch(() => {});
        }
        if (!onlineNow) {
          if (kind === 'moment') {
            const eng = unwrapSyncEngine(await loadUserSyncEngine());
            if (!eng || typeof eng.enqueueOfflineMoment !== 'function') throw new Error('离线同步队列不可用');
            await eng.enqueueOfflineMoment(payload);
            toast('当前离线：心得已存入本机待同步队列，联网后自动发布');
            await refreshPendingFromEngine();
          } else {
            enqueueLocalNote(payload, '离线暂存');
            toast('当前离线：笔记已存入本机队列，联网后自动发布');
          }
          clearDraft();
          composeOpen = false;
          render();
          return;
        }
        await postsApi.createPost(payload);
        toast('已发布');
        clearDraft();
        composeOpen = false;
        filter = 'all';
        pointFilter = '';
        await loadPosts(true);
        resetColumns();
        render();
      } catch (e) {
        // 弱网/请求超时（非 HTTP 4xx 拒绝）时自动降级进离线队列不丢稿（moment 走 SyncCore，note 走本机 UUID 幂等队列）
        if (e.status === 0 || !e.status) {
          if (kind === 'moment') {
            try {
              const eng = unwrapSyncEngine(await loadUserSyncEngine());
              if (!eng || typeof eng.enqueueOfflineMoment !== 'function') throw new Error('离线同步队列不可用');
              await eng.enqueueOfflineMoment(payload);
              toast('网络不稳定：心得已存入本机待同步队列，联网后自动补发');
              clearDraft();
              composeOpen = false;
              await refreshPendingFromEngine();
              render();
              return;
            } catch { /* 入队失败落到通用报错 */ }
          } else {
            enqueueLocalNote(payload, '弱网暂存');
            toast('网络不稳定：笔记已存入本机队列，联网后自动补发');
            clearDraft();
            composeOpen = false;
            render();
            return;
          }
        }
        toast('发布失败：' + e.message);
        btn.disabled = false;
      }
    };
  }

  function openPostReader(id) {
    const p = posts.find((x) => x.id === id);
    if (!p) return;
    openNoteReader({
      post: p,
      me,
      points,
      onToast: toast,
      onChanged: (ev) => {
        if (!ev) return;
        if (ev.type === 'delete') {
          posts = posts.filter((x) => x.id !== ev.id);
          total = Math.max(0, total - 1);
          renderList();
        } else if (ev.type === 'vis' || ev.type === 'update') {
          const idx = posts.findIndex((x) => x.id === ev.post.id);
          if (idx >= 0) posts = [...posts.slice(0, idx), { ...posts[idx], ...ev.post }, ...posts.slice(idx + 1)];
          renderList();
        }
      },
    });
  }

  function renderList() {
    const list = mountEl.querySelector('#ps-list');
    if (!list) return;
    const cols = [[], []];
    for (const p of posts) cols[colOf(p)].push(p);

    const renderOne = (p) => {
      const author = p.author || (me && p.ownerId === me.id ? (me.display || me.username) : '旅行成员');
      const pointName = p.pointId ? (pointById.get(p.pointId)?.name || p.pointId) : '';
      return noteCardHtml(p, { authorName: author, pointName, pointLink: true, showFav: true });
    };
    const cards = posts.length
      ? `<div class="xhs-waterfall" data-testid="notes-waterfall"><div class="xhs-col" data-col="0">${cols[0].map(renderOne).join('')}</div><div class="xhs-col" data-col="1">${cols[1].map(renderOne).join('')}</div></div>`
      : `<div class="pl-empty">${filter === 'fav' ? '还没有收藏笔记。打开任意笔记点右上角书签即可收藏，登录后会同步到你的其它设备。' : '还没有内容，来写第一条笔记或心得吧'}</div>`;

    list.innerHTML = cards +
      (posts.length < total ? `<button class="pl-btn big" id="ps-more" style="width:100%;margin-bottom:16px;margin-top:var(--sp-3)">加载更多（已看 ${posts.length}/${total}）</button>` : '');

    const more = mountEl.querySelector('#ps-more');
    if (more) more.onclick = async () => {
      more.disabled = true;
      try { await loadPosts(false); renderList(); } catch (e) { toast(e.message); more.disabled = false; }
    };
    list.querySelectorAll('[data-fav-note]').forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        toggleFavoriteNote(b.getAttribute('data-fav-note'));
      };
    });
    list.querySelectorAll('[data-pt]').forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        saveDraftNow();
        pointFilter = b.getAttribute('data-pt') || '';
        filter = 'all';
        loadPosts(true).then(() => { if (!destroyed) { resetColumns(); render(); } }).catch(() => {});
      };
    });
    list.querySelectorAll('[data-note-card]').forEach((el) => {
      el.onclick = (ev) => {
        if (ev.target && ev.target.closest && ev.target.closest('button, a')) return;
        openPostReader(el.getAttribute('data-note-card'));
      };
    });
  }

  function syncFavButtons() {
    mountEl.querySelectorAll('[data-fav-note]').forEach((b) => {
      const on = isNoteFavorite(b.getAttribute('data-fav-note'));
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  favUnsub = subscribeNoteFav(() => {
    if (destroyed) return;
    syncFavButtons();
    if (filter === 'fav') {
      loadFavPosts().then(() => { if (!destroyed) { resetColumns(); renderList(); } }).catch(() => {});
    }
  });

  const onOnline = () => { void flushNoteQueue(); };
  if (typeof window !== 'undefined') window.addEventListener('online', onOnline);

  // 初始化登录态与首屏数据（调用方负责调 mount()）
  async function mount() {
    if (readToken()) {
      try {
        const j = await apiFetch('/api/v1/auth/me');
        me = j.user;
        saveSession(readToken(), me);
      } catch { clearSession(); me = null; }
    }
    loadDraftFromStore();
    loadNoteQueue();
    await loadPosts(true).catch(() => {});
    resetColumns();
    render();
    if (me) {
      await refreshPendingFromEngine().catch(() => {});
      void flushNoteQueue();
    }
  }

  return {
    mount,
    async reload() { await loadPosts(true); resetColumns(); render(); if (me) { await refreshPendingFromEngine(); void flushNoteQueue(); } },
    setPointFilter(pid) { pointFilter = pid || ''; filter = 'all'; },
    destroy() {
      destroyed = true;
      if (draftTimer) clearTimeout(draftTimer);
      closeNoteReader('destroy');
      try { mountEl.removeEventListener('error', onCoverImgError, true); } catch { /* ignore */ }
      if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
      if (favUnsub) { try { favUnsub(); } catch { /* ignore */ } favUnsub = null; }
      if (engineUnsub) { try { engineUnsub(); } catch { /* ignore */ } engineUnsub = null; }
    },
  };
}
