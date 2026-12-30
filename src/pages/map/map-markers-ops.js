// 地图职责子模块（P3.3b 从 map.js 按职责拆分；所有共享状态与跨模块函数统一经 ctx 访问，工厂内部不重复 import 页面根模块）
import * as L from 'leaflet';
import { showUndoToast } from '../../shared/undo-toast.js';
import { diffById, makePinSignature } from '../../domain/map/marker-diff.js';
import { categoryIdForPoint, getCategoryNode } from '../../domain/taxonomy/registry.js';
import { createLensPredicate } from '../../domain/map/lens-filter.js';
import { buildPinStyle } from '../../domain/taxonomy/pin-style.js';
import { beaconPinHtml } from './beacon-html.js';
import { regionOf } from '../../shared/regions.js';

export function createMarkersOps(ctx) {
  function rebuildLensPred() {
    ctx.mapLensPred = createLensPredicate(ctx.mapLensState, {
      groupOfPoint: (p) => getCategoryNode(ctx.taxRuntime ? ctx.taxRuntime.categoryIdOfPoint(p) : categoryIdForPoint(p))?.groupId || null,
      isVisited: (p) => ctx.state.checked.has(p.id),
    });
  }

  function pinSigFor(p) {
    if (!p) return '';
    const color = ctx.meta.cityColors[p.city] || ctx.CITY_FALLBACK;
    const categoryId = ctx.taxRuntime ? ctx.taxRuntime.categoryIdOfPoint(p) : (p.categoryId || null);
    return makePinSignature([categoryId, ctx.state.checked.has(p.id), ctx.state.selected === p.id, ctx.isHighlighted(p), ctx.pinCoatingMode, color]);
  }

  function onSelectionStoreChange(nextId) {
    const prev = ctx.state.selected;
    ctx.state.selected = nextId;
    if (prev && prev !== nextId) {
      const pm = ctx.markerById.get(prev), pfn = ctx.iconMakerById.get(prev);
      if (pm && pfn) pm.setIcon(pfn(false));
      if (ctx.pointById) { const pr = ctx.markerRecords.get(prev); if (pr) pr.sig = ctx.pinSigFor(ctx.pointById.get(prev)); }
    }
    if (nextId) {
      const m = ctx.markerById.get(nextId), fn = ctx.iconMakerById.get(nextId);
      if (m && fn) m.setIcon(fn(true));
      if (ctx.pointById) { const nr = ctx.markerRecords.get(nextId); if (nr) nr.sig = ctx.pinSigFor(ctx.pointById.get(nextId)); }
    }
    if (ctx.map) ctx.renderSidebar();
  }

  function visiblePoints() {
    if (ctx.state.tab === 'routes' && ctx.currentRoute()) return ctx.routePoints(ctx.currentRoute()).map(x => x.p);
    const list = ctx.state.city === '全部' ? ctx.geoPoints() : ctx.geoPoints().filter(p => p.city === ctx.state.city);
    const base = ctx.state.tab === 'life' ? list.filter(ctx.lifeCat) : list.filter(ctx.matchTags);
    // 地图专属双鼓 Lens：只作用于上图/聚合/小卡共用的 visiblePoints，不改侧栏与点位库筛选
    const lensOut = ctx.mapLensPred ? base.filter(ctx.mapLensPred) : base;
    // ?pid= 深链临时豁免：目标点被当前本机 Lens 筛掉时仍强制并回显示（marker/cluster/小卡同源生效），详情关闭后清空豁免恢复
    if (ctx.focusExemptPid && !lensOut.some((p) => p.id === ctx.focusExemptPid)) {
      const fp = ctx.pointById && ctx.pointById.get(ctx.focusExemptPid);
      if (fp && !fp.pending) return [...lensOut, fp];
    }
    return lensOut;
  }

  function computeLensTargetPlan() {
    const pts = ctx.visiblePoints().filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
    if (!pts.length || !ctx.map) return null;
    const bounds = L.latLngBounds(pts.map((p) => ctx.mapProjector.toMap(p.lat, p.lon)));
    if (!bounds || !bounds.isValid()) return null;
    const st = ctx.mapLensState || {};
    const isCity = !!(st.city && st.city !== '全部城市' && st.city !== '全部');
    const isSpecificCountry = !!(st.country && st.country !== '全部');
    const isMobile = typeof document !== 'undefined' && document.documentElement.classList.contains('mc-mobile-on');
    // 按真实可见 DOM 矩形计算顶部遮挡下沿（.mc-lens-wrap 常驻 DOM 在收起时不可见，不能仅凭存在性当 228）
    let topBottom = 0;
    if (typeof document !== 'undefined') {
      for (const sel of ['.mc-top-root', '.mc-lens-wrap']) {
        const el = document.querySelector(sel);
        if (el && el.getClientRects && el.getClientRects().length > 0 && !(el.hidden)) {
          const r = el.getBoundingClientRect();
          if (r.height > 0 && r.bottom > 0) topBottom = Math.max(topBottom, r.bottom);
        }
      }
    }
    const topPad = topBottom > 0 ? Math.round(topBottom) + 12 : (isMobile ? 96 : 72);
    let bottomPad = isMobile ? 84 : 64;
    if (typeof document !== 'undefined') {
      const dock = document.querySelector('.mc-cap-dock');
      if (dock && dock.getClientRects().length > 0 && typeof window !== 'undefined') {
        const dr = dock.getBoundingClientRect();
        if (dr.height > 0 && dr.top < window.innerHeight) bottomPad = Math.max(bottomPad, Math.round(window.innerHeight - dr.top) + 12);
      }
    }
    const leftPad = isMobile ? 24 : 88; // 桌面左侧 64px 工具轨避让
    const padOpts = { paddingTopLeft: L.point(leftPad, topPad), paddingBottomRight: L.point(24, bottomPad), maxZoom: isCity ? 13 : 12 };
    // Leaflet 原生非对称 padding 计算：会自动偏移目标中心补偿上下遮挡（修正此前只改 flyTo(center,z) 导致中心未上移的问题）
    const target = ctx.map._getBoundsCenterZoom(bounds, padOpts);
    const minZ = isCity ? 7 : (isSpecificCountry ? 3 : 2);
    const rawZ = Number.isFinite(target.zoom) ? target.zoom : minZ;
    const targetZ = Math.min(padOpts.maxZoom, Math.max(rawZ, minZ));
    return { bounds, center: target.center, zoom: targetZ };
  }

  function fitLensBounds() {
    const plan = computeLensTargetPlan();
    if (!plan || !ctx.map) return;
    ctx.suppressFit = true;
    ctx.map.flyTo(plan.center, plan.zoom, { duration: 0.55 });
  }

  function regionKeyOf(p) {
    return regionOf(p, ctx.regionIndex) || '__default';
  }

  function markerGroupFor(rid) {
    let g = ctx.regionGroups.get(rid);
    if (!g) {
      g = L.markerClusterGroup(ctx.CLUSTER_OPTS);
      ctx.regionGroups.set(rid, g);
    }
    return g;
  }

  function syncRegionVisibility() {
    for (const [rid, g] of ctx.regionGroups) {
      const on = !ctx.state.region || rid === ctx.state.region;
      if (on && !ctx.map.hasLayer(g)) g.addTo(ctx.map);
      else if (!on && ctx.map.hasLayer(g)) ctx.map.removeLayer(g);
    }
  }

  async function toggleVisitById(id) {
    if (!id || !ctx.visitRepo) return false;
    let added = false;
    try { added = await ctx.visitRepo.toggle(id); } catch { /* 存储层已广播配额横幅，这里只回读事实状态 */ }
    ctx.state.checked = new Set(Object.keys(ctx.visitRepo.getCheckins()));
    ctx.refreshMarkers(); ctx.renderSidebar(); ctx.renderChrome();
    // 取消打卡只做软删除：给一次 5 分钟内的撤销机会（记录本身不会丢）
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

  function selectMarkerOnMap(pid, m) {
    ctx.selectionStore.select(pid);
  }

  // 点位图针唯一点击入口：选点打卡模式下完成打卡不开详情；否则原地弹出唯一 PlaceCard（绝不移动地图、不弹 Leaflet 旧 popup）
  function onPointMarkerClick(pid, m) {
    if (ctx.checkinArm && ctx.checkinArm.isArmed()) { void ctx.runArmedPick(pid); return; }
    selectMarkerOnMap(pid, m);
    const p = ctx.pointById.get(pid);
    if (p && ctx.detailPresenter) ctx.detailPresenter.open(p);
  }

  function refreshMarkers() {
    if (!ctx.map || !L) return;
    const datum = ctx.mapProjector.getMapDatum();
    const datumChanged = datum !== ctx.lastMarkerDatum;
    ctx.lastMarkerDatum = datum;
    const stats = { added: 0, removed: 0, moved: 0, iconSet: 0, datum, total: 0 };
    const route = ctx.state.tab === 'routes' ? ctx.currentRoute() : null;
  
    // 1) 路线折线与路线模式标记：只在路线 id/步骤数/底图 datum 变化时重建路线层（选中态由 onSelectionStoreChange 原地换 icon）
    const routeKey = route ? [route.id, ctx.routePoints(route).length, datum].join(':') : null;
    if (routeKey !== ctx.lastRouteLayerKey) {
      ctx.routesGroup.clearLayers();
      ctx.lastRouteLayerKey = routeKey;
    }
  
    // 2) points/life 模式主图针：增量 diff（id diff + 轻量 sig），未变图针 0 新建、0 setIcon、0 DOM 重建
    const pointMode = !route && (ctx.state.tab === 'points' || ctx.state.tab === 'life');
    const nextItems = pointMode ? ctx.visiblePoints().map((p) => ({
      id: p.id,
      sig: ctx.pinSigFor(p),
      groupKey: ctx.regionKeyOf(p),
      p,
      categoryId: ctx.taxRuntime ? ctx.taxRuntime.categoryIdOfPoint(p) : (p.categoryId || null),
      color: ctx.meta.cityColors[p.city] || ctx.CITY_FALLBACK,
      selected: ctx.state.selected === p.id,
      highlighted: ctx.isHighlighted(p),
    })) : [];
  
    const diff = diffById(ctx.markerRecords, nextItems);
  
    // 收集批量增删（markercluster 的 removeLayers/addLayers 只触发一次聚合重算，避免逐个进出导致的中间态 DOM 抖动）
    const removeByGroup = new Map(); // group -> marker[]
    const addByGroup = new Map(); // group -> marker[]
    const pushToMapArr = (arr, k, v) => { if (!arr.has(k)) arr.set(k, []); arr.get(k).push(v); };
  
    for (const prev of diff.removed) {
      if (prev.group) pushToMapArr(removeByGroup, prev.group, prev.marker);
      ctx.markerRecords.delete(prev.id);
      ctx.markerById.delete(prev.id);
      ctx.groupByPoint.delete(prev.id);
      ctx.iconMakerById.delete(prev.id);
      stats.removed += 1;
    }
  
    for (const item of diff.added) {
      const p = item.p;
      const makeIcon = (sel) => ctx.beaconDivIcon(beaconPinHtml(buildPinStyle({
        categoryId: item.categoryId, visited: ctx.state.checked.has(p.id), selected: sel,
        highlighted: item.highlighted, coatingMode: ctx.pinCoatingMode, cityColor: item.color,
      })));
      const m = L.marker(ctx.mapProjector.toMap(p.lat, p.lon), { icon: makeIcon(item.selected), autoPanOnFocus: false });
      m.on('click', () => onPointMarkerClick(p.id, m));
      const g = ctx.markerGroupFor(item.groupKey);
      pushToMapArr(addByGroup, g, m); // 先收集，稍后统一批量 addLayers 入簇
      ctx.markerRecords.set(item.id, { id: item.id, marker: m, group: g, sig: item.sig, groupKey: item.groupKey, lat: p.lat, lon: p.lon });
      ctx.markerById.set(p.id, m);
      ctx.groupByPoint.set(p.id, g);
      ctx.iconMakerById.set(p.id, makeIcon);
      stats.added += 1;
    }
  
    for (const { next } of diff.moved) {
      const prevRec = ctx.markerRecords.get(next.id);
      if (!prevRec || !prevRec.marker) continue;
      const nextG = ctx.markerGroupFor(next.groupKey);
      if (prevRec.group !== nextG) {
        if (prevRec.group) pushToMapArr(removeByGroup, prevRec.group, prevRec.marker);
        pushToMapArr(addByGroup, nextG, prevRec.marker);
        prevRec.group = nextG;
      }
      prevRec.groupKey = next.groupKey;
      ctx.groupByPoint.set(next.id, nextG);
      stats.moved += 1;
    }
  
    // 统一批量提交移除与新增（有批量 API 走批量，无批量 API 回退逐个）
    for (const [g, markers] of removeByGroup) {
      if (typeof g.removeLayers === 'function') g.removeLayers(markers);
      else markers.forEach((m) => g.removeLayer(m));
    }
    for (const [g, markers] of addByGroup) {
      if (typeof g.addLayers === 'function') g.addLayers(markers);
      else markers.forEach((m) => g.addLayer(m));
    }
  
    // 原地更新图标：只 setIcon sig 变化的 marker（DOM 节点仍复用原对象）
    for (const { next } of diff.updated) {
      const p = next.p;
      const prevRec = ctx.markerRecords.get(next.id);
      if (prevRec && prevRec.marker) {
        const makeIcon = (sel) => ctx.beaconDivIcon(beaconPinHtml(buildPinStyle({
          categoryId: next.categoryId, visited: ctx.state.checked.has(p.id), selected: sel,
          highlighted: next.highlighted, coatingMode: ctx.pinCoatingMode, cityColor: next.color,
        })));
        prevRec.marker.setIcon(makeIcon(next.selected));
        prevRec.sig = next.sig;
        ctx.iconMakerById.set(next.id, makeIcon);
        stats.iconSet += 1;
      }
    }
  
    // 底图 datum 翻转（WGS↔GCJ）：所有存活 marker 实例原位 setLatLng 重投影，不销毁任何 marker 实例；
    // 批量期间临时置 _ignoreMove 防止 markercluster 对每个 marker 的 move 逐个 remove/add 重算聚簇，结束后每组只 refreshClusters 一次。
    if (datumChanged) {
      // datum 翻转是全局坐标系切换：markercluster 必须按新坐标重建距离网格与簇树（_bounds/_latlng）。
      // 不能用 _ignoreMove 冻结 _moveChild（会导致聚合圆盘与蜘蛛网中心滞留旧 WGS 坐标偏移数百米），
      // 也不能依赖 refreshClusters（它只重画簇图标 HTML 不重建空间索引）。
      // 做法：marker 业务实例与 icon 复用（不重新 new Marker），按组批量 removeLayers → 统一 setLatLng → 批量 addLayers。
      const groupMarkers = new Map();
      for (const rec of ctx.markerRecords.values()) {
        if (!rec || !rec.marker) continue;
        const g = rec.group;
        if (g && typeof g.removeLayers === 'function' && typeof g.addLayers === 'function') {
          if (!groupMarkers.has(g)) groupMarkers.set(g, []);
          groupMarkers.get(g).push(rec.marker);
        } else if (rec.marker) {
          rec.marker.setLatLng(ctx.mapProjector.toMap(rec.lat, rec.lon));
        }
      }
      const rebuildErrors = [];
      for (const [g, markers] of groupMarkers) {
        try { g.removeLayers(markers); } catch (err) { rebuildErrors.push(err); }
      }
      for (const rec of ctx.markerRecords.values()) {
        if (rec && rec.marker) rec.marker.setLatLng(ctx.mapProjector.toMap(rec.lat, rec.lon));
      }
      for (const [g, markers] of groupMarkers) {
        try { g.addLayers(markers); } catch (err) { rebuildErrors.push(err); }
      }
      if (rebuildErrors.length) console.warn('datum 聚合索引重建部分异常', rebuildErrors[0]);
    }
  
    // 3) 路线模式下的数字标记（路线模式点位数少，且路线层独立）
    const bounds = [];
    const curMarkersMode = route ? 'routes' : 'points';
    if (curMarkersMode !== ctx.lastMarkersMode) { ctx.markerById.clear(); ctx.iconMakerById.clear(); ctx.lastMarkersMode = curMarkersMode; }
    if (ctx.routePolyline) { ctx.routesGroup.removeLayer(ctx.routePolyline); ctx.routePolyline = null; }
    if (route) {
      // 清空 points 模式在 markerById 的索引后写入路线标记索引（route marker 本身复用 routesGroup 内已有实例或新建）
      const existingByPid = new Map();
      for (const layer of ctx.routesGroup.getLayers()) {
        if (layer && layer._placeId) existingByPid.set(layer._placeId, layer);
      }
      const color = ctx.meta.cityColors[route.city] || ctx.CITY_FALLBACK;
      const pts = [];
      for (const { p, n } of ctx.routePoints(route)) {
        const makeIcon = (sel) => ctx.numberIcon(color, n, sel);
        let m = existingByPid.get(p.id);
        if (!m) {
          m = L.marker(ctx.mapProjector.toMap(p.lat, p.lon), { icon: makeIcon(ctx.state.selected === p.id), autoPanOnFocus: false });
          m._placeId = p.id;
              m.on('click', () => onPointMarkerClick(p.id, m));
          m.addTo(ctx.routesGroup);
        }
        ctx.iconMakerById.set(p.id, makeIcon);
        ctx.markerById.set(p.id, m);
        pts.push(ctx.mapProjector.toMap(p.lat, p.lon));
        bounds.push(ctx.mapProjector.toMap(p.lat, p.lon));
      }
      if (!route.branch && pts.length > 1) {
        ctx.routePolyline = L.polyline(pts, { color, weight: 3, opacity: 0.75, dashArray: '8 6' }).addTo(ctx.routesGroup);
      }
    } else {
      for (const item of nextItems) {
        if (!ctx.state.region || regionOf(item.p, ctx.regionIndex) === ctx.state.region) bounds.push(ctx.mapProjector.toMap(item.p.lat, item.p.lon));
      }
    }
  
    ctx.syncRegionVisibility();
    // 视图钥匙变化时才 fitBounds（筛选/切换页签/选动线），点选/高亮/打卡不移动地图
    const key = ctx.state.tab + '|' + ctx.state.city + '|' + ctx.state.region + '|' + (route ? route.id : '');
    if (bounds.length && !ctx.suppressFit && key !== ctx.lastFitKey) {
      ctx.map.fitBounds(L.latLngBounds(bounds).pad(0.15), { animate: false });
      ctx.lastFitKey = key;
    }
    ctx.suppressFit = false;
    stats.total = ctx.markerRecords.size;
    window.__mapMarkerDebug__ = { last: stats, refresh: ctx.refreshMarkers }; // 增量行为断言钩子（供 C12 行为门读取）
    ctx.drawMyLoc();
    if (ctx.miniCards) ctx.miniCards.refresh();
    if (ctx.mapMobileShell) ctx.mapMobileShell.refresh();
  }

  function drawMyLoc() {
    (window.__myLocLayers__ || []).forEach((l) => ctx.map.removeLayer(l));
    window.__myLocLayers__ = [];
    if (!ctx.state.myLoc || !ctx.map) return;
    const c = ctx.mapProjector.toMap(ctx.state.myLoc.lat, ctx.state.myLoc.lng);
    const layers = [];
    if (ctx.state.myAcc) {
      layers.push(L.circle(c, {
        radius: ctx.state.myAcc, color: '#2A7AE2', weight: 1, opacity: 0.5,
        fillColor: '#2A7AE2', fillOpacity: 0.12, interactive: false,
      }));
    }
    layers.push(L.circleMarker(c, { radius: 7, color: '#fff', weight: 2.5, fillColor: '#2A7AE2', fillOpacity: 1, interactive: false }));
    layers.forEach((l) => l.addTo(ctx.map));
    window.__myLocLayers__ = layers;
  }

  function flyToPoint(p) {
    ctx.suppressFit = true;
    ctx.selectionStore.select(p.id);
    ctx.closeSidebarMobile();
    ctx.refreshMarkers();
    ctx.renderSidebar();
    ctx.map.flyTo(ctx.mapProjector.toMap(p.lat, p.lon), 14, { duration: 0.8 });
    setTimeout(() => {
      const m = ctx.markerById.get(p.id);
      if (!m) return;
      if (ctx.state.tab === 'routes') m.openPopup();
      else {
        const g = ctx.groupByPoint.get(p.id);
        if (g && ctx.map.hasLayer(g)) g.zoomToShowLayer(m, () => m.openPopup());
      }
    }, 850);
  }

  return { rebuildLensPred, pinSigFor, onSelectionStoreChange, visiblePoints, fitLensBounds, computeLensTargetPlan, regionKeyOf, markerGroupFor, syncRegionVisibility, toggleVisitById, runArmedPick, selectMarkerOnMap, onPointMarkerClick, refreshMarkers, drawMyLoc, flyToPoint };
}

