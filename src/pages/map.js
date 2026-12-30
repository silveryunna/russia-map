// 地图页纯组装根（P3.3b 收口：只负责装配各职责子模块工厂与挂载入口；不含业务实现，<300 行硬指标）
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet-geosearch/dist/geosearch.css';
import 'leaflet.fullscreen/dist/Control.FullScreen.css';
import '../shared/base.css';
import './map.css';
import '../shared/layout-wide.css';
import '../shared/leaflet-default-icon.js';
import { createMapContext } from './map/map-context.js';
import { createDisplayFns } from './map/map-display-fns.js';
import { createPopupTaxonomy } from './map/map-popup-taxonomy.js';
import { createMarkersOps } from './map/map-markers-ops.js';
import { createChromeHelpers } from './map/map-chrome-helpers.js';
import { createMapInit } from './map/map-map-init.js';
import { createMapEvents } from './map/map-events-bind.js';
import { createMapBoot } from './map/map-boot-main.js';
import { createDeskRail } from './map/desk-rail.js';

let sharedMapCtx = null;

function getMapRuntime() {
  if (sharedMapCtx) return sharedMapCtx;
  const ctx = createMapContext();
  Object.assign(ctx,
    createDisplayFns(ctx),
    createPopupTaxonomy(ctx),
    createMarkersOps(ctx),
    createChromeHelpers(ctx),
    createMapInit(ctx),
    createMapEvents(ctx),
    createMapBoot(ctx),
    createDeskRail(ctx),
  );
  sharedMapCtx = ctx;
  return ctx;
}

// 页面挂载入口：模块被 import 时顶层零 DOM / window / localStorage 写入 / 订阅副作用。
// 由 src/entries/map.js（仅 map.html 加载）显式调用 mountMapPage()；幂等返回同一 Promise。
export function mountMapPage() {
  const ctx = getMapRuntime();
  if (ctx.mountPromise) return ctx.mountPromise;
  ctx.mountPromise = ctx.main().catch((err) => {
    console.error(err);
    const statsEl = typeof document !== 'undefined' ? document.getElementById('sb-stats') : null;
    if (statsEl) statsEl.textContent = '⚠️ 加载失败:' + ((err && err.message) || '未知错误');
  });
  return ctx.mountPromise;
}
