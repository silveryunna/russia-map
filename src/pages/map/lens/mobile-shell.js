// 地图移动端仪表组装根：一体顶头 + EdgeLatch + 非模态 Lens 开关 + 紧凑纯图标胶囊 Dock
// 鼓面渲染/手势在 drum-view.js，四个模态 Sheet（更多筛选/动线/GPX/工具舱）在 lens-sheets.js。
// 架构纪律：
// - 所有浮层生命周期与 Esc/原生返回统一交 OverlayStack；筛选薄轨为非模态 inPlace（零遮罩、不挡地图手势）。
// - 筛选只持久化本机 map.filter.v1（lens-filter.js 纯模型），绝不进入 Prefs 云同步，也不污染 list.html 筛选。
// - 图针/聚合/小卡共用 map.js visiblePoints() 事实源，本模块不直接改 marker 或图层。
import './mobile-shell.css';
import '../../../shared/ui/mc-shell.css';
import { createOverlayStack } from '../../../shared/ui/overlay-stack.js';
import { openExpandDock } from '../../../shared/ui/expand-dock.js';
import { createMapCapsuleDock, navigateMapShellTab } from '../../../shared/ui/shell-nav.js';
import {
  ALL_COUNTRY, ALL_CITY, LENS_STORAGE_KEY,
  reduceLensFilter, lensActiveCount, lensDetailCount,
  loadLensFilter, saveLensFilter, countriesFromPoints, citiesFromPoints,
} from '../../../domain/map/lens-filter.js';
import { CATEGORY_GROUPS } from '../../../domain/taxonomy/registry.js';
import {
  getMiniCardsEnabled, setMiniCardsEnabled, subscribeMiniCards, setDialFinish,
} from '../../../shared/prefs/service.js';
import { createDrumView } from './drum-view.js';
import { createLensSheets } from './lens-sheets.js';
import { createLensSearch } from './lens-search.js';
import { LENS_DECK_INNER_HTML, syncFinishSwOnWrap } from './lens-panel.js';

const FUNNEL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5h16l-6 7v6l-4 2v-8z"/></svg>';
const MENU_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="16" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>';
const CARD_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="5" width="16" height="14" rx="2"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="13" y2="14"/></svg>';
const CHEV_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 5 16 12 9 19"/></svg>';

function safeStorage(win) {
  try { return win.localStorage; } catch { return null; }
}

