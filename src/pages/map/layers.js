// 底图图层方案（V2：无感底图小图标 + 波轮/区域联动 + D1 可调自动切底图）
// 铁律：
//  - setRegion 只负责瓦片图层组与 datum 切换、国界矫正层渲染，绝不私自调用 refreshMarkers（渲染次数由统一调用方收口，防一次切换刷两遍）；
//  - 方案 2A：国产持证底图（高德/腾讯/天地图）零遮罩；境外源 OSM/Esri（含中国组手动 OSM）只叠加标准国界/海岸线实线 + 南海十段线 10 段原样短线，
//    不再铺 88% 米色陆地色块（国内 OSM 道路地名原样清晰显示，海域保持原蓝、国外不涂灰）；
//  - 天地图原生链 502/网络失败触发 tileerror 时做最多 2 次有限退避重试（1.5s / 4s），切走底图立即清定时器。
import './layers-fab.css';
import { getMapProjector, projectBetween } from '../../domain/map/projector.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { countryOfCity } from '../../domain/map/lens-filter.js';
import {
  CN_OPTIONS, WORLD_OPTIONS, DEFAULT_CN_BASEMAP, DEFAULT_WORLD_BASEMAP,
  isGcjBasemap, groupOfBasemap, boundaryOverlayMode, basemapOptionsForRegion, attributionForBasemap, decideBasemapRegion,
} from '../../domain/map/basemap-policy.js';

const projector = getMapProjector();
let ctx = null;
let cnRegionEnabled = true;
let activeReg = 'world';
let activeSel = DEFAULT_WORLD_BASEMAP;
let activeLayerGroup = null;
let cnSel = DEFAULT_CN_BASEMAP;
let worldSel = DEFAULT_WORLD_BASEMAP;
let boundaryLayerGroup = null;
let linesDoc = null;
let docsPromise = null;
let fabEl = null, fabBtn = null, popEl = null;
let fabPopOpen = false;
let autoPanGuard = false;
let tdtRetryCleanups = [];
const FAB_STACK_ID = 'basemap-fab-pop';
const TDT_RETRY_DELAYS = [1500, 4000];

function loadSel() {
  try {
    localStorage.removeItem('nm-layer-v1');
    const s = JSON.parse(localStorage.getItem('nm-layer-v2') || '{}');
    return { cn: (s.cn || '').trim() || DEFAULT_CN_BASEMAP, world: (s.world || '').trim() || DEFAULT_WORLD_BASEMAP };
  } catch { return { cn: DEFAULT_CN_BASEMAP, world: DEFAULT_WORLD_BASEMAP }; }
}
function saveSel() {
  try { localStorage.setItem('nm-layer-v2', JSON.stringify({ cn: cnSel, world: worldSel })); } catch { /* ignore */ }
}
function selectedLayer(reg) {
  return reg === 'cn' ? (cnSel || DEFAULT_CN_BASEMAP) : (worldSel || DEFAULT_WORLD_BASEMAP);
}

function anchorView(toGcj) {
  const prevDatum = projector.getMapDatum();
  const nextDatum = toGcj ? 'gcj02' : 'wgs84';
  projector.setMapDatum(nextDatum);
  if (prevDatum === nextDatum) return;
  const c = ctx.map.getCenter();
  const [lat, lon] = projectBetween(c.lat, c.lng, prevDatum, nextDatum);
  ctx.map.setView([lat, lon], ctx.map.getZoom(), { animate: false });
}

function pointInChina(lat, lng) {
  const b = window.__chinaBoundary__;
  if (!b || !b.features || !b.features.length) {
    const bb = [73.5, 3.8, 135.1, 53.6];
    return lng >= bb[0] && lng <= bb[2] && lat >= bb[1] && lat <= bb[3];
  }
  let inside = false;
  for (const f of b.features) {
    const g = f.geometry || {};
    const polys = g.type === 'Polygon' ? [g.coordinates] : (g.type === 'MultiPolygon' ? g.coordinates : []);
    for (const poly of polys) {
      const ring = poly[0];
      let j = ring.length - 1;
      for (let i = 0; i < ring.length; i++) {
        const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
        if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
        j = i;
      }
    }
  }
  return inside;
}

