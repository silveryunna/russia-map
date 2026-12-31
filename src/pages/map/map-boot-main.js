// 地图启动主流程（组装各业务模块、唯一筛选提交漏斗 commitLensFilter/applyMapFilter、7A 空白关详情、图层与聚合面板入口）
import * as L from 'leaflet';
import { installShortcuts } from '../../shared/shortcuts.js';
import { installAppNav } from '../../shared/app-nav.js';
import { createCheckinArmMachine } from '../../domain/map/checkin-arm.js';
import { createCheckinArmView } from './checkin-arm-view.js';
import { createDetailPresenter } from '../../client/ui/detail-presenter.js';
import { mountMapMobileShell } from './lens/mobile-shell.js';
import { openPlaceEditor as openPlaceEditorBridge } from '../../client/place/open-place-editor.js';
import { loadLensFilter, saveLensFilter, reduceLensFilter } from '../../domain/map/lens-filter.js';
import { sanitizeMapFilter } from '../../domain/map/layer-filter.js';
import { readToken } from '../../shared/auth-session.js';
import { getAppOverlayStack, installAppBackHandlers } from '../../shared/ui/back-manager.js';
import { bootstrapTaxonomySync } from '../../shared/taxonomy/cloud-bootstrap.js';
import { installGpxToolboxEntry } from './track/entry-control.js';
import { installTrackCalendarEntry } from './track/calendar-entry.js';
import { installMiniCards } from './mini-cards.js';
import { initTheme } from '../../shared/theme/runtime.js';
import { getMiniCardsEnabled, setMiniCardsEnabled } from '../../shared/prefs/service.js';
import { navLinks, navHref } from './nav.js';
import { initPlayer, playRoute } from './player.js';
import { pushRecentId, sanitizeRecentIds, RECENT_POINTS_STORAGE_KEY } from '../../domain/map/tools-registry.js';
import { openVisitRepository } from '../../client/storage/visit-repository.js';
import { showDegradedBanner } from '../../shared/degraded-banner.js';
import { initDataSafety } from '../../shared/data-safety.js';
import { loadRegions, visiblePoints as filterVisiblePoints } from '../../shared/regions.js';
import { getPlaceDirectory } from '../../shared/place-directory.js';
import { mountMapBottomTools } from './map-bottom-tools.js';
import { openOfflineMapManager } from '../../client/offline/native-offline-service.js';
import { openLayerPrefsSheet } from './layer-prefs-sheet.js';

const DETAIL_BLANK_CLOSE_GUARD_MS = 250;
// 7A 点地图空白关闭详情时的 DOM 排除区（卡片自身/各工具弹层/图针簇/交互路线均不视为空白）
const DETAIL_BLANK_EXCLUDE_SEL = [
  '.place-bottom-sheet', '.ov-panel-root', '.ov-scrim', '.ov-host', '.ef-mc-layer',
  '.mc-top-root', '.mc-lens-wrap', '.mc-cap-dock', '.mbt-wrap', '.bm-fab-wrap', '.map-desk-rail',
  '.page-nav', '.app-nav-bar', '.app-nav-sidebar', '#sidebar', '.sb-header', '.leaflet-marker-icon', '.leaflet-interactive',
].join(', ');

