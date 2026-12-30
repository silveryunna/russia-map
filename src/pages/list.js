import '../shared/base.css';
import './list.css';
import '../shared/layout-wide.css';
import '../shared/ui/place-tile.css';
import { openVisitRepository } from '../client/storage/visit-repository.js';
import { showDegradedBanner } from '../shared/degraded-banner.js';
import { initDataSafety } from '../shared/data-safety.js';
import { showUndoToast } from '../shared/undo-toast.js';
import { loadRegions, visiblePoints, regionOf, regionStats } from '../shared/regions.js';
import { categoryBadgeHtml } from '../shared/category-badge.js';
import { PUBLIC_FACET_DEFS } from '../domain/taxonomy/facets.js';
import { getCategoryNode } from '../domain/taxonomy/registry.js';
import { bootstrapTaxonomySync } from '../shared/taxonomy/cloud-bootstrap.js';
import { getPlaceDirectory } from '../shared/place-directory.js';
import { installShortcuts } from '../shared/shortcuts.js';
import { mountShareButton } from '../shared/share.js';
import { apiFetch } from '../shared/http.js';
import { getAppOverlayStack } from '../shared/ui/back-manager.js';
import { iconSvg } from '../shared/ui/ui-icons.js';
import { placeTileHtml, bindPlaceTileCoverLoader, syncCompleteCovers } from '../shared/ui/place-tile.js';
import {
  LIST_FILTER_STORAGE_KEY, WHEEL_CAT_DEFS, LIST_PRESETS,
  loadListFilter, saveListFilter, reduceListFilter, activePresetId, countActiveListFilters, filterListPoints,
} from '../domain/list/list-filter.js';
import { createSharedPlaceDetailOpener } from '../client/ui/place-detail-opener.js';

