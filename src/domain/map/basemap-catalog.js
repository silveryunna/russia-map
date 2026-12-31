// 全站瓦片底图目录唯一事实源（纯数据 + 纯函数，零 DOM/window/Leaflet 依赖，Node 可直接单测）。
// 解决旧问题：
//  1) 底图 URL 散落在 layers.js 与 map-map-init.js 两处，中国组与世界组 OSM 建两份实例、window.__worldBase__ 混用；
//  2) 天地图用相对路径 '/tdt/...' 在本地包 https://localhost 下变成手机本机死地址；
//  3) 离线包与在线浏览各写各的 URL/级别上限（天地图离线包曾允许 maxZ=19 下载不存在的瓦片，网页离线包漏打 cva_w 注记）。
// 约定：
//  - 目录 key 沿用界面与 localStorage['nm-layer-v2'] 既有中文 key（完全向后兼容已存偏好）；
//  - 每个子图层绑定精确缓存桶 layerKey（高德固定 amap:s7；天地图 vec_w/cva_w 两层原子绑定）；
//  - Leaflet 在线加载模板用标准 {x}/{y}/{z}（腾讯配 tms:true 由 Leaflet 翻转 y）；
//    离线包下载模板用显式 {x}/{yXyz}/{yTms}/{z}/{s}（由 formatDownloadTileUrl 渲染，与在线 URL 逐字节一致）；
//  - maxNativeZoom 表示瓦片源真实可用最高级别，配合 Leaflet maxNativeZoom 超界自动放大，不请求不存在的瓦片。

export const DEFAULT_SERVER_ORIGIN = 'https://julyyunna.art';

function tdtTemplates(sub) {
  const path = `/tdt/DataServer?T=${sub}&x={x}&y={y}&l={z}`;
  return {
    leafletUrl: path, // 在线浏览时若网页端同源由 layers 适配；本地包由 runtimeTileTemplate 拼绝对源
    downloadTemplate: `${DEFAULT_SERVER_ORIGIN}${path}`,
    layerKey: `tdt:${sub}`,
    tms: false,
    subdomains: null,
  };
}

export const BASEMAP_CATALOG = Object.freeze([
  Object.freeze({
    key: '高德', label: '高德地图', group: 'cn', providerId: 'amap', datum: 'gcj02', officialCn: true,
    maxNativeZoom: 19, maxZoom: 19,
    attribution: '© 高德地图',
    layers: Object.freeze([
      Object.freeze({
        layerKey: 'amap:s7', tms: false, subdomains: ['1', '2', '3', '4'],
        leafletUrl: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}',
        downloadTemplate: 'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}',
      }),
    ]),
  }),
  Object.freeze({
    key: '腾讯', label: '腾讯地图', group: 'cn', providerId: 'tencent', datum: 'gcj02', officialCn: true,
    maxNativeZoom: 18, maxZoom: 19,
    attribution: '© 腾讯地图（© 腾讯）',
    layers: Object.freeze([
      Object.freeze({
        layerKey: 'tencent', tms: true, subdomains: ['0', '1', '2', '3'],
        leafletUrl: 'https://rt{s}.map.gtimg.com/realtimerender?z={z}&x={x}&y={y}&type=vector&style=0',
        downloadTemplate: 'https://rt{s}.map.gtimg.com/realtimerender?z={z}&x={x}&y={yTms}&type=vector&style=0',
      }),
    ]),
  }),
  Object.freeze({
    key: '天地图', label: '天地图', group: 'cn', providerId: 'tianditu', datum: 'wgs84', officialCn: true,
    maxNativeZoom: 18, maxZoom: 19,
    attribution: '© 天地图（国家地理信息公共服务平台）',
    layers: Object.freeze([Object.freeze(tdtTemplates('vec_w')), Object.freeze(tdtTemplates('cva_w'))]),
  }),
  Object.freeze({
    key: 'OSM', label: 'OSM 原文', group: 'cn', providerId: 'osm', datum: 'wgs84', officialCn: false,
    maxNativeZoom: 19, maxZoom: 19,
    attribution: '© OpenStreetMap contributors · © OpenStreetMap.de',
    layers: Object.freeze([
      Object.freeze({
        layerKey: 'osm', tms: false, subdomains: null,
        leafletUrl: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
        downloadTemplate: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
      }),
    ]),
  }),
  Object.freeze({
    key: '当地原文 (OSM)', label: '原文 OSM', group: 'world', providerId: 'osm', datum: 'wgs84', officialCn: false,
    maxNativeZoom: 19, maxZoom: 19,
    attribution: '© OpenStreetMap contributors · © OpenStreetMap.de',
    layers: Object.freeze([
      Object.freeze({
        layerKey: 'osm', tms: false, subdomains: null,
        leafletUrl: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
        downloadTemplate: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
      }),
    ]),
  }),
  Object.freeze({
    key: 'English（推荐）', label: 'English 街道', group: 'world', providerId: 'esri-street', datum: 'wgs84', officialCn: false,
    maxNativeZoom: 19, maxZoom: 19,
    attribution: '© Esri · Source: Esri, HERE, Garmin, OpenStreetMap contributors',
    layers: Object.freeze([
      Object.freeze({
        layerKey: 'esri-street', tms: false, subdomains: null,
        leafletUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
        downloadTemplate: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      }),
    ]),
  }),
  Object.freeze({
    key: '中文概览（仅大区域）', label: '地形概览', group: 'world', providerId: 'esri-topo', datum: 'wgs84', officialCn: false,
    maxNativeZoom: 19, maxZoom: 19,
    attribution: '© Esri · Source: Esri, USGS, NOAA, Garmin, OpenStreetMap contributors',
    layers: Object.freeze([
      Object.freeze({
        layerKey: 'esri-topo', tms: false, subdomains: null,
        leafletUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
        downloadTemplate: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      }),
    ]),
  }),
]);

const BY_KEY = new Map(BASEMAP_CATALOG.map((b) => [b.key, b]));
const BY_PROVIDER = new Map([
  ['amap', BY_KEY.get('高德')],
  ['tencent', BY_KEY.get('腾讯')],
  ['tianditu', BY_KEY.get('天地图')],
  ['osm', BY_KEY.get('当地原文 (OSM)')],
  ['esri-street', BY_KEY.get('English（推荐）')],
  ['esri-topo', BY_KEY.get('中文概览（仅大区域）')],
]);

export function getBasemapSpec(selKey) {
  return BY_KEY.get(selKey) || null;
}

export function getBasemapByProviderId(providerId) {
  return BY_PROVIDER.get(providerId) || null;
}

export function isCatalogGcjBasemap(selKey) {
  const s = BY_KEY.get(selKey);
  return !!(s && s.datum === 'gcj02');
}

// 在线浏览用 Leaflet 模板：天地图在本地安装包（origin 为 https://localhost）必须用公网绝对源，
// 避免相对 /tdt/ 拼到 localhost 假地址（nginx 已放行 localhost Referer 与 CORS *，浏览器网络栈可直接拉取）。
export function runtimeLeafletUrl(layer, { localBundle = false, serverOrigin = DEFAULT_SERVER_ORIGIN } = {}) {
  if (layer.layerKey.startsWith('tdt:') && localBundle) {
    const origin = String(serverOrigin || DEFAULT_SERVER_ORIGIN).replace(/\/+$/, '');
    return `${origin}/tdt/DataServer?T=${layer.layerKey.slice(4)}&x={x}&y={y}&l={z}`;
  }
  return layer.leafletUrl;
}
