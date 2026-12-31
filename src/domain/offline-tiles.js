import { wgs2gcj } from './geo/coords.js';
import { getBasemapByProviderId } from './map/basemap-catalog.js';
import { compressCoordsToRuns, layerDownloadTemplate, formatDownloadTileUrl } from './offline/tile-grid.js';
// 行程离线瓦片打包规划（纯领域，不碰 DOM/storage/fetch，前后端与测试通用）
// 纪律：
// - 禁用 OSM 官方瓦片 tile.openstreetmap.org（其 Tile Usage Policy 明确禁止批量预下载），
//   只允许非官方社区镜像 OSM DE（tile.openstreetmap.de，境外）与官方天地图同源反代 /tdt/（国内）；
// - 硬上限 MAX_TRIP_TILES；未获持久化存储授权时由 packingOptionsForPersistence 降级到 300 块 / z12；
// - 按缩放级别从低到高装预算：先点位 ±1 邻域，再行程走廊中心线（跳过跨 group 与 >150km 长途段，避免航线拉直线烧预算），
//   最后走廊 ±1 补边；层内顺序确定、可复现；预算截断如实返回 truncated 与 totalCandidateCount。

export const MAX_TRIP_TILES = 1500;
export const FALLBACK_BUDGET = 300;
export const FALLBACK_MAX_ZOOM = 12;
export const MAX_CORRIDOR_KM = 150;
export const MAX_SEGMENT_STEPS = 300;
export const OFFLINE_TILE_SOURCE_IDS = ['tdt', 'osm-de'];
export const OFFLINE_TILE_SOURCE_LABELS = {
  tdt: '天地图（国内推荐）',
  'osm-de': 'OSM DE 世界底图（境外推荐）',
};

const EARTH_R_KM = 6371.0088;
const toRad = (d) => (d * Math.PI) / 180;

