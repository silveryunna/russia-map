// 离线瓦片网格与坐标纯模型（零 DOM/storage/时钟，Node 与浏览器共用）
// 铁律约定：
//  - 瓦片库存坐标统一为标准 XYZ (z, x, y)（Web 墨卡托北 y 小南 y 大）：
//    · 在线 <img> 请求由 OfflineTileLayer 用 (layerKey, _getZoomForUrl(), coords.x, coords.y) 作为键；
//    · 腾讯在线 Leaflet tms:true 只在拼上游 URL 时把 y 翻为 TMS y，coords.y 与库内键保持 XYZ y；
//  - 瓦片网格编号必须与该瓦片源服务器的网格空间一致：高德/腾讯为 GCJ-02 数值网格，天地图/OSM/Esri 为 WGS84 网格；
//    离线包元数据 bbox 存 WGS84 供展示，但计算瓦片 (x,y) 前必须先按 providerGridDatum 做 bbox 采样转换（根治 T1 高级别偏 3~5 列）；
//  - layerKey 精确到单一图层桶（高德固定 amap:s7，天地图 vec_w/cva_w 分桶且打包永远两层一起，Esri street/topo 分桶）。

import { wgs2gcj } from '../geo/coords.js';
import { getBasemapByProviderId } from '../map/basemap-catalog.js';

export const MERC_MAX_LAT = 85.05112878;
export const MAX_TILES_PER_PACK = 20000; // 单个离线包瓦片总张数硬上限

export const OFFLINE_PROVIDERS = [
  { id: 'amap', label: '高德地图（中文）', layerKeys: ['amap:s7'], avgBytes: 20000, maxNativeZoom: 19, gridDatum: 'gcj02' },
  { id: 'tencent', label: '腾讯地图（中文）', layerKeys: ['tencent'], avgBytes: 22000, maxNativeZoom: 18, gridDatum: 'gcj02' },
  { id: 'tianditu', label: '天地图（底图+中文注记）', layerKeys: ['tdt:vec_w', 'tdt:cva_w'], avgBytes: 18000, maxNativeZoom: 18, gridDatum: 'wgs84' },
  { id: 'osm', label: 'OpenStreetMap 原文', layerKeys: ['osm'], avgBytes: 18000, maxNativeZoom: 19, gridDatum: 'wgs84' },
  { id: 'esri-street', label: 'Esri 英文街道', layerKeys: ['esri-street'], avgBytes: 22000, maxNativeZoom: 19, gridDatum: 'wgs84' },
  { id: 'esri-topo', label: 'Esri 地形概览', layerKeys: ['esri-topo'], avgBytes: 24000, maxNativeZoom: 19, gridDatum: 'wgs84' },
];

export function getOfflineProvider(providerId) {
  return OFFLINE_PROVIDERS.find((p) => p.id === providerId) || null;
}

export function layerKeysForProvider(providerId) {
  const p = getOfflineProvider(providerId);
  return p ? [...p.layerKeys] : [];
}

export function providerGridDatum(providerId) {
  const p = getOfflineProvider(providerId);
  return p && p.gridDatum === 'gcj02' ? 'gcj02' : 'wgs84';
}

export function providerMaxNativeZoom(providerId) {
  const p = getOfflineProvider(providerId);
  return (p && p.maxNativeZoom) || 19;
}

export function clampLat(lat) {
  const v = Number(lat);
  if (!Number.isFinite(v)) return 0;
  return Math.max(-MERC_MAX_LAT, Math.min(MERC_MAX_LAT, v));
}

export function lon2x(lon, z) {
  const n = 2 ** z;
  const x = Math.floor(((Number(lon) + 180) / 360) * n);
  return Math.max(0, Math.min(n - 1, x));
}

export function lat2y(lat, z) {
  const n = 2 ** z;
  const r = clampLat(lat) * Math.PI / 180;
  const y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
  return Math.max(0, Math.min(n - 1, y));
}

export function xyzToTmsY(y, z) {
  return (2 ** z - 1) - Number(y);
}