export function mountMapMobileShell(opts) {
  const doc = opts.doc || document;
  const win = opts.win || window;
  const mapWrap = opts.mapWrap || doc.querySelector('.map-wrap');
  if (!mapWrap) return null;

  const storage = safeStorage(win);
  let lensState = loadLensFilter(storage);
  let active = false;
  let root = null, stackEl = null, latchEl = null, lensWrap = null;
  let stack = null, disposeBack = null, disposeMiniSub = null;
  let dock = null;
  let collapsed = false, lensOpen = false, fanOpen = false, fanHandle = null;
  let focusTimer = null, focusDeadline = 0;

  const isMember = typeof opts.isMember === 'function' ? opts.isMember() : !!opts.isMember;
  const groupList = CATEGORY_GROUPS.filter((g) => g.id !== 'meta');
  const countryItems = () => countriesFromPoints(opts.points || []);
  const cityItems = () => [ALL_CITY, ...citiesFromPoints(opts.points || [], lensState.country)];

  function renderHud() {
    if (!stackEl) return;
    const scope = lensState.city !== ALL_CITY ? `${lensState.country} · ${lensState.city}`
      : lensState.country !== ALL_COUNTRY ? lensState.country : '全部范围';
    const scopeEl = stackEl.querySelector('[data-hud-scope]');
    const scopeText = typeof opts.getScopeLabel === 'function' && opts.getScopeLabel() ? opts.getScopeLabel() : scope;
    if (scopeEl) { scopeEl.textContent = scopeText; scopeEl.title = scopeText; }
    const cntEl = stackEl.querySelector('[data-hud-count]');
    if (cntEl && opts.getVisibleCount) cntEl.textContent = `${opts.getVisibleCount()} 枚`;
  }
  function renderLensBadge() {
    if (!stackEl) return;
    const badge = stackEl.querySelector('.mc-lens-badge');
    const n = lensActiveCount(lensState);
    badge.hidden = n === 0;
    badge.textContent = String(n);
    const moreBtn = stackEl.querySelector('[data-mc-more]');
    if (moreBtn) { const dn = lensDetailCount(lensState); moreBtn.textContent = dn ? `更多筛选 (${dn})` : '更多筛选'; }
  }

  function commitLens(next, { save = true, fit = false } = {}) {
    lensState = save ? saveLensFilter(storage, next) : next;
    if (opts.onFilterApplied) opts.onFilterApplied(lensState, { fitView: fit });
    renderHud();
    renderLensBadge();
    if (lensOpen) drums.renderDrums();
  }

  const drums = createDrumView({
    doc, win,
    getLensWrap: () => lensWrap,
    getLensState: () => lensState,
    countryItems, cityItems,
    onCommit: (next, o) => commitLens(next, o),
  });

  const sheets = createLensSheets({
    doc, win,
    getStack: () => stack,
    groupList,
    getLensState: () => lensState,
    commitLens,
    getVisibleCount: () => (opts.getVisibleCount ? opts.getVisibleCount() : ''),
    getRoutes: opts.getRoutes,
    onSelectRoute: opts.onSelectRoute,
    onPlayRoute: opts.onPlayRoute,
    onOpenGpx: (o) => openGpx(o),
    onOpenCalendar: () => openCalendar(),
    onOpenLayerPrefs: opts.onOpenLayerPrefs,
    onOpenAddPlace: opts.onOpenAddPlace,
    onOpenLens: () => openLens(),
    onOpenOffline: () => { if (opts.onOpenOffline) opts.onOpenOffline(); else win.location.href = './today.html#offline-pack'; },
    onSetCollapsed: (v) => setCollapsed(v),
    onOpenTheme: opts.onOpenTheme,
  });

  function openLens() {
    if (lensOpen || collapsed) return;
    // 3A 互斥：展开手机波轮前收起底图弹层与桌面波轮面板（共享栈 LIFO 统一管理）
    try { stack.close('basemap-fab-pop', 'mc-lens-open'); } catch { /* ignore */ }
    try { stack.close('desk-lens-panel', 'mc-lens-open'); } catch { /* ignore */ }
    buildLensWrap();
    stackEl.appendChild(lensWrap);
    lensOpen = true;
    stackEl.classList.add('lens-open');
    stack.open({
      id: 'mc-lens', modal: false, inPlace: true, el: lensWrap,
      onClose: () => {
        lensOpen = false;
        if (stackEl) stackEl.classList.remove('lens-open');
        if (lensWrap && lensWrap.parentNode) lensWrap.parentNode.removeChild(lensWrap);
        syncLensBtn();
      },
    });
    drums.renderDrums();
    renderLensBadge();
    syncLensBtn();
  }
  function closeLens(reason = 'close') { if (stack.isOpen('mc-lens')) stack.close('mc-lens', reason); }
  function syncLensBtn() {
    const b = stackEl && stackEl.querySelector('.mc-hu-lens');
    if (b) b.classList.toggle('is-on', lensOpen);
  }

  function buildLensWrap() {
    lensWrap = doc.createElement('div');
    lensWrap.className = 'mc-lens-wrap';
    lensWrap.innerHTML = LENS_DECK_INNER_HTML;
    syncFinishSw();
    lensWrap.querySelector('[data-mc-finish]').addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = doc.documentElement.dataset.dialFinish === 'silver' ? 'silver' : 'black';
      setDialFinish(cur === 'silver' ? 'black' : 'silver');
      syncFinishSw();
    });
    lensWrap.querySelector('[data-mc-reset]').addEventListener('click', (e) => {
      e.stopPropagation();
      commitLens(reduceLensFilter(lensState, { type: 'reset' }), { fit: true });
      opts.onToast && opts.onToast('已重置本机地图筛选');
    });
    lensWrap.querySelector('[data-mc-more]').addEventListener('click', (e) => { e.stopPropagation(); sheets.openMoreSheet(); });
    drums.bindDrumGestures(lensWrap);
  }
  function syncFinishSw() { syncFinishSwOnWrap(lensWrap, doc); }

  function focusToolboxAnchor(selector) {
    if (focusTimer) win.clearInterval(focusTimer);
    if (!selector) return;
    focusDeadline = Date.now() + 6000;
    focusTimer = win.setInterval(() => {
      const target = doc.querySelector(selector);
      if (target) {
        win.clearInterval(focusTimer); focusTimer = null;
        try { target.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { target.scrollIntoView(); }
        target.classList.add('mc-anchor-flash');
        win.setTimeout(() => target.classList.remove('mc-anchor-flash'), 1300);
      } else if (Date.now() > focusDeadline) {
        win.clearInterval(focusTimer); focusTimer = null;
      }
    }, 120);
  }
  function openGpx({ focusSelector = null } = {}) {
    closeLens('gpx-tool');
    if (opts.openGpx) opts.openGpx();
    else { opts.onToast && opts.onToast('GPX 工具尚未就绪，请稍后重试'); return; }
    if (focusSelector) focusToolboxAnchor(focusSelector);
  }
  function openCalendar() {
    closeLens('calendar-tool');
    if (opts.openCalendar) opts.openCalendar();
  }

  // ===== 专注搜索模式：聚焦输入框时只剩搜索框（波轮/HUD/底部胶囊/左拨钮全收起） =====
  // 注意：不把搜索根节点 root 交给 OverlayStack 的 inPlace（栈 close 会移除 inPlaceEl 导致搜索框永久从 DOM 消失）；
  // 改为由页面 installAppBackHandlers 的 onBeforeClose 在关闭栈顶浮层之前优先调用 exitSearchFocus()，DOM 所有权留在本组件。
  function cleanupSearchFocus(hideDrop = false) {
    if (root) root.classList.remove('is-search-focus');
    if (doc.documentElement) doc.documentElement.classList.remove('mc-search-focus');
    const inp = root && root.querySelector('.mc-hu-input');
    if (inp && doc.activeElement === inp) { try { inp.blur(); } catch { /* ignore */ } }
    if (hideDrop) {
      const drop = root && root.querySelector('.mc-search-drop');
      if (drop) { drop.hidden = true; drop.innerHTML = ''; drop._items = []; }
    }
  }
  function isSearchFocused() {
    return !!(root && root.classList.contains('is-search-focus'));
  }
  function exitSearchFocus() {
    const drop = root && root.querySelector('.mc-search-drop');
    const inp = root && root.querySelector('.mc-hu-input');
    if (drop) { drop.hidden = true; drop.innerHTML = ''; drop._items = []; }
    if (inp && inp.value) inp.value = '';
    cleanupSearchFocus(false);
  }
  function handleSearchFocus(on) {
    if (!root) return;
    if (on) {
      closeLens('search-focus');
      root.classList.add('is-search-focus');
      if (doc.documentElement) doc.documentElement.classList.add('mc-search-focus');
    } else {
      cleanupSearchFocus(false);
    }
  }

  // ===== EdgeLatch =====
  function setCollapsed(v) {
    collapsed = !!v;
    if (!stackEl) return;
    stackEl.classList.toggle('is-collapsed', collapsed);
    latchEl.classList.toggle('open-ready', collapsed);
    latchEl.setAttribute('aria-expanded', String(!collapsed));
    if (collapsed) {
      handleSearchFocus(false);
      closeLens('latch');
      if (fanHandle) fanHandle.close('latch');
      sheets.closeAllSheets('latch');
    }
  }
  function bindLatch() {
    let startX = 0, pointerId = null, moved = false;
    latchEl.addEventListener('pointerdown', (e) => {
      startX = e.clientX; pointerId = e.pointerId; moved = false;
      try { latchEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    latchEl.addEventListener('pointermove', (e) => { if (e.pointerId === pointerId && Math.abs(e.clientX - startX) > 5) moved = true; });
    latchEl.addEventListener('pointerup', (e) => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - startX; pointerId = null;
      if (dx > 14) setCollapsed(false);
      else if (dx < -10) setCollapsed(true);
      else if (!moved) setCollapsed(!collapsed);
    });
    latchEl.addEventListener('click', (e) => { if (e.detail === 0) setCollapsed(!collapsed); });
  }

  let disposeSearch = null;
  const searchBox = createLensSearch({
    win,
    getStackEl: () => root,
    getPoints: () => (typeof opts.getPoints === 'function' ? opts.getPoints() : (opts.points || [])),
    onSearch: opts.onSearch,
    onPickPoint: opts.onPickPoint,
    map: opts.map || null,
    onFocusChange: handleSearchFocus,
    onOpenAddPlace: opts.onOpenAddPlace,
  });

  function handleFanAction(id) {
    if (id === 'checkin') { if (opts.onArmCheckin) opts.onArmCheckin(); else if (opts.onToast) opts.onToast('点选地图图针即可打卡'); }
    else if (id === 'note') win.location.href = './notes.html';
    else if (id === 'gpx') sheets.openGpxActions();
    else if (id === 'photo') {
      if (isMember) win.location.href = './album.html';
      else opts.onToast && opts.onToast('相册上传仅对团队账号开放；游客可浏览，不开放匿名上传');
    }
  }
  function toggleFan() {
    if (fanOpen) { fanHandle && fanHandle.close('toggle'); return; }
    fanOpen = true;
    dock.setFanOpen(true);
    fanHandle = openExpandDock({
      stack, doc, isMember, capsule: true,
      onClose: () => { fanOpen = false; if (dock) dock.setFanOpen(false); },
      onAction: handleFanAction,
    });
  }

  function buildAndMount() {
    const externalStack = opts.overlayStack || null;
    stack = externalStack || createOverlayStack();
    // 外部注入共享 OverlayStack 时：backButton/Esc 处理器由宿主统一安装一次，本组件绝不重复注册
    disposeBack = externalStack ? null : stack.installBackHandlers({
      onBeforeClose: () => {
        if (stack.count() > 0) return false;
        if (opts.isCheckinArmed && opts.isCheckinArmed()) { opts.onDisarmCheckin && opts.onDisarmCheckin('back'); return true; }
        if (opts.isDetailOpen && opts.isDetailOpen()) { opts.onDetailClose && opts.onDetailClose(); return true; }
        return false;
      },
    });

    root = doc.createElement('div');
    root.className = 'mc-top-root';
    root.setAttribute('data-testid', 'map-mobile-top');
    root.innerHTML = `
      <button type="button" class="mc-latch" aria-label="收起或展开搜索仪表" aria-expanded="true" title="收起或展开上方搜索栏">
        <span class="mc-latch-icon">${CHEV_SVG}</span>
      </button>
      <div class="mc-stack">
        <div class="mc-head">
          <div class="mc-hu-row">
            <button type="button" class="mc-hu-btn" data-mc-menu aria-label="打开工具舱">${MENU_SVG}</button>
            <input type="search" class="mc-hu-input" placeholder="搜索点位 / 城市…" aria-label="搜索地图点位" enterkeyhint="search" />
            <button type="button" class="mc-hu-btn" data-mc-cards aria-label="切换点位简要小卡">${CARD_SVG}</button>
          </div>
          <div class="mc-hud">
            <div class="mc-hud-l"><i class="mc-hud-dot"></i><span data-hud-scope>全部范围</span><span class="mc-hud-mut" data-hud-count></span></div>
            <div class="mc-hud-r">
              <span class="mc-hud-cap">筛选</span>
              <button type="button" class="mc-hu-lens" aria-label="展开地图双波轮筛选" title="国家与城市机械波轮">${FUNNEL_SVG}<span class="mc-lens-badge" hidden></span></button>
            </div>
          </div>
        </div>
      </div>
      <div class="mc-search-drop" hidden></div>`;
    mapWrap.appendChild(root);
    stackEl = root.querySelector('.mc-stack');
    latchEl = root.querySelector('.mc-latch');
    const syncCardsBtn = (on) => { const b = stackEl.querySelector('[data-mc-cards]'); if (b) b.classList.toggle('is-on', !!on); };
    syncCardsBtn(getMiniCardsEnabled());
    disposeMiniSub = subscribeMiniCards(syncCardsBtn);
    stackEl.querySelector('[data-mc-cards]').addEventListener('click', () => setMiniCardsEnabled(!getMiniCardsEnabled()));
    stackEl.querySelector('[data-mc-menu]').addEventListener('click', () => sheets.openTools());
    stackEl.querySelector('.mc-hu-lens').addEventListener('click', () => (lensOpen ? closeLens('toggle') : openLens()));

    dock = createMapCapsuleDock({
      doc,
      onTab: (k) => {
        if (k === 'map') { closeLens('tab'); return; }
        closeLens('tab');
        if (fanHandle) fanHandle.close('tab');
        navigateMapShellTab(k, { doc, win });
      },
      onToggleFan: toggleFan,
    });
    mapWrap.appendChild(dock.el);

    bindLatch();
    disposeSearch = searchBox.bindSearch();

    if (opts.onFilterApplied) opts.onFilterApplied(lensState, { fitView: false });
    renderHud();
    renderLensBadge();
    active = true;
  }

  function teardown() {
    if (!active) return;
    if (fanHandle) fanHandle.close('teardown');
    if (focusTimer) { win.clearInterval(focusTimer); focusTimer = null; }
    // 只关闭本组件自有的浮层（共享栈里可能有详情卡等非本组件浮层，严禁 closeAll 误伤）
    if (stack.isOpen('mc-lens')) stack.close('mc-lens', 'teardown');
    cleanupSearchFocus(true);
    sheets.closeAllSheets('teardown');
    if (disposeBack) { disposeBack(); disposeBack = null; }
    if (disposeMiniSub) disposeMiniSub();
    if (disposeSearch) { disposeSearch(); disposeSearch = null; }
    try { win.removeEventListener('niuma-close-map-lens', onCloseLensFromBasemap); } catch { /* ignore */ }
    if (root) root.remove();
    if (dock) dock.el.remove();
    doc.documentElement.classList.remove('mc-mobile-on');
    lensOpen = false; fanOpen = false; lensWrap = null;
    drums.resetCells();
    active = false;
  }

  function syncViewport() {
    const narrow = win.innerWidth < 768;
    if (narrow && !active) { doc.documentElement.classList.add('mc-mobile-on'); buildAndMount(); }
    else if (!narrow && active) teardown();
  }
  function onCloseLensFromBasemap() { if (lensOpen) closeLens('bm-open'); }
  win.addEventListener('niuma-close-map-lens', onCloseLensFromBasemap);
  win.addEventListener('resize', syncViewport);
  syncViewport();

  return {
    get lensState() { return lensState; },
    get isActive() { return active; },
    openLens, closeLens, setCollapsed, isSearchFocused, exitSearchFocus,
    applyLens: (next, o) => commitLens(next, o),
    syncLensState: (nextLens) => {
      if (nextLens) lensState = nextLens;
      renderHud();
      renderLensBadge();
      if (lensOpen) drums.renderDrums();
    },
    refresh: () => { renderHud(); },
    resetStorageKey: LENS_STORAGE_KEY,
  };
}