export function distanceKm(a, b) {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_R_KM * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** 持久化存储授权结果 → 打包参数（未授权降级，防系统清空间丢数据还白占流量） */
export function packingOptionsForPersistence(persistResult) {
  const granted = Boolean(persistResult && (persistResult.granted || persistResult.persisted));
  if (granted) return { budget: MAX_TRIP_TILES, maxZoom: 14, warning: '' };
  return {
    budget: FALLBACK_BUDGET,
    maxZoom: FALLBACK_MAX_ZOOM,
    warning: '未获浏览器持久化存储授权，已自动降级为小包（最多 300 块、最高 12 级）；清理浏览数据或空间不足时可能被回收',
  };
}

/** Web Mercator 经纬度 → 指定缩放级别的整数瓦片坐标（lat 截断到 ±85.05112878） */
export function lonLatToTile(lon, lat, z) {
  const zz = Math.max(0, Math.min(20, Math.floor(Number(z) || 0)));
  const n = 2 ** zz;
  const lonC = Math.max(-180, Math.min(180, Number(lon)));
  const latC = Math.max(-85.05112878, Math.min(85.05112878, Number(lat)));
  const fx = ((lonC + 180) / 360) * n;
  const sinLat = Math.sin(toRad(latC));
  const fy = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * n;
  return { x: Math.floor(fx), y: Math.floor(fy), fx, fy };
}

export function offlineTileUrl(source, z, x, y) {
  if (source === 'tdt') return `/tdt/DataServer?T=vec_w&x=${x}&y=${y}&l=${z}`;
  return `https://tile.openstreetmap.de/${z}/${x}/${y}.png`;
}

/** 与 SW message 拦截共用同一白名单口径：只允许 tile.openstreetmap.de 与同源 /tdt/，禁 OSM 官方与一切外站 */
export function isAllowedOfflineTileUrl(url, origin = '') {
  let u;
  try { u = new URL(url, origin || 'https://julyyunna.art'); } catch { return false; }
  if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') return false;
  if (u.hostname === 'tile.openstreetmap.de') return true;
  if (u.pathname.startsWith('/tdt/')) {
    if (!origin) return String(url).startsWith('/tdt/');
    try { return u.origin === new URL(origin).origin; } catch { return false; }
  }
  return false;
}

function normCoord(c) {
  if (!c || typeof c !== 'object') return null;
  const lat = Number(c.lat);
  const lon = Number(c.lon !== undefined ? c.lon : c.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, group: c.group !== undefined ? String(c.group) : '' };
}

/**
 * 规划行程离线瓦片 URL 列表。
 * coords: [{ lat, lon, group? }]，group 相同（或都为空且距离 ≤150km）才连走廊，避免跨城/跨国航段生成假走廊。
 */
export function planOfflineTiles(coords = [], {
  minZoom = 6, maxZoom = 14, budget = MAX_TRIP_TILES, source = 'osm-de',
} = {}) {
  const src = OFFLINE_TILE_SOURCE_IDS.includes(source) ? source : 'osm-de';
  const mz = Math.max(0, Math.min(16, Math.floor(Number(minZoom) || 0)));
  const xz = Math.max(mz, Math.min(16, Math.floor(Number(maxZoom) || mz)));
  const cap = Math.max(0, Math.min(MAX_TRIP_TILES, Math.floor(Number(budget) || 0)));
  const pts = (Array.isArray(coords) ? coords : []).map(normCoord).filter(Boolean);

  const urls = [];
  let remaining = cap;
  let truncated = false;
  let maxZoomIncluded = 0;
  let totalCandidateCount = 0;

  for (let z = mz; z <= xz; z++) {
    const pointSet = new Set();
    for (const p of pts) {
      const { x, y } = lonLatToTile(p.lon, p.lat, z);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) pointSet.add(`${x + dx},${y + dy}`);
      }
    }
    const corridorList = [];
    const corridorSet = new Set(pointSet);
    const addCorridor = (tx, ty) => {
      const k = `${tx},${ty}`;
      if (corridorSet.has(k)) return;
      corridorSet.add(k);
      corridorList.push([tx, ty]);
    };
    const frac = pts.map((p) => lonLatToTile(p.lon, p.lat, z));
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const sameGroup = a.group && b.group && a.group === b.group;
      if (!sameGroup && (!a.group || !b.group) && distanceKm(a, b) > MAX_CORRIDOR_KM) continue;
      if (!sameGroup && (a.group !== b.group)) continue;
      const fa = frac[i - 1], fb = frac[i];
      const span = Math.hypot(fb.fx - fa.fx, fb.fy - fa.fy);
      const steps = Math.min(MAX_SEGMENT_STEPS, Math.max(1, Math.ceil(span / 0.5)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        addCorridor(Math.floor(fa.fx + (fb.fx - fa.fx) * t), Math.floor(fa.fy + (fb.fy - fa.fy) * t));
      }
    }
    const extraList = [];
    const extraSet = new Set(corridorSet);
    for (const [tx, ty] of corridorList) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const k = `${tx + dx},${ty + dy}`;
          if (extraSet.has(k)) continue;
          extraSet.add(k);
          extraList.push([tx + dx, ty + dy]);
        }
      }
    }
    const ordered = [...pointSet].map((k) => k.split(',').map(Number)).concat(corridorList, extraList);
    totalCandidateCount += ordered.length;
    let takenHere = 0;
    for (const [x, y] of ordered) {
      if (remaining <= 0) break;
      urls.push(offlineTileUrl(src, z, x, y));
      remaining -= 1;
      takenHere += 1;
    }
    if (takenHere > 0) maxZoomIncluded = z;
    if (takenHere < ordered.length) truncated = true;
  }

  return {
    urls, tiles: urls.length, budget: cap, source: src,
    truncated, maxZoomIncluded, totalCandidateCount,
    minZoomUsed: maxZoomIncluded > 0 ? mz : 0,
  };
}


export const TRIP_TILE_SOURCE_IDS = ['tdt', 'osm-de', 'amap', 'tencent'];
export const TRIP_TILE_SOURCE_LABELS = {
  tdt: '天地图（含中文注记双层）',
  'osm-de': 'OpenStreetMap（OSM-DE）',
  amap: '高德地图（中文）',
  tencent: '腾讯地图（中文）',
};
const TRIP_SRC_TO_PROVIDER = { tdt: 'tianditu', 'osm-de': 'osm', amap: 'amap', tencent: 'tencent' };

/**
 * 行程离线瓦片统一规划器（同时服务 App 原生离线包与网页 IndexedDB 离线包，W1-Pro 单源）：
 *  - 网格按底图 datum 计算（高德/腾讯点位先 wgs2gcj 再算瓦片 x/y，与浏览请求网格一致）；
 *  - 天地图恒含 vec_w + cva_w 双层；预算按「总瓦片张数」并以「整格」为单位分配（纳入某格就把所有子层都纳入，绝不出现半层缺注记）；
 *  - 输出 runs / layers / items 三种形态：runs+layers 直接传给原生 startOfflinePack；items 直接供网页写 IndexedDB TileStore。
 */