/** 经纬度包围盒（已在目标网格坐标空间内）→ 某缩放级别 XYZ 瓦片范围 */
export function tileRangeForZoom({ minLon, minLat, maxLon, maxLat }, z) {
  const lonA = Number(minLon), lonB = Number(maxLon);
  const laA = clampLat(Math.min(Number(minLat), Number(maxLat)));
  const laB = clampLat(Math.max(Number(minLat), Number(maxLat)));
  const west = Math.min(lonA, lonB), east = Math.max(lonA, lonB);
  const xMin = lon2x(west, z), xMax = lon2x(east, z);
  const yMin = lat2y(laB, z), yMax = lat2y(laA, z);
  const countX = xMax - xMin + 1, countY = yMax - yMin + 1;
  return { z, xMin, yMin, xMax, yMax, countX, countY, cells: countX * countY };
}

// 把 WGS84 bbox 采样（四角 + 四边中点）转换到目标瓦片源的网格坐标空间并取外接范围。
export function bboxToGridDatumBounds(bounds, datum = 'wgs84') {
  const lon0 = Math.min(Number(bounds.minLon), Number(bounds.maxLon));
  const lon1 = Math.max(Number(bounds.minLon), Number(bounds.maxLon));
  const lat0 = Math.min(Number(bounds.minLat), Number(bounds.maxLat));
  const lat1 = Math.max(Number(bounds.minLat), Number(bounds.maxLat));
  const samples = [
    [lat0, lon0], [lat0, lon1], [lat1, lon0], [lat1, lon1],
    [lat0, (lon0 + lon1) / 2], [lat1, (lon0 + lon1) / 2], [(lat0 + lat1) / 2, lon0], [(lat0 + lat1) / 2, lon1],
  ];
  let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
  for (const [la, lo] of samples) {
    const [ga, go] = datum === 'gcj02' ? wgs2gcj(la, lo) : [la, lo];
    minLon = Math.min(minLon, go); maxLon = Math.max(maxLon, go);
    minLat = Math.min(minLat, ga); maxLat = Math.max(maxLat, ga);
  }
  return { minLon, minLat, maxLon, maxLat };
}

/** 估算离线包张数/字节（内部已按 provider datum 换算网格并按 maxNativeZoom 夹紧级别） */
export function estimateTilesForRange({ minLon, minLat, maxLon, maxLat, minZ = 10, maxZ = 16 }, providerId = 'amap') {
  const layers = layerKeysForProvider(providerId);
  if (!layers.length) return { cells: 0, totalTiles: 0, estimatedBytes: 0, perZoom: [], layers };
  const rawMin = Math.floor(Number(minZ)), rawMax = Math.floor(Number(maxZ));
  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax) || rawMin < 0 || rawMin > rawMax || rawMin > 19) {
    return { cells: 0, totalTiles: 0, estimatedBytes: 0, perZoom: [], layers, error: '缩放级别范围不正确（需满足 0 ≤ 最小级别 ≤ 最大级别）' };
  }
  const p = getOfflineProvider(providerId);
  const nativeCap = (p && p.maxNativeZoom) || 19;
  const z0 = Math.min(nativeCap, rawMin), z1 = Math.min(nativeCap, rawMax);
  if (z0 > z1) {
    return { cells: 0, totalTiles: 0, estimatedBytes: 0, perZoom: [], layers, error: `该底图最高支持 z${nativeCap}，请调整级别区间` };
  }
  const gridBounds = bboxToGridDatumBounds({ minLon, minLat, maxLon, maxLat }, providerGridDatum(providerId));
  const perZoom = [];
  let cells = 0;
  for (let z = z0; z <= z1; z++) {
    const r = tileRangeForZoom(gridBounds, z);
    cells += r.cells;
    perZoom.push({ z, countX: r.countX, countY: r.countY, tiles: r.cells * layers.length });
  }
  const totalTiles = cells * layers.length;
  const estimatedBytes = totalTiles * (p.avgBytes || 20000);
  const error = totalTiles > MAX_TILES_PER_PACK ? `预计 ${totalTiles.toLocaleString()} 张瓦片，超过单包上限 ${MAX_TILES_PER_PACK.toLocaleString()} 张；请缩小框选范围或降低最高缩放级别` : '';
  return { cells, totalTiles, estimatedBytes, perZoom, layers, minZ: z0, maxZ: z1, maxZAdjusted: rawMax > nativeCap, gridBounds, ...(error ? { error } : {}) };
}

