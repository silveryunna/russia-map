// 地图初始化职责子模块：创建 Leaflet 实例、初始底图、统一场景渲染器 sceneRenderer 与定位事件
// 所有场景 marker 由 sceneRenderer 唯一写入，不再裸建 routesGroup 或直接 drawOverlays 上图。
import * as L from 'leaflet';
import { initLayers } from './layers.js';
import { initBoundaries } from './boundaries.js';
import { createSceneRenderer } from './scene-renderer.js';
import { createNodeIconFactory } from './scene-icons.js';

export function createMapInit(ctx) {
  async function initMap() {
    ctx.map = L.map('map', { zoomControl: false, attributionControl: false }).setView([56.5, 37.6], 5);
    window.__map__ = ctx.map; // 调试与自动化测试入口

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

    // OSM 瓦片连续加载失败兜底切 Esri 街道（只作用于世界组初始 OSM；用户已切走底图则不抢切）
    let osmErrors = 0;
    osm.on('tileerror', () => {
      if (++osmErrors >= 6 && ctx.map.hasLayer(osm)) {
        ctx.map.removeLayer(osm);
        esriStreet.addTo(ctx.map);
        window.__worldBase__ = esriStreet;
        ctx.mapToast('OSM 瓦片加载失败，已切换 Esri 备用图层（可在底图工具中切换）');
      }
    });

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
