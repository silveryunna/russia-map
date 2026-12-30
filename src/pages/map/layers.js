// 底图图层方案（V2 收口版：无感底图小图标展开栏 + 波轮国家/自动规则驱动中国/非中国切换）
// 规则：
//  - 中国默认「高德」（GCJ-02 自动投影补偿），保留 高德 / 腾讯 / 天地图 / OSM 四项；非中国保留 原文 OSM / English 街道 / 地形概览 三项；
//  - 区域切换唯一由波轮国家（具体国家锁定 cn/world，「全部」按地图中心是否在法定中国疆域自动判定）+ 用户主动点底图栏决定，
//    不再保留「🌐 自动/非中国/中国」手动按钮，也不把手动区域模式持久锁死；
//  - 高德/腾讯为 GCJ-02 底图：激活时 Projector 维护 mapDatum='gcj02' 并经 anchorView 保持地面中心不动、图针原位重投影；
//  - 国界合规矫正层只在 OSM/Esri 境外瓦片底图上渲染（纯陆地矫正底色 + 标准国界实线 + 南海十段线原样短线，海域与国外不盖灰）；
//    国产持证底图（高德/腾讯/天地图）自带标准国界，零遮罩。
import './layers-fab.css';
import { getMapProjector, projectBetween } from '../../domain/map/projector.js';
import { rebuildOverlays } from './overlays.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import {
  CN_OPTIONS, WORLD_OPTIONS, DEFAULT_CN_BASEMAP, DEFAULT_WORLD_BASEMAP,
  isGcjBasemap, groupOfBasemap, boundaryOverlayMode, basemapOptionsForRegion, attributionForBasemap, decideBasemapRegion,
} from '../../domain/map/basemap-policy.js';

const projector = getMapProjector();
const toMap = (lat, lon) => projector.toMap(lat, lon);
const STORAGE_KEY = 'nm-layer-v2';
const LEGACY_STORAGE_KEY = 'nm-layer-v1';

let ctx = null; // { L, map, toast, refreshMarkers, meta, geoPoints, getLensCountry }
let cnRegionEnabled = true;
let activeReg = 'world';
let activeSel = DEFAULT_WORLD_BASEMAP;
let activeLayerGroup = null;
let cnSel = DEFAULT_CN_BASEMAP;
let worldSel = DEFAULT_WORLD_BASEMAP;
let boundaryLayerGroup = null;
let landDoc = null, linesDoc = null;
let docsPromise = null;
let fabEl = null, fabBtn = null, popEl = null;
let fabPopOpen = false;
const FAB_STACK_ID = 'basemap-fab-pop';

function loadSel() {
  try {
    localStorage.removeItem(LEGACY_STORAGE_KEY); // 旧键含手动 mode 锁与旧默认天地图，一次性清理退役
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return { cn: (s.cn || '').trim() || DEFAULT_CN_BASEMAP, world: (s.world || '').trim() || DEFAULT_WORLD_BASEMAP };
  } catch { return { cn: DEFAULT_CN_BASEMAP, world: DEFAULT_WORLD_BASEMAP }; }
}
function saveSel() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ cn: cnSel, world: worldSel })); } catch { /* ignore */ }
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

