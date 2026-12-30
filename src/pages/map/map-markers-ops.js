// 地图筛选与场景主控（统一图层与标记引擎适配层，P3.3b 子模块：跨模块读写经 ctx）
// 架构红线：
//  - 筛选唯一入口 applyMapFilter(action) → reduceMapFilter → 同步刷新一次场景 + 一次侧栏/HUD；D2 切国家/城市自动退出动线预览；
//  - refreshMarkers 只负责按当前统一状态原子重算并提交场景，绝不在内部偷偷 fitBounds/移动地图（不自动挪画面）；
//  - 所有 marker DOM 只经 ctx.sceneRenderer 写入，不碰 markercluster、不挂裸 marker、不维护 __parent 树。
import * as L from 'leaflet';
import { showUndoToast } from '../../shared/undo-toast.js';
import { makePinSignature } from '../../domain/map/marker-diff.js';
import { categoryIdForPoint, getCategoryNode } from '../../domain/taxonomy/registry.js';
import { createLensPredicate } from '../../domain/map/lens-filter.js';
import { ALL_COUNTRY, ALL_CITY, reduceMapFilter, computeMapView, pickLensPersist, countryOfCity } from '../../domain/map/layer-filter.js';
import { sanitizeMarkerParams, saveMarkerParams, sanitizeLayerPrefs, saveLayerPrefs } from '../../domain/map/layer-registry.js';
import { showRegionBoundary, clearRegionBoundary } from './boundaries.js';
import { openClusterListSheet } from './cluster-list-sheet.js';
import { stopPlay } from './player.js';

