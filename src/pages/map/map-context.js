// 地图共享运行时上下文初值（所有子模块工厂共享同一 ctx；模块 import 零 DOM 副作用，工厂内部初始化一次）
// 新「统一图层与标记引擎」：唯一筛选状态 mapFilterState + 图层开关 layerPrefs + 聚合参数 markerParams；
// 旧 state.city / state.tab / state.catFilter(Set) 等仅作侧栏兼容镜像，只由统一 syncFilterMirrors 派生写入。
import * as L from 'leaflet';
import { getMapProjector } from '../../domain/map/projector.js';
import { createSelectionStore } from '../../domain/map/selection-store.js';
import { loadLensFilter } from '../../domain/map/lens-filter.js';
import { sanitizeMapFilter, pickLensPersist } from '../../domain/map/layer-filter.js';
import { loadMarkerParams, loadLayerPrefs } from '../../domain/map/layer-registry.js';
import { createClusterEngine } from '../../domain/map/cluster-engine.js';

export function createMapContext() {
  const ctx = {};
  ctx.mapProjector = getMapProjector();
  ctx.CITY_FALLBACK = '#546570'; /* 设计门 L1 · 例外 · 信标兜底色 Leaflet 属性用 · 原行保留 */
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

  let initialLens = null;
  try { initialLens = loadLensFilter(localStorage); } catch { initialLens = loadLensFilter(null); }

  ctx.mapFilterState = sanitizeMapFilter({ ...initialLens, catFilter: [], facetFilter: [], lifeOnly: false, mode: 'explore', routeId: null });
  ctx.markerParams = loadMarkerParams(typeof localStorage !== 'undefined' ? localStorage : null);
  ctx.layerPrefs = loadLayerPrefs(typeof localStorage !== 'undefined' ? localStorage : null);

  ctx.state = {
    tab: 'points',          // 兼容镜像：points | routes | life（由 mapFilterState 派生）
    sbTab: 'points',        // 侧栏展示页签：points | routes | life（只控制侧栏列表内容，不改地图点位集合）
    city: '全部',           // 兼容镜像：由 mapFilterState.city 派生
    query: '',
    collapsed: new Set(),
    opened: new Set(),
    catFilter: new Set(),   // 兼容镜像 Set（侧栏 chips 组件读 Set）
    facetFilter: new Set(),
    tagsExpanded: false,
    citiesExpanded: false,
    selected: null,
    highlight: null,
    routeId: null,          // 兼容镜像：由 mapFilterState.routeId 派生
    sortBy: 'default',
    myLoc: null,
    myAcc: null,
    checked: new Set(),
  };
  ctx.points = [];
  ctx.regionIndex = null;
  ctx.routes = [];
  ctx.overlaysData = [];
  ctx.meta = { cities: [], cityColors: {} };
  ctx.pointByName = new Map();
  ctx.pointById = new Map();
  ctx.map = undefined;
  ctx.sceneRenderer = null;
  ctx.clusterEngine = createClusterEngine();
  ctx.sceneView = null;     // 最近一次统一筛选输出（computeMapView）
  ctx.sceneData = null;     // 最近一次引擎输出（nodes/paths/stats）
  ctx.miniCards = null;
  ctx.detailPresenter = null;
  ctx.mapOverlayStack = null;
  ctx.mapMobileShell = null;
  ctx.checkinArm = null;
  ctx.checkinArmView = null;
  ctx.mapLensState = pickLensPersist(ctx.mapFilterState); // 兼容镜像（只读派生）
  ctx.mapLensPred = null;
  ctx.selectionStore = createSelectionStore(null);
  ctx.visitRepo = null;
  ctx.markerById = new Map(); // 兼容索引：只登记当前真实上图的点位单针 marker（簇内不登记，绝不混入路线数字针）
  ctx.geoPoints = () => ctx.points.filter(p => !p.pending);
  ctx.pendingPoints = () => ctx.points.filter(p => p.pending);
  ctx.currentRoute = () => ctx.routes.find(r => r.id === ctx.mapFilterState.routeId) || null;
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
  ctx.beaconDivIcon = (html) => L.divIcon({ className: 'bc-pin-icon', html, iconSize: ctx.BEACON_ICON_SIZE, iconAnchor: [ctx.BEACON_ICON_SIZE[0] / 2, ctx.BEACON_ICON_SIZE[1] / 2] });
  ctx.runArmedBusy = false;
  ctx.kbdIdx = -1;
  ctx.mountPromise = null;
  return ctx;
}
