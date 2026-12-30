// 离线瓦片网格与坐标纯模型（零 DOM/storage/时钟，Node 与浏览器共用）
// 铁律约定：瓦片库统一以标准 XYZ 坐标 (z, x, y) 存取（Web 墨卡托北纬 y 小、南纬 y 大）：
//  - 高德 / OSM / Esri / 天地图 URL 中的 y 参数本来就是 XYZ y；
//  - 腾讯瓦片 URL 的 y 参数是 TMS y（tms:true），下载器用 xyzToTmsY 转换后拼 URL，原生拦截器用同函数还原成 XYZ y 再入缓存库；
//  - 缓存库主键第一列是 layerKey（精确到单一图层与样式版本：高德统一进 amap:s7 桶，天地图底图与注记分两个桶），绝不把不同样式/图层的同坐标瓦片混存。

export const MERC_MAX_LAT = 85.05112878;
export const MAX_TILES_PER_PACK = 20000; // 单个离线包瓦片总张数硬上限（防一次误选全球 z18 把磁盘打爆）

export const OFFLINE_PROVIDERS = [
  { id: 'amap', label: '高德地图（中文）', layerKeys: ['amap:s7'], avgBytes: 20000 },
  { id: 'tencent', label: '腾讯地图（中文）', layerKeys: ['tencent'], avgBytes: 22000 },
  { id: 'tianditu', label: '天地图（底图+中文注记）', layerKeys: ['tdt:vec_w', 'tdt:cva_w'], avgBytes: 18000 },
  { id: 'osm', label: 'OpenStreetMap 原文', layerKeys: ['osm'], avgBytes: 18000 },
  { id: 'esri-street', label: 'Esri 英文街道', layerKeys: ['esri-street'], avgBytes: 22000 },
  { id: 'esri-topo', label: 'Esri 地形概览', layerKeys: ['esri-topo'], avgBytes: 24000 },
];

export function getOfflineProvider(providerId) {
  return OFFLINE_PROVIDERS.find((p) => p.id === providerId) || null;
}

export function layerKeysForProvider(providerId) {
  const p = getOfflineProvider(providerId);
  return p ? [...p.layerKeys] : [];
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

/** 经纬度包围盒 → 某缩放级别 XYZ 瓦片范围（自动纠正南北/东西顺序并夹紧到合法世界范围） */
export function tileRangeForZoom({ minLon, minLat, maxLon, maxLat }, z) {
  const lonA = Number(minLon), lonB = Number(maxLon);
  const laA = clampLat(Math.min(Number(minLat), Number(maxLat)));
  const laB = clampLat(Math.max(Number(minLat), Number(maxLat)));
  const west = Math.min(lonA, lonB), east = Math.max(lonA, lonB);
  const xMin = lon2x(west, z), xMax = lon2x(east, z);
  const yMin = lat2y(laB, z), yMax = lat2y(laA, z); // 北边界纬度高 → y 小
  const countX = xMax - xMin + 1, countY = yMax - yMin + 1;
  return { z, xMin, yMin, xMax, yMax, countX, countY, cells: countX * countY };
}

/** 估算一个离线包的瓦片总张数（含多图层）与预计占用字节 */
export function estimateTilesForRange({ minLon, minLat, maxLon, maxLat, minZ = 10, maxZ = 16 }, providerId = 'amap') {
  const layers = layerKeysForProvider(providerId);
  if (!layers.length) return { cells: 0, totalTiles: 0, estimatedBytes: 0, perZoom: [], layers };
  const z0 = Math.max(0, Math.floor(Number(minZ)));
  const z1 = Math.min(19, Math.floor(Number(maxZ)));
  if (!Number.isFinite(z0) || !Number.isFinite(z1) || z1 < z0 || z0 < 0) {
    return { cells: 0, totalTiles: 0, estimatedBytes: 0, perZoom: [], layers, error: '缩放级别范围不正确（需满足 0 ≤ 最小级别 ≤ 最大级别 ≤ 19）' };
  }
  const p = getOfflineProvider(providerId);
  const perZoom = [];
  let cells = 0;
  for (let z = z0; z <= z1; z++) {
    const r = tileRangeForZoom({ minLon, minLat, maxLon, maxLat }, z);
    cells += r.cells;
    perZoom.push({ z, countX: r.countX, countY: r.countY, tiles: r.cells * layers.length });
  }
  const totalTiles = cells * layers.length;
  const estimatedBytes = totalTiles * (p.avgBytes || 20000);
  const error = totalTiles > MAX_TILES_PER_PACK ? `预计 ${totalTiles.toLocaleString()} 张瓦片，超过单包上限 ${MAX_TILES_PER_PACK.toLocaleString()} 张；请缩小框选范围或降低最高缩放级别` : '';
  return { cells, totalTiles, estimatedBytes, perZoom, layers, ...(error ? { error } : {}) };
}

/** 下载源按 XYZ 生成上游真实瓦片 URL（seq 用于分散子域 0..3；layerKey 精确指定子图层） */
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

/** 字节数人性化格式化（纯函数） */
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
    partial: '部分完成', error: '出错停止', outdated: '待更新底图', outdated: '待更新底图', outdated: '待更新底图',
  }[status] || status || '未知';
}

export function offlineProviderLabel(providerId) {
  const p = getOfflineProvider(providerId);
  return p ? p.label : providerId;
}

/**
 * 按选定范围智能推荐默认缩放级别区间（纯函数）：
 *  - 先从高到低找「单级别总张数 ≤ budgetTiles」的最高级别作为 maxZ（默认预算约 6000 张 ≈ 120MB）；
 *  - 再在 [0, maxZ] 里找「从 minZ 到 maxZ 累计张数 ≤ budgetTiles*2」的最小 minZ（在预算内覆盖尽可能完整的缩放级别）；
 *  - 保证返回的区间 estimate.totalTiles 既不为 0、又一定不超过 MAX_TILES_PER_PACK 单包硬上限（开箱即可点开始）。
 */
export function suggestOfflineZoomRange(bounds, providerId = 'amap', budgetTiles = 6000) {
  const budget = Math.max(100, Math.floor(Number(budgetTiles) || 6000));
  let maxZ = 0;
  for (let z = 16; z >= 0; z--) {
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
