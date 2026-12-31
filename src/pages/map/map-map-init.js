// 地图初始化职责子模块：创建 Leaflet 实例（底图统一交由 layers.js BasemapController 挂载）、初始镜头一次成形与定位事件
// 铁律：本模块不再私建任何底图 L.tileLayer、不写 window.__worldBase__ / __osmDeLayer__ 全局图层变量（消除双图层所有者叠层）；
//      冷启动镜头在 L.map 创建后按目标底图 datum 计算一次 setView（不经过莫斯科 [56.5,37.6] 中转、不做二次跳镜头）。
import * as L from 'leaflet';
import { initLayers, resolveInitialBasemap } from './layers.js';
import { initBoundaries } from './boundaries.js';
import { createSceneRenderer } from './scene-renderer.js';
import { createNodeIconFactory } from './scene-icons.js';
import { getMapProjector, projectBetween } from '../../domain/map/projector.js';
import { createLensPredicate, ALL_CITY, ALL_COUNTRY } from '../../domain/map/lens-filter.js';

export function createMapInit(ctx) {
  async function initMap() {
    const projector = getMapProjector();
    projector.setMapDatum('wgs84');
    ctx.map = L.map('map', { zoomControl: false, attributionControl: false }); // 暂不 setView，先算准初始目标一次落位
    window.__map__ = ctx.map; // 调试与自动化测试入口

    const lensCountry = (ctx.mapFilterState && ctx.mapFilterState.country) || '全部';
    const lensCity = (ctx.mapFilterState && ctx.mapFilterState.city) || ALL_CITY;
    // 直接用纯谓词过滤已加载的 ctx.points 得到当前 lens 全量点位包围盒（不调用依赖后期管线的 computeLensTargetPlan，防启动早期返回 null 退成局部视野）
    const pred = createLensPredicate(ctx.mapFilterState || {}, {
      groupOfPoint: (p) => (ctx.taxRuntime && typeof ctx.taxRuntime.categoryIdOfPoint === 'function' ? ctx.taxRuntime.categoryIdOfPoint(p) : (p.categoryId || '')),
      isVisited: (p) => !!(ctx.state && ctx.state.checked && ctx.state.checked.has(p.id)),
    });
    let lensPts = (ctx.points || []).filter((p) => p && !p.pending && Number.isFinite(p.lat) && Number.isFinite(p.lon) && pred(p));
    if (!lensPts.length) lensPts = (ctx.points || []).filter((p) => p && !p.pending && Number.isFinite(p.lat) && Number.isFinite(p.lon));
    const wgsCenter = lensPts.length ? (() => { const b = L.latLngBounds(lensPts.map((p) => [p.lat, p.lon])); return b.getCenter(); })() : { lat: 35.0, lng: 105.0 };
    const isCity = lensCity && lensCity !== ALL_CITY;
    const isCountry = lensCountry && lensCountry !== ALL_COUNTRY;

    const savedLayerInfo = (() => {
      try { return JSON.parse(localStorage.getItem('nm-layer-v2') || '{}'); } catch { return {}; }
    })();
    const cnEnabled = !ctx.regionIndex || ctx.regionIndex.single || ctx.regionIndex.isEnabled('cn');
    const initBase = resolveInitialBasemap({
      lensCountry,
      centerLatWgs: wgsCenter.lat, centerLonWgs: wgsCenter.lng,
      cnSelVal: savedLayerInfo.cn, worldSelVal: savedLayerInfo.world, cnEnabled,
    });
    const exactPts = lensPts.map((p) => projectBetween(p.lat, p.lon, 'wgs84', initBase.datum));
    const finalBounds = exactPts.length ? L.latLngBounds(exactPts.map(([la, lo]) => L.latLng(la, lo))) : L.latLngBounds([L.latLng(35, 105)]);
    let centerForMap = finalBounds.getCenter(), initZoom = isCountry ? 4 : 5;
    try {
      const plan2 = ctx.map._getBoundsCenterZoom(finalBounds, {
        paddingTopLeft: L.point(isCountry ? 32 : 24, 104), paddingBottomRight: L.point(24, 92),
        maxZoom: isCity ? 13 : 12,
      });
      if (plan2 && plan2.center && Number.isFinite(plan2.zoom)) { centerForMap = plan2.center; initZoom = plan2.zoom; }
    } catch { /* 用几何中心与默认缩放 */ }
    const minZ = isCity ? 7 : (isCountry ? 3 : 2);
    initZoom = Math.min(12, Math.max(minZ, initZoom));
    projector.setMapDatum(initBase.datum);
    ctx.map.setView([centerForMap.lat, centerForMap.lng], initZoom, { animate: false }); // 全局唯一一次初始化 setView（已是目标底图 datum 坐标）

    // 统一场景渲染器（全站点位/簇/动线站标/码头小标唯一 marker 写入口）
    ctx.sceneRenderer = createSceneRenderer({
      map: ctx.map,
      L,
      iconForNode: createNodeIconFactory(ctx),
      onNodeClick: (node, marker) => ctx.onSceneNodeClick(node, marker),
    });

    initBoundaries({ L, map: ctx.map });

    ctx.layersApi = initLayers({
      L, map: ctx.map, toast: ctx.mapToast, refreshMarkers: ctx.refreshMarkers,
      meta: ctx.meta, geoPoints: ctx.geoPoints, regionIndex: ctx.regionIndex,
      getLensCountry: () => (ctx.mapFilterState && ctx.mapFilterState.country) || '全部',
      isAutoBasemapOnPanEnabled: () => !!(ctx.markerParams && ctx.markerParams.autoBasemapOnPan),
    });

    ctx.map.on('locationfound', (e) => {
      const first = !ctx.state.myLoc;
      ctx.state.myLoc = e.latlng;
      ctx.state.myAcc = e.accuracy;
      ctx.drawMyLoc();
      ctx.map.flyTo(ctx.mapProjector.toMap(e.latlng.lat, e.latlng.lng), Math.max(ctx.map.getZoom(), 15), { duration: 0.8 });
      ctx.renderSidebar();
      ctx.mapToast(first ? '定位成功：清单已显示各点位距离，可按距离排序' : '已更新到我的位置');
    });
    ctx.map.on('locationerror', (e) => {
      const code = e && e.code;
      const msg = code === 1
        ? '定位权限未开启：请在系统设置中允许本应用访问位置信息'
        : (code === 2 ? '暂时收不到定位信号：请到开阔室外或开启系统定位服务后重试' : '定位超时：当前位置信号较弱，请稍后重试');
      ctx.mapToast('定位失败：' + msg);
    });
  }

  return { initMap };
}
