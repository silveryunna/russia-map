// 「我的」作品流子模块（封面骨架 + 4 统计 + 4 文字 Tab + 双列作品卡 + 三态角标切换）
// 从 account.js 拆出；笔记/轨迹辅助弹层走注入的共享 OverlayStack。
import { createPostsApi } from '../../client/api/modules/posts.js';
import { createPhotosApi } from '../../client/api/modules/photos.js';
import { iconSvg } from '../../shared/ui/ui-icons.js';
import { placeTileHtml, bindPlaceTileCoverLoader, trackCoverHtml } from '../../shared/ui/place-tile.js';
import { openLocalTrackStore } from '../../client/storage/track-store.js';
import { openNoteReader } from '../../client/ui/note-reader.js';
import { noteCardHtml } from '../../client/ui/note-card.js';
import { subscribeNoteFav } from '../../client/storage/note-fav-store.js';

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

export function createAccountWorksFeed({
  doc, appEl, stack, getMe, ensureVisitRepo, getVisitRepo, openDetailById, onToast,
}) {
  let destroyed = false;
  const unsubFavFeed = subscribeNoteFav(() => { if (!destroyed && works.tab === 'note') renderWorks(); });
  const works = { tab: 'note', visFilter: 'all' };
  const stats = { note: '—', album: '—', track: 0, visit: 0 };
  const postsCache = { status: 'idle', items: [], total: 0, err: '' };
  const albumsCache = { status: 'idle', items: [], err: '' };
  let checkedMap = {};
  let ratingsByPlace = new Map();
  let tracksCache = [];
  let pointsById = new Map();

  async function loadLocalData() {
    const repo = getVisitRepo();
    try {
      const r = repo || (await ensureVisitRepo());
      checkedMap = r.getCheckins() || {};
    } catch { checkedMap = {}; }
    stats.visit = Object.keys(checkedMap).length;
    try {
      const me = getMe();
      const st = await openLocalTrackStore({ userId: me && me.id ? me.id : null });
      tracksCache = (await st.listSessions()).slice().reverse();
    } catch { tracksCache = []; }
    stats.track = tracksCache.length;
    try {
      const r = getVisitRepo();
      if (r && r.store && typeof r.store.listPlaceRatings === 'function') {
        const rows = await r.store.listPlaceRatings();
        ratingsByPlace = new Map((rows || []).map((x) => [x.placeId, x]));
      }
    } catch { ratingsByPlace = new Map(); }
    if (!destroyed) { updateStatsDom(); renderWorks(); }
  }

  async function ensurePostsLoaded(force = false) {
    if (!getMe()) return;
    if (postsCache.status === 'loading') return;
    if (!force && postsCache.status === 'ready') return;
    postsCache.status = 'loading';
    if (works.tab === 'note') renderWorks();
    try {
      const j = await createPostsApi().listPosts({ mine: 1, limit: 100 });
      if (destroyed) return;
      postsCache.items = Array.isArray(j.posts) ? j.posts : [];
      postsCache.total = Number(j.total != null ? j.total : postsCache.items.length);
      postsCache.status = 'ready';
      postsCache.err = '';
      stats.note = postsCache.total;
      updateStatsDom();
      if (works.tab === 'note') renderWorks();
    } catch (e) {
      if (destroyed) return;
      postsCache.status = postsCache.items.length ? 'ready' : 'error';
      postsCache.err = (e && e.message) || '网络不可用';
      updateStatsDom();
      if (works.tab === 'note') renderWorks();
    }
  }

  const visitCovers = new Map();
  const visitCoverQueried = new Set();

  function applyVisitCover(pid) {
    const info = visitCovers.get(pid);
    if (!info || !info.thumbUrl || !appEl) return;
    appEl.querySelectorAll(`[data-testid="works-visit"] [data-card-pid="${CSS.escape(pid)}"] .pt-cover`).forEach((coverEl) => {
      if (coverEl.querySelector('.pt-photo')) return;
      const img = doc.createElement('img');
      img.className = 'pt-photo is-ready';
      img.src = info.thumbUrl;
      img.alt = '';
      img.loading = 'lazy';
      coverEl.insertBefore(img, coverEl.querySelector('.pt-cat-chip'));
    });
  }

  function fetchVisitCovers(ids) {
    for (const id of ids) {
      if (visitCovers.has(id)) applyVisitCover(id);
    }
    const fresh = ids.filter((id) => !visitCoverQueried.has(id)).slice(0, 200);
    if (!fresh.length) return;
    fresh.forEach((id) => visitCoverQueried.add(id));
    createPhotosApi().placeSummaries(fresh).then((res) => {
      if (destroyed || !res || !res.covers) return;
      for (const [pid, info] of Object.entries(res.covers)) {
        if (info && info.thumbUrl) { visitCovers.set(pid, info); applyVisitCover(pid); }
      }
    }).catch(() => {});
  }

  async function ensureAlbumsLoaded(force = false) {
    if (!getMe()) return;
    if (albumsCache.status === 'loading') return;
    if (!force && albumsCache.status === 'ready') return;
    albumsCache.status = 'loading';
    if (works.tab === 'album') renderWorks();
    try {
      const api = createPhotosApi();
      let list = [];
      try {
        const j = await api.listAlbums('mine');
        list = j.albums || [];
      } catch {
        const j = await api.listAlbums();
        list = (j.albums || []).filter((a) => a.mine !== false);
      }
      if (destroyed) return;
      albumsCache.items = list.filter((a) => a.mine !== false);
      albumsCache.status = 'ready';
      albumsCache.err = '';
      stats.album = albumsCache.items.length;
      updateStatsDom();
      if (works.tab === 'album') renderWorks();
    } catch (e) {
      if (destroyed) return;
      albumsCache.status = albumsCache.items.length ? 'ready' : 'error';
      albumsCache.err = (e && e.message) || '网络不可用';
      updateStatsDom();
      if (works.tab === 'album') renderWorks();
    }
  }

  function renderShell() {
    if (destroyed || !appEl) return;
    const me = getMe();
    const name = me ? (me.display || me.username || '测绘员') : '本地测绘员';
    const initial = (Array.from(String(name))[0] || 'N').toUpperCase();
    stats.checkins = Object.keys(checkedMap || {}).length;
    stats.track = tracksCache.length;
    if (!me) { stats.note = '—'; stats.album = '—'; }

    const statItem = (k, label) => `<button type="button" class="ef-ds-stat${works.tab === k ? ' is-on' : ''}" data-work-tab="${k}"><b data-stat="${k}">${stats[k]}</b><span>${label}</span></button>`;
    const tabs = [['note', '笔记'], ['album', '相册'], ['track', '轨迹'], ['visit', '打卡']];

    appEl.innerHTML = `<div class="ac-page">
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
    bindPlaceTileCoverLoader(appEl);
    renderWorks();
  }

  function updateStatsDom() {
    if (!appEl) return;
    for (const k of ['note', 'visit', 'track', 'album']) {
      const el = appEl.querySelector(`[data-stat="${k}"]`);
      if (el) el.textContent = String(stats[k]);
    }
    appEl.querySelectorAll('.ef-ds-stat').forEach((b) => b.classList.toggle('is-on', b.dataset.workTab === works.tab));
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
    const box = appEl && appEl.querySelector('#ac-works');
    if (!box) return;
    updateStatsDom();
    const me = getMe();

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
      bindPlaceTileCoverLoader(appEl);
      fetchVisitCovers(rows.map((r) => r.id));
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
      const cols = [[], []];
      items.forEach((n, i) => cols[i % 2].push(n));
      const renderWCard = (n) => {
        const p = n.pointId ? pointsById.get(n.pointId) : null;
        return noteCardHtml(n, {
          extraClass: 'ac-memo-card',
          rootAttrs: `data-note-open="${esc(n.id)}" data-note-card="${esc(n.id)}" data-point-id="${esc(n.pointId || '')}"`,
          badgeHtml: visBtnHtml(n.visibility, 'data-note-vis', n.id),
          pointName: p ? p.name : '',
          pointLink: false,
          showFav: true,
          authorName: n.author || (getMe() && (getMe().display || getMe().username)) || '我',
        });
      };
      box.innerHTML = offlineBanner + `<div class="xhs-waterfall" data-testid="works-note"><div class="xhs-col">${cols[0].map(renderWCard).join('')}</div><div class="xhs-col">${cols[1].map(renderWCard).join('')}</div></div><div class="ac-work-tip">右上角角标可直接切换 私有 → 团队 → 公开；点卡片全屏阅读与编辑笔记全文。</div>`;
      return;
    }

    // album Tab
    if (albumsCache.status === 'idle') void ensureAlbumsLoaded();
    const items = albumsCache.items.filter((a) => works.visFilter === 'all' || (a.visibility || 'private') === works.visFilter);
    const errBar = albumsCache.err ? `<div class="ac-banner">相册列表暂未刷新（${esc(albumsCache.err)}）。联网后可点重试。</div>` : '';
    if (!items.length) {
      box.innerHTML = errBar + `<div class="ac-empty"><div class="ac-empty-title">${albumsCache.status === 'loading' ? '正在加载你的相册…' : '还没有你的相册'}</div><p>去相册页上传旅行照片或创建相册，回来这里就是你的作品墙。</p><div class="ac-btn-row"><button type="button" class="pl-btn" data-retry-albums>重新加载</button><a class="pl-btn primary" href="./album.html" style="text-decoration:none;display:inline-flex;align-items:center">去相册页</a></div></div>`;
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

  function openNoteSheet(n) {
    openNoteReader({
      post: n,
      me: getMe(),
      points: [...pointsById.values()],
      onToast,
      onChanged: (ev) => {
        if (!ev) return;
        if (ev.type === 'delete') {
          postsCache.items = postsCache.items.filter((x) => x.id !== ev.id);
          postsCache.total = Math.max(0, (postsCache.total || postsCache.items.length) - 1);
          stats.note = postsCache.items.length;
          updateStatsDom();
          renderWorks();
        } else if (ev.type === 'vis' || ev.type === 'update') {
          const idx = postsCache.items.findIndex((x) => x.id === ev.post.id);
          if (idx >= 0) postsCache.items[idx] = { ...postsCache.items[idx], ...ev.post };
          renderWorks();
        }
      },
    });
  }

  function openTrackSheet(id) {
    const s = tracksCache.find((x) => x.id === id);
    if (!s) return;
    const km = s.summary && Number.isFinite(s.summary.distanceM) ? (s.summary.distanceM / 1000).toFixed(2) + ' km' : '—';
    const box = doc.createElement('div');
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

  // 返回 true 表示已消费本次点击（登录/退出/设置由组装根先处理）
  async function handleClick(e) {
    const t = e.target;
    const favBtn = t && t.closest ? t.closest('[data-fav-note]') : null;
    if (favBtn) {
      if (e && e.stopPropagation) e.stopPropagation();
      import('../../client/storage/note-fav-store.js').then((m) => m.toggleFavoriteNote(favBtn.getAttribute('data-fav-note'))).catch(() => {});
      return true;
    }
    const nv = t.closest('[data-note-vis]');
    if (nv) {
      e.stopPropagation();
      const id = nv.dataset.noteVis;
      const item = postsCache.items.find((x) => x.id === id);
      if (!item) return true;
      const next = nextVis(item.visibility);
      const prev = item.visibility;
      item.visibility = next;
      renderWorks();
      try {
        await createPostsApi().updatePost(id, { visibility: next });
        onToast(`笔记已设为「${visLabel(next)}」`);
      } catch (err) {
        item.visibility = prev;
        renderWorks();
        onToast('可见性修改失败：' + err.message);
      }
      return true;
    }
    const av = t.closest('[data-album-vis]');
    if (av) {
      e.stopPropagation();
      const id = av.dataset.albumVis;
      const item = albumsCache.items.find((x) => x.id === id);
      if (!item) return true;
      const next = nextVis(item.visibility || 'private');
      if (next === 'public' && !confirm('公开后任何人无需登录即可查看该相册内公开照片（精确 GPS 默认仍隐藏），确认设为公开？')) return true;
      const prev = item.visibility;
      item.visibility = next;
      renderWorks();
      try {
        await createPhotosApi().updateAlbum(id, { visibility: next });
        onToast(`相册已设为「${visLabel(next)}」`);
      } catch (err) {
        item.visibility = prev;
        renderWorks();
        onToast('相册可见性修改失败：' + err.message);
      }
      return true;
    }

    const tabBtn = t.closest('[data-work-tab]');
    if (tabBtn) {
      works.tab = tabBtn.dataset.workTab;
      works.visFilter = 'all';
      renderShell();
      if (getMe() && works.tab === 'note') void ensurePostsLoaded();
      if (getMe() && works.tab === 'album') void ensureAlbumsLoaded();
      return true;
    }
    if (t.closest('[data-retry-posts]')) { void ensurePostsLoaded(true); return true; }
    if (t.closest('[data-retry-albums]')) { void ensureAlbumsLoaded(true); return true; }

    const noteCard = t.closest('[data-note-open]');
    if (noteCard) {
      const n = postsCache.items.find((x) => x.id === noteCard.dataset.noteOpen);
      if (n) openNoteSheet(n);
      return true;
    }
    const albCard = t.closest('[data-album-open]');
    if (albCard) { window.location.href = './album.html?open=' + encodeURIComponent(albCard.dataset.albumOpen); return true; }
    const trkCard = t.closest('[data-track-open]');
    if (trkCard) { openTrackSheet(trkCard.dataset.trackOpen); return true; }

    const ptCard = t.closest('#ac-works .place-tile');
    if (ptCard && openDetailById && works.tab === 'visit') {
      const pid = ptCard.getAttribute('data-card-pid');
      if (pid) void openDetailById(pid);
      return true;
    }
    return false;
  }

  function handleChange(e) {
    if (e.target && e.target.id === 'ac-vis-filter') { works.visFilter = e.target.value; renderWorks(); return true; }
    return false;
  }

  return {
    loadLocalData, ensurePostsLoaded, ensureAlbumsLoaded, renderShell, renderWorks, handleClick, handleChange,
    setPoints(pts) { pointsById = new Map((pts || []).map((p) => [p.id, p])); if (!destroyed) renderWorks(); },
    resetRemoteCaches() {
      postsCache.items = []; postsCache.total = 0; postsCache.status = 'idle'; postsCache.err = '';
      albumsCache.items = []; albumsCache.status = 'idle'; albumsCache.err = '';
    },
    closeSheets() {
      if (stack.isOpen('account-text-sheet')) stack.close('account-text-sheet', 'dispose');
      if (stack.isOpen('account-track-sheet')) stack.close('account-track-sheet', 'dispose');
    },
    destroy() { destroyed = true; try { unsubFavFeed(); } catch { /* ignore */ } },
  };
}