const MATRIX_OPEN_KEY = 'list.matrixOpen.v1';
const VIEW_MODE_KEY = 'list.viewMode.v1';
const PAGE_STEP = 30;
const FILTER_SHEET_ID = 'list-filter-sheet';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function mountListPage(el = null, ctx = {}) {
  let disposed = false;
  const _cleanups = [];
  const _timers = new Set();
  const _listen = (t, type, fn, opts) => {
    if (t && typeof t.addEventListener === 'function') {
      t.addEventListener(type, fn, opts);
      _cleanups.push(() => { try { t.removeEventListener(type, fn, opts); } catch { /* ignore */ } });
    }
  };
  const _trackSub = (obj, method, ...args) => {
    if (!obj || typeof obj[method] !== 'function') return null;
    const u = obj[method](...args);
    if (typeof u === 'function') _cleanups.push(u);
    return u;
  };

  const app = el || document.getElementById('list-app');
  const stack = getAppOverlayStack(document);
  let storage = null;
  try { storage = window.localStorage; } catch { storage = null; }

  // ===== 同源筛选状态（唯一可写状态：list.filter.v1，绝不读写地图 map.filter.v1） =====
  let filterState = loadListFilter(storage);
  const commitFilter = (action, { save = true } = {}) => {
    filterState = reduceListFilter(filterState, action);
    if (save) filterState = saveListFilter(storage, filterState);
    renderPageChrome();
    renderResults();
  };

  let points = [], meta = { cityColors: {} }, regionIndex = null, visitRepo = null, taxRuntime = null;
  const state = {
    checked: new Set(),
    collapsed: new Set(),
    viewMode: 'cards',
    matrixOpen: false,
    renderLimit: PAGE_STEP,
    pendingOpen: false,
  };
  try {
    state.viewMode = storage && storage.getItem(VIEW_MODE_KEY) === 'tree' ? 'tree' : 'cards';
    state.matrixOpen = !!(storage && storage.getItem(MATRIX_OPEN_KEY) === '1');
  } catch { /* ignore */ }

  // 封面缓存与防重复请求（图纸打底，拿到照片后增量覆盖到卡片，不整页重绘）
  const coverMap = new Map(); // pid -> { thumbUrl, mine }
  const coverQueried = new Set();
  let detailOpener = null;
  let filterSheetBox = null;
  let io = null;

  const geoPoints = () => points.filter((p) => !p.pending);
  const mainDraftsSafe = (s) => s.listPersonalTaxonomyDrafts().catch(() => ({}));
  const categoryIdOf = (p) => (taxRuntime && typeof taxRuntime.categoryIdOfPoint === 'function' ? taxRuntime.categoryIdOfPoint(p) : (p.categoryId || ''));
  const isChecked = (p) => state.checked.has(p.id);
  const currentFiltered = () => filterListPoints(points, filterState, { isChecked, categoryIdOf, regionOf: (p) => regionOf(p, regionIndex) });

  // ===== 圆盘组件（单行、矩阵、筛选面板三处共用同一渲染函数，确保同源） =====
  function dialBtnHtml(def) {
    const on = filterState.cats.includes(def.id);
    const node = getCategoryNode(def.id);
    const label = (node && node.label) || def.short;
    // 外层包一层 span[data-coat] 让顶部小色刻线取到分类涂装色（:where(.lm-dial-wrap)[data-coat] 由下方行内 --bc 处理或纯图标徽标）
    const badge = categoryBadgeHtml(def.id, 22);
    return `<button type="button" class="lm-dial${on ? ' is-on' : ''}" data-lm-cat="${esc(def.id)}" aria-pressed="${on}" title="${esc(label)}（与上方文字 Tab 同源）">
      <span class="lm-dial-disc">${badge}</span>
      <span class="lm-dial-lbl">${esc(def.short)}</span>
    </button>`;
  }

  function renderCatBarHtml() {
    return `<div class="lm-catbar" data-testid="list-catbar">
      <div class="lm-catbar-scroll">${WHEEL_CAT_DEFS.map(dialBtnHtml).join('')}</div>
      <button type="button" class="lm-matrix-btn" data-lm-matrix-toggle aria-expanded="${state.matrixOpen}">${state.matrixOpen ? '收起矩阵' : '分类矩阵'}</button>
    </div>
    ${state.matrixOpen ? `<div class="lm-matrix" data-testid="list-cat-matrix">${WHEEL_CAT_DEFS.map(dialBtnHtml).join('')}</div>` : ''}`;
  }

  function renderChromeHtml() {
    const activeP = activePresetId(filterState);
    const activeCount = countActiveListFilters(filterState);
    const doneLabel = filterState.done === 'done' ? '已打卡' : (filterState.done === 'todo' ? '未打卡' : '全部状态');
    const tabsHtml = LIST_PRESETS.map((p) => `<button type="button" class="text-tab${activeP === p.id ? ' is-on' : ''}" data-lm-preset="${esc(p.id)}" aria-pressed="${activeP === p.id}">${esc(p.label)}</button>`).join('')
      + (activeP === null && filterState.cats.length
        ? `<button type="button" class="text-tab-custom" data-lm-reset title="点击清空自定义分类">自定义分类(${filterState.cats.length})</button>` : '');
    return `<div class="lm-root">
      <div class="lm-head">
        <div class="lm-title-row">
          <div class="lm-title lm-title-sub-only"><span class="lm-title-sub" data-lm-total>加载中…</span></div>
          <div class="lm-view-sw" role="group" aria-label="视图切换">
            <button type="button" class="lm-view-btn${state.viewMode === 'cards' ? ' is-on' : ''}" data-lm-view="cards" aria-pressed="${state.viewMode === 'cards'}">卡片</button>
            <button type="button" class="lm-view-btn${state.viewMode === 'tree' ? ' is-on' : ''}" data-lm-view="tree" aria-pressed="${state.viewMode === 'tree'}">树表</button>
          </div>
        </div>
        <div class="lm-search-row">
          <div class="lm-search-box">${iconSvg('search')}<input id="lm-q" type="search" placeholder="搜索点位 / 机位亮点 / 城市…" value="${esc(filterState.query)}" aria-label="搜索点位库" /></div>
          <button type="button" class="lm-filter-btn" data-lm-filter-open aria-label="打开点位库筛选面板">${iconSvg('funnel')}<span>筛选</span>${activeCount ? `<span class="lm-filter-badge">${activeCount}</span>` : ''}</button>
        </div>
      </div>
      <div class="lm-tab-bar-wrap">
        <div class="lm-tab-bar">
          <div class="text-tabs" role="group" aria-label="分类频道（与圆盘同源）">${tabsHtml}</div>
          ${filterState.done !== 'all' ? `<button type="button" class="text-tab-custom" data-lm-done-clear title="点击取消打卡状态筛选">${filterState.done === 'done' ? '已打卡' : '未打卡'} ×</button>` : ''}
        </div>
      </div>
      ${renderCatBarHtml()}
      <div class="lm-status-strip" data-lm-status></div>
      <div id="lm-results"></div>
      <div id="lm-sentinel" aria-hidden="true"></div>
    </div>`;
  }

  function renderPageChrome() {
    if (disposed || !app) return;
    const curQ = document.getElementById('lm-q');
    const hadFocus = document.activeElement && document.activeElement.id === 'lm-q';
    const selStart = curQ ? curQ.selectionStart : null;
    app.innerHTML = renderChromeHtml();
    if (hadFocus) {
      const nq = document.getElementById('lm-q');
      if (nq) { nq.focus(); try { if (selStart !== null) nq.setSelectionRange(selStart, selStart); } catch { /* ignore */ } }
    }
    updateStatusStrip();
    renderResults();
  }

  function updateStatusStrip() {
    const el = app && app.querySelector('[data-lm-status]');
    if (!el) return;
    const total = geoPoints().length;
    const done = geoPoints().filter((p) => state.checked.has(p.id)).length;
    const matched = currentFiltered().length;
    const totalEl = app.querySelector('[data-lm-total]');
    if (totalEl) totalEl.textContent = `${total} 点位 · 已打卡 ${done}`;
    el.innerHTML = `<span>当前显示 <b>${matched}</b> 个点位 · 筛选只影响本页，不影响地图双波轮</span>${(countActiveListFilters(filterState) || filterState.query) ? '<button type="button" class="lm-clear-link" data-lm-reset>重置筛选</button>' : ''}`;
  }

  function renderResults() {
    if (disposed || !app) return;
    const box = document.getElementById('lm-results');
    if (!box) return;
    const list = currentFiltered();
    if (state.viewMode === 'cards') {
      const slice = list.slice(0, state.renderLimit);
      const cards = slice.map((p) => {
        const cov = coverMap.get(p.id);
        const right = `<button type="button" class="pt-act-btn" data-card-open="${esc(p.id)}" aria-label="查看${esc(p.name)}详情">详情</button>`
          + `<button type="button" class="pt-act-btn${p.done ? '' : ' is-pri'}" data-lm-check="${esc(p.id)}">${p.done ? '已打卡' : '打卡'}</button>`;
        return placeTileHtml(p, {
          categoryId: categoryIdOf(p),
          coverThumbUrl: cov ? cov.thumbUrl : null,
          mineCover: !!(cov && cov.mine),
          footLeft: `${p.city}${p.confidence != null && p.confidence < 100 ? ' · 待核' : ''}`,
          footRightHtml: `<span style="display:inline-flex;gap:var(--sp-1)">${right}</span>`,
        }).replace('class="place-tile', `class="place-tile${state.checked.has(p.id) ? ' is-done' : ''}`);
      }).join('');
      const empty = `<div class="lm-empty">当前筛选条件下没有点位<br><button type="button" class="lm-more-btn" style="margin-top:var(--sp-3)" data-lm-reset>清空筛选条件</button></div>`;
      const moreBtn = slice.length < list.length
        ? `<div class="lm-load-row"><button type="button" class="lm-more-btn" data-lm-more>加载更多（已显示 ${slice.length} / ${list.length}）</button></div>` : '';
      box.innerHTML = (slice.length ? `<div class="feed-2col lm-grid" data-testid="list-feed-grid">${cards}</div>` : empty) + moreBtn + pendingHtml();
      syncCompleteCovers(box);
      fetchCoversForBatch(slice.map((p) => p.id));
      observeSentinel();
    } else {
      box.innerHTML = renderTreeHtml(list);
    }
    updateStatusStrip();
  }

  function pendingHtml() {
    const pendAll = (points || []).filter((p) => p.pending);
    if (!pendAll.length) return '';
    const q = filterState.query.trim().toLowerCase();
    const pend = q ? pendAll.filter((p) => `${p.name}${p.city}${p.highlight}`.toLowerCase().includes(q)) : pendAll;
    if (!pend.length) return '';
    return `<div class="lm-pending">
      <button type="button" class="lm-pending-head" data-lm-pending-toggle>待核实坐标点位（${pend.length}）· 暂不上图 ${state.pendingOpen ? '▴' : '▾'}</button>
      ${state.pendingOpen ? pend.map((p) => `<div class="lm-pending-row"><b>${esc(p.name)}</b> · ${esc(p.city)} · ${esc(p.highlight || p.type)}</div>`).join('') : ''}
    </div>`;
  }

  function renderTreeHtml(list) {
    const groups = new Map();
    for (const p of list) {
      const rid = regionOf(p, regionIndex) || 'other';
      if (!groups.has(rid)) groups.set(rid, new Map());
      const cities = groups.get(rid);
      if (!cities.has(p.city)) cities.set(p.city, new Map());
      const clusters = cities.get(p.city);
      if (!clusters.has(p.cluster)) clusters.set(p.cluster, []);
      clusters.get(p.cluster).push(p);
    }
    let html = `<div class="lm-tree-note">树表模式用于批量勾选核对打卡；卡片流点卡片看详情防误触。当前匹配 ${list.length} 个点位。</div>`;
    for (const [rid, cities] of groups) {
      const rName = (regionIndex && regionIndex.byId && regionIndex.byId.get(rid) && regionIndex.byId.get(rid).name) || rid;
      const allPts = [...cities.values()].flatMap((m) => [...m.values()].flat());
      const rDone = allPts.filter((p) => state.checked.has(p.id)).length;
      const rKey = 'r:' + rid;
      const rCol = filterState.query || filterState.cats.length ? false : state.collapsed.has(rKey);
      html += `<button type="button" class="lm-t-row lm-t-group" data-lm-collapse="${esc(rKey)}"><span>${rCol ? '▶' : '▼'} ${esc(rName)}</span><span class="lm-t-count">${rDone}/${allPts.length}</span></button>`;
      if (rCol) continue;
      for (const [city, clusters] of cities) {
        const cKey = 'c:' + city;
        const cPts = [...clusters.values()].flat();
        const cDone = cPts.filter((p) => state.checked.has(p.id)).length;
        const cCol = filterState.query || filterState.cats.length ? false : state.collapsed.has(cKey);
        html += `<button type="button" class="lm-t-row lm-t-city" data-lm-collapse="${esc(cKey)}"><span>${cCol ? '▶' : '▼'} ${esc(city)}</span><span class="lm-t-count">${cDone}/${cPts.length}</span></button>`;
        if (cCol) continue;
        for (const [cluster, pts] of clusters) {
          const clKey = 'cl:' + city + '|' + cluster;
          const clCol = filterState.query || filterState.cats.length ? false : state.collapsed.has(clKey);
          const clDone = pts.filter((p) => state.checked.has(p.id)).length;
          html += `<button type="button" class="lm-t-row lm-t-cluster" data-lm-collapse="${esc(clKey)}"><span>${clCol ? '▶' : '▼'} ${esc(cluster)}</span><span class="lm-t-count">${clDone}/${pts.length}</span></button>`;
          if (clCol) continue;
          for (const p of pts) {
            const done = state.checked.has(p.id);
            html += `<div class="lm-t-point">
              <input type="checkbox" id="ck-${esc(p.id)}" data-lm-tree-check="${esc(p.id)}"${done ? ' checked' : ''} aria-label="标记${esc(p.name)}打卡" />
              <label class="lm-t-pmain" for="ck-${esc(p.id)}"><span class="lm-t-pname">${done ? '' : ''}${esc(p.name)}</span><span class="lm-t-psub">${esc(p.type)} · ${esc(p.highlight || '')}</span></label>
              <button type="button" class="pt-act-btn" data-card-open="${esc(p.id)}">详情</button>
            </div>`;
          }
        }
      }
    }
    if (!list.length) html += '<div class="lm-empty">当前筛选条件下没有点位</div>';
    return `<div class="lm-tree">${html}</div>`;
  }

  // ===== 增量封面覆盖（不整页重绘、不打断滚动） =====
  function applyCoverToDom(pid) {
    const cov = coverMap.get(pid);
    if (!cov || !cov.thumbUrl || !app) return;
    const cards = app.querySelectorAll(`[data-card-pid="${CSS.escape(pid)}"] .pt-cover`);
    cards.forEach((coverEl) => {
      if (coverEl.querySelector('.pt-photo')) return;
      const img = document.createElement('img');
      img.className = 'pt-photo';
      img.src = cov.thumbUrl;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      coverEl.insertBefore(img, coverEl.querySelector('.pt-cat-chip'));
      if (cov.mine && !coverEl.querySelector('.pt-mine-flag')) {
        const flag = document.createElement('span');
        flag.className = 'pt-mine-flag';
        flag.textContent = '我的实拍';
        coverEl.insertBefore(flag, coverEl.querySelector('.pt-cat-chip'));
      }
      if (img.complete && img.naturalWidth > 0) img.classList.add('is-ready');
    });
  }

  let coverTimer = null;
  function fetchCoversForBatch(ids) {
    const fresh = ids.filter((id) => id && !coverQueried.has(id)).slice(0, 50);
    if (!fresh.length) return;
    fresh.forEach((id) => coverQueried.add(id));
    if (coverTimer) _timers.delete(coverTimer);
    const t = setTimeout(() => {
      _timers.delete(t);
      coverTimer = null;
      if (disposed) return;
      apiFetch('/api/v1/photos/place-summaries', { method: 'POST', body: { ids: fresh }, timeoutMs: 10000 }).then((res) => {
        if (disposed || !res || !res.covers) return;
        for (const [pid, info] of Object.entries(res.covers)) {
          if (info && info.thumbUrl) { coverMap.set(pid, info); applyCoverToDom(pid); }
        }
      }).catch(() => { /* 离线/接口不可达时纯图纸卡兜底 */ });
    }, 60);
    coverTimer = t;
    _timers.add(t);
  }

  function observeSentinel() {
    if (io) { io.disconnect(); io = null; }
    const s = document.getElementById('lm-sentinel');
    if (!s || state.viewMode !== 'cards' || state.renderLimit >= currentFiltered().length) return;
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { state.renderLimit += PAGE_STEP; renderResults(); }
      }, { rootMargin: '160px' });
      io.observe(s);
    }
  }

  // ===== 筛选底部面板（OverlayStack 模态层，内部读写同一 filterState） =====
  function openFilterSheet() {
    if (stack.isOpen(FILTER_SHEET_ID)) return;
    const box = document.createElement('div');
    box.className = 'lm-sheet';
    box.setAttribute('data-testid', 'list-filter-sheet');
    const renderBox = () => {
      if (!box.isConnected && stack.isOpen(FILTER_SHEET_ID)) return;
      const fset = new Set(filterState.facets);
      box.innerHTML = `
        <div class="lm-sheet-band"><span>点位库筛选 · 与地图双波轮互不影响</span><button type="button" class="lm-sheet-x" data-lm-sheet-close aria-label="关闭筛选">×</button></div>
        <div class="lm-sheet-body">
          <div class="lm-sec-t">板块统计与筛选</div>
          <div class="lm-region-stats l-region-stats">${regionStats(points, regionIndex, (id) => state.checked.has(id)).map((s) => `<button type="button" class="lm-region-btn${filterState.region === s.id ? ' is-on' : ''}" data-lm-f-region="${esc(s.id)}"><b>${esc(s.name)}</b><span>${s.total} 个 · 已打卡 ${s.checked} · ${s.coverage}%</span></button>`).join('')}</div>
          <div class="lm-sec-t">打卡状态</div>
          <div class="lm-seg-row">${[['all', '全部'], ['todo', '未打卡'], ['done', '已打卡']].map(([v, l]) => `<button type="button" class="lm-seg-btn${filterState.done === v ? ' is-on' : ''}" data-lm-f-done="${v}">${l}</button>`).join('')}</div>
          <div class="lm-sec-t">分类圆盘（与首屏圆盘、文字 Tab 同一份筛选状态）</div>
          <div class="lm-matrix" style="padding:var(--sp-2) 0;border:0;background:transparent">${WHEEL_CAT_DEFS.map(dialBtnHtml).join('')}</div>
          <div class="lm-sec-t">精选标签（可多选）</div>
          <div class="lm-facet-wrap">${PUBLIC_FACET_DEFS.slice(0, 16).map((f) => `<button type="button" class="lm-facet-chip${fset.has(f.key) ? ' is-on' : ''}" data-lm-f-facet="${esc(f.key)}">${esc(f.label)}</button>`).join('')}</div>
          <div class="lm-sheet-note">同源说明：点上方文字 Tab 只是快捷选中预设分类；圆盘支持自由多选。多选组合不在预设里时 Tab 会显示「自定义筛选」，绝不错误高亮。</div>
        </div>
        <div class="lm-sheet-foot">
          <button type="button" class="sec" data-lm-f-reset>清空筛选</button>
          <button type="button" class="pri" data-lm-sheet-close>完成 · 当前匹配 ${currentFiltered().length} 个点位</button>
        </div>`;
    };
    renderBox();
    filterSheetBox = box;
    _listen(box, 'click', (e) => {
      const t = e.target;
      if (t.closest('[data-lm-sheet-close]')) { stack.close(FILTER_SHEET_ID, 'sheet-btn'); return; }
      const dc = t.closest('[data-lm-cat]');
      if (dc) { commitFilter({ type: 'toggle-cat', catId: dc.dataset.lmCat }); renderBox(); return; }
      const fd = t.closest('[data-lm-f-done]');
      if (fd) { commitFilter({ type: 'set-done', done: fd.dataset.lmFDone }); renderBox(); return; }
      const ff = t.closest('[data-lm-f-facet]');
      if (ff) { commitFilter({ type: 'toggle-facet', facetKey: ff.dataset.lmFFacet }); renderBox(); return; }
      const fr = t.closest('[data-lm-f-region]');
      if (fr) { commitFilter({ type: 'set-region', region: filterState.region === fr.dataset.lmFRegion ? '' : fr.dataset.lmFRegion }); renderBox(); return; }
      if (t.closest('[data-lm-f-reset]')) { commitFilter({ type: 'reset' }); renderBox(); }
    });
    stack.open({
      id: FILTER_SHEET_ID, modal: true, el: box,
      onClose: () => { if (filterSheetBox === box) filterSheetBox = null; },
    });
  }

  // ===== 打卡与事件 =====
  async function toggleCheckin(id) {
    if (!visitRepo || !id) return;
    let added = false;
    try { added = await visitRepo.toggle(id); } catch { /* 存储降级横幅已提示 */ }
    state.checked = new Set(Object.keys(visitRepo.getCheckins()));
    renderResults();
    if (!added && visitRepo.undoable()) showUndoToast('已取消该点位打卡', () => visitRepo.undoDelete());
  }

  _listen(app, 'click', (e) => {
    const t = e.target;
    const presetBtn = t.closest('[data-lm-preset]');
    if (presetBtn) { state.renderLimit = PAGE_STEP; commitFilter({ type: 'apply-preset', presetId: presetBtn.dataset.lmPreset }); return; }
    const dialBtn = t.closest('[data-lm-cat]');
    if (dialBtn) { state.renderLimit = PAGE_STEP; commitFilter({ type: 'toggle-cat', catId: dialBtn.dataset.lmCat }); return; }
    const viewBtn = t.closest('[data-lm-view]');
    if (viewBtn) {
      state.viewMode = viewBtn.dataset.lmView === 'tree' ? 'tree' : 'cards';
      try { if (storage) storage.setItem(VIEW_MODE_KEY, state.viewMode); } catch { /* ignore */ }
      renderPageChrome(); return;
    }
    if (t.closest('[data-lm-matrix-toggle]')) {
      state.matrixOpen = !state.matrixOpen;
      try { if (storage) storage.setItem(MATRIX_OPEN_KEY, state.matrixOpen ? '1' : '0'); } catch { /* ignore */ }
      renderPageChrome(); return;
    }
    if (t.closest('[data-lm-filter-open]')) { openFilterSheet(); return; }
    if (t.closest('[data-lm-done-clear]')) { commitFilter({ type: 'set-done', done: 'all' }); return; }
    if (t.closest('[data-lm-reset]')) { state.renderLimit = PAGE_STEP; commitFilter({ type: 'reset' }); return; }
    if (t.closest('[data-lm-pending-toggle]')) { state.pendingOpen = !state.pendingOpen; renderResults(); return; }
    if (t.closest('[data-lm-more]')) { state.renderLimit += PAGE_STEP; renderResults(); return; }
    const col = t.closest('[data-lm-collapse]');
    if (col) {
      const k = col.dataset.lmCollapse;
      if (state.collapsed.has(k)) state.collapsed.delete(k); else state.collapsed.add(k);
      renderResults(); return;
    }
    const ck = t.closest('[data-lm-check]');
    if (ck) { e.stopPropagation(); void toggleCheckin(ck.dataset.lmCheck); return; }
    const openBtn = t.closest('[data-card-open]');
    if (openBtn) { e.stopPropagation(); detailOpener && detailOpener.openById(openBtn.dataset.cardOpen); return; }
    const card = t.closest('[data-card-pid]');
    if (card && !t.closest('input,select,a,label')) {
      detailOpener && detailOpener.openById(card.dataset.cardPid);
    }
  });

  _listen(app, 'input', (e) => {
    if (!e.target || e.target.id !== 'lm-q') return;
    state.renderLimit = PAGE_STEP;
    commitFilter({ type: 'set-query', query: e.target.value });
  });
  _listen(app, 'change', (e) => {
    if (!e.target) return;
    if (e.target.dataset && e.target.dataset.lmTreeCheck) void toggleCheckin(e.target.dataset.lmTreeCheck);
  });

  // 键盘快捷键（与全站 shortcuts 映射对齐）
  let kbdIdx = -1;
  function moveKbd(step) {
    const rows = [...app.querySelectorAll(state.viewMode === 'cards' ? '.place-tile' : '.lm-t-point')];
    if (!rows.length) return;
    kbdIdx = (kbdIdx + step + rows.length) % rows.length;
    rows.forEach((r) => r.classList.remove('is-kbd'));
    rows[kbdIdx].classList.add('is-kbd');
    rows[kbdIdx].scrollIntoView({ block: 'center' });
  }
  const stopShortcuts = installShortcuts({
    search: () => { const q = document.getElementById('lm-q'); if (q) q.focus(); },
    nextPoint: () => moveKbd(1),
    prevPoint: () => moveKbd(-1),
    today: () => { window.location.href = './today.html'; },
    plan: () => { window.location.href = './plan.html'; },
  });
  if (typeof stopShortcuts === 'function') _cleanups.push(stopShortcuts);

  const shareBtn = mountShareButton({ title: '点位库 · 牛马打工人的旅行笔记', text: '想去的地方，一个个逛完' });
  if (shareBtn) _cleanups.push(() => { try { shareBtn.remove(); } catch { /* ignore */ } });

  async function main() {
    [visitRepo, points, meta, regionIndex] = await Promise.all([
      openVisitRepository({
        onChange: (checkins) => {
          state.checked = new Set(Object.keys(checkins));
          if (!disposed && points.length) renderResults();
        },
      }),
      getPlaceDirectory().getAll(),
      getPlaceDirectory().getMeta(),
      loadRegions(),
    ]);
    if (disposed) return;
    points = visiblePoints(points, regionIndex);
    const taxMainStore = visitRepo && visitRepo.store ? visitRepo.store : null;
    const personalDraftsInit = taxMainStore ? await mainDraftsSafe(taxMainStore) : {};
    const taxCtl = bootstrapTaxonomySync({
      points,
      gitCategoryOverrides: await getPlaceDirectory().getCategoryOverrides().catch(() => ({})),
      personalDrafts: personalDraftsInit,
      store: taxMainStore,
    });
    taxRuntime = taxCtl.index;
    _cleanups.push(() => { try { taxCtl.dispose(); } catch { /* ignore */ } });
    _trackSub(taxRuntime, 'onChange', () => { renderResults(); });
    state.checked = new Set(Object.keys(visitRepo.getCheckins()));
    if (visitRepo.degraded) showDegradedBanner('IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限');
    else void initDataSafety({ store: visitRepo.store }).catch(() => {});

    detailOpener = createSharedPlaceDetailOpener({
      visitRepo,
      isVisited: (p) => state.checked.has(p.id),
      onToggleVisit: async (id) => {
        await visitRepo.toggle(id);
        state.checked = new Set(Object.keys(visitRepo.getCheckins()));
        renderResults();
      },
    });

    bindPlaceTileCoverLoader(app, _cleanups);
    renderPageChrome();

    // 支持 list.html?pid=xxx 直接弹某点位详情（可选能力）
    const urlPid = new URLSearchParams(window.location.search).get('pid');
    if (urlPid && detailOpener) void detailOpener.openById(urlPid);
  }

  const ready = main().catch((err) => {
    console.error(err);
    if (app) app.textContent = '点位库加载失败，请刷新重试';
  });

  return {
    ready: Promise.resolve(ready),
    dispose() {
      if (disposed) return;
      disposed = true;
      if (io) { try { io.disconnect(); } catch { /* ignore */ } io = null; }
      for (const id of _timers) { try { clearTimeout(id); } catch { /* ignore */ } }
      _timers.clear();
      if (stack.isOpen(FILTER_SHEET_ID)) stack.close(FILTER_SHEET_ID, 'dispose');
      if (detailOpener) { try { detailOpener.destroy(); } catch { /* ignore */ } detailOpener = null; }
      for (const fn of _cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    },
  };
}