function buildTileLayer(groupKey, sel) {
  const L = ctx.L;
  if (groupKey === 'cn') {
    if (sel === '高德') return L.layerGroup([L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}', { subdomains: '1234', maxZoom: 19 })]);
    if (sel === '腾讯') return L.layerGroup([L.tileLayer('https://rt{s}.map.gtimg.com/realtimerender?z={z}&x={x}&y={y}&type=vector&style=0', { subdomains: '0123', maxZoom: 18, tms: true })]);
    if (sel === 'OSM') return L.layerGroup([L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', { maxZoom: 19 })]);
    return L.layerGroup([
      L.tileLayer('/tdt/DataServer?T=vec_w&x={x}&y={y}&l={z}', { maxZoom: 19 }),
      L.tileLayer('/tdt/DataServer?T=cva_w&x={x}&y={y}&l={z}', { maxZoom: 19 }),
    ]);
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
  docsPromise = Promise.all([
    fetch('./data/china-land-mask.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch('./data/china-border-lines.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  ]).then(([l, b]) => { landDoc = l; linesDoc = b; return true; });
  return docsPromise;
}

function renderBoundaryOverlay() {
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
    // 国产持证底图自带标准国界：零遮罩、零额外线层（且国外也不涂灰）
    if (ctx.map.hasLayer(boundaryLayerGroup)) ctx.map.removeLayer(boundaryLayerGroup);
    return;
  }
  // 境外 OSM/Esri 瓦片：陆地面矫正底色（仅陆地不盖海）+ 标准国界实线 + 十段线 10 段原始短实线
  if (landDoc) {
    const landLayer = ctx.L.geoJSON(landDoc, {
      interactive: false,
      pane: 'boundary-correct-pane',
      style: { stroke: false, fillColor: cssVar('--surface-sunken'), fillOpacity: 0.88, fillRule: 'nonzero' },
    });
    boundaryLayerGroup.addLayer(landLayer);
  }
  if (linesDoc) {
    const borderLine = ctx.L.geoJSON(linesDoc, {
      filter: (f) => f.properties && f.properties.kind === 'land-border',
      interactive: false, pane: 'boundary-correct-pane',
      style: { color: cssVar('--brand'), weight: 1.5, opacity: 0.9, fill: false },
    });
    const dashLines = ctx.L.geoJSON(linesDoc, {
      filter: (f) => f.properties && f.properties.kind === 'dash',
      interactive: false, pane: 'boundary-correct-pane',
      style: { color: cssVar('--brand'), weight: 1.6, opacity: 0.92, fill: false },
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

  const nextGroup = buildTileLayer(nextReg, sel);
  anchorView(isGcjBasemap(sel)); // 先切 datum 补偿，保持地面中心不动
  if (activeLayerGroup && ctx.map.hasLayer(activeLayerGroup)) ctx.map.removeLayer(activeLayerGroup);
  // 首次替换 map-map-init 初始 OSM 层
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
  saveSel(); // 只记忆每组选中的图层名，绝不写区域 mode 锁

  ctx.refreshMarkers();
  rebuildOverlays(ctx.L, ctx.map);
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
  setRegion(target, { silent: true });
}

export function autoRegionForLens(lensCountry, targetMapCenter = null) {
  if (!ctx || !ctx.map) return false;
  // GCJ 底图下地图中心数字在 GCJ 空间，先换回 WGS 再做国界判断；目标飞行中心可提前传入保证一次判准不二次翻转
  const c = targetMapCenter && Number.isFinite(targetMapCenter.lat) ? targetMapCenter : ctx.map.getCenter();
  const [wLat, wLon] = projector.fromMap(c.lat, c.lng, 'wgs84');
  const lc = lensCountry || (ctx.getLensCountry ? ctx.getLensCountry() : '全部');
  const target = decideBasemapRegion({
    lensCountry: lc,
    centerLat: wLat, centerLon: wLon,
    pointInChinaFn: pointInChina,
    cnRegionEnabled,
  });
  if (target !== activeReg) return setRegion(target, { silent: true });
  return false;
}

function autoRegion() {
  return autoRegionForLens(ctx.getLensCountry ? ctx.getLensCountry() : '全部', null);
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
        // OverlayStack 的 inPlace 关闭会把 inPlaceEl 从 DOM 移除；popEl 是常驻节点，此处重新挂回 fabEl 保证下次能再开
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

// 城市 → 国家分组与排序（供侧栏保留使用；已删除城市快跳控件，筛选统一由波轮承担）
export function countryOf(c) {
  return {
    '莫斯科': '俄罗斯',
    '莫斯科州/近郊': '俄罗斯',
    '圣彼得堡': '俄罗斯',
    '叶卡捷琳堡': '俄罗斯',
    '阿拉木图': '哈萨克斯坦',
    '哈尔滨': '中国',
    '伊宁': '中国',
    '三亚': '中国',
    '赛里木湖': '中国',
    '博乐': '中国',
    '阿拉山口': '中国',
    '霍尔果斯': '中国',
    '乌鲁木齐': '中国',
  }[c] || '其他';
}

export function sortCities(cities) {
  const rk = { 中国: 0, 俄罗斯: 1, 哈萨克斯坦: 2, 其他: 3 };
  const order = ctx ? ctx.meta.cities : [];
  return [...cities].sort((a, b) => rk[countryOf(a)] - rk[countryOf(b)] || order.indexOf(a) - order.indexOf(b));
}

export const COUNTRY_STYLE = {
  俄罗斯: { color: '#B71C1C', flag: '🇷🇺' },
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
  map.on('moveend', autoRegion);

  installBasemapFab();

  // 确保国界矫正层数据就绪后按当前底图模式绘制（首屏高德/国产底图则零遮罩）
  void ensureBoundaryDocs().then(() => renderBoundaryOverlay());

  // 初始区域：按当前波轮国家或地图中心自动判定并应用对应底图（首次强制应用中国默认高德或世界底图）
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
      closeFabPop('destroy');
      if (boundaryLayerGroup && map.hasLayer(boundaryLayerGroup)) map.removeLayer(boundaryLayerGroup);
      if (fabEl) fabEl.remove();
      fabEl = null; popEl = null; fabBtn = null;
    },
  };
}