export function planOfflineTileItems(coords = [], {
  source = 'tdt', minZoom = 6, maxZoom = 14, budget = 1200,
} = {}) {
  const src = TRIP_TILE_SOURCE_IDS.includes(source) ? source : 'tdt';
  const providerId = TRIP_SRC_TO_PROVIDER[src];
  const spec = getBasemapByProviderId(providerId);
  const mz = Math.max(0, Math.min(18, Math.floor(Number(minZoom) || 0)));
  const xz = Math.max(mz, Math.min(spec.maxNativeZoom || 16, Math.floor(Number(maxZoom) || mz)));
  const cap = Math.max(spec.layers.length, Math.floor(Number(budget) || 0));

  const ptsG = (Array.isArray(coords) ? coords : []).map(normCoord).filter(Boolean).map((p) => {
    const [gLa, gLo] = spec.datum === 'gcj02' ? wgs2gcj(p.lat, p.lon) : [p.lat, p.lon];
    return { lat: gLa, lon: gLo, group: p.group };
  });

  const ordered = [];
  for (let z = mz; z <= xz; z++) {
    const pointSet = new Set();
    for (const p of ptsG) {
      const { x, y } = lonLatToTile(p.lon, p.lat, z);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) pointSet.add(`${x + dx},${y + dy}`);
      }
    }
    const corridorList = [];
    const corridorSet = new Set(pointSet);
    const addCorridor = (tx, ty) => {
      const k = `${tx},${ty}`;
      if (corridorSet.has(k)) return;
      corridorSet.add(k);
      corridorList.push([tx, ty]);
    };
    const frac = ptsG.map((p) => lonLatToTile(p.lon, p.lat, z));
    for (let i = 1; i < ptsG.length; i++) {
      const a = ptsG[i - 1], b = ptsG[i];
      const sameGroup = a.group && b.group && a.group === b.group;
      if (!sameGroup && (!a.group || !b.group) && distanceKm(a, b) > MAX_CORRIDOR_KM) continue;
      if (!sameGroup && (a.group !== b.group)) continue;
      const fa = frac[i - 1], fb = frac[i];
      const span = Math.hypot(fb.fx - fa.fx, fb.fy - fa.fy);
      const steps = Math.min(MAX_SEGMENT_STEPS, Math.max(1, Math.ceil(span / 0.5)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        addCorridor(Math.floor(fa.fx + (fb.fx - fa.fx) * t), Math.floor(fa.fy + (fb.fy - fa.fy) * t));
      }
    }
    for (const [tx, ty] of corridorList) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          const k = `${tx + dx},${ty + dy}`;
          if (!corridorSet.has(k)) { corridorSet.add(k); corridorList.push([tx + dx, ty + dy]); }
        }
      }
    }
    const levelCells = [...pointSet].map((k) => k.split(',').map(Number)).concat(corridorList);
    for (const [x, y] of levelCells) ordered.push({ z, x, y });
  }

  const maxCells = Math.max(1, Math.floor(cap / spec.layers.length));
  const takenCells = ordered.slice(0, maxCells);
  const takenSet = new Set(takenCells.map((c) => `${c.z}:${c.x}:${c.y}`));
  const dedupCells = takenCells.filter((c, i) => {
    const k = `${c.z}:${c.x}:${c.y}`;
    if (!takenSet.has(k)) return false;
    takenSet.delete(k); // 第二次遇到同 key 时删掉返回 false（只保留首次）
    return true;
  });
  const layers = spec.layers.map((l) => ({
    layerKey: l.layerKey,
    tms: !!l.tms,
    subdomains: l.subdomains || null,
    downloadTemplate: layerDownloadTemplate(l),
  }));
  const items = [];
  let seq = 0;
  for (const c of dedupCells) {
    for (const ls of layers) {
      const url = formatDownloadTileUrl(ls.downloadTemplate, {
        layerKey: ls.layerKey, subdomains: ls.subdomains, z: c.z, x: c.x, yXyz: c.y, seq: seq++,
      });
      items.push({ layerKey: ls.layerKey, z: c.z, x: c.x, y: c.y, url });
    }
  }
  const runs = compressCoordsToRuns(dedupCells);
  let maxZoomIncluded = 0;
  for (const c of dedupCells) if (c.z > maxZoomIncluded) maxZoomIncluded = c.z;
  return {
    source: src, providerId: spec.providerId, provider: spec.providerId, datum: spec.datum,
    minZ: mz, maxZ: xz, maxZoomIncluded,
    cells: dedupCells.length,
    layers: layers.map((l) => l.layerKey),
    packLayers: layers,
    runs,
    items,
    totalTiles: items.length,
    totalCandidateCount: ordered.length,
    truncated: dedupCells.length < ordered.length,
  };
}