/** 旧版直接 URL 构造函数（保留签名兼容既有测试与工具；新离线计划统一走 buildOfflinePackPlan + formatDownloadTileUrl） */
export function buildUpstreamTileUrl(layerKey, z, x, y, seq = 0) {
  const s = Math.abs(Number(seq) || 0);
  if (layerKey === 'amap' || layerKey === 'amap:s7') {
    const sub = 1 + (s % 4);
    return `https://webrd0${sub}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x=${x}&y=${y}&z=${z}`;
  }
  if (layerKey === 'tencent') {
    const sub = s % 4;
    const tmsY = xyzToTmsY(y, z);
    return `https://rt${sub}.map.gtimg.com/realtimerender?z=${z}&x=${x}&y=${tmsY}&type=vector&style=0`;
  }
  if (layerKey === 'tdt:vec_w' || layerKey === 'tdt:cva_w') {
    const t = layerKey === 'tdt:vec_w' ? 'vec_w' : 'cva_w';
    return `https://julyyunna.art/tdt/DataServer?T=${t}&x=${x}&y=${y}&l=${z}`;
  }
  if (layerKey === 'osm') {
    return `https://tile.openstreetmap.de/${z}/${x}/${y}.png`;
  }
  if (layerKey === 'esri-street') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`;
  }
  if (layerKey === 'esri-topo') {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`;
  }
  throw new Error('未知离线瓦片图层：' + layerKey);
}

/** 把任意瓦片坐标列表 [{z,x,y}] 压缩为确定性行游程区间 [[z, y, xStart, xEnd], ...]（紧凑 JSON，几 KB 表达数万格） */
export function compressCoordsToRuns(coords = []) {
  const byZY = new Map();
  for (const c of coords || []) {
    const z = Math.floor(Number(c && c.z)), x = Math.floor(Number(c && c.x)), y = Math.floor(Number(c && c.y));
    if (!Number.isFinite(z) || !Number.isFinite(x) || !Number.isFinite(y) || z < 0 || x < 0 || y < 0) continue;
    const k = `${z}:${y}`;
    if (!byZY.has(k)) byZY.set(k, new Set());
    byZY.get(k).add(x);
  }
  const runs = [];
  const sortedKeys = [...byZY.keys()].sort((a, b) => {
    const [az, ay] = a.split(':').map(Number), [bz, by] = b.split(':').map(Number);
    return az !== bz ? az - bz : ay - by;
  });
  for (const k of sortedKeys) {
    const [z, y] = k.split(':').map(Number);
    const xs = [...byZY.get(k)].sort((a, b) => a - b);
    let start = xs[0], prev = xs[0];
    for (let i = 1; i <= xs.length; i++) {
      const cur = xs[i];
      if (cur === prev + 1) { prev = cur; continue; }
      runs.push([z, y, start, prev]);
      start = cur; prev = cur;
    }
  }
  return runs;
}

export function runsCellCount(runs = []) {
  let n = 0;
  for (const r of runs || []) {
    if (Array.isArray(r) && r.length >= 4) n += Math.max(0, Number(r[3]) - Number(r[2]) + 1);
  }
  return n;
}

export function layerDownloadTemplate(layer, { serverOrigin = 'https://julyyunna.art' } = {}) {
  if (layer.layerKey.startsWith('tdt:')) {
    const origin = String(serverOrigin || 'https://julyyunna.art').replace(/\/+$/, '');
    return `${origin}/tdt/DataServer?T=${layer.layerKey.slice(4)}&x={x}&y={y}&l={z}`;
  }
  return layer.downloadTemplate;
}

/** 显式占位符渲染瓦片下载 URL（{z} {x} {y} {yXyz} {yTms} {s}）：{y} 恒为 XYZ y，腾讯模板用 {yTms} 明确翻转 */
export function formatDownloadTileUrl(template, { layerKey = '', subdomains = null, z, x, yXyz, seq = 0, serverOrigin = 'https://julyyunna.art' } = {}) {
  const sIdx = Math.abs(Number(seq) || 0);
  const sub = Array.isArray(subdomains) && subdomains.length
    ? subdomains[sIdx % subdomains.length]
    : (layerKey.startsWith('amap') ? String(1 + (sIdx % 4)) : String(sIdx % 4));
  const yTms = xyzToTmsY(yXyz, z);
  const map = { z: String(z), x: String(x), y: String(yXyz), yXyz: String(yXyz), yTms: String(yTms), s: sub };
  const filled = String(template).replace(/\{(z|x|y|yXyz|yTms|s)\}/g, (m, k) => map[k]);
  if (serverOrigin && !filled.startsWith('http')) return `${String(serverOrigin).replace(/\/+$/, '')}${filled}`;
  return filled;
}

