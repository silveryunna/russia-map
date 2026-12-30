// 地图共享运行时上下文初值（由 map-context 在挂载时创建，所有子模块工厂共享同一 ctx 读写状态；import 零 DOM 副作用）
import * as L from 'leaflet';
import { getMapProjector } from '../../domain/map/projector.js';
import { createSelectionStore } from '../../domain/map/selection-store.js';
import { loadLensFilter } from '../../domain/map/lens-filter.js';
import { beaconClusterHtml } from './beacon-html.js';

export function createMapContext() {
  const ctx = {};
  ctx.mapProjector = getMapProjector();
  ctx.CITY_FALLBACK = '#546570';
  ctx.REGION_STYLE = {
  ru: { flag: '🇷🇺', color: 'var(--region-ru)' },
  kz: { flag: '🇰🇿', color: 'var(--region-kz)' },
  ge: { flag: '🇬🇪', color: 'var(--region-ge)' },
  cn: { flag: '🇨🇳', color: 'var(--region-cn)' },
  other: { flag: '📍', color: 'var(--region-other)' },
};
  ctx.LIFE_CATS = [
  ['美食', ['餐厅/咖啡']],
  ['住宿', ['酒店/旅馆']],
  ['交通', ['机场', '地铁站', '交通枢纽', '水上巴士']],
];
  ctx.momentCache = new Map();
  ctx.state = {
  tab: 'points',          // points | routes | life
  city: '全部',
  query: '',
  region: '',             // 板块筛选：'' = 全部启用板块
  collapsed: new Set(),   // 'region:名' | '市||群' | 'life:市' | 'rg:市' | '__pending'
  opened: new Set(),      // 'city:名'（城市默认折叠，点开进这里）
  catFilter: new Set(),   // 分类筛选（多选 = 并集）
  facetFilter: new Set(), // 受控 Facet 筛选（多选 = 并集；与分类取交集）
  tagsExpanded: false,
  citiesExpanded: false,
  selected: null,         // 选中点位 id（弹窗/高亮行）
  highlight: null,        // { type:'city'|'cluster', value, city? }
  routeId: null,
  sortBy: 'default',      // default | distance（定位后可用）
  myLoc: null,            // 定位到的当前位置 L.LatLng（WGS 原始值，绘制时过 mapProjector.toMap()）
  myAcc: null,            // 定位精度（米）
  checked: new Set(),     // 打卡 v2：id 集合（见下初始化）
};
  ctx.points = [];
  ctx.regionIndex = null;
  ctx.routes = [];
  ctx.meta = { cities: [], cityColors: {} };
  ctx.pointByName = new Map();
  ctx.pointById = new Map();
  ctx.map = undefined;
  ctx.routesGroup = undefined;
  ctx.miniCards = null;
  ctx.detailPresenter = null;
  ctx.mapOverlayStack = null;
  ctx.mapMobileShell = null;
  ctx.checkinArm = null;
  ctx.checkinArmView = null;
  ctx.mapLensState = loadLensFilter(null);
  ctx.mapLensPred = null;
  ctx.focusExemptPid = null; // ?pid= 深链临时豁免点位 id（不入持久化、不改 map.filter.v1，详情关闭即清空）
  ctx.selectionStore = createSelectionStore(null);
  ctx.visitRepo = null;
  ctx.markerById = new Map();
  ctx.markerRecords = new Map();
  ctx.lastMarkerDatum = 'wgs84';
  ctx.lastRouteLayerKey = null;
  ctx.routePolyline = null;
  ctx.lastMarkersMode = 'points';
  ctx.groupByPoint = new Map();
  ctx.iconMakerById = new Map();
  ctx.regionGroups = new Map();
  ctx.suppressFit = false;
  ctx.lastFitKey = '';
  ctx.geoPoints = () => ctx.points.filter(p => !p.pending);
  ctx.pendingPoints = () => ctx.points.filter(p => p.pending);
  ctx.currentRoute = () => ctx.routes.find(r => r.id === ctx.state.routeId) || null;
  ctx.sbBody = () => document.getElementById('sb-body');
  ctx.sbViewMode = 'tree';
  try { ctx.pinCoatingMode = localStorage.getItem('map.pinCoating.v1') || 'category'; } catch { ctx.pinCoatingMode = 'category'; }
  ctx.layersApi = null;
  ctx.gpxToolbox = null;
  ctx.trackCalendar = null;
  ctx.mapBottomTools = null;
  ctx.commitLensFilter = null;
  ctx.taxRuntime = null;
  ctx.taxCloud = null;
  ctx.BEACON_ICON_SIZE = [38, 38];
  ctx.beaconDivIcon = (html) => L.divIcon({ className: '', html, iconSize: ctx.BEACON_ICON_SIZE, iconAnchor: [ctx.BEACON_ICON_SIZE[0] / 2, ctx.BEACON_ICON_SIZE[1] / 2] });
  ctx.CLUSTER_OPTS = {
  maxClusterRadius: 35,
  disableClusteringAtZoom: 12,
  showCoverageOnHover: false,
  chunkedLoading: true,
  iconCreateFunction: (cluster) => L.divIcon({
    className: '',
    html: beaconClusterHtml(cluster.getChildCount()),
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  }),
};
  ctx.runArmedBusy = false;
  ctx.kbdIdx = -1;
  ctx.mountPromise = null;
  return ctx;
}

