// 地图初始化职责子模块（V2 收口：只初始化 Leaflet 实例、底图/边界/覆盖层与定位事件；界面按钮统一由顶头/底图小图标/底部工具栏承担）
import * as L from 'leaflet';
import { drawOverlays } from './overlays.js';
import { initLayers } from './layers.js';
import { initBoundaries } from './boundaries.js';

export function createMapInit(ctx) {
  async function initMap() {
    ctx.map = L.map('map', { zoomControl: false, attributionControl: false }).setView([56.5, 37.6], 5);
    window.__map__ = ctx.map; // 调试/自动化测试入口

    const esriTopo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri &mdash; Source: Esri, USGS, NOAA, Garmin, OpenStreetMap contributors', maxZoom: 19,
    });
    const esriStreet = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      attribution: '&copy; Esri &mdash; Source: Esri, HERE, Garmin, OpenStreetMap contributors', maxZoom: 19,
    });
    const osm = L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors, tiles courtesy of OpenStreetMap.de', maxZoom: 19,
    });
    osm.addTo(ctx.map);
    window.__worldBase__ = osm;
    window.__osmDeLayer__ = osm;
    window.__esriStreetLayer__ = esriStreet;
    window.__esriTopoLayer__ = esriTopo;

    // OSM 瓦片偶发加载失败：连续出错自动切换 Esri 备用图层
    let osmErrors = 0;
    osm.on('tileerror', () => {
      if (++osmErrors >= 6 && ctx.map.hasLayer(osm)) {
        ctx.map.removeLayer(osm);
        esriStreet.addTo(ctx.map);
        window.__worldBase__ = esriStreet;
        ctx.mapToast('OSM 瓦片加载失败，已切换 Esri 备用图层（可在底图工具中切换）');
      }
    });

    // 点位聚合层按板块拆分为多个 markerClusterGroup（见 refreshMarkers），这里只建路线层
    ctx.routesGroup = L.layerGroup().addTo(ctx.map);
    initBoundaries({ L, map: ctx.map });

    // 数据驱动覆盖层（水上巴士航线等，来自 data/overlays.json）
    drawOverlays(L, ctx.map);

    // 图层方案（世界/中国，无感底图小图标展开栏；波轮国家与自动规则联动）
    ctx.layersApi = initLayers({
      L, map: ctx.map, toast: ctx.mapToast, refreshMarkers: ctx.refreshMarkers,
      meta: ctx.meta, geoPoints: ctx.geoPoints, regionIndex: ctx.regionIndex,
      getLensCountry: () => (ctx.mapLensState && ctx.mapLensState.country) || '全部',
    });

    // 定位成功：记住位置（WGS 原始值），自绘标记过 mapProjector.toMap() 补偿，侧栏显示"距我 X"并可按距离排序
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