export function createMapBoot(ctx) {
  async function main() {
    // 移动壳 class 在所有 await 之前同步加上（配合 CSS 媒体查询双保险，不等数据加载完才挂移动壳）
    if (typeof window !== 'undefined' && window.innerWidth < 768 && typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.classList.add('mc-mobile-on');
    }
    L.Marker.mergeOptions({ autoPanOnFocus: false }); // 关闭 Leaflet Marker focus 自动平移（点圆点不移地图双保险之一）
    if (typeof window === 'undefined' || !document.getElementById('map')) {
      throw new Error('当前页面不存在 #map 容器，拒绝启动地图模块');
    }
    window.L = L;
    try {
      ctx.mapFilterState = sanitizeMapFilter({ ...ctx.mapFilterState, ...loadLensFilter(localStorage) });
    } catch { ctx.mapFilterState = sanitizeMapFilter(ctx.mapFilterState); }
    try { ctx.sbViewMode = localStorage.getItem('map.sb.view.v1') === 'cards' ? 'cards' : 'tree'; } catch { ctx.sbViewMode = 'tree'; }
    ctx.saveLensFilter = (lensObj) => saveLensFilter(localStorage, lensObj);
    ctx.selectionStore.subscribe(ctx.onSelectionStoreChange);

    const legacyTrackShareToken = new URLSearchParams(location.search).get('trackShare');
    if (legacyTrackShareToken) {
      window.location.replace('./s/' + encodeURIComponent(legacyTrackShareToken));
      return;
    }

    initTheme();

    const placeDir = getPlaceDirectory();
    try { const m = await import('../../client/place/custom-place-service.js'); m.installCustomPlacesSync({ directory: placeDir }); } catch { /* 私有源不可用时仅公共点 */ }
    const [rVisitRepo, rPoints, rRoutes, rMeta, rOverlays, chinaBoundaryData, ratingsData, rRegionIndex, rGitCategoryOverrides] = await Promise.all([
      openVisitRepository({
        onChange: (checkins) => {
          ctx.state.checked = new Set(Object.keys(checkins));
          if (ctx.map) { ctx.refreshMarkers(); ctx.renderSidebar(); ctx.renderChrome(); }
        },
      }),
      placeDir.getAll(),
      placeDir.getRoutes(),
      placeDir.getMeta(),
      placeDir.getOverlays(),
      fetch('./data/china-boundary.json').then(r => r.json()).catch(() => null),
      placeDir.getRatings(),
      loadRegions(),
      placeDir.getCategoryOverrides().catch(() => ({})),
    ]);
    ctx.visitRepo = rVisitRepo; ctx.points = rPoints; ctx.routes = rRoutes; ctx.meta = rMeta;
    ctx.regionIndex = rRegionIndex;
    window.__chinaBoundary__ = chinaBoundaryData;
    window.__ratings__ = ratingsData;
    ctx.points = filterVisiblePoints(ctx.points, ctx.regionIndex);
    const taxMainStore = ctx.visitRepo && ctx.visitRepo.store ? ctx.visitRepo.store : null;
    const personalDraftsInit = taxMainStore ? await taxMainStore.listPersonalTaxonomyDrafts().catch(() => ({})) : {};
    ctx.taxCloud = bootstrapTaxonomySync({
      points: ctx.points,
      gitCategoryOverrides: rGitCategoryOverrides || {},
      personalDrafts: personalDraftsInit,
      store: taxMainStore,
    });
    ctx.taxRuntime = ctx.taxCloud.index;
    if (placeDir && placeDir.attachTaxonomy) placeDir.attachTaxonomy(ctx.taxCloud.index);
    if (ctx.meta && Array.isArray(ctx.meta.cities)) ctx.meta.cities = ctx.meta.cities.filter(c => ctx.points.some(p => p.city === c));
    ctx.state.checked = new Set(Object.keys(ctx.visitRepo.getCheckins()));
    if (ctx.visitRepo.degraded) showDegradedBanner('IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限');
    else void initDataSafety({ store: ctx.visitRepo.store }).catch(() => {});
    ctx.overlaysData = rOverlays || [];
    ctx.pointByName = new Map(ctx.points.map(p => [p.name, p]));
    ctx.pointById = new Map(ctx.points.map(p => [p.id, p]));
    ctx.syncFilterMirrors();

    installAppNav({ variant: 'sidebar' });
    await ctx.initMap();

    // 统一场景引擎重建后，分类/覆盖变更只需重算一次场景（iconSig diff 原地换图标，0 抖动）
    ctx.taxRuntime.onChange(() => {
      ctx.refreshMarkers();
      ctx.renderSidebar();
    });
    // P4 私有自定义点热更新：目录 subscribe 触发后一次性原子替换 ctx.points / pointById / pointByName，
    // 对齐分类索引 baseMap（新点立即可被筛选、个人分类覆盖可用），同步增量重绘场景（不动相机、0 setTimeout、无闪屏）。
    {
      let dirRefreshQueued = false;
      let disposedDirRefresh = false;
      const runDirRefresh = async () => {
        if (disposedDirRefresh) return;
        try {
          const all = await placeDir.getAll();
          const nextPoints = filterVisiblePoints(all, ctx.regionIndex);
          ctx.points = nextPoints;
          ctx.pointById = new Map(nextPoints.map((p) => [p.id, p]));
          ctx.pointByName = new Map(nextPoints.map((p) => [p.name, p]));
          if (ctx.meta && Array.isArray(ctx.meta.cities)) {
            const cities = new Set(ctx.meta.cities);
            for (const p of nextPoints) if (p && p.city) cities.add(p.city);
            ctx.meta.cities = [...cities];
          }
          if (ctx.taxRuntime && typeof ctx.taxRuntime.reconcileBasePoints === 'function') {
            ctx.taxRuntime.reconcileBasePoints(nextPoints);
          }
          if (ctx.map) {
            ctx.refreshMarkers();
            ctx.renderSidebar();
            if (typeof ctx.renderChrome === 'function') ctx.renderChrome();
          }
        } catch { /* 单次刷新失败保留现有地图状态 */ }
      };
      ctx.unsubscribePlaceDirectory = placeDir.subscribe(() => {
        if (disposedDirRefresh || dirRefreshQueued) return;
        dirRefreshQueued = true;
        Promise.resolve().then(() => {
          dirRefreshQueued = false;
          void runDirRefresh();
        });
      });
      ctx.refreshCustomPlacesNow = runDirRefresh;
    }

    window.addEventListener('niuma-pin-coating-change', (e) => {
      ctx.pinCoatingMode = (e && e.detail && e.detail.mode) || 'category';
      ctx.refreshMarkers();
    });

    initPlayer({
      map: ctx.map,
      routePoints: ctx.routePoints,
      currentRoute: () => (ctx.mapFilterState.mode === 'route' ? ctx.routes.find(r => r.id === ctx.mapFilterState.routeId) : null),
      onHighlight: (id) => ctx.selectionStore.select(id),
      renderSidebar: ctx.renderSidebar,
    });

    ctx.mapOverlayStack = getAppOverlayStack(document);
    ctx.gpxToolbox = installGpxToolboxEntry({ map: ctx.map, LRef: L, overlayStack: ctx.mapOverlayStack });
    ctx.trackCalendar = installTrackCalendarEntry({ map: ctx.map, LRef: L, overlayStack: ctx.mapOverlayStack });
    installAppBackHandlers({
      doc: document,
      onBeforeClose: () => {
        if (ctx.mapMobileShell && typeof ctx.mapMobileShell.isSearchFocused === 'function' && ctx.mapMobileShell.isSearchFocused()) {
          ctx.mapMobileShell.exitSearchFocus();
          return true;
        }
        if (ctx.mapOverlayStack.count() > 0) return false;
        if (ctx.checkinArm && ctx.checkinArm.isArmed()) { ctx.checkinArm.disarm('back'); return true; }
        return false;
      },
    });

    ctx.detailPresenter = createDetailPresenter({
      map: ctx.map,
      overlayStack: ctx.mapOverlayStack,
      getNavTarget: (p) => navHref(p, navLinks(p)),
      getTaxonomy: () => ctx.taxCloud,
      getEffectiveCategoryId: (p) => (ctx.taxRuntime ? ctx.taxRuntime.categoryIdOfPoint(p) : (p.categoryId || '')),
      onTaxonomyChanged: () => { ctx.refreshMarkers(); ctx.renderSidebar(); },
      placeNameFor: (pid) => { const pt = ctx.pointById.get(pid); return pt ? pt.name : pid; },
      getPoints: () => ctx.points || [],
      onLocateOnMap: (p) => { if (ctx.map) ctx.map.flyTo(ctx.mapProjector.toMap(p.lat, p.lon), Math.max(ctx.map.getZoom(), 14), { duration: 0.4 }); },
      showToast: (m) => ctx.mapToast(m),
      onModalChange: (open) => { if (ctx.miniCards) ctx.miniCards.setModalOpen(open); },
      onLayoutChange: () => { if (ctx.miniCards) ctx.miniCards.refresh(); },
      isVisited: (p) => ctx.state.checked.has(p.id),
      onToggleVisit: (id) => ctx.toggleVisitById(id),
      getStore: () => (ctx.visitRepo ? ctx.visitRepo.store : null),
      getPlatformEntry: (p) => ((window.__ratings__ && window.__ratings__.items) ? window.__ratings__.items[p.id] : null),
      getLoggedIn: () => !!readToken(),
      onAfterSave: async () => {
        const b = await import('../../client/storage/runtime-sync.js').then((m) => m.getUserSyncEngine()).catch(() => null);
        if (b && b.engine && typeof b.engine.syncNow === 'function') await b.engine.syncNow().catch(() => {});
      },
      onDetailClosed: () => {
        if (ctx.selectionStore && typeof ctx.selectionStore.getSelectedId === 'function' && ctx.selectionStore.getSelectedId()) ctx.selectionStore.select(null);
        if (ctx.mapFilterState.exemptPid) ctx.applyMapFilter({ type: 'set-exempt', pid: null });
      },
    });

    // 记录详情打开时间（7A 250ms 保护窗，防同一次触摸序列误关）
    let detailOpenedAt = 0;
    const origDetailOpen = ctx.detailPresenter.open.bind(ctx.detailPresenter);
    ctx.detailPresenter.open = (point) => { detailOpenedAt = performance.now(); return origDetailOpen(point); };

    ctx.checkinArm = createCheckinArmMachine();
    ctx.checkinArmView = createCheckinArmView({ map: ctx.map, mapWrap: document.querySelector('.map-wrap'), onCancel: () => ctx.checkinArm.disarm('cancel-btn') });
    ctx.checkinArm.subscribe((armed) => ctx.checkinArmView.sync(armed));

    ctx.miniCards = installMiniCards({
      map: ctx.map,
      getSceneNodes: () => (ctx.sceneData ? ctx.sceneData.nodes : []),
      getSelectedId: () => ctx.selectionStore.getSelectedId(),
      getDistanceMeters: (p) => ctx.myDist(p),
      onOpenPoint: (pid) => {
        if (ctx.checkinArm && ctx.checkinArm.isArmed()) { void ctx.runArmedPick(pid); return; }
        const p = ctx.pointById.get(pid);
        if (p && ctx.detailPresenter) ctx.detailPresenter.open(p);
      },
      onSummaryActivate: (info) => {
        if (info && Number.isFinite(info.lat) && Number.isFinite(info.lng)) ctx.map.flyTo([info.lat, info.lng], Math.min(ctx.map.getZoom() + 2, 13));
      },
      getClusterSummary: () => !!ctx.markerParams.showClusterCards,
      getClusterRects: () => (ctx.sceneRenderer ? ctx.sceneRenderer.getClusterRects() : []),
      getEffectiveCategoryId: (p) => (ctx.taxRuntime ? ctx.taxRuntime.categoryIdOfPoint(p) : (p.categoryId || '')),
    });
    if (ctx.miniCards && typeof ctx.miniCards.registerZone === 'function') {
      ctx.miniCards.registerZone('place-detail-sheet', () => {
        const el = document.querySelector('[data-place-detail]');
        if (!el || !el.isConnected) return null;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? r : null;
      });
    }

    ctx.openLayerPrefsSheet = () => openLayerPrefsSheet({
      overlayStack: ctx.mapOverlayStack,
      getParams: () => ctx.markerParams,
      setParams: (part) => ctx.setMarkerParams(part),
      resetParams: () => ctx.resetMarkerParams(),
      getLayerPrefs: () => ctx.layerPrefs,
      setLayerEnabled: (k, on) => ctx.setLayerEnabled(k, on),
      getMiniCards: () => getMiniCardsEnabled(),
      setMiniCards: (on) => setMiniCardsEnabled(on),
      getLiveSummary: () => {
        const sum = ctx.sceneView && ctx.sceneView.summary;
        const st = ctx.sceneData && ctx.sceneData.stats;
        return sum && st ? `${sum.scopeLabel} · 点位 ${sum.visiblePointCount} · 显示节点 ${st.totalNodes}（含簇 ${st.clusterCount}）` : '';
      },
    });
    window.addEventListener('niuma-open-layer-prefs', () => { if (ctx.openLayerPrefsSheet) ctx.openLayerPrefsSheet(); });

    // 统一筛选提交漏斗：先收敛底图区域与 datum（循环内不渲染图针），再一次 applyMapFilter 原子提交场景，最后按需飞行一次
    ctx.commitLensFilter = (next, { save = true, fit = false } = {}) => {
      const lc = (next && next.country) || '全部';
      if (ctx.map && ctx.layersApi) {
        if (fit) {
          const previewFilter = sanitizeMapFilter({ ...ctx.mapFilterState, ...next });
          for (let pass = 0; pass < 3; pass += 1) {
            const plan = ctx.computeLensTargetPlan(ctx.computeCurrentView(previewFilter));
            const switched = ctx.layersApi.autoRegionForLens(lc, plan ? plan.center : null, { renderMarkers: false });
            if (!switched) break;
          }
        } else {
          ctx.layersApi.autoRegionForLens(lc, null, { renderMarkers: false });
        }
      }
      ctx.applyMapFilter({ type: 'apply-lens', next }, { save, fit });
    };

    ctx.openPlaceEditor = (init = {}) => openPlaceEditorBridge({
      map: ctx.map,
      mapOverlayStack: ctx.mapOverlayStack,
      defaultCity: ctx.mapFilterState && ctx.mapFilterState.city && ctx.mapFilterState.city !== '全部' ? ctx.mapFilterState.city : '',
      fromMapCoords: (lat, lon) => ctx.mapProjector.fromMap(lat, lon),
      showToast: (m) => ctx.mapToast(m),
      onOpenDetail: (p) => { if (p && ctx.detailPresenter) ctx.detailPresenter.open(p); },
      ...init,
    });
    ctx.mapMobileShell = mountMapMobileShell({
      overlayStack: ctx.mapOverlayStack,
      map: ctx.map,
      mapWrap: document.querySelector('.map-wrap'),
      points: ctx.points,
      isMember: () => !!readToken(),
      getVisibleCount: () => (ctx.sceneView && ctx.sceneView.summary ? ctx.sceneView.summary.countLabel : ctx.visiblePoints().length),
      getScopeLabel: () => (ctx.sceneView && ctx.sceneView.summary ? ctx.sceneView.summary.scopeLabel : undefined),
      onFilterApplied: (lens, lensMeta) => {
        ctx.commitLensFilter(lens, { save: false, fit: !!(lensMeta && lensMeta.fitView) });
      },
      onOpenLayerPrefs: () => { if (ctx.openLayerPrefsSheet) ctx.openLayerPrefsSheet(); },
      onOpenAddPlace: (init) => ctx.openPlaceEditor(init || {}),
      getPoints: () => ctx.points,
      onSearch: (q) => ctx.matchPoints(q).map((x) => x.p),
      onPickPoint: (p) => {
        const reset = reduceLensFilter(ctx.mapLensState, { type: 'reset' });
        ctx.commitLensFilter(reset, { save: true, fit: false });
        if (ctx.mapMobileShell) ctx.mapMobileShell.closeLens('pick');
        ctx.flyToPoint(p);
        if (p && ctx.detailPresenter) ctx.detailPresenter.open(p);
      },
      onOpenTheme: async () => {
        const { openThemeDialog } = await import('../../shared/theme/dialog.js');
        ctx.miniCards?.setModalOpen(true);
        openThemeDialog({ onClose: () => ctx.miniCards?.setModalOpen(false) });
      },
      onOpenOffline: () => { void openOfflineMapManager({ map: ctx.map, points: ctx.points, onToast: ctx.mapToast }); },
      openGpx: () => { if (ctx.gpxToolbox) void ctx.gpxToolbox.open(); },
      openCalendar: () => { if (ctx.trackCalendar) void ctx.trackCalendar.open(); },
      onToast: (s) => ctx.mapToast(s),
      getRoutes: () => ctx.routes || [],
      onSelectRoute: (rid) => { ctx.openRouteById(rid); },
      onPlayRoute: (rid) => { if (ctx.openRouteById(rid)) playRoute(); },
      onArmCheckin: () => { if (ctx.detailPresenter) ctx.detailPresenter.close(); if (ctx.checkinArm) ctx.checkinArm.arm(); },
      isCheckinArmed: () => !!(ctx.checkinArm && ctx.checkinArm.isArmed()),
      onDisarmCheckin: (reason) => { if (ctx.checkinArm) ctx.checkinArm.disarm(reason || 'back'); },
      isDetailOpen: () => !!(ctx.detailPresenter && ctx.detailPresenter.isOpen()),
      onDetailClose: () => { if (ctx.detailPresenter) ctx.detailPresenter.close(); },
    });

    ctx.mapBottomTools = mountMapBottomTools({
      map: ctx.map, mapWrap: document.querySelector('.map-wrap'), overlayStack: ctx.mapOverlayStack, layersApi: ctx.layersApi,
      onOpenOffline: () => { void openOfflineMapManager({ map: ctx.map, points: ctx.points, onToast: ctx.mapToast }); },
    });
    window.__mapTrackTools__ = {
      openGpx: () => ctx.gpxToolbox && ctx.gpxToolbox.open(),
      closeGpx: () => ctx.gpxToolbox && ctx.gpxToolbox.close('api'),
      openCalendar: () => ctx.trackCalendar && ctx.trackCalendar.open(),
      closeCalendar: () => ctx.trackCalendar && ctx.trackCalendar.close('api'),
    };
    if (new URLSearchParams(location.search).get('tool') === 'gpx') {
      try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
      setTimeout(() => { if (ctx.gpxToolbox) void ctx.gpxToolbox.open(); }, 450);
    }

    ctx.bindEvents();
    if (typeof ctx.mountDeskRail === 'function') ctx.mountDeskRail();

    // 视口变化（缩放/平移结束/尺寸变化）→ 同步原子重算一次场景节点（同级 zoom 分簇稳定，未变节点零 churn）
    ctx.map.on('moveend zoomend resize', () => { ctx.refreshMarkers(); });

    // 7A：点击地图纯空白关闭详情悬浮卡（与 ×/返回键同一关闭链；拖地图、点针、点簇、点路线不触发 map.click）
    ctx.map.on('click', (e) => {
      if (!ctx.detailPresenter || !ctx.detailPresenter.isOpen()) return;
      if (performance.now() - detailOpenedAt < DETAIL_BLANK_CLOSE_GUARD_MS) return;
      const t = e && e.originalEvent && e.originalEvent.target;
      if (t && typeof t.closest === 'function' && t.closest(DETAIL_BLANK_EXCLUDE_SEL)) return;
      ctx.detailPresenter.close('map-blank');
    });

    const deepParams = new URLSearchParams(location.search);
    const deepPid = deepParams.get('pid');
    const viewBoundsParam = deepParams.get('viewBounds');
    if (!deepPid && viewBoundsParam) {
      // 离线表盘跨页「在地图查看范围」深链：viewBounds=minLat,minLon,maxLat,maxLon（WGS84）
      const parts = viewBoundsParam.split(',').map(Number);
      if (parts.length === 4 && parts.every(Number.isFinite)) {
        const sw = ctx.mapProjector.toMap(parts[0], parts[1]), ne = ctx.mapProjector.toMap(parts[2], parts[3]);
        ctx.map.fitBounds([[sw[0], sw[1]], [ne[0], ne[1]]], { padding: [40, 40], maxZoom: 15, animate: false });
      }
      try { const u = new URL(location.href); u.searchParams.delete('viewBounds'); history.replaceState(null, '', u.pathname + u.search + u.hash); } catch { /* ignore */ }
    }
    // 冷启动镜头已在 initMap 中按目标底图 datum 唯一一次 setView 成形，此处不再二次跳镜头

    ctx.refreshMarkers();
    ctx.renderSidebar();
    ctx.renderChrome();

    // ?pid= 深链：reveal-point 临时豁免穿透当前 Lens（不改 map.filter.v1），关闭详情解除豁免恢复
    try {
      if (deepPid) {
        const clean = new URL(location.href);
        clean.searchParams.delete('pid');
        try { history.replaceState(null, '', clean.pathname + clean.search + clean.hash); } catch { /* ignore */ }
        const target = ctx.pointById.get(deepPid);
        if (target && !target.pending) {
          ctx.state.sbTab = 'points';
          ctx.applyMapFilter({ type: 'reveal-point', pid: target.id }, { save: true, fit: false });
          ctx.map.flyTo(ctx.mapProjector.toMap(target.lat, target.lon), Math.max(ctx.map.getZoom(), 14), { duration: 0.5 });
          ctx.selectionStore.select(target.id);
          ctx.detailPresenter.open(target);
          try { localStorage.setItem(RECENT_POINTS_STORAGE_KEY, JSON.stringify(pushRecentId(sanitizeRecentIds(JSON.parse(localStorage.getItem(RECENT_POINTS_STORAGE_KEY) || '[]')), target.id))); } catch { /* ignore */ }
          ctx.mapToast('已定位「' + target.name + '」（关闭详情恢复筛选）');
        } else {
          ctx.mapToast('未找到该点位（可能已合并或移除）');
        }
      }
    } catch (e) { console.warn('deep-link pid handle failed', e); }

    installShortcuts({
      search: ctx.focusSidebarSearch,
      region: ctx.cycleRegion,
      nextPoint: () => ctx.stepPoint(1),
      prevPoint: () => ctx.stepPoint(-1),
      sidebar: () => document.getElementById('sidebar-toggle').click(),
      today: () => { location.href = './today.html'; },
      plan: () => { location.href = './plan.html'; },
    });
  }

  return { main };
}