// 天地图瓦片失败有限退避重试：不依赖 200 假图，原生 502 触发 tileerror 后按延迟补拉（最多 2 次）
function attachTdtRetry(layer) {
  const attempts = new Map();
  const timers = new Set();
  const baseSrc = new WeakMap();

  layer.on('tileloadstart', (e) => {
    if (e.tile && !baseSrc.has(e.tile)) baseSrc.set(e.tile, e.tile.getAttribute('src') || '');
  });
  layer.on('tileerror', (e) => {
    const tile = e && e.tile;
    if (!tile) return;
    const c = (e && e.coords) || {};
    const key = [c.z, c.x, c.y].join('/');
    const n = attempts.get(key) || 0;
    if (n >= TDT_RETRY_DELAYS.length) return;
    attempts.set(key, n + 1);
    const delay = TDT_RETRY_DELAYS[n];
    const timer = setTimeout(() => {
      timers.delete(timer);
      try {
        if (!ctx || !ctx.map || !ctx.map.hasLayer(layer) || !tile.isConnected) return;
        const orig = (baseSrc.get(tile) || tile.getAttribute('src') || '').replace(/([?&])_r=\d+(&)?/g, (m, p1, p2) => (p2 ? p1 : '')).replace(/[?&]$/, '');
        if (orig) tile.setAttribute('src', orig + (orig.includes('?') ? '&' : '?') + '_r=' + (n + 1));
      } catch { /* 忽略单张重试异常 */ }
    }, delay);
    timers.add(timer);
  });

  return () => {
    for (const t of timers) clearTimeout(t);
    timers.clear();
    attempts.clear();
  };
}

