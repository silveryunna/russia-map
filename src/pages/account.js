import '../shared/base.css';
import './friend.css';
import './plan.css';
import './account-dossier.css';
import '../shared/ui/place-tile.css';
import { apiFetch } from '../shared/http.js';
import { readToken, readUser, saveSession, clearSession } from '../shared/auth-session.js';
import { createAIClient } from './plan/ai.js';
import { isNativeApp, callNative } from '../shared/native-bridge.js';
import { mountThemePanel } from '../shared/theme/panel.js';
import { initTheme } from '../shared/theme/runtime.js';
import { openVisitRepository } from './visits/repository.js';
import { openLocalTrackStore } from '../client/storage/track-store.js';
import { getPlaceDirectory } from '../shared/place-directory.js';
import { createPostsApi } from '../client/api/modules/posts.js';
import { createAlbumsApi } from '../client/api/modules/albums.js';
import { download } from '../shared/download.js';
import { getAppOverlayStack } from '../shared/ui/back-manager.js';
import { iconSvg } from '../shared/ui/ui-icons.js';
import { placeTileHtml, bindPlaceTileCoverLoader, trackCoverHtml } from '../shared/ui/place-tile.js';
import { createSharedPlaceDetailOpener } from './visits/place-detail-opener.js';

const SETTINGS_SHEET_ID = 'account-settings-sheet';
const LOGIN_SHEET_ID = 'account-login-sheet';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const visLabel = (v) => (v === 'public' ? '公开' : (v === 'team' ? '团队' : '私人'));
const nextVis = (v) => (v === 'private' ? 'team' : (v === 'team' ? 'public' : 'private'));

function fmtDay(val) {
  if (!val) return '';
  if (typeof val === 'number' && Number.isFinite(val)) {
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
  }
  return String(val).slice(0, 10).replace(/-/g, '.');
}

function visBtnHtml(vis, attrName, idAttr) {
  const v = ['private', 'team', 'public'].includes(vis) ? vis : 'private';
  const ic = v === 'public' ? 'globe' : (v === 'team' ? 'users' : 'lock');
  return `<button type="button" class="vis-badge is-${v}" ${attrName}="${esc(idAttr)}" data-cur-vis="${v}" title="当前：${visLabel(v)}可见 · 点击切换私有/团队/公开" aria-label="可见性：${visLabel(v)}，点击切换">${iconSvg(ic, 'vis-badge-ic')}</button>`;
}

