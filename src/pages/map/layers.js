// 底图图层统一控制器 BasemapController（V3 瓦片大一统：全站唯一底图图层写入口）
// 铁律：
//  - 全站只有本模块负责底图瓦片图层的创建与挂载/卸载（map-map-init.js 不再私建 OSM/Esri 图层、不再写 window.__worldBase__ 全局图层变量）；
//  - 所有瓦片图层实例统一由 OfflineTileLayer 创建（本地缓存优先、未命中浏览器原生网络栈直连真实公网 URL、失败真 tileerror + errorTileUrl + 抖动退避重试）；
//  - setRegion 只负责原子替换瓦片图层组、datum 锚定与国界矫正层渲染，绝不私自调用 refreshMarkers（渲染次数由统一调用方收口）；
//  - 任何时刻地图上最多只有一个底图图层组（先移除旧组再挂新组，杜绝双底图叠层互相遮盖）；
//  - 国产持证底图（高德/腾讯/天地图）零国界遮罩；OSM/Esri（含中国组手动 OSM）画标准国界实线 + 十段线 10 段短线（2A 合规）；
//  - 3A：底图弹层与桌面/手机波轮互斥关闭（开一个自动关另一个，永不叠罗汉）。
import './layers-fab.css';
import { getMapProjector, projectBetween } from '../../domain/map/projector.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { countryOfCity } from '../../domain/map/lens-filter.js';
import { isLocalBundleOrigin, getServerOrigin } from '../../shared/native-env.js';
import {
  CN_OPTIONS, WORLD_OPTIONS, DEFAULT_CN_BASEMAP, DEFAULT_WORLD_BASEMAP,
  isGcjBasemap, groupOfBasemap, boundaryOverlayMode, basemapOptionsForRegion, decideBasemapRegion,
} from '../../domain/map/basemap-policy.js';
import { getBasemapSpec, runtimeLeafletUrl } from '../../domain/map/basemap-catalog.js';
import { createOfflineTileLayer } from './offline-tile-layer.js';
import { getBrowseCacheQueue, getTileStore } from '../../client/offline/tile-store.js';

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
const FAB_STACK_ID = 'basemap-fab-pop';
export const DESK_LENS_STACK_ID = 'desk-lens-panel';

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
  if (prevDatum === nextDatum || !ctx || !ctx.map) return;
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

// 纯函数：根据 lens 国家与 WGS 中心决定初始底图区域、所选图层与目标 datum（启动一次成形复用，杜绝先莫斯科再跳目标）
export function resolveInitialBasemap({ lensCountry = '全部', centerLatWgs = 39.9, centerLonWgs = 116.4, cnSelVal = DEFAULT_CN_BASEMAP, worldSelVal = DEFAULT_WORLD_BASEMAP, cnEnabled = true } = {}) {
  const region = decideBasemapRegion({ lensCountry, centerLat: centerLatWgs, centerLon: centerLonWgs, pointInChinaFn: pointInChina, cnRegionEnabled: cnEnabled });
  const sel = region === 'cn' ? (cnSelVal || DEFAULT_CN_BASEMAP) : (worldSelVal || DEFAULT_WORLD_BASEMAP);
  return { region, sel, datum: isGcjBasemap(sel) ? 'gcj02' : 'wgs84' };
}

// 统一瓦片图层工厂：全部经 OfflineTileLayer 创建（从 BasemapCatalog 目录取模板与 maxNativeZoom）
export function buildOfflineLayerGroup(LRef, sel) {
  const spec = getBasemapSpec(sel) || getBasemapSpec(DEFAULT_WORLD_BASEMAP);
  const localBundle = isLocalBundleOrigin();
  const serverOrigin = getServerOrigin();
  const store = getTileStore();
  const autoQueue = getBrowseCacheQueue();
  const layers = spec.layers.map((sub) => {
    const leafletUrl = runtimeLeafletUrl(sub, { localBundle, serverOrigin });
    return createOfflineTileLayer(sub, leafletUrl, spec, {
      tileStore: store,
      autoCacheQueue: autoQueue,
      isAutoCacheEnabled: () => {
        try { return localStorage.getItem('nm-tile-autocache-v1') !== '0'; } catch { return true; }
      },
    });
  });
  return LRef.layerGroup(layers);
}

function buildTileLayer(sel) {
  return buildOfflineLayerGroup(ctx.L, sel);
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

  // 严格原子替换：先移除旧底图组，再挂新底图组——任何时刻地图上只有一个底图组，绝无叠层残留
  const prevGroup = activeLayerGroup;
  if (prevGroup && ctx.map.hasLayer(prevGroup)) ctx.map.removeLayer(prevGroup);
  activeLayerGroup = null;

  anchorView(isGcjBasemap(sel));
  const nextGroup = buildTileLayer(sel);
  ctx.map.addLayer(nextGroup);
  activeLayerGroup = nextGroup;
  activeReg = nextReg;
  activeSel = sel;
  if (nextReg === 'cn') cnSel = sel; else worldSel = sel;
  window.__cnSel__ = cnSel;
  window.__worldSelName__ = worldSel;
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
    attribution: (getBasemapSpec(activeSel) || {}).attribution || '',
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
  if (autoPanGuard) return false;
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
    // 3A 互斥：打开底图弹层前自动关闭桌面与手机波轮面板
    try { stack.close(DESK_LENS_STACK_ID, 'bm-open'); } catch { /* ignore */ }
    try { window.dispatchEvent(new CustomEvent('niuma-close-map-lens')); } catch { /* ignore */ }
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
    selectBasemap(t.getAttribute('data-bm-sel'));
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
  activeReg = '__init__';
  activeSel = selectedLayer('world');
  map.on('moveend', autoRegion); // D1 自动切底图（autoRegion 内部检查 markerParams.autoBasemapOnPan 开关）

  installBasemapFab();

  void ensureBoundaryDocs().then(() => renderBoundaryOverlay());

  const c = map.getCenter();
  const [wLat, wLon] = projector.fromMap(c.lat, c.lng, 'wgs84');
  const initialTarget = decideBasemapRegion({
    lensCountry: ctx.getLensCountry ? ctx.getLensCountry() : '全部',
    centerLat: wLat, centerLon: wLon,
    pointInChinaFn: pointInChina, cnRegionEnabled,
  });
  setRegion(initialTarget, { silent: true, force: true });

  return {
    selectBasemap,
    getActiveBasemapInfo,
    setRegion,
    autoRegion,
    autoRegionForLens,
    pointInChina,
    closeBasemapPop: closeFabPop,
    getActiveLayerGroup: () => activeLayerGroup,
    destroy() {
      map.off('moveend', autoRegion);
      closeFabPop('destroy');
      if (activeLayerGroup && map.hasLayer(activeLayerGroup)) map.removeLayer(activeLayerGroup);
      activeLayerGroup = null;
      if (boundaryLayerGroup && map.hasLayer(boundaryLayerGroup)) map.removeLayer(boundaryLayerGroup);
      if (fabEl) fabEl.remove();
      fabEl = null; popEl = null; fabBtn = null;
    },
  };
}
