// 地图图层注册表与引擎参数模型（纯常量 + 纯函数，零 DOM/storage 全局，storage 由调用方注入）
// 设计目标：聚簇与非聚簇、各业务覆盖层全部由统一注册表声明；每个图层可独立开关，聚合参数集中可调可校验。

export const MARKER_PARAMS_KEY = 'map.markerParams.v1';
export const LAYER_PREFS_KEY = 'map.layerPrefs.v1';

export const MAP_LAYER_SPECS = [
  { key: 'places', title: '点位图针与聚合', sub: '景点/餐饮/住宿等信标；可独立关聚合', defaultEnabled: true, toggleable: true },
  { key: 'routes', title: '动线折线与站标', sub: '选中动线的连线与顺序编号站标', defaultEnabled: true, toggleable: true },
  { key: 'overlays', title: '城市航线与码头', sub: '水上巴士等线路与码头；跟随国家/城市筛选', defaultEnabled: true, toggleable: true },
  { key: 'tracks', title: 'GPX 与跑步轨迹显示', sub: '已加载到地图上的轨迹线（录制开关独立）', defaultEnabled: true, toggleable: true },
  { key: 'regionBounds', title: '板块辅助边界框', sub: '只看当前板块范围轮廓；不铺色块', defaultEnabled: false, toggleable: true },
  { key: 'myLocation', title: '我的定位蓝点', sub: '设备定位位置与精度圈', defaultEnabled: true, toggleable: true },
];

export const LAYER_SPEC_MAP = new Map(MAP_LAYER_SPECS.map((s) => [s.key, s]));

export const DEFAULT_MARKER_PARAMS = Object.freeze({
  v: 1,
  enabled: true,                    // 聚合总开关（关 → Noop 策略全量单针）
  radius: 35,                       // 聚合半径 px，范围 10..120
  maxZoom: 12,                      // 聚合截止级别：zoom >= 此值全部展开单针，范围 8..16
  minPoints: 2,                     // 成簇最少点数，范围 2..6
  anchorMode: 'representative',     // 'representative' 代表真实点位（不落海/不压线外）| 'centroid' 几何重心
  groupIsolation: 'none',           // 'none' 全图按距离自然聚合 | 'country' 按国家隔离聚合
  lowZoomMode: 'clusters',          // 'clusters' 普通聚合球 | 'city' 低缩放城市汇总球
  clusterClickMode: 'auto',         // 'auto' 能拆开就放大、拆不开弹列表 | 'zoom' 总是放大 | 'list' 弹簇内列表
  showClusterCards: false,          // 小卡开启时是否额外给簇画摘要文字卡（默认关，避免与簇圆盘重复）
  autoBasemapOnPan: true,           // D1 拍板默认打开：平移越境自动切中国/世界底图（面板可关）
});

const ANCHOR_MODES = new Set(['representative', 'centroid']);
const GROUP_ISOLATIONS = new Set(['none', 'country']);
const LOW_ZOOM_MODES = new Set(['clusters', 'city']);
const CLUSTER_CLICK_MODES = new Set(['auto', 'zoom', 'list']);

function clampInt(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function sanitizeMarkerParams(raw) {
  const base = { ...DEFAULT_MARKER_PARAMS };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const boolOr = (v, d) => (typeof v === 'boolean' ? v : d);
  return {
    v: 1,
    enabled: boolOr(raw.enabled, base.enabled),
    radius: clampInt(raw.radius, 10, 120, base.radius),
    maxZoom: clampInt(raw.maxZoom, 8, 16, base.maxZoom),
    minPoints: clampInt(raw.minPoints, 2, 6, base.minPoints),
    anchorMode: ANCHOR_MODES.has(raw.anchorMode) ? raw.anchorMode : base.anchorMode,
    groupIsolation: GROUP_ISOLATIONS.has(raw.groupIsolation) ? raw.groupIsolation : base.groupIsolation,
    lowZoomMode: LOW_ZOOM_MODES.has(raw.lowZoomMode) ? raw.lowZoomMode : base.lowZoomMode,
    clusterClickMode: CLUSTER_CLICK_MODES.has(raw.clusterClickMode) ? raw.clusterClickMode : base.clusterClickMode,
    showClusterCards: boolOr(raw.showClusterCards, base.showClusterCards),
    autoBasemapOnPan: boolOr(raw.autoBasemapOnPan, base.autoBasemapOnPan),
  };
}

export function sanitizeLayerPrefs(raw) {
  const out = {};
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  for (const spec of MAP_LAYER_SPECS) {
    out[spec.key] = typeof src[spec.key] === 'boolean' ? src[spec.key] : spec.defaultEnabled;
  }
  return out;
}

export function loadMarkerParams(storage) {
  try {
    const text = storage && typeof storage.getItem === 'function' ? storage.getItem(MARKER_PARAMS_KEY) : null;
    return sanitizeMarkerParams(text ? JSON.parse(text) : null);
  } catch {
    return sanitizeMarkerParams(null);
  }
}

export function saveMarkerParams(storage, params) {
  const clean = sanitizeMarkerParams(params);
  try { if (storage && typeof storage.setItem === 'function') storage.setItem(MARKER_PARAMS_KEY, JSON.stringify(clean)); } catch { /* 忽略配额异常 */ }
  return clean;
}

export function loadLayerPrefs(storage) {
  try {
    const text = storage && typeof storage.getItem === 'function' ? storage.getItem(LAYER_PREFS_KEY) : null;
    return sanitizeLayerPrefs(text ? JSON.parse(text) : null);
  } catch {
    return sanitizeLayerPrefs(null);
  }
}

export function saveLayerPrefs(storage, prefs) {
  const clean = sanitizeLayerPrefs(prefs);
  try { if (storage && typeof storage.setItem === 'function') storage.setItem(LAYER_PREFS_KEY, JSON.stringify(clean)); } catch { /* 忽略配额异常 */ }
  return clean;
}