export function createMarkersOps(ctx) {
  let renderSeq = 0;
  function groupOfPointFn(p) {
    return getCategoryNode(ctx.taxRuntime ? ctx.taxRuntime.categoryIdOfPoint(p) : categoryIdForPoint(p))?.groupId || null;
  }

  // 单向镜像：mapFilterState 是唯一事实源；以下旧字段只在此派生写入，外部禁止私改
  function syncFilterMirrors() {
    const s = ctx.mapFilterState;
    ctx.mapLensState = pickLensPersist(s);
    ctx.mapLensPred = createLensPredicate(ctx.mapLensState, {
      groupOfPoint: groupOfPointFn,
      isVisited: (p) => ctx.state.checked.has(p.id),
    });
    ctx.state.city = s.city === ALL_CITY ? '全部' : s.city;
    ctx.state.routeId = s.routeId;
    ctx.state.tab = s.lifeOnly ? 'life' : (s.mode === 'route' ? 'routes' : 'points');
    ctx.state.catFilter = new Set(s.catFilter);
    ctx.state.facetFilter = new Set(s.facetFilter);
  }

  function rebuildLensPred() { syncFilterMirrors(); }

  function pinSigFor(p) {
    if (!p) return '';
    const color = ctx.meta.cityColors[p.city] || ctx.CITY_FALLBACK;
    const categoryId = ctx.taxRuntime ? ctx.taxRuntime.categoryIdOfPoint(p) : (p.categoryId || null);
    return makePinSignature([categoryId, ctx.state.checked.has(p.id), ctx.state.selected === p.id, ctx.isHighlighted(p), ctx.pinCoatingMode, color]);
  }

  function iconSigForNode(n) {
    if (n.type === 'cluster') return 'cl|' + n.count + '|' + n.clusterKind;
    if (n.type === 'route-stop') return 'rt|' + n.n + '|' + (ctx.state.selected === n.pointId) + '|' + (n.point && n.point.city ? (ctx.meta.cityColors[n.point.city] || ctx.CITY_FALLBACK) : ctx.CITY_FALLBACK);
    if (n.type === 'overlay-stop') return 'ov|' + (n.color || '');
    return 'pt|' + pinSigFor(n.point);
  }

  function onSelectionStoreChange(nextId) {
    ctx.state.selected = nextId;
    if (ctx.map) {
      // 只原地换受影响节点 iconSig，渲染器对其它节点 0 重建、0 移动、0 改镜头
      ctx.refreshMarkers();
      ctx.renderSidebar();
    }
  }

  function viewportWgsBounds() {
    if (!ctx.map) return null;
    const b = ctx.map.getBounds().pad(0.2);
    const sw = ctx.mapProjector.fromMap(b.getSouth(), b.getWest(), 'wgs84');
    const ne = ctx.mapProjector.fromMap(b.getNorth(), b.getEast(), 'wgs84');
    return { minLat: Math.min(sw[0], ne[0]), maxLat: Math.max(sw[0], ne[0]), minLon: Math.min(sw[1], ne[1]), maxLon: Math.max(sw[1], ne[1]) };
  }

  function mapBoundsInDatum() {
    if (!ctx.map) return null;
    const b = ctx.map.getBounds();
    return { minLat: b.getSouth(), maxLat: b.getNorth(), minLon: b.getWest(), maxLon: b.getEast() };
  }

  function computeCurrentView(overrideFilterState = null) {
    if (!overrideFilterState) syncFilterMirrors();
    const view = computeMapView(overrideFilterState || ctx.mapFilterState, {
      points: ctx.points,
      pointById: ctx.pointById,
      pointByName: ctx.pointByName,
      routes: ctx.routes,
      overlays: ctx.overlaysData || [],
      viewportWgs: viewportWgsBounds(),
    }, {
      isVisited: (p) => ctx.state.checked.has(p.id),
      groupOfPoint: groupOfPointFn,
      matchesFacet: (p) => ctx.matchTags(p),
      lifeCat: (p) => ctx.lifeCat(p),
    });
    return view;
  }

  function visiblePoints() {
    return computeCurrentView().placeItems.map((it) => it.p);
  }

  function computeLensTargetPlan(optionalView = null) {
    if (!ctx.map) return null;
    const view = optionalView || computeCurrentView();
    const rawPts = view.routeFeatures
      ? view.routeFeatures.stops.map((st) => [st.lat, st.lon])
      : view.placeItems.map((it) => [it.lat, it.lon]);
    if (!rawPts.length) return null;
    const projected = rawPts.map(([la, lo]) => ctx.mapProjector.toMap(la, lo));
    const bounds = L.latLngBounds(projected);
    if (!bounds || !bounds.isValid()) return null;
    const st = ctx.mapFilterState || {};
    const isRoute = !!view.routeFeatures;
    const isCity = !!(st.city && st.city !== ALL_CITY);
    const isSpecificCountry = !!(st.country && st.country !== ALL_COUNTRY);
    const isMobile = typeof document !== 'undefined' && document.documentElement.classList.contains('mc-mobile-on');
    let topBottom = 0;
    if (typeof document !== 'undefined') {
      for (const sel of ['.mc-top-root', '.mc-lens-wrap']) {
        const el = document.querySelector(sel);
        if (el && el.getClientRects && el.getClientRects().length > 0 && !el.hidden) {
          const r = el.getBoundingClientRect();
          if (r.height > 0 && r.bottom > 0) topBottom = Math.max(topBottom, r.bottom);
        }
      }
    }
    const topPad = topBottom > 0 ? Math.round(topBottom) + 12 : (isMobile ? 96 : 72);
    let bottomPad = isMobile ? 84 : 64;
    if (typeof document !== 'undefined') {
      const dock = document.querySelector('.mc-cap-dock');
      if (dock && dock.getClientRects && dock.getClientRects().length > 0 && typeof window !== 'undefined') {
        const dr = dock.getBoundingClientRect();
        if (dr.height > 0 && dr.top < window.innerHeight) bottomPad = Math.max(bottomPad, Math.round(window.innerHeight - dr.top) + 12);
      }
    }
    const leftPad = isMobile ? 24 : 88;
    const padOpts = { paddingTopLeft: L.point(leftPad, topPad), paddingBottomRight: L.point(24, bottomPad), maxZoom: isCity ? 13 : (isRoute ? 13 : 12) };
    const target = ctx.map._getBoundsCenterZoom(bounds, padOpts);
    const minZ = isRoute ? 4 : (isCity ? 7 : (isSpecificCountry ? 3 : 2));
    const rawZ = Number.isFinite(target.zoom) ? target.zoom : minZ;
    const targetZ = Math.min(padOpts.maxZoom, Math.max(rawZ, minZ));
    return { bounds, center: target.center, zoom: targetZ };
  }

  // 只在用户主动要求适应视野（切 Lens、点定位、点簇放大）时调用；refreshMarkers 本身永不移动相机
  function fitLensBounds() {
    const plan = computeLensTargetPlan();
    if (!plan || !ctx.map) return;
    ctx.map.flyTo(plan.center, plan.zoom, { duration: 0.5 });
  }

  function flyToBoundsPlan() {
    const plan = computeLensTargetPlan();
    if (!plan || !ctx.map) return;
    ctx.map.flyTo(plan.center, plan.zoom, { duration: 0.6 });
  }

  function syncRegionBoundaryLayer() {
    if (!ctx.map) return;
    const s = ctx.mapFilterState;
    if (!ctx.layerPrefs.regionBounds || s.country === ALL_COUNTRY) { clearRegionBoundary(); return; }
    const regions = (ctx.regionIndex && ctx.regionIndex.regions) || [];
    const reg = regions.find((r) => r.id !== 'other' && countryOfCity('', r.country || '') === s.country) || null;
    if (reg) showRegionBoundary(reg);
    else clearRegionBoundary();
  }

  function applyMapFilter(action, { save = true, fit = false } = {}) {
    const prev = ctx.mapFilterState;
    const next = reduceMapFilter(prev, action);
    const locChanged = prev.country !== next.country || prev.city !== next.city;
    ctx.mapFilterState = next;
    if (locChanged || prev.mode !== next.mode) stopPlay();
    if (save) { try { saveLensFilterSafe(next); } catch { /* 隐私模式忽略 */ } }
    syncFilterMirrors();
    syncRegionBoundaryLayer();
    ctx.refreshMarkers(); // 统一刷新一次场景 + 小卡 + HUD
    ctx.renderSidebar();
    ctx.renderChrome();
    if (ctx.mapMobileShell && typeof ctx.mapMobileShell.syncLensState === 'function') {
      ctx.mapMobileShell.syncLensState(pickLensPersist(next));
    }
    if (fit) fitLensBounds();
    return next;
  }

  function saveLensFilterSafe(s) {
    // saveLensFilter 由上层注入（map-boot-main 挂 ctx.saveLensFilter），避免在模型模块重复 import storage 封装
    if (typeof ctx.saveLensFilter === 'function') ctx.saveLensFilter(pickLensPersist(s));
  }

  function openRouteById(rid) {
    const r = ctx.routes.find((x) => x.id === rid);
    if (!r || !ctx.map) return false;
    ctx.state.sbTab = 'routes';
    ctx.layerPrefs = saveLayerPrefs(safeStorage(), { ...ctx.layerPrefs, routes: true });
    ctx.selectionStore.select(null);
    applyMapFilter({ type: 'open-route', routeId: r.id }, { save: true, fit: true });
    return true;
  }

  function setLayerEnabled(key, on) {
    ctx.layerPrefs = saveLayerPrefs(safeStorage(), { ...ctx.layerPrefs, [key]: !!on });
    if (key === 'regionBounds') syncRegionBoundaryLayer();
    if (key === 'tracks' && ctx.gpxToolbox && typeof ctx.gpxToolbox.setLayerVisible === 'function') {
      try { ctx.gpxToolbox.setLayerVisible(!!on); } catch { /* 忽略 */ }
    }
    ctx.refreshMarkers();
    ctx.renderSidebar();
    ctx.renderChrome();
    return ctx.layerPrefs;
  }

  function setMarkerParams(partial) {
    ctx.markerParams = saveMarkerParams(safeStorage(), { ...ctx.markerParams, ...(partial || {}) });
    ctx.refreshMarkers();
    return ctx.markerParams;
  }

  function resetMarkerParams() {
    ctx.markerParams = saveMarkerParams(safeStorage(), sanitizeMarkerParams(null));
    ctx.refreshMarkers();
    return ctx.markerParams;
  }

  function safeStorage() {
    try { return localStorage; } catch { return null; }
  }

  // 兼容提交漏斗：波轮外壳与桌面波轮统一走这里（内部只刷一次）
  function commitLensFilter(next, { save = true, fit = false } = {}) {
    return applyMapFilter({ type: 'apply-lens', next }, { save, fit });
  }

  function selectMarkerOnMap(pid) {
    ctx.selectionStore.select(pid);
  }

  // 点位图针唯一点击入口：选点打卡模式优先截获，否则原地弹唯一详情卡（绝不移动地图、不弹 Leaflet popup）
  function onPointMarkerClick(pid, m) {
    if (ctx.checkinArm && ctx.checkinArm.isArmed()) { void ctx.runArmedPick(pid); return; }
    selectMarkerOnMap(pid, m);
    const p = ctx.pointById.get(pid);
    if (p && ctx.detailPresenter) ctx.detailPresenter.open(p);
  }

  function zoomClusterNode(node) {
    if (!ctx.map || !node) return;
    const params = ctx.markerParams;
    const ez = Number.isFinite(node.expansionZoom) ? node.expansionZoom : null;
    let z = ez !== null ? ez : Math.floor(ctx.map.getZoom()) + 2;
    z = Math.max(Math.floor(ctx.map.getZoom()) + 1, Math.min(z, params.maxZoom + 1));
    ctx.map.flyTo([node.lat, node.lon], z, { duration: 0.45 });
  }

  function onSceneNodeClick(node, marker) {
    if (!node) return;
    if (node.type === 'point') { onPointMarkerClick(node.itemId, marker); return; }
    if (node.type === 'route-stop') { onPointMarkerClick(node.pointId, marker); return; }
    if (node.type === 'overlay-stop') {
      ctx.mapToast((node.label || '码头') + (node.lineTitle ? ' · ' + node.lineTitle : ''));
      return;
    }
    if (node.type === 'cluster') {
      if (node.clusterKind === 'city') {
        ctx.map.flyTo([node.lat, node.lon], node.targetZoom || 9, { duration: 0.5 });
        return;
      }
      const mode = ctx.markerParams.clusterClickMode || 'auto';
      const ez = node.expansionZoom;
      const canSplitWithinClusterZoom = Number.isFinite(ez) && ez < ctx.markerParams.maxZoom;
      if (mode === 'list' || (mode === 'auto' && !canSplitWithinClusterZoom)) {
        const items = (node.itemIds || []).map((id) => ctx.pointById.get(id)).filter(Boolean);
        openClusterListSheet({
          items,
          title: '聚合点位',
          onPickPoint: (p) => { ctx.selectionStore.select(p.id); if (ctx.detailPresenter) ctx.detailPresenter.open(p); },
          onZoomCluster: () => zoomClusterNode(node),
        });
        return;
      }
      zoomClusterNode(node);
    }
  }

  function refreshMarkers() {
    if (!ctx.map || !ctx.sceneRenderer) return { added: 0, removed: 0, moved: 0, iconSet: 0, total: 0 };
    syncFilterMirrors();
    const view = computeCurrentView();
    ctx.sceneView = view;
    const res = ctx.clusterEngine.compute(view, {
      params: ctx.markerParams,
      layerEnabled: ctx.layerPrefs,
      project: (lat, lon) => ctx.mapProjector.toMap(lat, lon),
      datum: ctx.mapProjector.getMapDatum(),
      zoom: ctx.map.getZoom(),
      boundsMap: mapBoundsInDatum(),
      routeColor: view.routeFeatures ? (ctx.meta.cityColors[view.routeFeatures.city] || ctx.CITY_FALLBACK) : ctx.CITY_FALLBACK,
    });
    for (const n of res.nodes) n.iconSig = iconSigForNode(n);
    ctx.sceneData = res;

    const stats = ctx.sceneRenderer.render(res.nodes, res.paths, { selectedId: ctx.selectionStore.getSelectedId() });
    ctx.markerById.clear();
    for (const n of res.nodes) {
      if (n.type === 'point' && n.itemId) {
        const m = ctx.sceneRenderer.getMarkerByKey(n.key);
        if (m) ctx.markerById.set(n.itemId, m);
      }
    }
    ctx.drawMyLoc();
    renderSeq += 1;

    window.__mapMarkerDebug__ = {
      last: { ...stats, datum: ctx.mapProjector.getMapDatum(), total: stats.total },
      refresh: ctx.refreshMarkers,
    };
    if (!window.__mapSceneDebug__) {
      window.__mapSceneDebug__ = {
        getNodes: () => (ctx.sceneData ? ctx.sceneData.nodes : []),
        getPaths: () => (ctx.sceneData ? ctx.sceneData.paths : []),
        getSummary: () => (ctx.sceneView ? ctx.sceneView.summary : null),
        getStats: () => (ctx.sceneData ? ctx.sceneData.stats : null),
        getRendererStats: () => ctx.sceneRenderer.getStats(),
        getParams: () => ctx.markerParams,
        getLayerPrefs: () => ctx.layerPrefs,
        getFilter: () => ctx.mapFilterState,
        refresh: () => ctx.refreshMarkers(),
        applyFilter: (a, o) => ctx.applyMapFilter(a, o),
        setParams: (part) => ctx.setMarkerParams(part),
        setLayerEnabled: (k, on) => ctx.setLayerEnabled(k, on),
        getRenderCount: () => renderSeq,
        getDomIcons: () => (ctx.sceneRenderer ? ctx.sceneRenderer.getMarkerElements() : []),
        getBasemap: () => (ctx.layersApi ? ctx.layersApi.getActiveBasemapInfo() : null),
      };
    }
    if (ctx.miniCards) ctx.miniCards.refresh();
    if (ctx.mapMobileShell) ctx.mapMobileShell.refresh();
    return stats;
  }

  function drawMyLoc() {
    if (!ctx.sceneRenderer) return;
    const loc = ctx.state.myLoc;
    if (!loc) { ctx.sceneRenderer.renderMyLocation(null, false); return; }
    const [mLat, mLon] = ctx.mapProjector.toMap(loc.lat, loc.lng);
    ctx.sceneRenderer.renderMyLocation({ lat: mLat, lon: mLon, accuracy: ctx.state.myAcc }, ctx.layerPrefs.myLocation !== false);
  }

  function flyToPoint(p) {
    if (!p || !ctx.map) return;
    ctx.selectionStore.select(p.id);
    ctx.closeSidebarMobile();
    const [mLat, mLon] = ctx.mapProjector.toMap(p.lat, p.lon);
    ctx.map.flyTo([mLat, mLon], Math.max(ctx.map.getZoom(), 14), { duration: 0.6 });
  }

  async function toggleVisitById(id) {
    if (!id || !ctx.visitRepo) return false;
    let added = false;
    try { added = await ctx.visitRepo.toggle(id); } catch { /* 存储层已广播配额横幅 */ }
    ctx.state.checked = new Set(Object.keys(ctx.visitRepo.getCheckins()));
    ctx.refreshMarkers(); ctx.renderSidebar(); ctx.renderChrome();
    if (!added && ctx.visitRepo.undoable()) {
      showUndoToast('已取消该点位打卡', () => ctx.visitRepo.undoDelete());
    }
    return added;
  }

  async function runArmedPick(pid) {
    if (ctx.runArmedBusy) return;
    ctx.runArmedBusy = true;
    const wasDone = ctx.state.checked.has(pid);
    if (ctx.checkinArm) ctx.checkinArm.disarm('picked');
    ctx.selectionStore.select(null);
    if (ctx.detailPresenter) ctx.detailPresenter.close();
    await ctx.toggleVisitById(pid);
    ctx.selectionStore.select(null);
    if (ctx.map) ctx.map.closePopup();
    if (ctx.detailPresenter) ctx.detailPresenter.close();
    ctx.runArmedBusy = false;
    if (!wasDone) ctx.mapToast(`已打卡：${(ctx.pointById.get(pid) || {}).name || pid}`);
  }

  function focusRegionAction(rid) {
    const r = ctx.regionIndex && ctx.regionIndex.byId ? ctx.regionIndex.byId.get(rid) : null;
    if (!r || !ctx.map) return;
    const targetCountry = countryOfCity('', r.country || '') || r.country;
    const nextCountry = targetCountry === ALL_COUNTRY || rid === 'other' ? ALL_COUNTRY : targetCountry;
    applyMapFilter({ type: 'set-country', country: nextCountry }, { save: true, fit: false });
    if (Array.isArray(r.center) && r.center.length === 2) {
      const [fy, fx] = ctx.mapProjector.toMap(r.center[0], r.center[1]);
      ctx.map.flyTo([fy, fx], r.defaultZoom || 5, { duration: 0.5 });
    } else {
      fitLensBounds();
    }
  }

  return {
    rebuildLensPred, syncFilterMirrors, pinSigFor, onSelectionStoreChange, visiblePoints, computeCurrentView,
    fitLensBounds, computeLensTargetPlan, toggleVisitById, runArmedPick, selectMarkerOnMap, onPointMarkerClick,
    onSceneNodeClick, refreshMarkers, drawMyLoc, flyToPoint, applyMapFilter, commitLensFilter,
    setLayerEnabled, setMarkerParams, resetMarkerParams, openRouteById, focusRegionAction, syncRegionBoundaryLayer,
  };
}