/**
 * 离线包统一规划器（F1：JS 算精确清单，原生只做下载执行器）：
 * 输出可直接传给原生 startOfflinePack 的 { provider, layers, runs, minZ, maxZ, minLon..., cells, totalTiles }。
 */
export function buildOfflinePackPlan(draft, providerId = 'amap', opts = {}) {
  const est = estimateTilesForRange(draft, providerId);
  if (est.error) return { error: est.error, runs: [], layers: [] };
  const spec = getBasemapByProviderId(providerId);
  if (!spec) return { error: '未知离线底图类型', runs: [], layers: [] };
  const gridBounds = est.gridBounds;
  const coords = [];
  for (let z = est.minZ; z <= est.maxZ; z++) {
    const r = tileRangeForZoom(gridBounds, z);
    for (let x = r.xMin; x <= r.xMax; x++) for (let y = r.yMin; y <= r.yMax; y++) coords.push({ z, x, y });
  }
  const runs = compressCoordsToRuns(coords);
  const layers = spec.layers.map((l) => ({
    layerKey: l.layerKey,
    tms: !!l.tms,
    subdomains: l.subdomains || null,
    downloadTemplate: layerDownloadTemplate(l, opts),
  }));
  const cells = runsCellCount(runs);
  return {
    providerId: spec.providerId,
    provider: spec.providerId,
    datum: spec.datum,
    minZ: est.minZ,
    maxZ: est.maxZ,
    maxZAdjusted: est.maxZAdjusted,
    minLon: Number(Number(draft.minLon).toFixed(6)), minLat: Number(Number(draft.minLat).toFixed(6)),
    maxLon: Number(Number(draft.maxLon).toFixed(6)), maxLat: Number(Number(draft.maxLat).toFixed(6)),
    cells,
    totalTiles: cells * layers.length,
    estimatedBytes: est.estimatedBytes,
    layers,
    runs,
  };
}

export function formatBytes(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '0 MB';
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(0)} KB`;
  if (v < 1024 * 1024 * 1024) return `${(v / (1024 * 1024)).toFixed(1)} MB`;
  return `${(v / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function offlinePackStatusLabel(status) {
  return {
    running: '下载中', queued: '排队中', paused: '已暂停', done: '已完成',
    partial: '部分完成', error: '出错停止', outdated: '待更新底图',
  }[status] || status || '未知';
}

export function offlineProviderLabel(providerId) {
  const p = getOfflineProvider(providerId);
  return p ? p.label : providerId;
}

export function suggestOfflineZoomRange(bounds, providerId = 'amap', budgetTiles = 6000) {
  const budget = Math.max(100, Math.floor(Number(budgetTiles) || 6000));
  const nativeCap = Math.min(16, providerMaxNativeZoom(providerId));
  let maxZ = 0;
  for (let z = nativeCap; z >= 0; z--) {
    const e = estimateTilesForRange({ ...bounds, minZ: z, maxZ: z }, providerId);
    if (e.totalTiles > 0 && e.totalTiles <= budget) { maxZ = z; break; }
  }
  const cap = Math.min(MAX_TILES_PER_PACK, budget * 2);
  const floorMin = maxZ >= 12 ? 8 : Math.max(0, maxZ - 6);
  let minZ = maxZ;
  let found = false;
  for (let z = floorMin; z <= maxZ; z++) {
    if (estimateTilesForRange({ ...bounds, minZ: z, maxZ }, providerId).totalTiles <= cap) { minZ = z; found = true; break; }
  }
  if (!found) {
    for (let z = 0; z < floorMin; z++) {
      if (estimateTilesForRange({ ...bounds, minZ: z, maxZ }, providerId).totalTiles <= cap) { minZ = z; break; }
    }
  }
  return { minZ, maxZ };
}
