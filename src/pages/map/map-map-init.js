// 地图职责子模块（P3.3b 从 map.js 按职责拆分；所有共享状态与跨模块函数统一经 ctx 访问，工厂内部不重复 import 页面根模块）
import * as L from 'leaflet';
import { GeoSearchControl } from 'leaflet-geosearch';
import { FullScreen } from 'leaflet.fullscreen';
import { drawOverlays } from './overlays.js';
import { initLayers } from './layers.js';
import { initBoundaries } from './boundaries.js';

class SafeFullScreen extends FullScreen {
  async toggleFullScreen() {
    const fsMap = this._map;
    const container = this.options.fullscreenElement || fsMap.getContainer();
    if (fsMap._isFullscreen) {
      if (this._screenfull.isEnabled && !container.classList.contains('leaflet-pseudo-fullscreen')) {
        await this._screenfull.exit();
      } else {
        container.classList.remove('leaflet-pseudo-fullscreen');
      }
      fsMap.invalidateSize();
      fsMap._isFullscreen = false;
      fsMap.fire('exitFullscreen');
    } else {
      fsMap._exitFired = false;
      if (this._screenfull.isEnabled) {
        try {
          await this._screenfull.request(container);
        } catch {
          container.classList.add('leaflet-pseudo-fullscreen');
        }
      } else {
        container.classList.add('leaflet-pseudo-fullscreen');
      }
      fsMap.invalidateSize();
      fsMap._isFullscreen = true;
      fsMap.fire('enterFullscreen');
    }
  }
}

export function createMapInit(ctx) {
  ctx.SafeFullScreen = SafeFullScreen;
  async function initMap() {
    ctx.map = L.map('map', { zoomControl: false, attributionControl: false }).setView([56.5, 37.6], 5);
    window.__map__ = ctx.map; // 调试/自动化测试入口
    window.__popupHtml__ = (id) => { const p = ctx.pointById.get(id); return p ? ctx.popupHtml(p) : ''; }; // 弹窗内容测试钩子
    L.control.attribution({ prefix: false, position: 'bottomright' })
      .addAttribution('© OpenStreetMap contributors · Esri · 天地图 · 高德 · 腾讯')
      .addTo(ctx.map);
    L.control.zoom({ position: 'bottomright' }).addTo(ctx.map);
  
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
    // 供 layers.js 的图层控件引用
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
        ctx.mapToast('OSM 瓦片加载失败，已切换 Esri 备用图层（右上角可切回）');
      }
    });
  
    // 点位聚合层按板块拆分为多个 markerClusterGroup（见 refreshMarkers），这里只建路线层
    ctx.routesGroup = L.layerGroup().addTo(ctx.map);
    initBoundaries({ L, map: ctx.map });
  
    // 数据驱动覆盖层（水上巴士航线等，来自 data/overlays.json）
    drawOverlays(L, ctx.map);
  
    // 定位到我（自绘控件：leaflet.locatecontrol 不支持坐标变换，GCJ 底图上蓝点会偏 ~500m，故弃用）
    const locateCtl = L.control({ position: 'bottomright' });
    locateCtl.onAdd = () => {
      const btn = L.DomUtil.create('a', 'leaflet-bar locate-btn');
      btn.href = '#';
      btn.title = '定位到我的位置';
      btn.setAttribute('role', 'button');
      btn.setAttribute('aria-label', '定位到我的位置');
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/><path d="M12 1.5v3.5M12 19v3.5M1.5 12H5M19 12h3.5"/></svg>';
      L.DomEvent.disableClickPropagation(btn);
      L.DomEvent.on(btn, 'click', (e) => {
        L.DomEvent.preventDefault(e);
        ctx.map.locate({ enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
      });
      return btn;
    };
    locateCtl.addTo(ctx.map);
  
    // 全屏（原生失败自动降级伪全屏）
    new ctx.SafeFullScreen({ position: 'bottomright', title: '全屏显示', titleCancel: '退出全屏' }).addTo(ctx.map);
  
    // 图层方案（世界/中国）、刷新控件、城市快跳、区域遮罩
    initLayers({ L, map: ctx.map, toast: ctx.mapToast, refreshMarkers: ctx.refreshMarkers, meta: ctx.meta, geoPoints: ctx.geoPoints, regionIndex: ctx.regionIndex });
  
    // 打卡点搜索（本地点位库，中/俄/英；不再走 Nominatim 地址搜索）
    // 须在 initLayers 之后注册：保持在左上角控件列末尾（线上顺序：图层/快跳/刷新/方案/搜索）
    ctx.map.addControl(
      (window.__geoControl__ = new GeoSearchControl({
        provider: {
          search: (e) => {
            if (e && e.data && e.data.x != null) return Promise.resolve([e.data]);
            const q = ((e && e.query) || '').trim();
            return Promise.resolve(
              ctx.matchPoints(q).slice(0, 6).map(({ p }) => {
                const [y, x] = ctx.mapProjector.toMap(p.lat, p.lon);
                return { label: `${p.name}${p.name_en ? ` · ${p.name_en}` : ''}｜${p.cluster} · ${p.type}`, x, y };
              }),
            );
          },
        },
        style: 'button',
        position: 'topleft',
        showMarker: true,
        showPopup: true,
        autoClose: true,
        retainZoomLevel: false,
        animateZoom: true,
        keepResult: false,
        searchLabel: window.innerWidth < 768 ? '搜索打卡点（中/俄/英）' : '搜索打卡点（中/俄/英，如 红场 / Red Square）',
        notFoundMessage: '没有匹配的打卡点',
      })),
    );
  
    // 搜索框输入自动提交（防抖 200ms）+ 结果项点击直接落点
    (() => {
      const ctl = window.__geoControl__;
      if (ctl && ctl.searchElement && ctl.searchElement.input) {
        const input = ctl.searchElement.input;
        let timer;
        input.addEventListener('input', () => {
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (input.value.trim()) ctl.searchElement.onSubmit({ preventDefault() {} });
          }, 200);
        });
        document.addEventListener('click', (e) => {
          const item = e.target.closest('[data-key]');
          if (!item) return;
          const c = window.__geoControl__;
          if (!c || !c.searchElement) return;
          const r = c.searchElement.results
            ? c.searchElement.results[[...item.parentElement.children].indexOf(item)]
            : null;
          if (r) {
            e.stopPropagation();
            e.preventDefault();
            c.searchElement.input.value = r.label;
            c.showResult(r, { query: r.label });
          }
        }, true);
      }
    })();
  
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
    ctx.map.on('locationerror', () => ctx.mapToast('定位失败：请检查浏览器定位权限'));
  }

  return { initMap };
}