function buildTileLayer(groupKey, sel) {
  const L = ctx.L;
  if (groupKey === 'cn') {
    if (sel === '高德') return L.layerGroup([L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}', { subdomains: '1234', maxZoom: 19 })]);
    if (sel === '腾讯') return L.layerGroup([L.tileLayer('https://rt{s}.map.gtimg.com/realtimerender?z={z}&x={x}&y={y}&type=vector&style=0', { subdomains: '0123', maxZoom: 18, tms: true })]);
    if (sel === 'OSM') return L.layerGroup([L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', { maxZoom: 19 })]);
    const vec = L.tileLayer('/tdt/DataServer?T=vec_w&x={x}&y={y}&l={z}', { maxZoom: 19 });
    const cva = L.tileLayer('/tdt/DataServer?T=cva_w&x={x}&y={y}&l={z}', { maxZoom: 19 });
    tdtRetryCleanups.push(attachTdtRetry(vec), attachTdtRetry(cva));
    return L.layerGroup([vec, cva]);
  }
  if (sel === 'English（推荐）' && window.__esriStreetLayer__) return L.layerGroup([window.__esriStreetLayer__]);
  if (sel === '中文概览（仅大区域）' && window.__esriTopoLayer__) return L.layerGroup([window.__esriTopoLayer__]);
  if (window.__osmDeLayer__) return L.layerGroup([window.__osmDeLayer__]);
  return L.layerGroup([L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', { maxZoom: 19 })]);
}

function cssVar(name) {
  try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch { return ''; }
}

function ensureBoundaryDocs() {
  if (docsPromise) return docsPromise;
  docsPromise = fetch('./data/china-border-lines.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => { linesDoc = b; return true; })
    .catch(() => false);
  return docsPromise;
}

export function renderBoundaryOverlay() {
  if (!ctx || !ctx.map) return;
  const mode = boundaryOverlayMode(activeSel);
  if (!boundaryLayerGroup) {
    if (!ctx.map.getPane('boundary-correct-pane')) {
      ctx.map.createPane('boundary-correct-pane');
      ctx.map.getPane('boundary-correct-pane').style.zIndex = 360;
      ctx.map.getPane('boundary-correct-pane').style.pointerEvents = 'none';
    }
    boundaryLayerGroup = ctx.L.layerGroup([], { pane: 'boundary-correct-pane' });
  }
  boundaryLayerGroup.clearLayers();
  if (mode === 'native') {
    if (ctx.map.hasLayer(boundaryLayerGroup)) ctx.map.removeLayer(boundaryLayerGroup);
    return;
  }
  // 方案 2A：境外源只画标准国界/海岸线实线与南海十段线原样短实线，不铺陆地色块
  if (linesDoc) {
    const borderLine = ctx.L.geoJSON(linesDoc, {
      filter: (f) => f.properties && f.properties.kind === 'land-border',
      interactive: false, pane: 'boundary-correct-pane',
      style: { color: cssVar('--brand'), weight: 2, opacity: 0.92, fill: false },
    });
    const dashLines = ctx.L.geoJSON(linesDoc, {
      filter: (f) => f.properties && f.properties.kind === 'dash',
      interactive: false, pane: 'boundary-correct-pane',
      style: { color: cssVar('--brand'), weight: 1.8, opacity: 0.95, fill: false },
    });
    boundaryLayerGroup.addLayer(borderLine);
    boundaryLayerGroup.addLayer(dashLines);
  }
  if (!ctx.map.hasLayer(boundaryLayerGroup)) ctx.map.addLayer(boundaryLayerGroup);
}

export function setRegion(reg, opts = {}) {
  if (!ctx || !ctx.map) return false;
  const nextReg = reg === 'cn' && cnRegionEnabled ? 'cn' : 'world';
  const sel = opts.base || selectedLayer(nextReg);
  if (!opts.force && nextReg === activeReg && sel === activeSel && activeLayerGroup && ctx.map.hasLayer(activeLayerGroup)) return false;

  for (const dispose of tdtRetryCleanups) { try { dispose(); } catch { /* ignore */ } }
  tdtRetryCleanups = [];
  const nextGroup = buildTileLayer(nextReg, sel);
  anchorView(isGcjBasemap(sel)); // datum 补偿保持地面中心不动
  if (activeLayerGroup && ctx.map.hasLayer(activeLayerGroup)) ctx.map.removeLayer(activeLayerGroup);
  if (!activeLayerGroup && window.__worldBase__ && ctx.map.hasLayer(window.__worldBase__)) {
    try { ctx.map.removeLayer(window.__worldBase__); } catch { /* ignore */ }
  }
  ctx.map.addLayer(nextGroup);
  activeLayerGroup = nextGroup;
  activeReg = nextReg;
  activeSel = sel;
  if (nextReg === 'cn') cnSel = sel; else worldSel = sel;
  window.__cnSel__ = cnSel;
  window.__worldSelName__ = worldSel;
  window.__worldBase__ = nextGroup;
  saveSel();

  renderBoundaryOverlay();
  renderFabPopContent();
  try { window.dispatchEvent(new CustomEvent('niuma-basemap-changed', { detail: { region: activeReg, sel: activeSel, datum: projector.getMapDatum() } })); } catch { /* ignore */ }

  if (!opts.silent && ctx.toast) {
    const label = (basemapOptionsForRegion(nextReg).find((o) => o.key === sel) || {}).label || sel;
    ctx.toast('已切换到底图：' + label);
  }
  return true;
}

export function selectBasemap(selName) {
  const group = groupOfBasemap(selName);
  const ok = setRegion(group, { base: selName, silent: false });
  // 手动点底图切换：setRegion 不隐式刷图针，由这里显式刷一次（保证 datum 翻转后图针同步重投影）
  if (ok && ctx && typeof ctx.refreshMarkers === 'function') ctx.refreshMarkers();
  closeFabPop('picked');
  return ok ? { region: activeReg, sel: activeSel } : null;
}

export function getActiveBasemapInfo() {
  return {
    region: activeReg, sel: activeSel, datum: projector.getMapDatum(),
    options: basemapOptionsForRegion(activeReg),
    attribution: attributionForBasemap(activeSel),
    overlayMode: boundaryOverlayMode(activeSel),
  };
}

export function syncRegionBasemap(region) {
  if (!ctx || !ctx.map) return;
  if (!region || !region.basemap) { autoRegion(); return; }
  const target = region.basemap === 'cn' && cnRegionEnabled ? 'cn' : 'world';
  if (setRegion(target, { silent: true }) && ctx.refreshMarkers) ctx.refreshMarkers();
}

export function autoRegionForLens(lensCountry, targetMapCenter = null, opts = {}) {
  if (!ctx || !ctx.map) return false;
  const c = targetMapCenter && Number.isFinite(targetMapCenter.lat) ? targetMapCenter : ctx.map.getCenter();
  const [wLat, wLon] = projector.fromMap(c.lat, c.lng, 'wgs84');
  const lc = lensCountry || (ctx.getLensCountry ? ctx.getLensCountry() : '全部');
  const target = decideBasemapRegion({
    lensCountry: lc,
    centerLat: wLat, centerLon: wLon,
    pointInChinaFn: pointInChina,
    cnRegionEnabled,
  });
  if (target !== activeReg) {
    const switched = setRegion(target, { silent: true });
    if (switched && opts.renderMarkers !== false && ctx.refreshMarkers) ctx.refreshMarkers();
    return switched;
  }
  return false;
}

function autoRegion() {
  if (autoPanGuard) return false; // anchorView setView 触发同步/异步 moveend 防重入
  if (ctx && typeof ctx.isAutoBasemapOnPanEnabled === 'function' && !ctx.isAutoBasemapOnPanEnabled()) return false;
  autoPanGuard = true;
  try { return autoRegionForLens(ctx.getLensCountry ? ctx.getLensCountry() : '全部', null, { renderMarkers: true }); }
  finally { autoPanGuard = false; }
}

function closeFabPop(reason = 'close') {
  if (!fabPopOpen) return;
  const stack = getAppOverlayStack(document);
  if (stack.isOpen(FAB_STACK_ID)) stack.close(FAB_STACK_ID, reason);
  else {
    fabPopOpen = false;
    if (popEl) popEl.hidden = true;
    if (fabBtn) fabBtn.classList.remove('is-on');
  }
}

function renderFabPopContent() {
  if (!popEl) return;
  const info = getActiveBasemapInfo();
  const optsHtml = info.options.map((o) =>
    `<button type="button" class="bm-opt${o.key === info.sel ? ' is-on' : ''}" data-bm-sel="${o.key}"><span>${o.label}</span><span class="bm-dot" aria-hidden="true"></span></button>`).join('');
  popEl.innerHTML = `<div class="bm-pop-title">底图切换（${info.region === 'cn' ? '中国区域' : '非中国区域'}）</div>${optsHtml}`;
}

function installBasemapFab() {
  const mapWrap = document.querySelector('.map-wrap') || ctx.map.getContainer().parentElement || ctx.map.getContainer();
  if (!mapWrap || fabEl) return;
  const stack = getAppOverlayStack(document);
  fabEl = document.createElement('div');
  fabEl.className = 'bm-fab-wrap';
  fabEl.setAttribute('data-bm-wrap', '1');
  fabBtn = document.createElement('button');
  fabBtn.type = 'button';
  fabBtn.className = 'bm-fab-btn';
  fabBtn.setAttribute('data-bm-fab', '1');
  fabBtn.setAttribute('aria-label', '切换底图');
  fabBtn.title = '底图';
  fabBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 12l9 5 9-5"/><path d="M3 16l9 5 9-5"/></svg>';
  popEl = document.createElement('div');
  popEl.className = 'bm-pop';
  popEl.setAttribute('data-bm-pop', '1');
  popEl.hidden = true;
  fabEl.append(fabBtn, popEl);
  mapWrap.appendChild(fabEl);
  renderFabPopContent();

  fabBtn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (fabPopOpen) { closeFabPop('toggle'); return; }
    renderFabPopContent();
    fabPopOpen = true;
    popEl.hidden = false;
    fabBtn.classList.add('is-on');
    stack.open({
      id: FAB_STACK_ID, modal: false, inPlace: true, el: popEl,
      onClose: () => {
        if (fabEl && popEl.parentNode !== fabEl) fabEl.appendChild(popEl);
        fabPopOpen = false; popEl.hidden = true; fabBtn.classList.remove('is-on');
      },
    });
  });
  popEl.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('[data-bm-sel]') : null;
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    const sel = t.getAttribute('data-bm-sel');
    selectBasemap(sel);
  });
  ctx.map.on('click', () => closeFabPop('map-click'));
  ctx.map.on('dragstart', () => closeFabPop('map-drag'));
}

export function countryOf(c) {
  return countryOfCity(c, '');
}

export function sortCities(cities) {
  const rk = { 中国: 0, 俄罗斯: 1, 哈萨克斯坦: 2, 其他: 3 };
  const order = ctx ? ctx.meta.cities : [];
  return [...cities].sort((a, b) => rk[countryOf(a)] - rk[countryOf(b)] || order.indexOf(a) - order.indexOf(b));
}

export const COUNTRY_STYLE = {
  俄罗斯: { color: '#B71C1C', flag: '🇷🇺' }, /* 设计门 L1 · 例外 · 国家标签色字典原常量保留 */
  哈萨克斯坦: { color: '#00796B', flag: '🇰🇿' },
  中国: { color: '#E65100', flag: '🇨🇳' },
  其他: { color: '#546E7A', flag: '🌍' },
};

export function initLayers(deps) {
  ctx = deps;
  const saved = loadSel();
  cnRegionEnabled = !ctx.regionIndex || ctx.regionIndex.single || ctx.regionIndex.isEnabled('cn');
  cnSel = saved.cn || DEFAULT_CN_BASEMAP;
  worldSel = saved.world || DEFAULT_WORLD_BASEMAP;
  window.__cnSel__ = cnSel;
  window.__worldSelName__ = worldSel;

  const { map } = ctx;
  projector.setMapDatum('wgs84');
  activeReg = 'world';
  activeSel = worldSel;
  map.on('moveend', autoRegion); // D1 自动切底图（autoRegion 内部检查 markerParams.autoBasemapOnPan 开关）

  installBasemapFab();

  void ensureBoundaryDocs().then(() => renderBoundaryOverlay());

  const c = map.getCenter();
  const initialTarget = decideBasemapRegion({
    lensCountry: ctx.getLensCountry ? ctx.getLensCountry() : '全部',
    centerLat: c.lat, centerLon: c.lng,
    pointInChinaFn: pointInChina, cnRegionEnabled,
  });
  activeReg = '__init__';
  setRegion(initialTarget, { silent: true });

  return {
    selectBasemap,
    getActiveBasemapInfo,
    setRegion,
    autoRegion,
    autoRegionForLens,
    pointInChina,
    closeBasemapPop: closeFabPop,
    destroy() {
      map.off('moveend', autoRegion);
      for (const dispose of tdtRetryCleanups) { try { dispose(); } catch { /* ignore */ } }
      tdtRetryCleanups = [];
      closeFabPop('destroy');
      if (boundaryLayerGroup && map.hasLayer(boundaryLayerGroup)) map.removeLayer(boundaryLayerGroup);
      if (fabEl) fabEl.remove();
      fabEl = null; popEl = null; fabBtn = null;
    },
  };
}
