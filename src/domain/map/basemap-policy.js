// 底图与中国/非中国切换纯策略（零 DOM/storage/时钟）
// 拍板规则：
//  - 中国默认底图为「高德」（GCJ-02 自动投影补偿），保留 高德 / 腾讯 / 天地图 / OSM 四项可选；
//  - 非中国保留 当地原文 OSM / English 街道 / 中文概览地形 三项可选；
//  - 波轮选具体国家/城市 → 锁定对应中国（cn）/非中国（world）底图区域；波轮回「全部」→ 按地图中心是否在法定中国疆域内自动切换；
//  - 区域手动锁定按钮已退役：区域来源只由「波轮国家 + 自动规则」决定，不再存 localStorage mode 手动锁；
//  - 国界矫正层只在境外来源瓦片（OSM / Esri）上出现；国产持证底图（高德/腾讯/天地图）瓦片自带标准国界，零遮罩。

export const CN_OPTIONS = [
  { key: '高德', label: '高德地图', hint: '默认 · 中文道路地名' },
  { key: '腾讯', label: '腾讯地图', hint: '中文标注' },
  { key: '天地图', label: '天地图', hint: 'WGS84 官方底图' },
  { key: 'OSM', label: 'OSM 原文', hint: '境外源 · 带国界矫正' },
];

export const WORLD_OPTIONS = [
  { key: '当地原文 (OSM)', label: '原文 OSM', hint: 'OpenStreetMap 社区源' },
  { key: 'English（推荐）', label: 'English 街道', hint: 'Esri 英文街道图' },
  { key: '中文概览（仅大区域）', label: '地形概览', hint: 'Esri 地形晕渲底图' },
];

export const DEFAULT_CN_BASEMAP = '高德';
export const DEFAULT_WORLD_BASEMAP = '当地原文 (OSM)';

export function isGcjBasemap(selName) {
  return selName === '高德' || selName === '腾讯';
}

export function groupOfBasemap(selName) {
  return CN_OPTIONS.some((o) => o.key === selName) ? 'cn' : 'world';
}

/** 国产持证底图自带合规国界 → 零矫正遮罩；OSM/Esri 境外瓦片源 → 需要国界矫正层 */
export function isChineseOfficialBasemap(selName) {
  return selName === '高德' || selName === '腾讯' || selName === '天地图';
}

export function boundaryOverlayMode(selName) {
  return isChineseOfficialBasemap(selName) ? 'native' : 'correction';
}

export function basemapOptionsForRegion(reg) {
  return reg === 'cn' ? CN_OPTIONS : WORLD_OPTIONS;
}

export function attributionForBasemap(selName) {
  if (selName === '高德') return '© 高德地图';
  if (selName === '腾讯') return '© 腾讯地图（© 腾讯）';
  if (selName === '天地图') return '© 天地图（国家地理信息公共服务平台）';
  if (selName === 'English（推荐）') return '© Esri · Source: Esri, HERE, Garmin, OpenStreetMap contributors';
  if (selName === '中文概览（仅大区域）') return '© Esri · Source: Esri, USGS, NOAA, Garmin, OpenStreetMap contributors';
  return '© OpenStreetMap contributors · © OpenStreetMap.de';
}

/**
 * 决定当前应使用的底图区域（'cn' | 'world'）：
 *  - lensCountry 为具体非「全部」国家 → 中国锁 cn，非中国锁 world；
 *  - lensCountry 为「全部」/空 → 按地图中心点 pointInChina(lat,lng) 自动判定；
 *  - cnRegionEnabled 为 false 时永不返回 'cn'。
 */
export function decideBasemapRegion({ lensCountry = '全部', centerLat = null, centerLon = null, pointInChinaFn, cnRegionEnabled = true } = {}) {
  if (!cnRegionEnabled) return 'world';
  if (lensCountry && lensCountry !== '全部') return lensCountry === '中国' ? 'cn' : 'world';
  if (typeof pointInChinaFn === 'function' && Number.isFinite(centerLat) && Number.isFinite(centerLon)) {
    return pointInChinaFn(centerLat, centerLon) ? 'cn' : 'world';
  }
  return 'world';
}