export function mountAccountPage(el = null, ctx = {}) {
  let disposed = false;
  const _cleanups = [];
  const _timers = new Set();
  const _listen = (t, type, fn, opts) => {
    if (t && typeof t.addEventListener === 'function') {
      t.addEventListener(type, fn, opts);
      _cleanups.push(() => { try { t.removeEventListener(type, fn, opts); } catch { /* ignore */ } });
    }
  };

  const $app = el || document.getElementById('account-app');
  const stack = getAppOverlayStack(document);
  const aiClient = createAIClient();
  initTheme();

  let token = readToken();
  let me = token ? readUser() : null;
  let users = [];
  let banner = '';
  const initialParams = new URLSearchParams(window.location.search);

  let visitRepo = null;
  let pointsById = new Map();
  let checkedMap = {};
  let ratingsByPlace = new Map();
  let tracksCache = [];
  let detailOpener = null;

  const works = { tab: 'note', visFilter: 'all' };
  const stats = { note: '—', album: '—', track: 0, visit: 0 };
  const postsCache = { status: 'idle', items: [], total: 0, err: '' };
  const albumsCache = { status: 'idle', items: [], err: '' };

  function toast(msg) {
    if (disposed) return;
    const t = document.createElement('div');
    t.className = 'plan-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('show'), 20);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 3200);
  }

  function genPass(len = 12) {
    const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return [...arr].map((b) => chars[b % chars.length]).join('');
  }

  async function doLogin(username, password) {
    const j = await apiFetch('/api/v1/auth/login', { method: 'POST', body: { username, password }, token: '' });
    token = j.token;
    me = j.user;
    saveSession(token, me);
    initTheme();
    import('../client/storage/runtime-sync.js').then((m) => m.getUserSyncEngine()).catch(() => {});
  }

  async function doLogout() {
    try { await apiFetch('/api/v1/auth/logout', { method: 'POST', body: {} }); } catch { /* 本地照常退出 */ }
    token = '';
    me = null;
    clearSession();
    initTheme();
    import('../client/storage/runtime-sync.js').then((m) => m.stopUserSyncEngine()).catch(() => {});
    users = [];
    if (stack.isOpen(SETTINGS_SHEET_ID)) stack.close(SETTINGS_SHEET_ID, 'logout');
    postsCache.items = []; postsCache.total = 0; postsCache.status = 'idle';
    albumsCache.items = []; albumsCache.status = 'idle';
    renderShell();
    void loadLocalData();
  }

  // ===== 本地数据（打卡 / 轨迹 / 评分）离线秒开 =====
  async function loadLocalData() {
    try {
      if (!visitRepo) visitRepo = await openVisitRepository();
      checkedMap = visitRepo.getCheckins() || {};
    } catch { checkedMap = {}; }
    stats.visit = Object.keys(checkedMap).length;
    try {
      const st = await openLocalTrackStore({ userId: me && me.id ? me.id : null });
      tracksCache = (await st.listSessions()).slice().reverse();
    } catch { tracksCache = []; }
    stats.track = tracksCache.length;
    try {
      if (visitRepo && visitRepo.store && typeof visitRepo.store.listPlaceRatings === 'function') {
        const rows = await visitRepo.store.listPlaceRatings();
        ratingsByPlace = new Map((rows || []).map((r) => [r.placeId, r]));
      }
    } catch { ratingsByPlace = new Map(); }
    if (!disposed) { updateStatsDom(); renderWorks(); }
  }

  // ===== 远端作品流拉取（带缓存与离线降级提示，绝不报错白屏） =====
  async function ensurePostsLoaded(force = false) {
    if (!me) return;
    if (postsCache.status === 'loading') return;
    if (!force && postsCache.status === 'ready') return;
    postsCache.status = 'loading';
    if (works.tab === 'note') renderWorks();
    try {
      const j = await createPostsApi().listPosts({ mine: 1, limit: 100 });
      if (disposed) return;
      postsCache.items = Array.isArray(j.posts) ? j.posts : [];
      postsCache.total = Number(j.total != null ? j.total : postsCache.items.length);
      postsCache.status = 'ready';
      postsCache.err = '';
      stats.note = postsCache.total;
      updateStatsDom();
      if (works.tab === 'note') renderWorks();
    } catch (e) {
      if (disposed) return;
      postsCache.status = postsCache.items.length ? 'ready' : 'error';
      postsCache.err = (e && e.message) || '网络不可用';
      updateStatsDom();
      if (works.tab === 'note') renderWorks();
    }
  }

  async function ensureAlbumsLoaded(force = false) {
    if (!me) return;
    if (albumsCache.status === 'loading') return;
    if (!force && albumsCache.status === 'ready') return;
    albumsCache.status = 'loading';
    if (works.tab === 'album') renderWorks();
    try {
      const api = createAlbumsApi();
      let list = [];
      try {
        const j = await api.listAlbums('mine');
        list = j.albums || [];
      } catch {
        const j = await api.listAlbums();
        list = (j.albums || []).filter((a) => a.mine !== false);
      }
      if (disposed) return;
      albumsCache.items = list.filter((a) => a.mine !== false);
      albumsCache.status = 'ready';
      albumsCache.err = '';
      stats.album = albumsCache.items.length;
      updateStatsDom();
      if (works.tab === 'album') renderWorks();
    } catch (e) {
      if (disposed) return;
      albumsCache.status = albumsCache.items.length ? 'ready' : 'error';
      albumsCache.err = (e && e.message) || '网络不可用';
      updateStatsDom();
      if (works.tab === 'album') renderWorks();
    }
  }

  // ===== 主页骨架（封面 + 4 真实统计 + 3 工具格 + 纯文字 Tab + 双列作品流） =====
  function renderShell() {
    if (disposed || !$app) return;
    const name = me ? (me.display || me.username || '测绘员') : '本地测绘员';
    const initial = (Array.from(String(name))[0] || 'N').toUpperCase();
    stats.checkins = Object.keys(checkedMap || {}).length;
    stats.track = tracksCache.length;
    if (!me) { stats.note = '—'; stats.album = '—'; }

    const statItem = (k, label) => `<button type="button" class="ef-ds-stat${works.tab === k ? ' is-on' : ''}" data-work-tab="${k}"><b data-stat="${k}">${stats[k]}</b><span>${label}</span></button>`;
    const tabs = [['note', '笔记'], ['album', '相册'], ['track', '轨迹'], ['visit', '打卡']];

    $app.innerHTML = `<div class="ac-page">
      <section class="ef-dossier">
        <span class="ef-ds-water" aria-hidden="true">FIELD</span>
        <div class="ef-ds-top">
          <span class="ef-ds-sync">${me ? '云端档案 // 已登录' : '本机模式 // 离线可用'}</span>
          <div class="ef-ds-top-btns">
            ${me ? '<button type="button" class="ef-ds-btn" id="ac-out">退出</button>' : '<button type="button" class="ef-ds-btn is-pri" data-open-login>登录</button>'}
            <button type="button" class="ef-ds-btn" data-open-settings="appearance" aria-label="打开设置">${iconSvg('settings')}<span>设置</span></button>
          </div>
        </div>
        <div class="ef-ds-idrow">
          <div class="ef-ds-avatar"><span>${esc(initial)}</span><i aria-hidden="true"></i></div>
          <div>
            <div class="ef-ds-name">${esc(name)}<span class="ef-ds-role">${me ? (me.role === 'admin' ? '管理员' : '成员') : '游客'}</span></div>
            <div class="ef-ds-idline">${me ? `ID // ${esc(me.username)} · 作品默认私有，分享由你决定` : '数据仅保存在本机浏览器 · 登录后同步团队作品'}</div>
          </div>
        </div>
        <div class="ef-ds-stats" role="group" aria-label="个人作品统计">
          ${statItem('note', '笔记')}${statItem('visit', '打卡')}${statItem('track', '轨迹')}${statItem('album', '相册')}
        </div>
      </section>
      <div class="ac-quick3">
        ${me
          ? `<button type="button" class="ac-q3" data-open-settings="mine">${iconSvg('edit')}<span>编辑资料</span></button>
             <button type="button" class="ac-q3" data-open-settings="appearance">${iconSvg('palette')}<span>外观小卡</span></button>
             <button type="button" class="ac-q3" data-open-settings="data">${iconSvg('db')}<span>数据与备份</span></button>`
          : `<button type="button" class="ac-q3" data-open-login>${iconSvg('user')}<span>登录团队</span></button>
             <button type="button" class="ac-q3" data-open-settings="appearance">${iconSvg('palette')}<span>外观小卡</span></button>
             <button type="button" class="ac-q3" data-open-settings="data">${iconSvg('db')}<span>本地备份</span></button>`}
      </div>
      <div class="ac-works-bar">
        <div class="text-tabs" role="group" aria-label="我的作品内容类型">
          ${tabs.map(([k, l]) => `<button type="button" class="text-tab${works.tab === k ? ' is-on' : ''}" data-work-tab="${k}" aria-pressed="${works.tab === k}">${l}</button>`).join('')}
        </div>
        ${me && (works.tab === 'note' || works.tab === 'album') ? `<select class="ac-vis-filter" id="ac-vis-filter" aria-label="按可见性筛选作品">
          <option value="all"${works.visFilter === 'all' ? ' selected' : ''}>全部可见性</option>
          <option value="public"${works.visFilter === 'public' ? ' selected' : ''}>仅公开</option>
          <option value="team"${works.visFilter === 'team' ? ' selected' : ''}>仅团队</option>
          <option value="private"${works.visFilter === 'private' ? ' selected' : ''}>仅私有</option>
        </select>` : ''}
      </div>
      <div id="ac-works"></div>
    </div>`;
    bindPlaceTileCoverLoader($app);
    renderWorks();
  }

  function updateStatsDom() {
    if (!$app) return;
    for (const k of ['note', 'visit', 'track', 'album']) {
      const el = $app.querySelector(`[data-stat="${k}"]`);
      if (el) el.textContent = String(stats[k]);
    }
    $app.querySelectorAll('.ef-ds-stat').forEach((b) => b.classList.toggle('is-on', b.dataset.workTab === works.tab));
  }

  function guestGuideHtml(kind) {
    const isNote = kind === 'note';
    return `<div class="ac-empty">
      <div class="ac-empty-title">${isNote ? '登录后查看你的云端笔记与心得' : '登录后同步你的团队相册'}</div>
      <p>不会自动弹出登录框。你本机的打卡与轨迹已保存在这台设备上，可直接查看；点下方按钮由你主动登录。</p>
      <div class="ac-btn-row">
        <button type="button" class="pl-btn primary" data-open-login>登录团队账号</button>
        <button type="button" class="pl-btn" data-work-tab="${isNote ? 'visit' : 'track'}">查看本机${isNote ? '打卡' : '轨迹'}</button>
      </div>
    </div>`;
  }

  function renderWorks() {
    const box = $app && $app.querySelector('#ac-works');
    if (!box) return;
    updateStatsDom();

    if (works.tab === 'track') {
      if (!tracksCache.length) {
        box.innerHTML = `<div class="ac-empty"><div class="ac-empty-title">本机还没有轨迹记录</div><p>可在地图页「GPX 工具箱」导入 GPX，或在 App 内用原生跑步记录。</p><div class="ac-btn-row"><a class="pl-btn primary" href="./map.html?tool=gpx" style="text-decoration:none;display:inline-flex;align-items:center">去导入 GPX</a></div></div>`;
        return;
      }
      box.innerHTML = `<div class="feed-2col" data-testid="works-track">${tracksCache.map((s) => {
        const km = s.summary && Number.isFinite(s.summary.distanceM) ? (s.summary.distanceM / 1000).toFixed(2) + ' km' : '里程未知';
        const day = fmtDay(s.startMs || s.createdAtMs);
        return `<article class="place-tile" data-track-open="${esc(s.id)}" style="cursor:pointer">
          ${trackCoverHtml(s)}
          <div class="pt-body"><div class="pt-name">${esc(s.title || '未命名轨迹')}</div><div class="pt-foot"><span>${km}</span><span>${esc(day)}</span></div></div>
        </article>`;
      }).join('')}</div>`;
      return;
    }

    if (works.tab === 'visit') {
      const ids = Object.keys(checkedMap || {});
      if (!ids.length) {
        box.innerHTML = `<div class="ac-empty"><div class="ac-empty-title">还没有打卡记录</div><p>去地图点点圆针，或在「点位」库里勾选你的足迹。</p><div class="ac-btn-row"><a class="pl-btn primary" href="./map.html" style="text-decoration:none;display:inline-flex;align-items:center">去地图打卡</a></div></div>`;
        return;
      }
      const rows = ids.map((id) => ({ id, info: checkedMap[id] || {}, p: pointsById.get(id) })).filter((x) => x.p);
      box.innerHTML = `<div class="feed-2col" data-testid="works-visit">${rows.map(({ id, info, p }) => {
        const r = ratingsByPlace.get(id);
        const scoreTxt = r && (r.overall != null || (r.dims && Object.keys(r.dims).length)) ? `我的评分 ${r.overall != null ? r.overall : ''}` : '未评米其林';
        return placeTileHtml({ ...p, done: true, highlight: info.note || p.highlight || p.type }, {
          coverThumbUrl: '',
          badgeText: r && r.overall != null ? `我的评分 ${r.overall}` : (p.type || '打卡'),
          footLeft: `打卡 ${fmtDay(info.last || info.date || info.createdAt)}`,
          footRightHtml: `<span class="stamp">${esc(scoreTxt.slice(0, 10))}</span>`,
        });
      }).join('')}</div><div class="ac-work-tip">点击打卡卡片可原地打开点位详情（含平台分与我的私人米其林翻页卡）。</div>`;
      bindPlaceTileCoverLoader($app);
      return;
    }

    if (!me) { box.innerHTML = guestGuideHtml(works.tab); return; }

    if (works.tab === 'note') {
      if (postsCache.status === 'idle') void ensurePostsLoaded();
      const items = postsCache.items.filter((n) => works.visFilter === 'all' || n.visibility === works.visFilter);
      const offlineBanner = postsCache.err ? `<div class="ac-banner">云端笔记暂未刷新（${esc(postsCache.err)}）。当前为已缓存内容，联网后可点重试。</div>` : '';
      if (!items.length) {
        box.innerHTML = offlineBanner + `<div class="ac-empty"><div class="ac-empty-title">${postsCache.status === 'loading' ? '正在加载你的笔记…' : '当前筛选下没有笔记'}</div><p>在地图点位详情或「笔记与心得」页写下的心得会出现在这里。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-posts>重新加载</button><a class="pl-btn primary" href="./notes.html" style="text-decoration:none;display:inline-flex;align-items:center">去写心得</a></div></div>`;
        return;
      }
      box.innerHTML = offlineBanner + `<div class="feed-2col" data-testid="works-note">${items.map((n) => {
        const p = n.pointId ? pointsById.get(n.pointId) : null;
        const text = (n.title && n.title.trim() ? n.title.trim() + ' — ' : '') + (n.body || '');
        return `<article class="ac-memo-card" data-note-open="${esc(n.id)}" data-point-id="${esc(n.pointId || '')}">
          <div class="ac-memo-top">
            <span class="ac-memo-vis">${visBtnHtml(n.visibility, 'data-note-vis', n.id)}</span>
            <div class="ac-memo-q" aria-hidden="true">“</div>
            <div class="ac-memo-txt">${esc(text || '（空白笔记）')}</div>
          </div>
          <div class="pt-body">
            <div class="pt-name">${esc(p ? p.name : (n.title || '心得笔记'))}</div>
            <div class="pt-foot"><span>${esc(fmtDay(n.createdAt || n.updatedAt))}</span><span>${visLabel(n.visibility)}</span></div>
          </div>
        </article>`;
      }).join('')}</div><div class="ac-work-tip">右上角角标可直接切换 私有 → 团队 → 公开；点卡片打开关联点位详情或全文。</div>`;
      return;
    }

    // album Tab
    if (albumsCache.status === 'idle') void ensureAlbumsLoaded();
    const items = albumsCache.items.filter((a) => works.visFilter === 'all' || (a.visibility || 'private') === works.visFilter);
    const errBar = albumsCache.err ? `<div class="ac-banner">相册列表暂未刷新（${esc(albumsCache.err)}）。联网后可点重试。</div>` : '';
    if (!items.length) {
      box.innerHTML = errBar + `<div class="ac-empty"><div class="ac-empty-title">${albumsCache.status === 'loading' ? '正在加载你的相册…' : '还没有你的相册'}</div><p>去相册页新建相册或从 NAS 导入照片，回来这里就是你的作品墙。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-albums>重新加载</button><a class="pl-btn primary" href="./album.html" style="text-decoration:none;display:inline-flex;align-items:center">去相册页</a></div></div>`;
      return;
    }
    box.innerHTML = errBar + `<div class="feed-2col" data-testid="works-album">${items.map((a) => `
      <article class="ac-album-card" data-album-open="${esc(a.id)}">
        <div class="ac-album-cover" data-coat="culture-memorial">
          <div class="pt-cover" style="position:absolute;inset:0;border:0">
            <svg class="pt-draft-svg" viewBox="0 0 180 112" aria-hidden="true"><rect class="pt-bg" width="180" height="112"/><path class="pt-grid" d="M30 0V112M60 0V112M90 0V112M120 0V112M150 0V112M0 28H180M0 56H180M0 84H180"/><rect class="pt-topbar" width="180" height="5"/></svg>
            ${a.coverThumbUrl ? `<img class="pt-photo" src="${esc(a.coverThumbUrl)}" alt="${esc(a.title)}" loading="lazy" />` : ''}
          </div>
          <span class="ac-memo-vis">${visBtnHtml(a.visibility || 'private', 'data-album-vis', a.id)}</span>
        </div>
        <div class="pt-body">
          <div class="pt-name">${esc(a.title)}</div>
          <div class="pt-foot"><span>${a.count || 0} 张照片</span><span>${visLabel(a.visibility)}</span></div>
        </div>
      </article>`).join('')}</div><div class="ac-work-tip">按「相册封面」成卡，不按单张照片刷屏；点右上角角标可直接切换相册可见性。</div>`;
    bindPlaceTileCoverLoader(box);
  }

  // ===== 登录 Sheet（用户主动点击才弹出） =====
  function openLoginSheet() {
    if (stack.isOpen(LOGIN_SHEET_ID)) return;
    const box = document.createElement('div');
    box.className = 'mc-sheet-box';
    box.innerHTML = `<div class="mc-sheet-band"><span>登录牛马旅行（团队账号）</span><button type="button" data-lg-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body">
        <div class="card fr-form" style="margin:0">
          <label>账号 <input id="ad-user" autocomplete="username" placeholder="账号名"></label>
          <label>密码 <input id="ad-pass" type="password" autocomplete="current-password" placeholder="密码"></label>
          <button class="pl-btn primary big" id="ad-login" type="button">登录</button>
          <div class="fr-err" id="ad-err"></div>
          <div class="fr-note">还没有账号？请联系组长在「设置 → 成员管理」里开通（本站不开放公开注册）。</div>
        </div>
      </div>`;
    stack.open({ id: LOGIN_SHEET_ID, modal: true, el: box });
    box.querySelector('[data-lg-close]').onclick = () => stack.close(LOGIN_SHEET_ID, 'x');
    const submit = async () => {
      const err = box.querySelector('#ad-err');
      err.textContent = '';
      const btn = box.querySelector('#ad-login');
      btn.disabled = true;
      try {
        await doLogin(box.querySelector('#ad-user').value.trim(), box.querySelector('#ad-pass').value);
        stack.close(LOGIN_SHEET_ID, 'ok');
        await loadLocalData();
        renderShell();
        void ensurePostsLoaded(true);
        void ensureAlbumsLoaded(true);
      } catch (e) {
        err.textContent = e.message;
        btn.disabled = false;
      }
    };
    box.querySelector('#ad-login').onclick = submit;
    box.querySelector('#ad-pass').onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  }

  // ===== 二级设置 Sheet（复用原全部设置/成员/系统表单函数；统一操作 Sheet 内唯一的 #ac-body） =====
  function isSettingsOpen() { return stack.isOpen(SETTINGS_SHEET_ID); }
  function settingsHost() { return document.getElementById('ac-body'); }

  function availableSettingsTabs() {
    if (!me) return [['appearance', '外观与小卡'], ['ai', 'AI 接入'], ['data', '数据与备份']];
    const list = [['mine', '资料与密码'], ['appearance', '外观与小卡'], ['ai', 'AI 接入'], ['data', '数据与备份']];
    if (me.role === 'admin') { list.push(['members', '成员管理']); list.push(['system', '系统与备份']); }
    return list;
  }

  function selectSettingsTab(k) {
    if (!settingsBox) return;
    const allowed = availableSettingsTabs();
    if (!allowed.some(([key]) => key === k)) k = allowed[0][0];
    settingsTab = k;
    const tabsEl = settingsBox.querySelector('.ac-set-tabs');
    if (tabsEl) tabsEl.innerHTML = `<div class="text-tabs" style="border-bottom:0">${allowed.map(([key, label]) => `<button type="button" class="text-tab${k === key ? ' is-on' : ''}" data-set-tab="${key}">${label}</button>`).join('')}</div>`;
    const body = settingsHost();
    if (!body) return;
    if (k === 'mine') renderProfileSection();
    else if (k === 'appearance') renderAppearance();
    else if (k === 'ai') renderAiSection();
    else if (k === 'data') renderDataSection();
    else if (k === 'members') {
      void loadAndRenderMembers().then(() => {
        if (banner) {
          const b = settingsHost();
          if (b) b.insertAdjacentHTML('afterbegin', `<div class="ac-banner">${banner}</div>`);
          banner = '';
        }
      });
    } else if (k === 'system') void renderSystem();
  }

  let settingsBox = null;
  let settingsTab = 'appearance';
  function openSettingsSheet(tabKey = null) {
    if (isSettingsOpen()) { if (tabKey) selectSettingsTab(tabKey); return; }
    const box = document.createElement('div');
    box.className = 'ac-set-sheet';
    settingsBox = box;
    settingsTab = tabKey || availableSettingsTabs()[0][0];
    box.innerHTML = `<div class="ac-set-band">
        <button type="button" class="ac-set-back" data-set-close>‹ 返回我的</button>
        <span>设置与资料</span>
        <button type="button" class="ac-set-back" data-set-close aria-label="关闭设置">×</button>
      </div>
      <div class="ac-set-tabs"></div>
      <div id="ac-body" class="ac-set-body"></div>`;
    stack.open({
      id: SETTINGS_SHEET_ID, modal: true, el: box,
      onClose: () => { if (settingsBox === box) settingsBox = null; },
    });
    box.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-set-close]');
      if (closeBtn) { stack.close(SETTINGS_SHEET_ID, 'back'); return; }
      const tb = e.target.closest('[data-set-tab]');
      if (tb) selectSettingsTab(tb.dataset.setTab);
    });
    selectSettingsTab(settingsTab);
  }

  function renderAppearance() {
    const body = settingsHost();
    if (!body) return;
    body.innerHTML = '<div class="ef-account-panel" id="ac-theme-host"></div>';
    mountThemePanel(document.getElementById('ac-theme-host'));
  }

  function renderProfileSection() {
    const body = settingsHost();
    if (!body || !me) return;
    body.innerHTML = `
      <div class="card fr-form">
        <div class="ad-sec-title">个人资料</div>
        <div class="fr-note">登录账号：<b>${esc(me.username)}</b> · 角色：${me.role === 'admin' ? '管理员' : '成员'}</div>
        <label>我的昵称（同伴可见）<input id="pf-display" maxlength="40" value="${esc(me.display || '')}" placeholder="你的昵称"></label>
        <button class="pl-btn primary" id="pf-save" type="button">保存昵称</button>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">修改密码</div>
        <label>原密码 <input id="pw-old" type="password" autocomplete="current-password"></label>
        <label>新密码（至少 8 位）<input id="pw-new" type="password" autocomplete="new-password"></label>
        <button class="pl-btn primary" id="pw-save" type="button">修改密码</button>
        <div class="fr-note">修改成功后，其他设备上的登录会自动退出，当前设备保持登录。</div>
      </div>`;
    document.getElementById('pf-save').onclick = async () => {
      const display = document.getElementById('pf-display').value.trim();
      if (!display) return toast('昵称不能为空');
      try {
        const j = await apiFetch('/api/v1/auth/me', { method: 'PATCH', body: { display } });
        me = j.user;
        saveSession(token, me);
        toast('昵称已更新');
        renderShell();
        renderProfileSection();
      } catch (e) { toast('保存失败：' + e.message); }
    };
    document.getElementById('pw-save').onclick = async () => {
      const oldPassword = document.getElementById('pw-old').value;
      const newPassword = document.getElementById('pw-new').value;
      if (newPassword.length < 8) return toast('新密码至少 8 位');
      try {
        await apiFetch('/api/v1/auth/password', { method: 'POST', body: { oldPassword, newPassword } });
        document.getElementById('pw-old').value = '';
        document.getElementById('pw-new').value = '';
        toast('密码已修改，其他设备已退出登录');
      } catch (e) { toast('修改失败：' + e.message); }
    };
  }

  function renderAiSection() {
    const body = settingsHost();
    if (!body) return;
    const cfg = aiClient.custom;
    body.innerHTML = `
      <div class="card fr-form">
        <div class="ad-sec-title">本机自定义 AI 接入</div>
        <div class="fr-note">不配置时可用站内 AI（需登录，每日限额）或行程页「离线规则生成」（永远免费）。自定义接口由本浏览器直连，配置只存在这台设备的浏览器 localStorage 里，不会上传到本站服务器。</div>
        <label>Endpoint（OpenAI 兼容 /chat/completions）<input id="ai-ep" autocomplete="off" placeholder="https://api.deepseek.com/chat/completions" value="${esc(cfg.endpoint || '')}"></label>
        <label>模型名 <input id="ai-model" autocomplete="off" placeholder="如 deepseek-chat" value="${esc(cfg.model || '')}"></label>
        <label>API Key <input id="ai-key" type="password" autocomplete="new-password" placeholder="sk-..." value="${esc(cfg.key || '')}"></label>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <button class="pl-btn primary" id="ai-save" type="button">保存到本机</button>
          <button class="pl-btn small" id="ai-test" type="button">测试连接</button>
          <button class="pl-btn small danger" id="ai-clear" type="button">清除本机已存 Key</button>
        </div>
        <div class="fr-note" id="ai-msg"></div>
      </div>`;
    document.getElementById('ai-save').onclick = () => {
      const endpoint = document.getElementById('ai-ep').value.trim();
      if (endpoint && !/^https?:\/\//i.test(endpoint)) return toast('Endpoint 需以 https:// 开头');
      aiClient.custom = { endpoint, model: document.getElementById('ai-model').value.trim(), key: document.getElementById('ai-key').value.trim() };
      toast(endpoint ? '已保存到本机浏览器' : '已清空自定义配置');
    };
    document.getElementById('ai-clear').onclick = () => {
      if (!confirm('清除本机浏览器里保存的自定义 AI 配置与 Key？')) return;
      aiClient.clearCustom();
      toast('已清除本机已存 Key');
      renderAiSection();
    };
    document.getElementById('ai-test').onclick = async () => {
      const btn = document.getElementById('ai-test');
      const msg = document.getElementById('ai-msg');
      const endpoint = document.getElementById('ai-ep').value.trim();
      const key = document.getElementById('ai-key').value.trim();
      const model = document.getElementById('ai-model').value.trim();
      if (!endpoint || !/^https?:\/\//i.test(endpoint)) { msg.textContent = '请先填写 https:// 开头的 Endpoint（OpenAI 兼容 /chat/completions）'; return; }
      if (!model) { msg.textContent = '请填写模型名'; return; }
      btn.disabled = true;
      msg.textContent = '测试中（浏览器直连你的接口）…';
      const t0 = Date.now();
      try {
        const r = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
          body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: 'user', content: '请只回复两个字：正常' }] }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error((j && j.error && j.error.message) || (j && j.error) || `HTTP ${r.status}`);
        const text = (j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '（无文本输出）';
        msg.textContent = `连接正常 · 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s · 回复：${String(text).slice(0, 60)}`;
      } catch (e) {
        msg.textContent = `测试失败：${e.message}（若是跨域 CORS 报错，说明该接口不允许浏览器直连）`;
      } finally {
        btn.disabled = false;
      }
    };
  }

  async function exportBackupJson() {
    try {
      if (!visitRepo) visitRepo = await openVisitRepository();
      const data = await visitRepo.store.exportAll();
      const stamp = new Date().toISOString().slice(0, 10);
      await download(`niuma-backup-${stamp}.json`, JSON.stringify(data, null, 2), 'application/json');
      if (visitRepo.store.setMeta) await visitRepo.store.setMeta('backup:lastExportAt', Date.now()).catch(() => {});
      toast('已导出全量备份 JSON（含打卡、行程、轨迹、偏好）');
    } catch (e) { toast('导出失败：' + (e.message || '未知错误')); }
  }

  function renderDataSection() {
    const body = settingsHost();
    if (!body) return;
    body.innerHTML = `
      ${isNativeApp() ? `<div class="card fr-form">
        <div class="ad-sec-title">安卓 App 设置</div>
        <div class="fr-note">平时打开 App 直接进入本站，不再弹出服务器连接卡片。需要更换服务器地址或断网时手动打开本机离线缓存页时用下面按钮。</div>
        <button class="pl-btn" id="ac-open-shell" type="button">服务器设置与离线缓存页</button>
      </div>` : ''}
      <div class="card fr-form">
        <div class="ad-sec-title">本机数据备份</div>
        <div class="fr-note">打卡、行程与未上云轨迹保存在本机 IndexedDB（按身份分区）。换设备或清理浏览器前建议导出一份全量备份。</div>
        <button class="pl-btn primary" id="ac-export-json" type="button">导出全量备份 JSON</button>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">数据与隐私说明</div>
        <div class="fr-note">· 内容可见性统一为三态：私有（默认，仅本人可读，连管理员也不读正文）、团队（登录团队成员可读）、公开（须显式设置，互联网任何人可读）。</div>
        <div class="fr-note">· 相册与照片取「相册 × 照片」中更严格的可见级别；照片精确 GPS 默认不向他人公开，除非你显式开启「公开显示坐标」。</div>
        <div class="fr-note">· 照片挂到点位（placeId）后，仅你本人可见你自己挂的私有照片封面；对外展示的公共封面只取双重公开照片。</div>
      </div>`;
    const shellBtn = document.getElementById('ac-open-shell');
    if (shellBtn) shellBtn.onclick = () => { callNative('NativeShell', 'openShell').catch((e) => toast('打开失败：' + (e.message || e))); };
    document.getElementById('ac-export-json').onclick = () => void exportBackupJson();
  }

  async function loadAndRenderMembers() {
    const body = settingsHost();
    if (!body) return;
    body.innerHTML = '<div class="pl-empty">加载成员中…</div>';
    try {
      users = (await apiFetch('/api/v1/users')).users || [];
    } catch (e) {
      body.innerHTML = `<div class="pl-empty">加载失败：${esc(e.message)}</div>`;
      return;
    }
    renderMembers();
  }

  function renderMembers() {
    const body = settingsHost();
    if (!body || !me) return;
    body.innerHTML = `
      <div class="card fr-form">
        <div class="ad-sec-title">开通新成员（小团队内部使用）</div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <input id="nw-user" placeholder="账号（2-20字）" style="flex:1;min-width:120px" autocomplete="off">
          <input id="nw-pass" placeholder="初始密码（至少8位）" style="flex:1;min-width:140px" autocomplete="off">
          <button class="pl-btn small" id="nw-gen" type="button">随机密码</button>
        </div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap;margin-top:var(--sp-2)">
          <input id="nw-display" placeholder="昵称（可选，如 小李）" style="flex:1;min-width:120px">
          <select id="nw-role" style="flex:1;min-width:120px">
            <option value="member">普通成员</option>
            <option value="admin">管理员</option>
          </select>
        </div>
        <button class="pl-btn primary" id="nw-create" type="button" style="margin-top:var(--sp-2)">创建成员</button>
        <div class="fr-note">成员默认发私有帖、可自选团队或公开；删除成员会连同其发布的帖子一并删除。</div>
      </div>
      <div class="card">
        <div class="ad-sec-title">全部成员（${users.length}）</div>
        ${users.map((u) => `
          <div class="fr-ckrow" style="flex-wrap:wrap">
            <div>
              <b>${esc(u.username)}</b> <span class="fr-note">${esc(u.display && u.display !== u.username ? '· ' + u.display : '')}</span>
              <div class="fr-note">${u.role === 'admin' ? '管理员' : '成员'} · ${u.disabled ? '已停用' : '正常'} · 帖子 ${u.postCount || 0}</div>
            </div>
            <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
              <button class="pl-btn small" type="button" data-reset="${esc(u.id)}" data-name="${esc(u.username)}">重置密码</button>
              <button class="pl-btn small" type="button" data-role="${esc(u.id)}" data-next="${u.role === 'admin' ? 'member' : 'admin'}">${u.role === 'admin' ? '取消管理员' : '设为管理员'}</button>
              ${u.id !== me.id ? `<button class="pl-btn small" type="button" data-dis="${esc(u.id)}" data-next="${u.disabled ? 0 : 1}">${u.disabled ? '启用' : '停用'}</button>` : ''}
              ${u.id !== me.id ? `<button class="pl-btn small danger" type="button" data-del="${esc(u.id)}" data-name="${esc(u.username)}">删除</button>` : ''}
            </div>
          </div>`).join('')}
      </div>`;

    const showCredentials = (html) => {
      banner = html;
      if (isSettingsOpen()) selectSettingsTab('members');
      else renderShell();
    };
    document.getElementById('nw-gen').onclick = () => { document.getElementById('nw-pass').value = genPass(12); };
    document.getElementById('nw-create').onclick = async () => {
      const username = document.getElementById('nw-user').value.trim();
      const password = document.getElementById('nw-pass').value;
      const display = document.getElementById('nw-display').value.trim();
      const role = document.getElementById('nw-role').value;
      try {
        await apiFetch('/api/v1/users', { method: 'POST', body: { username, password, display, role } });
        showCredentials(`已创建成员 <b>${esc(username)}</b>，初始密码 <b>${esc(password)}</b>（请复制发给同伴，首次登录后建议改密）`);
      } catch (e) { toast('创建失败：' + e.message); }
    };
    body.querySelectorAll('[data-reset]').forEach((b) => {
      b.onclick = async () => {
        const pw = prompt(`为 ${b.dataset.name} 设置新密码（至少 8 位）：`, genPass(12));
        if (!pw) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.reset}`, { method: 'PATCH', body: { password: pw } });
          showCredentials(`<b>${esc(b.dataset.name)}</b> 的密码已重置为：<b>${esc(pw)}</b>（请复制发给本人）`);
        } catch (e) { toast('重置失败：' + e.message); }
      };
    });
    body.querySelectorAll('[data-role]').forEach((b) => {
      b.onclick = async () => {
        const next = b.dataset.next;
        if (next === 'member' && !confirm('取消该账号的管理员权限？')) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.role}`, { method: 'PATCH', body: { role: next } });
          await loadAndRenderMembers();
          toast('角色已更新');
        } catch (e) { toast('操作失败：' + e.message); }
      };
    });
    body.querySelectorAll('[data-dis]').forEach((b) => {
      b.onclick = async () => {
        const dis = b.dataset.next === '1';
        if (dis && !confirm('停用该成员？其当前登录会立即失效。')) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.dis}`, { method: 'PATCH', body: { disabled: dis } });
          await loadAndRenderMembers();
          toast(dis ? '已停用' : '已启用');
        } catch (e) { toast('操作失败：' + e.message); }
      };
    });
    body.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm(`确定删除成员「${b.dataset.name}」？其发布的所有帖子也会一并删除，不可恢复。`)) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.del}`, { method: 'DELETE' });
          await loadAndRenderMembers();
          toast('成员及其帖子已删除');
        } catch (e) { toast('删除失败：' + e.message); }
      };
    });
  }

  async function renderSystem() {
    const body = settingsHost();
    if (!body) return;
    body.innerHTML = '<div class="pl-empty">加载照片库配置中…</div>';
    let cfg = { url: '', hasKey: false, allowedHosts: [] };
    try { cfg = await apiFetch('/api/v1/admin/immich/config'); } catch (e) {
      body.innerHTML = `<div class="pl-empty">加载失败：${esc(e.message)}</div>`;
      return;
    }
    const curBody = settingsHost();
    if (!curBody || curBody !== body) return;
    body.innerHTML = `
      <div class="card fr-form">
        <div class="ad-sec-title">照片库连接（NAS Immich）</div>
        <div class="fr-note">用于相册页「从 NAS / Immich 导入」。Key 以 AES-256-GCM 加密保存在服务器数据目录，接口与页面均不回显明文。当前状态：<b>${cfg.hasKey ? '已保存 Key' : '尚未配置 Key'}</b>。</div>
        <label>Immich 服务地址 <input id="im-cfg-url" value="${esc(cfg.url || '')}" placeholder="https://nas.julyyunna.art:2283 或内网地址" autocomplete="off"></label>
        <label>Immich API Key <input id="im-cfg-key" type="password" autocomplete="new-password" placeholder="${cfg.hasKey ? '已保存（留空保持不变）' : '粘贴 Immich 后台生成的 API Key'}"></label>
        <label class="fr-note" style="display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" id="im-cfg-clear" style="width:auto"> 清除服务器上已保存的 Immich Key</label>
        <div class="fr-note">服务端 SSRF 域名白名单（当前允许）：${esc((cfg.allowedHosts || []).join(', '))}。如需其它域名请加入服务器 /etc/niuma-api.env 的 IMMICH_ALLOWED_HOSTS 后重启 niuma-api。</div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <button class="pl-btn primary" id="im-cfg-save" type="button">保存连接配置</button>
          <button class="pl-btn small" id="im-cfg-test" type="button">测试已保存的连接</button>
        </div>
        <div class="fr-note" id="im-cfg-msg"></div>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">目录导入（备选：服务器本地目录批量导入）</div>
        <div class="fr-note">把 JPG 照片先上传到服务器 <code>/srv/niuma/media-import/</code> 下的子目录，再填该子目录完整路径导入（默认私有，防止批量公开）。</div>
        <label>服务器目录路径 <input id="dir-imp-path" placeholder="/srv/niuma/media-import/批次名" autocomplete="off"></label>
        <label>导入到相册（留空自动新建）<input id="dir-imp-title" placeholder="目录导入相册"></label>
        <label>可见性 <select id="dir-imp-vis"><option value="private">私有（仅自己）</option><option value="team">团队可见</option><option value="public">公开（任何人）</option></select></label>
        <div style="margin-top:var(--sp-2)"><button class="pl-btn primary" id="dir-imp-btn" type="button">执行目录导入</button></div>
        <div class="fr-note" id="dir-imp-msg"></div>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">数据库手动备份</div>
        <div class="fr-note">自动备份：每天 03:53 备份到服务器 <code>/srv/niuma/backups/</code>（保留 14 天）。也可随时手动生成一份一致性备份快照。</div>
        <button class="pl-btn primary" id="bk-now-btn" type="button">立即手动备份数据库</button>
        <div class="fr-note" id="bk-now-msg"></div>
      </div>`;

    document.getElementById('im-cfg-save').onclick = async () => {
      const url = document.getElementById('im-cfg-url').value.trim();
      const apiKey = document.getElementById('im-cfg-key').value.trim();
      const clearKey = document.getElementById('im-cfg-clear').checked;
      const msg = document.getElementById('im-cfg-msg');
      try {
        await apiFetch('/api/v1/admin/immich/config', { method: 'PUT', body: { url, ...(apiKey ? { apiKey } : {}), ...(clearKey ? { clearKey: true } : {}) } });
        toast('照片库连接已保存');
        renderSystem();
      } catch (e) { msg.textContent = '保存失败：' + e.message; }
    };
    document.getElementById('im-cfg-test').onclick = async () => {
      const msg = document.getElementById('im-cfg-msg');
      msg.textContent = '正在测试连接…';
      try {
        const r = await apiFetch('/api/v1/admin/immich/test', { method: 'POST', body: {} });
        msg.textContent = r.ok ? '连接正常（Immich ping 成功）' : ('连接失败：' + (r.error || '未知错误'));
      } catch (e) { msg.textContent = '测试失败：' + e.message; }
    };
    document.getElementById('dir-imp-btn').onclick = async () => {
      const msg = document.getElementById('dir-imp-msg');
      msg.textContent = '正在导入目录…';
      try {
        const dirPath = document.getElementById('dir-imp-path').value.trim();
        const albumTitle = document.getElementById('dir-imp-title').value.trim();
        const visibility = document.getElementById('dir-imp-vis').value;
        const r = await apiFetch('/api/v1/admin/import-directory', { method: 'POST', body: { dirPath, ...(albumTitle ? { albumTitle } : {}), visibility } });
        msg.textContent = `导入完成：成功 ${r.imported} 张，跳过重复 ${r.skipped} 张，失败 ${r.failed} 张。可到「相册」页查看。`;
        toast('目录导入完成');
      } catch (e) { msg.textContent = '导入失败：' + e.message; }
    };
    document.getElementById('bk-now-btn').onclick = async () => {
      const msg = document.getElementById('bk-now-msg');
      msg.textContent = '正在生成一致性备份…';
      try {
        const r = await apiFetch('/api/v1/admin/backup', { method: 'POST', body: {} });
        msg.textContent = `已生成备份文件 ${r.file}（${(r.sizeBytes / 1024).toFixed(1)} KB），保存在服务器 /srv/niuma/backups/。`;
        toast('手动备份完成');
      } catch (e) { msg.textContent = '备份失败：' + e.message; }
    };
  }

  // ===== 主页事件统一委托（$app 容器稳定，innerHTML 重绘无需重绑） =====
  _listen($app, 'click', async (e) => {
    const t = e.target;
    if (t.closest('#ac-out')) { await doLogout(); return; }
    const loginBtn = t.closest('[data-open-login]');
    if (loginBtn) { openLoginSheet(); return; }
    const setBtn = t.closest('[data-open-settings]');
    if (setBtn) { openSettingsSheet(setBtn.dataset.openSettings); return; }

    // 可见性角标优先于卡片点击
    const nv = t.closest('[data-note-vis]');
    if (nv) {
      e.stopPropagation();
      const id = nv.dataset.noteVis;
      const item = postsCache.items.find((x) => x.id === id);
      if (!item) return;
      const next = nextVis(item.visibility);
      const prev = item.visibility;
      item.visibility = next; // 乐观更新
      renderWorks();
      try {
        await createPostsApi().updatePost(id, { visibility: next });
        toast(`笔记已设为「${visLabel(next)}」`);
      } catch (err) {
        item.visibility = prev;
        renderWorks();
        toast('可见性修改失败：' + err.message);
      }
      return;
    }
    const av = t.closest('[data-album-vis]');
    if (av) {
      e.stopPropagation();
      const id = av.dataset.albumVis;
      const item = albumsCache.items.find((x) => x.id === id);
      if (!item) return;
      const next = nextVis(item.visibility || 'private');
      if (next === 'public' && !confirm('公开后任何人无需登录即可查看该相册内公开照片（精确 GPS 默认仍隐藏），确认设为公开？')) return;
      const prev = item.visibility;
      item.visibility = next;
      renderWorks();
      try {
        await createAlbumsApi().updateAlbum(id, { visibility: next });
        toast(`相册已设为「${visLabel(next)}」`);
      } catch (err) {
        item.visibility = prev;
        renderWorks();
        toast('相册可见性修改失败：' + err.message);
      }
      return;
    }

    const tabBtn = t.closest('[data-work-tab]');
    if (tabBtn) {
      works.tab = tabBtn.dataset.workTab;
      works.visFilter = 'all';
      renderShell();
      if (me && works.tab === 'note') void ensurePostsLoaded();
      if (me && works.tab === 'album') void ensureAlbumsLoaded();
      return;
    }
    if (t.closest('[data-retry-posts]')) { void ensurePostsLoaded(true); return; }
    if (t.closest('[data-retry-albums]')) { void ensureAlbumsLoaded(true); return; }

    const noteCard = t.closest('[data-note-open]');
    if (noteCard) {
      const pid = noteCard.dataset.pointId;
      if (pid && detailOpener) { void detailOpener.openById(pid); return; }
      const n = postsCache.items.find((x) => x.id === noteCard.dataset.noteOpen);
      if (n) openTextSheet(n);
      return;
    }
    const albCard = t.closest('[data-album-open]');
    if (albCard) { window.location.href = './album.html?open=' + encodeURIComponent(albCard.dataset.albumOpen); return; }
    const trkCard = t.closest('[data-track-open]');
    if (trkCard) { openTrackSheet(trkCard.dataset.trackOpen); return; }

    const ptCard = t.closest('#ac-works .place-tile');
    if (ptCard && detailOpener && works.tab === 'visit') {
      const pid = ptCard.getAttribute('data-card-pid');
      if (pid) void detailOpener.openById(pid);
    }
  });

  _listen($app, 'change', (e) => {
    if (e.target && e.target.id === 'ac-vis-filter') { works.visFilter = e.target.value; renderWorks(); }
  });

  function openTextSheet(n) {
    const box = document.createElement('div');
    box.className = 'mc-sheet-box';
    box.innerHTML = `<div class="mc-sheet-band"><span>笔记全文 · ${visLabel(n.visibility)}</span><button type="button" data-nt-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body"><div style="font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word"></div><div style="font-size:12px;color:var(--ef-mut);margin-top:var(--sp-2)">发布于 ${esc(fmtDay(n.createdAt || n.updatedAt))}</div></div>`;
    box.querySelector('.mc-sheet-body div').textContent = (n.title ? n.title + '\n\n' : '') + (n.body || '');
    box.querySelector('[data-nt-close]').onclick = () => stack.close('account-text-sheet', 'x');
    stack.open({ id: 'account-text-sheet', modal: true, el: box });
  }

  function openTrackSheet(id) {
    const s = tracksCache.find((x) => x.id === id);
    if (!s) return;
    const km = s.summary && Number.isFinite(s.summary.distanceM) ? (s.summary.distanceM / 1000).toFixed(2) + ' km' : '—';
    const box = document.createElement('div');
    box.className = 'mc-sheet-box';
    box.innerHTML = `<div class="mc-sheet-band"><span>轨迹详情</span><button type="button" data-tr-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body">
        <div style="font-size:16px;font-weight:800">${esc(s.title || '未命名轨迹')}</div>
        <div class="fr-note">里程 ${km} · 日期 ${esc(fmtDay(s.startMs || s.createdAtMs))} · 来源 ${esc(s.source || 'gpx')}</div>
        <a class="pl-btn primary" href="./map.html?tool=gpx" style="text-decoration:none;display:inline-flex;align-items:center">去地图 GPX 工具箱回放/管理</a>
      </div>`;
    box.querySelector('[data-tr-close]').onclick = () => stack.close('account-track-sheet', 'x');
    stack.open({ id: 'account-track-sheet', modal: true, el: box });
  }

  const ready = (async () => {
    if (token) {
      try {
        const j = await apiFetch('/api/v1/auth/me');
        me = j.user;
        saveSession(token, me);
      } catch {
        clearSession();
        token = '';
        me = null;
      }
    }
    // 预载点位名映射与本人本地库（游客也加载本机数据，作品流无需登录墙）
    getPlaceDirectory().getAll().then((pts) => {
      pointsById = new Map((pts || []).map((p) => [p.id, p]));
      if (!disposed) renderWorks();
    }).catch(() => {});
    await loadLocalData();
    detailOpener = createSharedPlaceDetailOpener({
      visitRepo,
      isVisited: (p) => !!(checkedMap && checkedMap[p.id]),
      onToggleVisit: async (id) => {
        if (!visitRepo) visitRepo = await openVisitRepository();
        await visitRepo.toggle(id);
        checkedMap = visitRepo.getCheckins() || {};
        renderWorks();
      },
      onAfterSave: async () => { await loadLocalData(); },
    });
    renderShell();
    if (me) { void ensurePostsLoaded(); void ensureAlbumsLoaded(); }

    if (initialParams.get('view') === 'settings' || initialParams.get('tab') === 'appearance') {
      try {
        const u = new URL(window.location.href);
        u.searchParams.delete('view');
        u.searchParams.delete('tab');
        window.history.replaceState(null, '', u.pathname + u.search);
      } catch { /* ignore */ }
      openSettingsSheet(initialParams.get('tab') === 'appearance' ? 'appearance' : null);
    }
  })();

  return {
    ready: Promise.resolve(ready),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const id of _timers) { try { clearInterval(id); } catch { /* ignore */ } }
      _timers.clear();
      if (stack.isOpen(SETTINGS_SHEET_ID)) stack.close(SETTINGS_SHEET_ID, 'dispose');
      if (stack.isOpen(LOGIN_SHEET_ID)) stack.close(LOGIN_SHEET_ID, 'dispose');
      if (stack.isOpen('account-text-sheet')) stack.close('account-text-sheet', 'dispose');
      if (stack.isOpen('account-track-sheet')) stack.close('account-track-sheet', 'dispose');
      if (detailOpener) { try { detailOpener.destroy(); } catch { /* ignore */ } detailOpener = null; }
      for (const fn of _cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    },
  };
}
