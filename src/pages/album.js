import '../shared/base.css';
import './album.css';
import './plan.css';
import { apiFetch } from '../shared/http.js';
import { readToken } from '../shared/auth-session.js';
import { createAlbumsApi } from '../client/api/modules/albums.js';
import { prepareImageForUpload } from '../client/media/image-prepare.js';
import { getPlaceDirectory } from '../shared/place-directory.js';
import { getAppOverlayStack, installAppBackHandlers } from '../shared/ui/back-manager.js';

export function mountAlbumPage(el = null, ctx = {}) {
  let disposed = false;
  const _cleanups = [];
  const _timers = new Set();
  const _listen = (t, type, fn, opts) => {
    if (t && typeof t.addEventListener === 'function') {
      t.addEventListener(type, fn, opts);
      _cleanups.push(() => { try { t.removeEventListener(type, fn, opts); } catch { /* ignore */ } });
    }
  };
  const _setInterval = (fn, ms) => { const id = setInterval(fn, ms); _timers.add(id); return id; };
  const _trackSub = (obj, method, ...args) => {
    if (!obj || typeof obj[method] !== 'function') return null;
    const u = obj[method](...args);
    if (typeof u === 'function') _cleanups.push(u);
    return u;
  };
  const _trackedShortcuts = (actions) => { const stop = installShortcuts(actions); if (typeof stop === 'function') _cleanups.push(stop); return stop; };
  const _trackedShareBtn = (opts) => { const b = mountShareButton(opts); if (b) _cleanups.push(() => { if (b.parentNode) b.parentNode.removeChild(b); }); return b; };

  // 在线相册页（Phase 2 P2-C/P2-D）：
  // - 网页选择多图 → 客户端先读原图 EXIF GPS/拍摄时间 → Canvas 压缩 2048px 大图 + 480px 缩略图 → multipart 上传；
  // - 服务端 sha256 去重 + HMAC 30 分钟签名 URL 读取；签名快过期打开大图时自动续签；
  // - 公开默认剥离精确 GPS（showGpsPublic 显式开关）+ 手选钉点（点位库填入 / 经纬度输入 / 当前定位）解决安卓无 EXIF GPS；
  // - Immich 导入：按行程日期（自动预填起止日期）或 NAS 相册挑选 → 缓存到 VPS 本地磁盘，NAS 关机也能看。


  const $app = el || document.getElementById('album-app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const api = createAlbumsApi();

  let me = null;
  let points = [];
  let uploadVis = 'private'; // 上传照片默认私有（拍板：默认私有，不依赖相册兜底）
  let placeEditorOpen = false;
  let placeQ = '';
  let selectMode = false;
  let selectedMediaIds = new Set();
  const appOverlay = getAppOverlayStack(document);
  const visText = (v) => (v === 'public' ? '公开' : (v === 'team' ? '团队可见' : '私人'));
  const visTip = (v) => (v === 'public' ? '公开相册内公开照片对任何人可见（精确 GPS 默认不公开）' : (v === 'team' ? '团队相册内照片对登录团员可见，游客不可见' : '私人相册只有你自己能看'));
  let albums = [];
  let currentAlbumId = '';
  let detail = null; // { album, photos }
  let viewerIdx = -1;
  let uploading = false;
  let uploadProgress = { done: 0, total: 0, current: '' };
  let lastUploadErrors = [];

  let showImmichPanel = false;
  let immichAlbums = [];
  let imState = { items: [], selected: new Set(), loading: false, importing: false, msg: '', done: 0, total: 0, targetId: '', newTitle: '' };

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'plan-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('show'), 20);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 3600);
  }

  const fmtDate = (ms) => {
    if (!ms) return '';
    const d = new Date(ms);
    if (Number.isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  const expSoon = (url) => {
    try {
      const exp = Number(new URL(url, location.origin).searchParams.get('exp'));
      return exp && exp - Math.floor(Date.now() / 1000) < 90;
    } catch { return false; }
  };

  async function loadMe() {
    if (!readToken()) { me = null; return; }
    try {
      const j = await apiFetch('/api/v1/auth/me');
      me = j.user;
    } catch { me = null; }
  }

  async function loadAlbums() {
    albums = (await api.listAlbums()).albums || [];
  }

  async function openAlbum(id, { keepViewer = false } = {}) {
    placeEditorOpen = false; placeQ = ''; selectMode = false; selectedMediaIds = new Set();
    currentAlbumId = id;
    const prevIdx = viewerIdx;
    if (!keepViewer) viewerIdx = -1;
    detail = await api.getAlbum(id);
    if (keepViewer) viewerIdx = Math.min(prevIdx, Math.max(0, detail.photos.length - 1));
    render();
  }

  /* ---------- 相册列表渲染 ---------- */
  function albumCardHtml(a) {
    const img = a.coverThumbUrl
      ? `<img class="alb-cover" src="${esc(a.coverThumbUrl)}" loading="lazy" alt="${esc(a.title)}">`
      : '<div class="alb-cover-empty">暂无照片</div>';
    return `<button type="button" class="alb-card" data-open-alb="${esc(a.id)}">
      ${img}
      <div class="alb-card-body">
        <div class="alb-card-title">${esc(a.title)}</div>
        <div class="alb-meta">${visText(a.visibility)} · ${a.count} 张${a.author ? ' · ' + esc(a.author) : ''}</div>
      </div>
    </button>`;
  }

  function renderListView() {
    const mine = albums.filter((a) => a.mine);
    const others = albums.filter((a) => !a.mine);
    return `
      <div class="alb-bar">
        <div><h2 style="margin:0">相册</h2><div class="alb-tip">${me ? `当前账号：${esc(me.display || me.username)}` : '游客正在浏览公开相册（登录后可上传照片）'}</div></div>
        <div class="alb-actions">
          <button type="button" class="pl-btn small" id="alb-reload">刷新</button>
          ${me ? '<button type="button" class="pl-btn primary small" id="alb-open-im">从 NAS / Immich 导入</button>' : '<a class="pl-btn small" href="./account.html" style="text-decoration:none">登录后上传</a>'}
        </div>
      </div>

      ${me ? `
      <div class="alb-form">
        <div class="alb-actions" style="align-items:flex-end">
          <label style="flex:2;min-width:160px;margin:0">新建相册标题<input id="new-alb-title" maxlength="80" placeholder="如：2027 五一莫斯科"></label>
          <label style="flex:1;min-width:120px;margin:0">可见性
            <select id="new-alb-vis"><option value="private">私有（仅自己，默认）</option><option value="team">团队可见（仅登录团员）</option><option value="public">公开（任何人可看）</option></select>
          </label>
          <button type="button" class="pl-btn primary" id="new-alb-btn">创建相册</button>
        </div>
      </div>` : ''}

      ${showImmichPanel && me ? renderImmichPanel() : ''}

      ${me
        ? `${mine.length ? `<h3 class="alb-sec-title">我的相册（${mine.length}）</h3><div class="alb-cards">${mine.map(albumCardHtml).join('')}</div>` : ''}${others.length ? `<h3 class="alb-sec-title">公开相册（伙伴分享，共 ${others.length} 个）</h3><div class="alb-cards">${others.map(albumCardHtml).join('')}</div>` : ''}`
        : `<h3 class="alb-sec-title">公开相册</h3>${others.length ? `<div class="alb-cards">${others.map(albumCardHtml).join('')}</div>` : ''}`}
      ${!albums.length ? '<div class="card" style="padding:var(--sp-5);text-align:center;color:var(--muted)">还没有相册。登录后创建相册并上传旅行照片，或从 NAS Immich 导入。</div>' : ''}
    `;
  }

  /* ---------- Immich 导入面板 ---------- */
  function renderImmichPanel() {
    const ownAlbums = albums.filter((a) => a.mine);
    const opts = [
      ...ownAlbums.map((a) => `<option value="${esc(a.id)}" ${imState.targetId === a.id ? 'selected' : ''}>导入到已有相册：${esc(a.title)}（${a.count}）</option>`),
      `<option value="__new" ${imState.targetId === '__new' || (!ownAlbums.length && !imState.targetId) ? 'selected' : ''}>+ 新建相册导入</option>`,
    ].join('');
    const pct = imState.total > 0 ? Math.round(imState.done / imState.total * 100) : 0;
    return `
      <div class="alb-form" id="im-panel">
        <div class="alb-bar">
          <b>从 NAS / Immich 导入照片</b>
          <button type="button" class="pl-btn small" id="im-close">收起</button>
        </div>
        <div class="alb-tip">导入时会把缩略图与大图缓存到服务器本地，<b>以后浏览相册不再依赖 NAS 是否在线</b>。图片保留 EXIF 拍摄时间与 GPS（公开相册默认不公开精确坐标）。</div>
        <div class="alb-row" style="margin-top:var(--sp-2)">
          <label style="flex:2;min-width:200px">目标本地相册
            <select id="im-target">${opts}</select>
          </label>
          <label style="flex:1;min-width:160px">新相册名称
            <input id="im-new-title" placeholder="如：北海道 NAS 精选" value="${esc(imState.newTitle || '')}">
          </label>
        </div>
        <div class="alb-row" style="margin-top:var(--sp-2)">
          <label style="flex:1;min-width:130px">开始日期<input type="date" id="im-from"></label>
          <label style="flex:1;min-width:130px">结束日期<input type="date" id="im-to"></label>
          <button type="button" class="pl-btn primary" id="im-search" ${imState.loading || imState.importing ? 'disabled' : ''}>${imState.loading ? '检索中…' : '检索照片'}</button>
          <button type="button" class="pl-btn small" id="im-load-albs">载入 NAS 相册列表</button>
        </div>
        <label class="alb-tip" style="margin-top:var(--sp-2)">或指定 Immich 相册（选了相册则按相册检索，忽略上方日期）：</label>
        <select id="im-src-alb"><option value="">（不按相册筛选，用日期范围）</option>${immichAlbums.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}（${a.assetCount} 张）</option>`).join('')}</select>
        <div class="alb-tip" id="im-msg" style="margin-top:var(--sp-2)">${esc(imState.msg || '提示：选择日期范围后点「检索照片」，已自动为日期边界放宽余量防时区漏片。')}</div>
        ${imState.items.length ? `
          <div class="alb-row" style="margin-top:var(--sp-2)">
            <button type="button" class="pl-btn small" id="im-sel-all">全选</button>
            <button type="button" class="pl-btn small" id="im-sel-none">清空</button>
            <span class="alb-tip">已选 ${imState.selected.size} / ${imState.items.length} 张</span>
            <button type="button" class="pl-btn primary" id="im-import" ${imState.importing ? 'disabled' : ''}>${imState.importing ? `正在导入 ${imState.done}/${imState.total}…` : `导入选中（${imState.selected.size} 张）`}</button>
          </div>
          ${imState.importing ? `<div class="alb-progress"><i style="width:${pct}%"></i></div>` : ''}
          <div class="alb-pick-grid">
            ${imState.items.map((it) => `
              <button type="button" class="alb-pick-item ${imState.selected.has(it.id) ? 'sel' : ''}" data-im-pick="${esc(it.id)}">
                <img src="/api/v1/immich/asset-thumb/${encodeURIComponent(it.id)}" loading="lazy" alt="${esc(it.originalFileName)}">
                <div class="alb-pick-cap">${imState.selected.has(it.id) ? '已选' : '点击选'} · ${esc(fmtDate(it.takenAtMs).slice(0, 10))}</div>
              </button>`).join('')}
          </div>` : ''}
      </div>`;
  }

  async function prefillImmichDates() {
    try {
      // 延迟到打开 Immich 导入面板时才加载本地行程库，避免相册首屏静态拖入整套 trip-store 引擎
      const { openLocalDatabase } = await import('../client/storage/local-db.js');
      const store = await openLocalDatabase();
      const trips = await store.listTrips();
      const t = trips.find((x) => x.dateMode === 'fixed' && x.startDate && x.endDate && (x.status === 'active' || x.status === 'planned'))
        || trips.find((x) => x.dateMode === 'fixed' && x.startDate && x.endDate);
      if (t) {
        setTimeout(() => {
          const f = document.getElementById('im-from');
          const to = document.getElementById('im-to');
          if (f && !f.value) f.value = t.startDate;
          if (to && !to.value) to.value = t.endDate;
        }, 0);
      }
    } catch { /* 无本地行程则留空 */ }
  }

  async function openImmichPanel() {
    if (!me) { location.href = './account.html'; return; }
    showImmichPanel = true;
    imState.targetId = imState.targetId || albums.find((a) => a.mine)?.id || '__new';
    imState.newTitle = imState.newTitle || `NAS 导入 ${new Date().toISOString().slice(0, 10)}`;
    render();
    prefillImmichDates();
    // 尝试预载 NAS 相册列表；未配置 Immich 时提示友好说明
    try {
      const j = await apiFetch('/api/v1/immich/albums', { timeoutMs: 15000 });
      immichAlbums = j.albums || [];
      render();
    } catch (e) {
      imState.msg = e.message;
      render();
    }
  }

  async function runImmichSearch() {
    const from = document.getElementById('im-from')?.value || '';
    const to = document.getElementById('im-to')?.value || '';
    const albId = document.getElementById('im-src-alb')?.value || '';
    imState.targetId = document.getElementById('im-target')?.value || '__new';
    imState.newTitle = document.getElementById('im-new-title')?.value || imState.newTitle;
    imState.loading = true;
    imState.msg = '正在从 NAS Immich 检索…';
    render();
    try {
      const body = albId ? { albumId: albId } : { ...(from ? { takenAfter: from } : {}), ...(to ? { takenBefore: to } : {}) };
      const j = await apiFetch('/api/v1/immich/search', { method: 'POST', body, timeoutMs: 40000 });
      imState.items = j.items || [];
      imState.selected = new Set(imState.items.map((x) => x.id));
      imState.msg = imState.items.length
        ? `检索到 ${imState.items.length} 张照片，请勾选要导入的照片（默认全选，导入过程已缓存到服务器本地）。`
        : '该条件下没有检索到照片，可换日期范围或指定 NAS 相册再试。';
    } catch (e) {
      imState.items = [];
      imState.msg = '检索失败：' + e.message + (me.role === 'admin' ? '（可到「我的 → 系统与备份」检查照片库连接配置）' : '');
    } finally {
      imState.loading = false;
      render();
      if (imState.items.length) prefillImmichDates();
    }
  }

  async function runImmichImport() {
    const ids = [...imState.selected];
    if (!ids.length) return toast('请先勾选照片');
    imState.importing = true;
    imState.total = ids.length;
    imState.done = 0;
    imState.msg = '准备导入…';

    // 目标相册确定（必要时先建新相册）
    let targetAlbumId = imState.targetId || document.getElementById('im-target')?.value || '__new';
    imState.newTitle = document.getElementById('im-new-title')?.value || imState.newTitle;
    try {
      if (targetAlbumId === '__new' || !targetAlbumId) {
        const created = await api.createAlbum({ title: imState.newTitle || 'NAS 导入相册', visibility: 'private' });
        targetAlbumId = created.album.id;
        imState.targetId = targetAlbumId;
      }
    } catch (e) {
      imState.importing = false;
      imState.msg = '创建目标相册失败：' + e.message;
      render();
      return;
    }
    render();

    let imported = 0, skipped = 0, failed = 0;
    for (let i = 0; i < ids.length; i += 20) {
      const batch = ids.slice(i, i + 20);
      try {
        const r = await apiFetch('/api/v1/immich/import', {
          method: 'POST', body: { localAlbumId: targetAlbumId, assetIds: batch }, timeoutMs: 120000,
        });
        imported += r.imported || 0;
        skipped += r.skipped || 0;
        failed += r.failed || 0;
      } catch (e) {
        failed += batch.length;
        imState.msg = '部分批次导入异常：' + e.message;
      }
      imState.done = Math.min(ids.length, i + batch.length);
      imState.msg = `正在导入：已完成 ${imState.done}/${ids.length}（成功 ${imported}，跳过重复 ${skipped}，失败 ${failed}）`;
      render();
    }
    imState.importing = false;
    imState.msg = `导入完成：新增 ${imported} 张，跳过重复 ${skipped} 张，失败 ${failed} 张。已缓存到服务器本地，现在就可以查看。`;
    showImmichPanel = false;
    await loadAlbums().catch(() => {});
    await openAlbum(targetAlbumId);
    toast(`Immich 导入完成：新增 ${imported} 张`);
  }

  /* ---------- 相册详情与照片浏览 ---------- */
  function renderDetailView() {
    const a = detail.album;
    const photos = detail.photos || [];
    return `
      <div class="alb-bar">
        <div class="alb-actions">
          <button type="button" class="pl-btn small" id="alb-back">← 返回相册列表</button>
          <h2 style="margin:0;font-size:18px">${esc(a.title)}</h2>
          <span class="alb-meta">${visText(a.visibility)}相册 · ${photos.length} 张</span>
        </div>
        ${a.mine ? `
        <div class="alb-actions">
          <button type="button" class="pl-btn small" id="alb-ren">重命名</button>
          <label class="alb-meta" style="display:inline-flex;align-items:center;gap:var(--sp-1)">相册可见性 <select id="alb-vis-sel">
            <option value="private"${a.visibility === 'private' ? ' selected' : ''}>私有（仅自己）</option>
            <option value="team"${a.visibility === 'team' ? ' selected' : ''}>团队可见</option>
            <option value="public"${a.visibility === 'public' ? ' selected' : ''}>公开（任何人）</option>
          </select></label>
          <button type="button" class="pl-btn small" id="alb-sel-toggle">${selectMode ? '退出多选' : '多选挂点'}</button>
          <button type="button" class="pl-btn small danger" id="alb-del">删除相册</button>
        </div>` : ''}
      </div>

      ${a.mine ? `
      <div class="alb-form">
        <div class="alb-row" style="justify-content:space-between;flex-wrap:wrap">
          <b>上传照片到这个相册</b>
          <label class="alb-meta">默认权限 <select id="up-vis">
            <option value="private"${uploadVis === 'private' ? ' selected' : ''}>私有（默认）</option>
            <option value="team"${uploadVis === 'team' ? ' selected' : ''}>团队可见</option>
            <option value="public"${uploadVis === 'public' ? ' selected' : ''}>公开</option>
          </select></label>
          <label class="pl-btn primary" style="cursor:pointer;margin:0">
            ${uploading ? '上传中…' : '选择照片上传'}
            <input type="file" id="up-input" accept="image/jpeg,image/png,image/webp,image/*" multiple style="display:none" ${uploading ? 'disabled' : ''}>
          </label>
        </div>
        <div class="alb-tip" style="margin-top:var(--sp-2)">自动压缩为长边 2048px JPEG 并生成缩略图，上传前先从原图读取 EXIF 拍摄时间与定位。${
          /Android/i.test(navigator.userAgent) ? '安卓浏览器可能抹去照片定位信息，上传后可在照片详情手动钉点。' : ''
        } 当前相册为「${visText(a.visibility)}」：${visTip(a.visibility)}</div>
        ${uploading ? `<div class="alb-tip" style="margin-top:var(--sp-2)">正在处理：${uploadProgress.done}/${uploadProgress.total} ${esc(uploadProgress.current)}</div>
          <div class="alb-progress"><i style="width:${uploadProgress.total ? Math.round(uploadProgress.done / uploadProgress.total * 100) : 0}%"></i></div>` : ''}
        ${lastUploadErrors.length ? `<div class="alb-tip" style="margin-top:var(--sp-2)">有 ${lastUploadErrors.length} 张未上传成功：${lastUploadErrors.map((e) => `${esc(e.name)}（${esc(e.msg)}）`).join('；')}</div>` : ''}
      </div>` : ''}

      ${a.mine && selectMode ? `<div class="alb-batch-bar" data-testid="album-batch-bar">
        <span class="alb-batch-cnt">已选 <b>${selectedMediaIds.size}</b> / ${photos.length} 张</span>
        <button type="button" class="pl-btn small" id="alb-sel-all">全选</button>
        <button type="button" class="pl-btn small" id="alb-sel-none">清空</button>
        <button type="button" class="pl-btn small primary" id="alb-batch-link"${selectedMediaIds.size ? '' : ' disabled'}>挂到点位</button>
        <button type="button" class="pl-btn small" id="alb-batch-unlink"${selectedMediaIds.size ? '' : ' disabled'}>批量解挂</button>
      </div>` : ''}

      ${photos.length ? `<div class="alb-grid">${photos.map((p, i) => `
        <button type="button" class="alb-photo${selectMode && selectedMediaIds.has(p.id) ? ' is-sel' : ''}" data-photo-idx="${i}">
          ${selectMode ? `<span class="alb-sel-mark${selectedMediaIds.has(p.id) ? ' is-on' : ''}">${selectedMediaIds.has(p.id) ? '已选' : '选择'}</span>` : ''}
          <img src="${esc(p.thumbUrl)}" loading="lazy" alt="${esc(p.note || a.title)}">
          <div class="alb-photo-cap">${a.mine && p.visibility === 'private' ? '仅自己 · ' : (a.mine && p.visibility === 'team' ? '团队 · ' : '')}${esc(p.note || fmtDate(p.takenAtMs).slice(0, 10) || '照片')}</div>
        </button>`).join('')}</div>`
        : '<div class="card" style="padding:var(--sp-5);text-align:center;color:var(--muted)">这个相册还没有照片。</div>'}

      ${viewerIdx >= 0 && photos[viewerIdx] ? renderViewer(photos[viewerIdx], photos.length) : ''}
    `;
  }

  function placeCandidatesHtml(curPhoto) {
    const q = String(placeQ || '').trim().toLowerCase();
    const list = (points || []).filter((x) => !x.pending && (!q || (x.name + x.city + (x.highlight || '') + x.type).toLowerCase().includes(q))).slice(0, 8);
    return list.map((pt) => '<button type="button" class="pl-btn small" data-link-pid="' + esc(pt.id) + '" style="margin:0 var(--sp-1) var(--sp-1) 0">' + esc(pt.name) + '（' + esc(pt.city) + '）</button>').join('')
      + (curPhoto && curPhoto.placeId ? '<button type="button" class="pl-btn small danger" data-link-pid="">清除关联</button>' : '')
      + (!list.length ? '<span class="alb-meta">无匹配点位</span>' : '');
  }

  function renderViewer(p, totalCount) {
    const owner = detail.album.mine;
    return `
      <div class="alb-viewer" id="alb-viewer">
        <img class="alb-viewer-img" src="${esc(p.fullUrl)}" alt="${esc(p.note || '照片大图')}" id="alb-big-img">
        <div class="alb-viewer-panel">
          <div class="alb-bar" style="margin-bottom:var(--sp-2)">
            <div class="alb-actions">
              <button type="button" class="pl-btn small" id="v-prev" ${viewerIdx <= 0 ? 'disabled' : ''}>← 上一张</button>
              <span class="alb-meta">${viewerIdx + 1} / ${totalCount}</span>
              <button type="button" class="pl-btn small" id="v-next" ${viewerIdx >= totalCount - 1 ? 'disabled' : ''}>下一张 →</button>
            </div>
            <button type="button" class="pl-btn small" id="v-close">关闭</button>
          </div>
          <div class="alb-tip">${fmtDate(p.takenAtMs) ? '拍摄于 ' + fmtDate(p.takenAtMs) : ''}</div>

          ${owner ? `
          <label class="alb-tip" style="display:block;margin-top:var(--sp-2)">一句话说明<input id="m-note" value="${esc(p.note || '')}" maxlength="200" style="width:100%;margin-top:4px"></label>
          <div class="alb-row" style="margin-top:var(--sp-2)">
            <button type="button" class="pl-btn small" id="m-save-note">保存说明</button>
            <label class="alb-meta">照片 <select id="m-vis-sel">
              <option value="private"${p.visibility === 'private' ? ' selected' : ''}>仅自己</option>
              <option value="team"${p.visibility === 'team' ? ' selected' : ''}>团队可见</option>
              <option value="public"${p.visibility === 'public' ? ' selected' : ''}>公开</option>
            </select></label>
            <a class="pl-btn small" href="${esc(p.fullUrl)}" target="_blank" rel="noopener" style="text-decoration:none">打开原图页</a>
            <button type="button" class="pl-btn small danger" id="m-del">删除照片</button>
          </div>
          <div class="alb-row" style="margin-top:var(--sp-2);flex-wrap:wrap">
            <span class="alb-meta">关联点位：<b>${esc(p.placeId ? ((points.find((x) => x.id === p.placeId) || {}).name || p.placeId) : '未关联')}</b></span>
            <button type="button" class="pl-btn small" id="m-place-btn">${placeEditorOpen ? '收起挂点' : (p.placeId ? '更换点位' : '挂到点位')}</button>
            ${p.placeId ? `<a class="pl-btn small" href="./map.html?pid=${encodeURIComponent(p.placeId)}" style="text-decoration:none">去地图查看</a>` : ''}
          </div>
          ${placeEditorOpen ? `<div class="alb-tip" style="margin-top:var(--sp-2);border:1px solid var(--line);padding:var(--sp-2)">
            <input id="m-place-q" placeholder="搜索点位名称 / 城市 / 机位…" value="${esc(placeQ)}" style="width:100%;margin-bottom:var(--sp-2)" autocomplete="off" />
            <div id="m-place-cands">${placeCandidatesHtml(p)}</div>
          </div>` : ''}

          <div style="border-top:1px solid var(--line);margin-top:var(--sp-3);padding-top:var(--sp-2)">
            <b style="font-size:13px">位置与精确坐标公开开关</b>
            <div class="alb-tip" style="margin:var(--sp-1) 0">
              ${p.lat !== null && p.lon !== null ? `当前坐标：${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}` : '当前没有坐标（可在下方钉点）'} · 当前「公开显示坐标」开关：${p.showGpsPublic ? '开' : '关'}
            </div>
            <div class="alb-row">
              <label style="margin:0;flex:1;min-width:110px">纬度<input id="m-lat" type="number" step="any" value="${p.lat ?? ''}" placeholder="如 55.75359"></label>
              <label style="margin:0;flex:1;min-width:110px">经度<input id="m-lon" type="number" step="any" value="${p.lon ?? ''}" placeholder="如 37.62150"></label>
            </div>
            <div class="alb-row" style="margin-top:var(--sp-2)">
              <input id="m-pt-search" list="m-pt-dl" placeholder="输入点位名填入坐标（如 红场）" style="flex:2;min-width:150px;padding:var(--sp-2)">
              <datalist id="m-pt-dl">${points.filter((pt) => !pt.pending).map((pt) => `<option value="${esc(pt.name)}">${esc(pt.city)}</option>`).join('')}</datalist>
              <button type="button" class="pl-btn small" id="m-fill-pt">填入点位坐标</button>
              <button type="button" class="pl-btn small" id="m-geo">用我的当前位置</button>
            </div>
            <div class="alb-row" style="margin-top:var(--sp-2)">
              <label style="margin:0;display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" id="m-show-gps" ${p.showGpsPublic ? 'checked' : ''} style="width:auto"> 允许公开页面看到精确坐标（默认关）</label>
              <button type="button" class="pl-btn primary small" id="m-save-loc">保存位置与开关</button>
              <button type="button" class="pl-btn small" id="m-clear-loc">清除坐标</button>
            </div>
          </div>` : (p.note ? `<div style="margin-top:var(--sp-2)">${esc(p.note)}</div>` : '')}
        </div>
      </div>`;
  }

  let viewerHandle = null; // OverlayStack inPlace 句柄（render 重绘后用 untrack 无感更新跟踪节点）
  function syncViewerBackStack() {
    const stack = getAppOverlayStack();
    if (viewerHandle) { try { viewerHandle.untrack(); } catch { /* ignore */ } viewerHandle = null; }
    if (viewerIdx >= 0 && detail && detail.photos && detail.photos[viewerIdx]) {
      const vEl = document.getElementById('alb-viewer');
      if (!vEl) return;
      installAppBackHandlers();
      viewerHandle = stack.open({
        id: 'album-viewer', modal: false, inPlace: true, el: vEl,
        onClose: () => {
          viewerHandle = null;
          if (viewerIdx >= 0) { viewerIdx = -1; render(); }
        },
      });
    }
  }

  function render() {
    if (detail && currentAlbumId) $app.innerHTML = renderDetailView();
    else $app.innerHTML = renderListView();
    bindEvents();
    syncViewerBackStack();
  }

  function openBatchLinkSheet(unlinkMode = false) {
    const ids = [...selectedMediaIds];
    if (!ids.length) return toast('请先选择照片');
    const sheetId = 'album-batch-link-sheet';
    const box = document.createElement('div');
    box.className = 'mc-sheet-box';
    let bq = '';
    const candsHtml = () => {
      const q = bq.trim().toLowerCase();
      const list = unlinkMode ? [] : (points || []).filter((x) => !x.pending && (!q || (x.name + x.city + (x.highlight || '') + x.type).toLowerCase().includes(q))).slice(0, 10);
      if (unlinkMode) return '<p class="alb-meta">将把选中的 ' + ids.length + ' 张照片的点位关联全部清除。</p>';
      return list.map((pt) => '<button type="button" class="pl-btn small batch-cand-btn" data-batch-pid="' + esc(pt.id) + '">' + esc(pt.name) + '（' + esc(pt.city) + '）</button>').join('') || '<span class="alb-meta">无匹配点位</span>';
    };
    const renderCands = () => {
      const wrap = box.querySelector('#batch-cands');
      if (wrap) wrap.innerHTML = candsHtml();
      bindBtns();
    };
    const doSubmit = async (placeId) => {
      try {
        appOverlay.close(sheetId, 'submit');
        const r = await api.linkMediaPlace(ids, placeId);
        selectMode = false; selectedMediaIds = new Set();
        await openAlbum(currentAlbumId, { keepViewer: false });
        const pn = placeId ? (((points.find((x) => x.id === placeId) || {}).name) || placeId) : '';
        toast(placeId ? `已将 ${r.updated != null ? r.updated : ids.length} 张照片挂到点位「${pn}」（本人点位卡封面已同步）` : `已解挂 ${r.updated != null ? r.updated : ids.length} 张照片的点位关联`);
      } catch (e) { toast('批量挂点失败：' + e.message); }
    };
    const bindBtns = () => {
      box.querySelectorAll('[data-batch-pid]').forEach((b) => { b.onclick = () => void doSubmit(b.dataset.batchPid || ''); });
    };
    box.innerHTML = `<div class="mc-sheet-band"><span>${unlinkMode ? '批量解挂点位' : `批量挂到点位（已选 ${ids.length} 张）`}</span><button type="button" data-batch-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body">
        ${unlinkMode ? '' : `<input id="batch-pid-q" type="search" placeholder="搜索目标点位名称 / 城市 / 机位…" style="width:100%;margin-bottom:var(--sp-2)" autocomplete="off" />`}
        <div id="batch-cands" class="batch-cands-wrap"></div>
        <div class="alb-tip">只作用于你本人选中的照片；挂点后仅你本人可在点位卡看到这张私有实拍封面（公共封面须双重公开）。</div>
      </div>`;
    box.querySelector('[data-batch-close]').onclick = () => appOverlay.close(sheetId, 'x');
    appOverlay.open({ id: sheetId, modal: true, el: box });
    renderCands();
    const inp = box.querySelector('#batch-pid-q');
    if (inp) { inp.focus(); inp.oninput = () => { bq = inp.value; renderCands(); }; }
  }

  function bindEvents() {
    const q = (id) => $app.querySelector('#' + id);

    const reloadBtn = q('alb-reload');
    if (reloadBtn) reloadBtn.onclick = async () => { await loadAlbums().catch(() => {}); render(); };
    const openImBtn = q('alb-open-im');
    if (openImBtn) openImBtn.onclick = openImmichPanel;

    const newAlbBtn = q('new-alb-btn');
    if (newAlbBtn) newAlbBtn.onclick = async () => {
      const title = q('new-alb-title').value.trim();
      const visibility = q('new-alb-vis').value;
      if (!title) return toast('请填写相册标题');
      try {
        const r = await api.createAlbum({ title, visibility });
        await loadAlbums();
        await openAlbum(r.album.id);
        toast('相册已创建');
      } catch (e) { toast('创建失败：' + e.message); }
    };

    $app.querySelectorAll('[data-open-alb]').forEach((b) => {
      b.onclick = async () => {
        try { await openAlbum(b.dataset.openAlb); } catch (e) { toast('打开相册失败：' + e.message); }
      };
    });

    // Immich 面板事件
    if (q('im-close')) {
      q('im-close').onclick = () => { showImmichPanel = false; render(); };
      q('im-search').onclick = runImmichSearch;
      q('im-load-albs').onclick = async () => {
        try {
          const j = await apiFetch('/api/v1/immich/albums', { timeoutMs: 20000 });
          immichAlbums = j.albums || [];
          imState.msg = `已载入 ${immichAlbums.length} 个 NAS 相册。`;
        } catch (e) { imState.msg = '载入 NAS 相册失败：' + e.message; }
        render();
      };
      q('im-target').onchange = (e) => { imState.targetId = e.target.value; };
      q('im-sel-all').onclick = () => { imState.selected = new Set(imState.items.map((x) => x.id)); render(); };
      q('im-sel-none').onclick = () => { imState.selected = new Set(); render(); };
      q('im-import').onclick = runImmichImport;
      $app.querySelectorAll('[data-im-pick]').forEach((b) => {
        b.onclick = () => {
          const id = b.dataset.imPick;
          imState.selected.has(id) ? imState.selected.delete(id) : imState.selected.add(id);
          render();
        };
      });
    }

    // 详情页事件
    if (q('alb-back')) {
      q('alb-back').onclick = async () => {
        detail = null; currentAlbumId = ''; viewerIdx = -1;
        await loadAlbums().catch(() => {});
        render();
      };
      q('alb-ren').onclick = async () => {
        const t = prompt('新的相册标题：', detail.album.title);
        if (!t || !t.trim()) return;
        try { await api.updateAlbum(currentAlbumId, { title: t.trim() }); await openAlbum(currentAlbumId, { keepViewer: true }); toast('已重命名'); }
        catch (e) { toast(e.message); }
      };
      const avs = q('alb-vis-sel');
      if (avs) avs.onchange = async () => {
        const next = avs.value;
        if (next === 'public' && !confirm('公开后任何人无需登录即可查看此相册内公开照片（精确 GPS 默认不公开），确认设为公开？')) { avs.value = detail.album.visibility; return; }
        try { await api.updateAlbum(currentAlbumId, { visibility: next }); await openAlbum(currentAlbumId, { keepViewer: true }); await loadAlbums(); toast(next === 'public' ? '相册已公开' : (next === 'team' ? '相册已设为团队可见' : '相册已转为私有')); }
        catch (e) { toast(e.message); }
      };
      const upVisSel = q('up-vis');
      if (upVisSel) upVisSel.onchange = () => { uploadVis = upVisSel.value; };
      const selToggle = q('alb-sel-toggle');
      if (selToggle) selToggle.onclick = () => { selectMode = !selectMode; if (!selectMode) selectedMediaIds = new Set(); render(); };
      const selAll = q('alb-sel-all');
      if (selAll) selAll.onclick = () => { selectedMediaIds = new Set((detail.photos || []).map((p) => p.id)); render(); };
      const selNone = q('alb-sel-none');
      if (selNone) selNone.onclick = () => { selectedMediaIds = new Set(); render(); };
      const batchLink = q('alb-batch-link');
      if (batchLink) batchLink.onclick = () => openBatchLinkSheet(false);
      const batchUnlink = q('alb-batch-unlink');
      if (batchUnlink) batchUnlink.onclick = () => openBatchLinkSheet(true);
      q('alb-del').onclick = async () => {
        if (!confirm(`删除相册「${detail.album.title}」及其内全部照片记录？磁盘上不再被引用的文件也会删除，不可恢复。`)) return;
        try {
          await api.deleteAlbum(currentAlbumId);
          detail = null; currentAlbumId = ''; viewerIdx = -1;
          await loadAlbums();
          render();
          toast('相册已删除');
        } catch (e) { toast('删除失败：' + e.message); }
      };
      const upInput = q('up-input');
      if (upInput) upInput.onchange = () => { if (upInput.files && upInput.files.length) handleUploadFiles([...upInput.files]); };
    }

    $app.querySelectorAll('[data-photo-idx]').forEach((b) => {
      b.onclick = async () => {
        const idx = Number(b.dataset.photoIdx);
        if (selectMode) {
          const sp = (detail.photos || [])[idx];
          if (!sp) return;
          if (selectedMediaIds.has(sp.id)) selectedMediaIds.delete(sp.id);
          else selectedMediaIds.add(sp.id);
          render();
          return;
        }
        // 签名快过期先刷新一次再打开大图（自动续签）
        const photos = detail.photos || [];
        if (photos[idx] && (expSoon(photos[idx].fullUrl) || expSoon(photos[idx].thumbUrl))) {
          try { await openAlbum(currentAlbumId, { keepViewer: false }); } catch { /* 用现有签名 */ }
          viewerIdx = Math.min(idx, Math.max(0, (detail.photos || []).length - 1));
          render();
          return;
        }
        viewerIdx = idx;
        render();
      };
    });

    if (q('v-close')) {
      q('v-close').onclick = () => { viewerIdx = -1; render(); };
      q('v-prev').onclick = () => { if (viewerIdx > 0) { viewerIdx--; render(); } };
      q('v-next').onclick = () => { if (viewerIdx < detail.photos.length - 1) { viewerIdx++; render(); } };
      q('m-save-note').onclick = async () => {
        const p = detail.photos[viewerIdx];
        try { await api.updateMedia(p.id, { note: q('m-note').value.trim() }); await openAlbum(currentAlbumId, { keepViewer: true }); toast('说明已保存'); }
        catch (e) { toast(e.message); }
      };
      const mvs = q('m-vis-sel');
      if (mvs) mvs.onchange = async () => {
        const p = detail.photos[viewerIdx];
        const next = mvs.value;
        try { await api.updateMedia(p.id, { visibility: next }); await openAlbum(currentAlbumId, { keepViewer: true }); toast('照片可见性已更新为「' + visText(next) + '」'); }
        catch (e) { toast(e.message); }
      };
      const placeBtn = q('m-place-btn');
      if (placeBtn) placeBtn.onclick = () => { placeEditorOpen = !placeEditorOpen; placeQ = ''; render(); };
      const placeQInput = q('m-place-q');
      if (placeQInput) placeQInput.oninput = () => {
        placeQ = placeQInput.value;
        const cands = q('m-place-cands');
        if (cands) { cands.innerHTML = placeCandidatesHtml(detail.photos[viewerIdx]); bindLinkCands(); }
      };
      const bindLinkCands = () => {
        $app.querySelectorAll('[data-link-pid]').forEach((b) => {
          b.onclick = async () => {
            const p = detail.photos[viewerIdx];
            const pid = b.dataset.linkPid || '';
            try {
              await api.updateMedia(p.id, { placeId: pid });
              placeEditorOpen = false; placeQ = '';
              await openAlbum(currentAlbumId, { keepViewer: true });
              const pn = pid ? (((points.find((x) => x.id === pid) || {}).name) || pid) : '';
              toast(pid ? '已关联到点位：' + pn + '（本人可在点位卡看到你的实拍封面）' : '已清除点位关联');
            } catch (e) { toast(e.message); }
          };
        });
      };
      bindLinkCands();
      q('m-del').onclick = async () => {
        const p = detail.photos[viewerIdx];
        if (!confirm('删除这张照片？不可恢复。')) return;
        try {
          await api.deleteMedia(p.id);
          await openAlbum(currentAlbumId, { keepViewer: false });
          if (viewerIdx >= detail.photos.length) viewerIdx = detail.photos.length - 1;
          render();
          toast('照片已删除');
        } catch (e) { toast(e.message); }
      };
      q('m-fill-pt').onclick = () => {
        const name = q('m-pt-search').value.trim();
        const pt = points.find((p) => p.name === name);
        if (!pt) return toast('未找到同名点位，请从下拉提示里选择');
        q('m-lat').value = String(pt.lat);
        q('m-lon').value = String(pt.lon);
        toast('已填入点位坐标，点「保存位置与开关」生效');
      };
      q('m-geo').onclick = () => {
        if (!navigator.geolocation) return toast('当前浏览器不支持定位');
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            q('m-lat').value = pos.coords.latitude.toFixed(6);
            q('m-lon').value = pos.coords.longitude.toFixed(6);
            toast('已填入当前位置，点「保存位置与开关」生效');
          },
          () => toast('定位失败或权限被拒绝'),
          { enableHighAccuracy: true, timeout: 10000 },
        );
      };
      q('m-clear-loc').onclick = async () => {
        const p = detail.photos[viewerIdx];
        try { await api.updateMedia(p.id, { lat: null, lon: null, showGpsPublic: false }); await openAlbum(currentAlbumId, { keepViewer: true }); toast('坐标已清除'); }
        catch (e) { toast(e.message); }
      };
      q('m-save-loc').onclick = async () => {
        const p = detail.photos[viewerIdx];
        const ls = q('m-lat').value.trim(), lo = q('m-lon').value.trim();
        const lat = ls === '' ? null : Number(ls), lon = lo === '' ? null : Number(lo);
        if ((lat === null) !== (lon === null)) return toast('纬度与经度请一起填写（或一起留空）');
        if (lat !== null && (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)) return toast('经纬度不合法');
        try {
          await api.updateMedia(p.id, { lat, lon, showGpsPublic: q('m-show-gps').checked });
          await openAlbum(currentAlbumId, { keepViewer: true });
          toast('位置与公开开关已保存');
        } catch (e) { toast(e.message); }
      };
    }
  }

  async function handleUploadFiles(files) {
    if (uploading || !detail || !detail.album.mine) return;
    const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    if (!online) return toast('离线状态不能上传照片原图，请联网后再试');

    uploading = true;
    lastUploadErrors = [];
    uploadProgress = { done: 0, total: files.length, current: '' };
    render();

    for (const file of files) {
      uploadProgress.current = file.name;
      render();
      try {
        const prep = await prepareImageForUpload(file);
        const fd = new FormData();
        const cid = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : '';
        if (cid) fd.append('clientId', cid);
        fd.append('thumb', prep.thumbBlob, 'thumb.jpg');
        fd.append('full', prep.fullBlob, 'full.jpg');
        fd.append('width', String(prep.width));
        fd.append('height', String(prep.height));
        fd.append('note', file.name.replace(/\.[^.]+$/, '').slice(0, 100));
        if (prep.lat !== null && prep.lon !== null) {
          fd.append('lat', String(prep.lat));
          fd.append('lon', String(prep.lon));
        }
        if (prep.takenAtMs) fd.append('takenAtMs', String(prep.takenAtMs));
        fd.append('showGpsPublic', '0');
        fd.append('visibility', uploadVis); // 显式传上传默认权限（默认私有）
        await api.uploadPhoto(currentAlbumId, fd);
      } catch (e) {
        lastUploadErrors.push({ name: file.name, msg: e.message });
      }
      uploadProgress.done++;
    }

    uploading = false;
    try { await openAlbum(currentAlbumId, { keepViewer: false }); } catch { render(); }
    const okCount = files.length - lastUploadErrors.length;
    toast(lastUploadErrors.length ? `上传完成：成功 ${okCount} 张，失败 ${lastUploadErrors.length} 张` : `全部 ${okCount} 张照片上传成功！`);
  }

  // Escape / 左右键浏览大图
  globalThis.addEventListener?.('keydown', (e) => {
    if (viewerIdx < 0 || !detail) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    // 左右方向键切换大图（Escape 统一由共享 OverlayStack 处理）
    if (e.key === 'ArrowLeft' && viewerIdx > 0) { viewerIdx--; render(); }
    else if (e.key === 'ArrowRight' && viewerIdx < detail.photos.length - 1) { viewerIdx++; render(); }
  });

  const ready = (async () => {
    try {
      await Promise.all([
        loadMe(),
        getPlaceDirectory().getAll().then((p) => { points = Array.isArray(p) ? p : []; }).catch(() => {}),
      ]);
      await loadAlbums();
      render();
      const openId = new URLSearchParams(window.location.search).get('open');
      if (openId) {
        try {
          const u = new URL(window.location.href);
          u.searchParams.delete('open');
          window.history.replaceState(null, '', u.pathname + u.search);
        } catch { /* ignore */ }
        try { await openAlbum(openId); } catch { /* 无权限或已删除时停留在列表 */ }
      }
    } catch (e) {
      $app.innerHTML = `<div class="card" style="padding:var(--sp-4)">相册加载失败：${esc(e.message)}</div>`;
    }
  })();



  return {
    ready: Promise.resolve(typeof ready !== 'undefined' ? ready : undefined),
    dispose() {
      if (disposed) return;
      disposed = true;
      if (appOverlay.isOpen('album-batch-link-sheet')) appOverlay.close('album-batch-link-sheet', 'dispose');
      for (const id of _timers) { try { clearInterval(id); } catch { /* ignore */ } }
      _timers.clear();
      for (const fn of _cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    },
  };
}
