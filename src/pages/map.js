// 旅行地图页：点位聚合 + 国家/城市/点位群/点位四级侧栏 + ⭐高亮 + 搜索 + 定位 + 全屏
//   + 每日动线（可播放）+ 打卡 v2 + 评分体系 + 美食住行 + 中国/非中国图层方案
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet-geosearch/dist/geosearch.css';
import 'leaflet.fullscreen/dist/Control.FullScreen.css';
import { GeoSearchControl } from 'leaflet-geosearch';
import { FullScreen } from 'leaflet.fullscreen';
import '../shared/base.css';
import './map.css';
import '../shared/layout-wide.css';
import { installShortcuts } from '../shared/shortcuts.js';
import '../shared/leaflet-default-icon.js';
import { apiFetch } from '../shared/http.js';
import { installAppNav } from '../shared/app-nav.js';
import { showUndoToast } from '../shared/undo-toast.js';
import { getMapProjector } from '../domain/map/projector.js';
import { diffById, makePinSignature } from '../domain/map/marker-diff.js';

const mapProjector = getMapProjector();
import { categoryIdForPoint, getCategoryNode } from '../domain/taxonomy/registry.js';
import { resolveSubline, scoreFromRatings } from '../domain/map/callout.js';
import { createSelectionStore } from '../domain/map/selection-store.js';
import { createCheckinArmMachine } from '../domain/map/checkin-arm.js';
import { createCheckinArmView } from './map/checkin-arm-view.js';
import { createDetailPresenter } from './map/detail-presenter.js';
import { mountMapMobileShell } from './map/lens/mobile-shell.js';
import { createLensPredicate, loadLensFilter, reduceLensFilter } from '../domain/map/lens-filter.js';
import { readToken } from '../shared/auth-session.js';
import { getAppOverlayStack, installAppBackHandlers } from '../shared/ui/back-manager.js';
import { buildPinStyle } from '../domain/taxonomy/pin-style.js';
import { beaconPinHtml, beaconClusterHtml } from './map/beacon-html.js';
import { categoryBadgeForPoint, filterChipsHtml } from '../shared/category-badge.js';
import { matchCategoryAndFacets } from '../domain/taxonomy/facets.js';
import { bootstrapTaxonomySync } from '../shared/taxonomy/cloud-bootstrap.js';
import { createTaxonomyPersonalSyncController } from '../client/storage/entity-extensions.js';
import { taxonomyEditorMountHtml, mountTaxonomyEditor } from '../shared/taxonomy/editor-view.js';
import { installGpxToolboxEntry } from './map/track/entry-control.js';
import { installTrackCalendarEntry } from './map/track/calendar-entry.js';
import { ratingTabs, ratingBadges, validRatings } from './map/ratings.js';
import { installMiniCards } from './map/mini-cards.js';
import { cardFeedHtml } from './map/index-card-view.js';
import { initTheme, loadTheme } from '../shared/theme/runtime.js';
import { navLinks, navHref } from './map/nav.js';
import { drawOverlays, rebuildOverlays } from './map/overlays.js';
import { initPlayer, playRoute, stopPlay } from './map/player.js';
import { initLayers, countryOf, sortCities, COUNTRY_STYLE, syncRegionBasemap } from './map/layers.js';
import { initBoundaries, showRegionBoundary, clearRegionBoundary } from './map/boundaries.js';

/* 设计门 L1 · 例外 · Leaflet 的 color/fillColor 会写进 SVG 属性，CSS 变量不解析 · 与 --city-other 同值，改令牌要同步这里 */
const CITY_FALLBACK = '#546570';
/* 板块配色只用于侧栏板块头；城市与点位仍用 meta.cityColors，避免板块/城市双重分组串色 */
const REGION_STYLE = {
  ru: { flag: '🇷🇺', color: 'var(--region-ru)' },
  kz: { flag: '🇰🇿', color: 'var(--region-kz)' },
  ge: { flag: '🇬🇪', color: 'var(--region-ge)' },
  cn: { flag: '🇨🇳', color: 'var(--region-cn)' },
  other: { flag: '📍', color: 'var(--region-other)' },
};
import { openVisitRepository } from './visits/repository.js';
import { showDegradedBanner } from '../shared/degraded-banner.js';
import { initDataSafety } from '../shared/data-safety.js';
import { loadRegions, visiblePoints as filterVisiblePoints, regionOf } from '../shared/regions.js';
import { getPlaceDirectory } from '../shared/place-directory.js';

// 兼容只认全局 L 的老插件（leaflet.markercluster 的 UMD 内部引用自由变量 L）
// window.L 在 main() 内挂载前再设置（模块 import 时绝不写全局 window）

// 全屏控件：原生请求被拒（iOS/部分浏览器）时自动降级为伪全屏
class SafeFullScreen extends FullScreen {
  async toggleFullScreen() {
    const map = this._map;
    const container = this.options.fullscreenElement || map.getContainer();
    if (map._isFullscreen) {
      if (this._screenfull.isEnabled && !container.classList.contains('leaflet-pseudo-fullscreen')) {
        await this._screenfull.exit();
      } else {
        container.classList.remove('leaflet-pseudo-fullscreen');
      }
      map.invalidateSize();
      map._isFullscreen = false;
      map.fire('exitFullscreen');
    } else {
      map._exitFired = false;
      if (this._screenfull.isEnabled) {
        try {
          await this._screenfull.request(container);
        } catch {
          container.classList.add('leaflet-pseudo-fullscreen');
        }
      } else {
        container.classList.add('leaflet-pseudo-fullscreen');
      }
      map.invalidateSize();
      map._isFullscreen = true;
      map.fire('enterFullscreen');
    }
  }
}

// ===== 工具 =====
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// 动线编号图标
function numberIcon(color, num, selected) {
  const size = selected ? 30 : 24;
  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;` +
      `background:${color};color:var(--surface);font:700 ${Math.round(size * 0.52)}px/1 system-ui;` +
      `display:flex;align-items:center;justify-content:center;` +
      `border:${selected ? 3 : 2}px solid ${selected ? 'var(--text-1)' : 'var(--surface)'};` +
      `box-shadow:0 1px 5px rgba(0,0,0,.5)">${num}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

// 点到我的距离（未定位时返回 null）
function myDist(p) {
  return state.myLoc ? map.distance(state.myLoc, [p.lat, p.lon]) : null;
}
function fmtDist(m) {
  return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
}

// 置信度徽章：缺省 100 = 已核实，75 = 中置信，0 = 未通过
function confBadge(p) {
  const c = p.confidence ?? 100;
  if (c === 75) return `<span style="color:#E65100;font-weight:700">⚠ 中置信</span>`;
  if (c === 0) return `<span style="color:#B71C1C;font-weight:700">✗ 未通过</span>`;
  return `<span style="color:#2E7D32;font-weight:700">✓ 已核实</span>`;
}

// ===== 搜索（本地点位，中/俄/英） =====
// 打分：名称前缀=1 > 名称包含=2 > 类别/群/标签=3 > 亮点/备注/城市=4
function matchPoints(q) {
  q = (q || '').trim().toLowerCase();
  const out = [];
  if (!q) return out;
  for (const p of geoPoints()) {
    const name = p.name.toLowerCase();
    const nameEn = (p.name_en || '').toLowerCase();
    let score = 0;
    if (name.startsWith(q) || nameEn.startsWith(q)) score = 1;
    else if (name.includes(q) || nameEn.includes(q)) score = 2;
    else if ((p.type || '').toLowerCase().includes(q) || p.cluster.toLowerCase().includes(q) ||
      (p.tags || []).some((t) => t.toLowerCase().includes(q))) score = 3;
    else if ((p.highlight || '').toLowerCase().includes(q) || (p.note || '').toLowerCase().includes(q) ||
      p.city.toLowerCase().includes(q)) score = 4;
    if (score) out.push({ p, score });
  }
  return out.sort((a, b) => a.score - b.score || a.p.name.localeCompare(b.p.name));
}
function matchIds(q) {
  return new Set(matchPoints(q).map((x) => x.p.id));
}

// 搜索词高亮（输入已 esc 的文本，插入 <b class="hl">）
function hlRaw(escaped, q) {
  escaped = (escaped || '').toString();
  const n = (q || '').trim().toLowerCase();
  if (!n) return escaped;
  const i = escaped.toLowerCase().indexOf(n);
  if (i < 0) return escaped;
  return escaped.slice(0, i) + '<b class="hl">' + escaped.slice(i, i + n.length) + '</b>' + escaped.slice(i + n.length);
}

// 美食住行分类：按 tags 归 美食/住宿/交通
const LIFE_CATS = [
  ['美食', ['餐厅/咖啡']],
  ['住宿', ['酒店/旅馆']],
  ['交通', ['机场', '地铁站', '交通枢纽', '水上巴士']],
];
function lifeCat(p) {
  const tags = p.tags || [];
  for (const [c, keys] of LIFE_CATS) if (keys.some((k) => tags.includes(k))) return c;
  return null;
}

// ===== 点位弹窗内容 =====
function popupHtml(p) {
  const nav = navLinks(p);
  const d = myDist(p);
  const nv = navHref(p, nav);
  const r0 = window.__ratings__ && window.__ratings__.items ? window.__ratings__.items[p.id] : null;
  const rl = validRatings(r0);
  return `
    <div class="ef-pop">
      <div class="ef-pop-title">${esc(p.name)}</div>${p.name_en ? `<div class="ef-pop-en"><span>${esc(p.name_en)}</span><button type="button" class="ef-pop-copy" data-copy-en="${esc(p.name_en)}">复制</button></div>` : ''}
      <div class="ef-pop-meta">${esc(p.cluster)} · ${esc(p.type)}</div>
      ${taxRuntime && taxCloud ? taxonomyEditorMountHtml(p.id, { personalDraft: taxRuntime.formDraftFor(p.id, 'personal'), publicDraft: taxRuntime.formDraftFor(p.id, 'public'), hasPersonalDraft: taxRuntime.hasPersonalDraft(p.id), hasPublicDraft: taxRuntime.hasPublicDraft(p.id), mode: taxCloud.mode, isAdmin: taxCloud.isAdmin, showImportGuest: taxCloud.mode === 'member' && taxCloud.guestDraftCount() > 0, syncStatusText: taxCloud.personalStatusText() }) : ''}
      ${(p.tags && p.tags.length) ? `<div class="ef-pop-tags">${p.tags.map(t =>
        `<span class="ef-pop-tag">#${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="ef-pop-hl">${esc(p.highlight)}</div>
      ${p.note ? `<div class="ef-pop-note">${esc(p.note)}</div>` : ''}
      <div class="ef-pop-coord">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)} · ${confBadge(p)}${d != null ? ` · 距我 ${fmtDist(d)}` : ''}</div>${p.hours || p.ticket || p.mustOrder ? `<div class="ef-pop-info">${p.hours ? `开放 ${esc(p.hours)} ` : ''}${p.ticket ? `票价 ${esc(p.ticket)} ` : ''}${p.mustOrder ? `必点 ${esc(p.mustOrder)}` : ''}</div>` : ''}${ratingTabs(p, rl)}${fieldBlock(p)}${p.url ? `<div><a class="ef-pop-site" href="${esc(p.url)}" target="_blank" rel="noopener">官方网站 →</a></div>` : ''}
      <a href="${nv.href}" ${nv.blank ? `target="_blank" rel="noopener"` : ''} class="popup-nav ef-pop-go">${esc(nv.label)} →</a>
      <div class="ef-pop-grid">
        ${nav.amapPin
          ? `<a class="ef-pop-link" href="${nav.amapPin}" target="_blank" rel="noopener">跳转高德</a>
        <a class="ef-pop-link" href="${nav.amapNav}" target="_blank" rel="noopener">高德导航</a>`
          : `<a class="ef-pop-link" href="${nav.yandexPin}" target="_blank" rel="noopener">跳转Yandex</a>
        <a class="ef-pop-link" href="${nav.yandexNav}" target="_blank" rel="noopener">Yandex导航</a>
        <a class="ef-pop-link" href="${nav.googlePin}" target="_blank" rel="noopener">跳转Google</a>
        <a class="ef-pop-link" href="${nav.googleNav}" target="_blank" rel="noopener">Google导航</a>`}
      </div>
    </div>`;
}

// 分类草稿编辑挂载：保存后只原地换该点 marker 图标并刷新侧栏，绝不重写弹窗 HTML 或重建 marker
// 双层分类编辑挂载：个人偏好立即本地生效并由同步器后台推送；公共修正（管理员）写服务端覆盖表后全局广播
function bindTaxonomyEditor(e) {
  const root = e.popup && e.popup.getElement && e.popup.getElement();
  if (!root || !taxRuntime || !taxCloud) return;
  const box = root.querySelector('[data-tax-root]');
  const pid = box && box.getAttribute('data-tax-root');
  if (!pid || !taxRuntime.bindingOf(pid)) return;
  mountTaxonomyEditor(root, {
    getPersonalFormDraft: () => taxRuntime.formDraftFor(pid, 'personal'),
    getPublicFormDraft: () => (taxCloud && taxCloud.publicDraftFor ? taxCloud.publicDraftFor(pid, taxRuntime.formDraftFor(pid, 'effective')) : taxRuntime.formDraftFor(pid, 'effective')),
    getPublicOverridesText: () => (taxCloud && taxCloud.publicOverridesPayload ? taxCloud.publicOverridesPayload() : { version: 1, categoryOverrides: {} }),
    getSyncStatusText: () => taxCloud.personalStatusText(),
    getBadgeState: () => {
      const per = taxRuntime.hasPersonalDraft(pid);
      const pub = taxCloud && taxCloud.hasGitCategoryOverride ? taxCloud.hasGitCategoryOverride(pid) : false;
      return { text: per ? '个人已定制' : (pub ? '含公共修正' : '默认分类'), custom: per || pub };
    },
    onApplyPersonal: (draft) => {
      const r = taxRuntime.applyDraft(pid, draft);
      if (!r.ok) return { ok: false, message: '保存失败：' + r.errors.join('；') };
      if (!r.persisted) return { ok: true, message: '已临时生效（浏览器本地存储不可用）' };
      return { ok: true, message: taxCloud.mode === 'member' ? '已保存个人偏好（后台自动同步云端）' : '已保存到本机浏览器（游客不上云）' };
    },
    onResetPersonal: () => {
      const r = taxRuntime.resetDraft(pid);
      return { ok: r.ok, message: r.persisted ? '已恢复个人默认分类归属' : '已临时恢复默认' };
    },
    onImportGuest: () => {
      const r = taxCloud.importGuestDrafts();
      return { ok: r.ok, message: r.count ? ('已导入 ' + r.count + ' 条游客本机调整（仅当前账号可见）') : '本机暂无可导入的游客调整' };
    },
    onApplyPublic: async (draft) => {
      const r = await taxCloud.publishPublicChange({ placeId: pid, draft });
      return { ok: r.ok, message: r.message };
    },
    onResetPublic: async () => {
      const r = await taxCloud.publishPublicChange({ placeId: pid, draft: null });
      return { ok: r.ok, message: r.message };
    },
  });
}

// 弹窗内「复制英文名」按钮：CSP script-src 'self' 下用真实事件监听替代内联 onclick
function bindPopupButtons(e) {
  const root = e.popup && e.popup.getElement && e.popup.getElement();
  if (!root) return;
  root.querySelectorAll('[data-copy-en]').forEach((btn) => {
    if (btn.dataset.bound === '1') return;
    btn.dataset.bound = '1';
    btn.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof window.__copyEn__ === 'function') {
        btn.setAttribute('data-en', btn.getAttribute('data-copy-en') || '');
        window.__copyEn__(btn);
      }
    });
  });
}

// 朋友心得：弹窗打开时按需拉取 Node /api/v1/public/moments（只回公开 moment 的白名单字段，私密永不出现）；
// 无公开心得且无挂载笔记时该块保持空白（不显示空壳标题）。旧实况快照轨已停用，只读公开心得与成员评分。
function fieldBlock(p) {
  return `<div data-moment-box="${esc(p.id)}"></div>`;
}

const momentCache = new Map(); // pointId -> { ts, items, mr }（60s 内重复打开弹窗不重复请求）
async function onPopupOpenMoments(e) {
  const root = e.popup && e.popup.getElement && e.popup.getElement();
  const box = root && root.querySelector('[data-moment-box]');
  if (!box) return;
  const pid = box.getAttribute('data-moment-box');
  if (!pid) return;
  let items = [];
  let mr = null;
  const cached = momentCache.get(pid);
  try {
    if (cached && Date.now() - cached.ts < 60_000) {
      items = cached.items;
      mr = cached.mr || null;
    } else {
      const j = await apiFetch(`/api/v1/public/moments?pointId=${encodeURIComponent(pid)}&limit=5`, { timeoutMs: 8000 });
      items = Array.isArray(j.moments) ? j.moments : [];
      mr = j.memberRating && j.memberRating.count > 0 ? j.memberRating : null;
      momentCache.set(pid, { ts: Date.now(), items, mr });
    }
  } catch {
    if (cached) { items = cached.items; mr = cached.mr || null; }
  }
  if (!box.isConnected) return;
  if (!items.length && !mr) { box.innerHTML = ''; return; }
  let html = '<div style="margin-top:8px;padding-top:6px;font-size:12px;line-height:1.5">';
  if (mr && mr.count > 0) {
    html += `<div style="font-size:12px;margin-bottom:4px"><b>成员评分 ★${esc(mr.overall)}</b>（${mr.count} 位成员公开评分）`;
    const dims = Object.entries(mr.dims || {}).map(([k, v]) => `${esc(k)} ${v}`);
    if (dims.length) html += `<div style="font-size:12px">${dims.join(' · ')}</div>`;
    html += '</div>';
  }
  if (items.length) html += '<div style="font-size:12px;margin-bottom:4px"><b>朋友心得</b></div>';
  for (const m of items.slice(0, 3)) {
    const r = typeof m.rating === 'number' ? `（评分 ${m.rating}）` : '';
    html += `<div style="margin-bottom:4px"><b>${esc(m.author)}</b>${esc(r)}：${esc(m.body)}</div>`;
  }
  html += `<a href="./notes.html?pointId=${encodeURIComponent(pid)}" style="font-size:12px;display:block;margin-top:4px">更多心得 / 写一条 ›</a>`;
  html += `<a href="./notes.html?tab=footprint&place=${encodeURIComponent(pid)}" style="font-size:12px;display:block;margin-top:4px">去打卡评分 / 私人米其林 ›</a>`;
  html += '</div>';
  box.innerHTML = html;
}

// ===== 应用状态 =====
const state = {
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

let points = [];          // 可见板块的点位（含 pending）；关闭板块的点位在启动时已剔除
let regionIndex = null;    // 板块配置：enabled=false 的板块不展示、不计入统计
let routes = [];
let meta = { cities: [], cityColors: {} };
let pointByName = new Map();   // 动线 steps 的 point 名称快照索引（pointId 缺失时兜底）
let pointById = new Map();

let map, routesGroup, miniCards = null, detailPresenter = null, mapOverlayStack = null;
let mapMobileShell = null;
let checkinArm = null, checkinArmView = null;
let mapLensState = loadLensFilter(null);
let mapLensPred = null;
function rebuildLensPred() {
  mapLensPred = createLensPredicate(mapLensState, {
    groupOfPoint: (p) => getCategoryNode(taxRuntime ? taxRuntime.categoryIdOfPoint(p) : categoryIdForPoint(p))?.groupId || null,
    isVisited: (p) => state.checked.has(p.id),
  });
}
const selectionStore = createSelectionStore(null);
let visitRepo = null;
const markerById = new Map();
const markerRecords = new Map(); // P3.1 增量图针缓存：id -> { id, marker, group, sig, groupKey, lat, lon }
let lastMarkerDatum = 'wgs84';
let lastRouteLayerKey = null;
let routePolyline = null;
let lastMarkersMode = 'points';
const groupByPoint = new Map();   // 点位 id → 所属板块聚合层（切换板块只显隐，不重建）
const iconMakerById = new Map();  // 点位 id → (selected:boolean)=>L.Icon（点选原地换图标，不重建 marker）
const regionGroups = new Map();   // 板块 id → markerClusterGroup（按板块懒创建）
let suppressFit = false;  // 手动飞向点位后，阻止本次重新 fitBounds
let lastFitKey = '';      // 上次 fitBounds 的视图钥匙

// SelectionStore 订阅回调（由 main() 在页面挂载时注册，模块 import 时不订阅、不触 DOM）
function pinSigFor(p) {
  if (!p) return '';
  const color = meta.cityColors[p.city] || CITY_FALLBACK;
  const categoryId = taxRuntime ? taxRuntime.categoryIdOfPoint(p) : (p.categoryId || null);
  return makePinSignature([categoryId, state.checked.has(p.id), state.selected === p.id, isHighlighted(p), pinCoatingMode, color]);
}

function onSelectionStoreChange(nextId) {
  const prev = state.selected;
  state.selected = nextId;
  if (prev && prev !== nextId) {
    const pm = markerById.get(prev), pfn = iconMakerById.get(prev);
    if (pm && pfn) pm.setIcon(pfn(false));
    if (pointById) { const pr = markerRecords.get(prev); if (pr) pr.sig = pinSigFor(pointById.get(prev)); }
  }
  if (nextId) {
    const m = markerById.get(nextId), fn = iconMakerById.get(nextId);
    if (m && fn) m.setIcon(fn(true));
    if (pointById) { const nr = markerRecords.get(nextId); if (nr) nr.sig = pinSigFor(pointById.get(nextId)); }
  }
  if (map) renderSidebar();
}

// ===== 派生数据 =====
const geoPoints = () => points.filter(p => !p.pending);
const pendingPoints = () => points.filter(p => p.pending);
const currentRoute = () => routes.find(r => r.id === state.routeId) || null;

// 地图上可见的点位（pending 永不上图；life 页签只上美食/住宿/交通）
function visiblePoints() {
  if (state.tab === 'routes' && currentRoute()) return routePoints(currentRoute()).map(x => x.p);
  const list = state.city === '全部' ? geoPoints() : geoPoints().filter(p => p.city === state.city);
  const base = state.tab === 'life' ? list.filter(lifeCat) : list.filter(matchTags);
  // 地图专属双鼓 Lens：只作用于上图/聚合/小卡共用的 visiblePoints，不改侧栏与点位库筛选
  return mapLensPred ? base.filter(mapLensPred) : base;
}

// 切换国家/城市后飞到筛选结果范围（仅 Lens 主动要求 fitView 时调用，平时过滤绝不拉回视野）
function fitLensBounds() {
  const pts = visiblePoints().filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  if (!pts.length || !map) return;
  map.flyToBounds(L.latLngBounds(pts.map((p) => mapProjector.toMap(p.lat, p.lon))), { padding: [64, 64], maxZoom: 12, duration: 0.6 });
}

// 分类 + 受控 Facet 联合筛选：未选全部通过，各自多选并集、两类条件之间取交集
function matchTags(p) {
  return taxRuntime ? taxRuntime.matches(p, state.catFilter, state.facetFilter) : matchCategoryAndFacets(p, state.catFilter, state.facetFilter);
}

// 动线落点：steps 中引用了点位的条目，编上序号；pointId 为准，名称兜底
function resolveStep(s) {
  if (!s) return null;
  return (s.pointId && pointById.get(s.pointId)) || (s.point ? pointByName.get(s.point) : null) || null;
}

function routePoints(route) {
  const out = [];
  let n = 0;
  for (const s of route.steps) {
    const p = resolveStep(s);
    if (p) out.push({ p, n: ++n, note: s.note });
  }
  return out;
}

// 侧栏四级分组：板块 → 城市 → 点位群 → 点位（搜索/标签/城市/板块过滤后）
function groupedByRegion() {
  const q = state.query.trim().toLowerCase();
  let list = q ? matchPoints(q).map(x => x.p).filter(matchTags) : geoPoints().filter(matchTags);
  list = list.filter(p => state.city === '全部' || p.city === state.city);
  if (state.region) list = list.filter(p => regionOf(p, regionIndex) === state.region);
  const byCity = new Map();
  for (const p of list) {
    if (!byCity.has(p.city)) byCity.set(p.city, new Map());
    const clusters = byCity.get(p.city);
    if (!clusters.has(p.cluster)) clusters.set(p.cluster, []);
    clusters.get(p.cluster).push(p);
  }
  const groups = new Map();
  for (const [city, clusters] of byCity) {
    const rid = regionOf(list.find(p => p.city === city) || {}, regionIndex);
    if (!groups.has(rid)) groups.set(rid, []);
    groups.get(rid).push([city, clusters]);
  }
  const order = (regionIndex && regionIndex.regions ? regionIndex.regions : []).map(r => r.id);
  const nameOf = (rid) => {
    const r = regionIndex && regionIndex.byId ? regionIndex.byId.get(rid) : null;
    return (r && r.name) || (rid === regionIndex?.fallback ? '其他' : rid || '未分区');
  };
  return [...groups.entries()]
    .sort((a, b) => {
      const ai = order.indexOf(a[0]); const bi = order.indexOf(b[0]);
      return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
    })
    .map(([id, cities]) => ({
      id,
      name: nameOf(id),
      cities: cities
        .sort((a, b) =>
          (meta.cities.indexOf(a[0]) < 0 ? 99 : meta.cities.indexOf(a[0])) -
          (meta.cities.indexOf(b[0]) < 0 ? 99 : meta.cities.indexOf(b[0])))
        .map(([city, clusters]) => ({
          city,
          clusters: [...clusters.entries()].map(([cluster, pts]) => ({ cluster, points: pts })),
        })),
    }));
}

function focusRegion(id) {
  const r = regionIndex && regionIndex.byId ? regionIndex.byId.get(id) : null;
  if (!r || !Array.isArray(r.center) || !map) return;
  showRegionBoundary(r);            // 边界按需加载；失败在模块内降级为 bbox，不阻塞地图
  syncRegionBasemap(r);             // 板块级底图策略（cn 启用时也只走 WGS，无 GCJ 偏移）
  map.flyTo([r.center[0], r.center[1]], r.defaultZoom || 5);
}

// 待核点位（跟随搜索/标签/城市/板块过滤）
function filteredPending() {
  const q = state.query.trim().toLowerCase();
  const list = pendingPoints()
    .filter(matchTags)
    .filter(p => state.city === '全部' || p.city === state.city)
    .filter(p => !state.region || regionOf(p, regionIndex) === state.region);
  return q ? list.filter(p => matchIds(q).has(p.id)) : list;
}

function isHighlighted(p) {
  const h = state.highlight;
  if (!h) return false;
  if (h.type === 'city') return p.city === h.value;
  return p.cluster === h.value && p.city === h.city;
}

// ===== 侧栏渲染 =====
const sbBody = () => document.getElementById('sb-body');

function renderSidebar() {
  const body = sbBody();
  if (state.tab === 'routes') {
    body.innerHTML = currentRoute() ? routeDetailHtml(currentRoute()) : routeListHtml();
  } else if (state.tab === 'life') {
    body.innerHTML = lifeTabHtml();
  } else {
    body.innerHTML = pointsTabHtml();
  }
}

// 点位行：id 作键；统一前置分类迷你徽标（与地图信标同源 categoryId），withBadges 追加评分徽章
function pointRowHtml(p, loc, withBadges = false) {
  const done = state.checked.has(p.id);
  const d = loc ? fmtDist(map.distance(loc, [p.lat, p.lon])) : null;
  return `
    <div class="point-row${state.selected === p.id ? ' selected' : ''}" data-pid="${esc(p.id)}">
      <input type="checkbox" data-check="${esc(p.id)}" style="accent-color:${meta.cityColors[p.city] || CITY_FALLBACK}" ${done ? 'checked' : ''} title="标记已打卡">
      <div class="pr-main">
        <div class="pr-name${done ? ' done' : ''}">${categoryBadgeForPoint(p, 20, taxRuntime ? taxRuntime.categoryIdOfPoint(p) : null)}${hlRaw(esc(p.name), state.query)}${withBadges ? ratingBadges(p.id) : ''}</div>
        <div class="pr-sub">${p.confidence != null && p.confidence < 100 ? '待核 · ' : ''}${esc(p.type)} · ${esc(p.highlight)}${d ? ` · 距我 ${d}` : ''}</div>
      </div>
    </div>`;
}

let sbViewMode = 'tree';

function pointsTabHtml() {
  let html = '';

  // 分类 + 受控 Facet 两级筛选：退役 type/日历 tag 不再以原始 tag 平铺展示
  html += `<div class="sb-tags${state.tagsExpanded ? ' expanded' : ''}">${filterChipsHtml({ catFilter: state.catFilter, facetFilter: state.facetFilter, expanded: state.tagsExpanded, places: geoPoints(), getCategoryId: taxRuntime ? (p) => taxRuntime.categoryIdOfPoint(p) : null })}</div>${
    `<button class="tags-toggle" data-tags-toggle title="展开/收起分类与标签筛选">${state.tagsExpanded ? '▴ 收起筛选' : '▾ 展开分类与标签筛选'}</button>`}`;

  // 搜索行 + 树表/卡片视图切换 + 排序切换
  html += `
    <div class="sb-tools">
      <input class="sb-search" type="text" placeholder="搜索打卡点 / 类别 / 区域..." value="${esc(state.query)}">
      <span class="sb-view-sw"><button type="button" class="${sbViewMode === 'tree' ? 'active' : ''}" data-sb-view="tree">树表</button><button type="button" class="${sbViewMode === 'cards' ? 'active' : ''}" data-sb-view="cards">卡片</button></span>
      ${state.myLoc ? `<button class="sb-sort${state.sortBy === 'distance' ? ' active' : ''}" data-sort title="按离我距离排序">⇅ 距离</button>` : ''}
    </div>`;

  if (sbViewMode === 'cards') {
    const q = state.query.trim().toLowerCase();
    const list = geoPoints().filter(matchTags)
      .filter(p => state.city === '全部' || p.city === state.city)
      .filter(p => !q || matchIds(q).has(p.id));
    return html + cardFeedHtml(list, state.selected, {
      badgeFor: (p) => categoryBadgeForPoint(p, 26, taxRuntime ? taxRuntime.categoryIdOfPoint(p) : null),
      sublineFor: (p) => {
        const entry = (window.__ratings__ && window.__ratings__.items) ? window.__ratings__.items[p.id] : null;
        const cat = getCategoryNode(categoryIdForPoint(p));
        return resolveSubline(p, loadTheme().sublineMode, { rating: scoreFromRatings(entry), distanceMeters: myDist(p), categoryLabel: cat ? cat.label : p.type });
      },
    });
  }

  // 按距离排序：扁平列表，不再按城市/点位群分组
  if (state.sortBy === 'distance' && state.myLoc) {
    const q = state.query.trim().toLowerCase();
    const list = geoPoints()
      .filter(matchTags)
      .filter(p => state.city === '全部' || p.city === state.city)
      .filter(p => !q || matchIds(q).has(p.id))
      .map(p => ({ p, d: map.distance(state.myLoc, [p.lat, p.lon]) }))
      .sort((a, b) => a.d - b.d);
    for (const { p, d } of list) html += pointRowHtml(p, state.myLoc ? d : null);
    if (!list.length) html += `<div style="padding:16px;font-size:12px;color:#999;text-align:center">无匹配点位</div>`;
    return html;
  }

  const filterActive = state.catFilter.size > 0 || state.facetFilter.size > 0 || Boolean(state.query.trim());
  // 板块层：切换板块只改变侧栏分组与地图视野，不动已有的筛选/打卡状态
  const boards = (regionIndex && regionIndex.regions ? regionIndex.regions : [])
    .filter(r => r.enabled !== false && points.some(p => regionOf(p, regionIndex) === r.id));
  if (boards.length > 1) {
    html += `<div class="region-chips">${[''].concat(boards.map(b => b.id)).map(id => {
      const b = id ? regionIndex.byId.get(id) : null;
      const n = id ? points.filter(p => regionOf(p, regionIndex) === id).length : points.length;
      return `<button class="region-chip${state.region === id ? ' active' : ''}" data-region="${esc(id)}">
        <b>${id ? esc(b.name) : '全部'}</b><span>${n}</span></button>`;
    }).join('')}</div>`;
  }

  for (const { id, name, cities } of groupedByRegion()) {
    const rs = REGION_STYLE[id] || REGION_STYLE.other;
    const rk = 'region:' + id;
    const ropen = filterActive || !state.collapsed.has(rk);
    const rcount = cities.reduce((n, c) => n + c.clusters.reduce((m, cl) => m + cl.points.length, 0), 0);
    html += `
      <div class="country-head region-head" data-toggle="${esc(rk)}" style="--cc:${rs.color}">
        <span class="ch-flag">${rs.flag}</span><span class="ch-name">${esc(name)}</span>
        <span class="head-pill">${rcount}</span>
        <button class="star-btn" data-focus-region="${esc(id)}" aria-label="定位到${esc(name)}" title="定位到该板块">◎</button>
        <span class="ch-arrow">${ropen ? '▼' : '▶'}</span>
      </div>`;
    if (!ropen) continue;
    html += `<div class="country-children" style="--cc:${rs.color}">`;
    for (const { city, clusters } of cities) {
      const color = meta.cityColors[city] || CITY_FALLBACK;
      const key = 'city:' + city;
      const isCollapsed = filterActive ? false : !state.opened.has(key);
      const count = clusters.reduce((n, c) => n + c.points.length, 0);
      const hl = state.highlight?.type === 'city' && state.highlight.value === city;
      html += `
      <div class="city-head${hl ? ' hl' : ''}" data-toggle="${esc(key)}">
        <span class="head-arrow">${isCollapsed ? '▶' : '▼'}</span>
        <span class="head-dot" style="background:${color}"></span>${esc(city)}
        <span class="head-count">（${count}）</span>
        <button class="star-btn" data-star="city" data-value="${esc(city)}" aria-label="${hl ? '取消高亮该城市点位' : '在地图上高亮该城市点位'}" title="${hl ? '取消高亮' : '在地图上高亮该城市点位'}">${hl ? '⭐' : '☆'}</button>
      </div>`;
      if (!isCollapsed) {
        for (const { cluster, points: pts } of clusters) {
          const ckey = city + '||' + cluster;
          const cCollapsed = filterActive ? false : state.collapsed.has(ckey);
          const chl = state.highlight?.type === 'cluster' && state.highlight.value === cluster && state.highlight.city === city;
          html += `
        <div class="cluster-wrap">
          <div class="cluster-head${chl ? ' hl' : ''}" style="color:${color}" data-toggle="${esc(ckey)}">
            <span class="head-arrow">${cCollapsed ? '▶' : '▼'}</span>
            <span class="head-dot" style="background:${color}"></span>${esc(cluster)}
            <span class="head-count">（${pts.length}）</span>
            <button class="star-btn" data-star="cluster" data-city="${esc(city)}" data-value="${esc(cluster)}" aria-label="${chl ? '取消高亮该点位群' : '在地图上高亮该点位群'}" title="${chl ? '取消高亮' : '在地图上高亮该点位群'}">${chl ? '⭐' : '☆'}</button>
          </div>`;
          if (!cCollapsed) {
            for (const p of pts) html += pointRowHtml(p, state.myLoc);
          }
          html += `</div>`;
        }
      }
    }
    html += `</div>`;
  }
  // 待核实坐标单独挂在末尾（无坐标，不上图）
  const pend = filteredPending();
  if (pend.length) {
    const isCollapsed = state.collapsed.has('__pending');
    html += `
      <div class="city-head pending-head" data-toggle="__pending">
        <span class="head-arrow">${isCollapsed ? '▶' : '▼'}</span>
        <span class="head-dot"></span>📌 待核实坐标
        <span class="head-count">（${pend.length}）</span>
      </div>`;
    if (!isCollapsed) {
      for (const p of pend) {
        html += `
        <div class="point-row pending">
          <span class="pr-badge">待核</span>
          <div class="pr-main">
            <div class="pr-name">${esc(p.name)}</div>
            <div class="pr-sub">${esc(p.city)} · ${esc(p.type)} · ${esc(p.highlight)}</div>
          </div>
        </div>`;
      }
    }
  }
  return html;
}

// 美食住行页签：按 LIFE_CATS 过滤，按 国家-城市 分组
function lifeTabHtml() {
  let html = `<div class="sb-tools"><input class="sb-search" type="text" placeholder="搜索美食 / 住宿 / 交通..." value="${esc(state.query)}"></div>`;
  const q = state.query.trim().toLowerCase();
  let list = geoPoints()
    .filter(lifeCat)
    .filter(p => state.city === '全部' || p.city === state.city);
  if (q) list = list.filter(p => matchIds(q).has(p.id));
  const byCity = new Map();
  for (const p of list) {
    if (!byCity.has(p.city)) byCity.set(p.city, []);
    byCity.get(p.city).push(p);
  }
  for (const city of sortCities([...byCity.keys()])) {
    const pts = byCity.get(city);
    const cn = countryOf(city);
    const cf = (COUNTRY_STYLE[cn] || COUNTRY_STYLE['其他']).flag;
    const key = 'life:' + city;
    const coll = state.collapsed.has(key);
    html += `
    <div class="city-head" data-toggle="${esc(key)}">
      <span class="head-arrow">${coll ? '▶' : '▼'}</span>
      <span class="head-dot" style="background:${meta.cityColors[city] || CITY_FALLBACK}"></span>${cf} 【${esc(cn)}-${esc(city)}】
      <span class="head-count">（${pts.length}）</span>
    </div>`;
    if (!coll) for (const p of pts) html += pointRowHtml(p, state.myLoc, true);
  }
  if (!list.length) html += `<div style="padding:16px;font-size:12px;color:#999;text-align:center">无匹配条目</div>`;
  return html;
}

// 动线列表：按 国家-城市 分组（rg: 折叠键）
function routeListHtml() {
  const list = state.city === '全部' ? routes : routes.filter(r => r.city === state.city);
  if (!list.length) return `<div style="padding:20px 16px;font-size:12px;color:#999">该城市暂无动线</div>`;
  const byCity = new Map();
  for (const r of list) {
    if (!byCity.has(r.city)) byCity.set(r.city, []);
    byCity.get(r.city).push(r);
  }
  let html = '';
  for (const city of sortCities([...byCity.keys()])) {
    const rs = byCity.get(city);
    const cn = countryOf(city);
    const cf = (COUNTRY_STYLE[cn] || COUNTRY_STYLE['其他']).flag;
    const col = meta.cityColors[city] || CITY_FALLBACK;
    const key = 'rg:' + city;
    const coll = state.collapsed.has(key);
    html += `
    <div class="city-head" data-toggle="${esc(key)}">
      <span class="head-arrow">${coll ? '▶' : '▼'}</span>
      <span class="head-dot" style="background:${col}"></span>${cf} 【${esc(cn)}-${esc(city)}】
      <span class="head-count">（${rs.length} 条）</span>
    </div>`;
    if (!coll) {
      for (const r of rs) {
        const color = meta.cityColors[r.city] || CITY_FALLBACK;
        html += `
    <div class="route-card" data-route="${esc(r.id)}" style="border-color:${color}33;border-left-color:${color}">
      <div class="rc-title"><span style="color:${color}">${esc(r.day)}</span> · ${esc(r.name)}</div>
      <div class="rc-summary">${esc(r.summary)}</div>
      <div class="rc-meta">${esc(r.city)} · ${esc(r.duration)} · ${routePoints(r).length} 个落点</div>
    </div>`;
      }
    }
  }
  return html;
}

function routeDetailHtml(r) {
  const color = meta.cityColors[r.city] || CITY_FALLBACK;
  const numbered = routePoints(r);
  let html = `<button class="route-back">← 返回动线列表</button>
    <div style="padding:0 12px">
      <div class="route-card" style="border-color:${color}44;border-left-color:${color};cursor:default;margin:0 0 8px">
        <div class="rc-title"><span style="color:${color}">${esc(r.day)}</span> · ${esc(r.name)}</div>
        <div class="rc-summary">${esc(r.summary)}</div>
        <div style="font-size:11px;margin-top:8px;line-height:1.7;background:#F6F4EE;border-radius:6px;padding:6px 8px">
          <div>🚇 <b>交通</b>：${esc(r.transport)}</div>
          <div>⏱ <b>时长</b>：${esc(r.duration)}</div>
          <div>💡 <b>贴士</b>：${esc(r.tip)}</div>
        </div>
      </div><button class="route-play" data-play>${window.__playTimer__ ? '⏸ 停止播放' : '▶ 播放动线（镜头跟随）'}</button>`;
  r.steps.forEach((s) => {
    const p = resolveStep(s);
    const idx = p ? numbered.findIndex(x => x.p.id === p.id) + 1 : 0;
    html += `
      <div class="route-step" ${p ? `data-pid="${esc(p.id)}"` : ''} style="cursor:${p ? 'pointer' : 'default'}${state.selected && p && state.selected === p.id ? ';background:#F0EBE0' : ''}">
        ${p
          ? `<span class="rs-num" style="background:${color}">${idx}</span>`
          : `<span class="rs-num" style="background:transparent;color:#BBB">…</span>`}
        <div style="flex:1;min-width:0">
          <div class="rs-name">${esc(s.label || s.point || '')}</div>
          ${s.note ? `<div class="rs-note">${esc(s.note)}</div>` : ''}
        </div>
      </div>`;
  });
  return html + '</div>';
}

// ===== 地图标记刷新 =====
// 板块级聚合层：每个板块一个 markerClusterGroup，只在需要时创建；
// 板块切换只做显隐（syncRegionVisibility），不 clearLayers/不重建标记。
let pinCoatingMode = 'category';
let taxRuntime = null;
let taxCloud = null;
const BEACON_ICON_SIZE = [38, 38];
const beaconDivIcon = (html) => L.divIcon({ className: '', html, iconSize: BEACON_ICON_SIZE, iconAnchor: [BEACON_ICON_SIZE[0] / 2, BEACON_ICON_SIZE[1] / 2] });

const CLUSTER_OPTS = {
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

function regionKeyOf(p) {
  return regionOf(p, regionIndex) || '__default';
}

function markerGroupFor(rid) {
  let g = regionGroups.get(rid);
  if (!g) {
    g = L.markerClusterGroup(CLUSTER_OPTS);
    regionGroups.set(rid, g);
  }
  return g;
}

// 板块 chip 切换：按 state.region 只增删图层，标记本身不重建
function syncRegionVisibility() {
  for (const [rid, g] of regionGroups) {
    const on = !state.region || rid === state.region;
    if (on && !map.hasLayer(g)) g.addTo(map);
    else if (!on && map.hasLayer(g)) map.removeLayer(g);
  }
}

// 切换后若选中点位仍在可见板块，直接重开它的弹窗（不再 zoomToShowLayer，避免把刚 flyTo 的视野拉回点位）
function reopenSelectedPopup() {
  if (detailPresenter && detailPresenter.isOpen()) return; // 悬浮 BottomSheet 详情打开期间绝不重开旧 Leaflet popup 干扰表单
  if (!state.selected) return;
  const m = markerById.get(state.selected);
  if (!m || !map.hasLayer(m) || m.isPopupOpen()) return;
  m.openPopup(); // 仅在重建后的新 marker（弹窗未开）上打开，触发 popupopen 绑定内部按钮
}

// 点击地图上的点位：原地更新选中图标与侧栏高亮；弹窗交给 bindPopup 自带 click 打开（autoPan:false 不移地图）。
// 红线：这里绝不调 setPopupContent / refreshMarkers —— popupopen 后重写 HTML 会把刚绑定好事件按钮与心得容器换掉。
async function toggleVisitById(id) {
  if (!id || !visitRepo) return false;
  let added = false;
  try { added = await visitRepo.toggle(id); } catch { /* 存储层已广播配额横幅，这里只回读事实状态 */ }
  state.checked = new Set(Object.keys(visitRepo.getCheckins()));
  refreshMarkers(); renderSidebar(); renderChrome();
  // 取消打卡只做软删除：给一次 5 分钟内的撤销机会（记录本身不会丢）
  if (!added && visitRepo.undoable()) {
    showUndoToast('已取消该点位打卡', () => visitRepo.undoDelete());
  }
  return added;
}

let runArmedBusy = false;
// 选点模式命中图针：点中立即退出并防连点，清理选中态防 refreshMarkers 重开弹窗；取消打卡由撤销 toast 承接
async function runArmedPick(pid) {
  if (runArmedBusy) return;
  runArmedBusy = true;
  const wasDone = state.checked.has(pid);
  if (checkinArm) checkinArm.disarm('picked');
  selectionStore.select(null);
  if (detailPresenter) detailPresenter.close();
  await toggleVisitById(pid);
  selectionStore.select(null);
  if (map) map.closePopup();
  if (detailPresenter) detailPresenter.close();
  runArmedBusy = false;
  if (!wasDone) mapToast(`已打卡：${(pointById.get(pid) || {}).name || pid}`);
}

function selectMarkerOnMap(pid, m) {
  selectionStore.select(pid);
}

function refreshMarkers() {
  if (!map || !L) return;
  const datum = mapProjector.getMapDatum();
  const datumChanged = datum !== lastMarkerDatum;
  lastMarkerDatum = datum;
  const stats = { added: 0, removed: 0, moved: 0, iconSet: 0, datum, total: 0 };
  const route = state.tab === 'routes' ? currentRoute() : null;

  // 1) 路线折线与路线模式标记：只在路线 id/步骤数/底图 datum 变化时重建路线层（选中态由 onSelectionStoreChange 原地换 icon）
  const routeKey = route ? [route.id, routePoints(route).length, datum].join(':') : null;
  if (routeKey !== lastRouteLayerKey) {
    routesGroup.clearLayers();
    lastRouteLayerKey = routeKey;
  }

  // 2) points/life 模式主图针：增量 diff（id diff + 轻量 sig），未变图针 0 新建、0 setIcon、0 DOM 重建
  const pointMode = !route && (state.tab === 'points' || state.tab === 'life');
  const nextItems = pointMode ? visiblePoints().map((p) => ({
    id: p.id,
    sig: pinSigFor(p),
    groupKey: regionKeyOf(p),
    p,
    categoryId: taxRuntime ? taxRuntime.categoryIdOfPoint(p) : (p.categoryId || null),
    color: meta.cityColors[p.city] || CITY_FALLBACK,
    selected: state.selected === p.id,
    highlighted: isHighlighted(p),
  })) : [];

  const diff = diffById(markerRecords, nextItems);

  // 收集批量增删（markercluster 的 removeLayers/addLayers 只触发一次聚合重算，避免逐个进出导致的中间态 DOM 抖动）
  const removeByGroup = new Map(); // group -> marker[]
  const addByGroup = new Map(); // group -> marker[]
  const pushToMapArr = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };

  for (const prev of diff.removed) {
    if (prev.group) pushToMapArr(removeByGroup, prev.group, prev.marker);
    markerRecords.delete(prev.id);
    markerById.delete(prev.id);
    groupByPoint.delete(prev.id);
    iconMakerById.delete(prev.id);
    stats.removed += 1;
  }

  for (const item of diff.added) {
    const p = item.p;
    const makeIcon = (sel) => beaconDivIcon(beaconPinHtml(buildPinStyle({
      categoryId: item.categoryId, visited: state.checked.has(p.id), selected: sel,
      highlighted: item.highlighted, coatingMode: pinCoatingMode, cityColor: item.color,
    })));
    const m = L.marker(mapProjector.toMap(p.lat, p.lon), { icon: makeIcon(item.selected), autoPanOnFocus: false });
    m.bindPopup(popupHtml(p), { closeButton: true, autoPan: false });
    m.on('click', () => selectMarkerOnMap(p.id, m));
    const g = markerGroupFor(item.groupKey);
    pushToMapArr(addByGroup, g, m); // 先收集，稍后统一批量 addLayers 入簇
    markerRecords.set(item.id, { id: item.id, marker: m, group: g, sig: item.sig, groupKey: item.groupKey, lat: p.lat, lon: p.lon });
    markerById.set(p.id, m);
    groupByPoint.set(p.id, g);
    iconMakerById.set(p.id, makeIcon);
    stats.added += 1;
  }

  for (const { next } of diff.moved) {
    const prevRec = markerRecords.get(next.id);
    if (!prevRec || !prevRec.marker) continue;
    const nextG = markerGroupFor(next.groupKey);
    if (prevRec.group !== nextG) {
      if (prevRec.group) pushToMapArr(removeByGroup, prevRec.group, prevRec.marker);
      pushToMapArr(addByGroup, nextG, prevRec.marker);
      prevRec.group = nextG;
    }
    prevRec.groupKey = next.groupKey;
    groupByPoint.set(next.id, nextG);
    stats.moved += 1;
  }

  // 统一批量提交移除与新增（有批量 API 走批量，无批量 API 回退逐个）
  for (const [g, markers] of removeByGroup) {
    if (typeof g.removeLayers === 'function') g.removeLayers(markers);
    else markers.forEach((m) => g.removeLayer(m));
  }
  for (const [g, markers] of addByGroup) {
    if (typeof g.addLayers === 'function') g.addLayers(markers);
    else markers.forEach((m) => g.addLayer(m));
  }

  // 原地更新图标：只 setIcon sig 变化的 marker（DOM 节点仍复用原对象）
  for (const { next } of diff.updated) {
    const p = next.p;
    const prevRec = markerRecords.get(next.id);
    if (prevRec && prevRec.marker) {
      const makeIcon = (sel) => beaconDivIcon(beaconPinHtml(buildPinStyle({
        categoryId: next.categoryId, visited: state.checked.has(p.id), selected: sel,
        highlighted: next.highlighted, coatingMode: pinCoatingMode, cityColor: next.color,
      })));
      prevRec.marker.setIcon(makeIcon(next.selected));
      prevRec.sig = next.sig;
      iconMakerById.set(next.id, makeIcon);
      stats.iconSet += 1;
    }
  }

  // 底图 datum 翻转（WGS↔GCJ）：所有存活 marker 实例原位 setLatLng 重投影，不销毁任何 DOM/marker 对象
  if (datumChanged) {
    for (const rec of markerRecords.values()) {
      if (rec && rec.marker) rec.marker.setLatLng(mapProjector.toMap(rec.lat, rec.lon));
    }
  }

  // 3) 路线模式下的数字标记（路线模式点位数少，且路线层独立）
  const bounds = [];
  const curMarkersMode = route ? 'routes' : 'points';
  if (curMarkersMode !== lastMarkersMode) { markerById.clear(); iconMakerById.clear(); lastMarkersMode = curMarkersMode; }
  if (routePolyline) { routesGroup.removeLayer(routePolyline); routePolyline = null; }
  if (route) {
    // 清空 points 模式在 markerById 的索引后写入路线标记索引（route marker 本身复用 routesGroup 内已有实例或新建）
    const existingByPid = new Map();
    for (const layer of routesGroup.getLayers()) {
      if (layer && layer._placeId) existingByPid.set(layer._placeId, layer);
    }
    const color = meta.cityColors[route.city] || CITY_FALLBACK;
    const pts = [];
    for (const { p, n } of routePoints(route)) {
      const makeIcon = (sel) => numberIcon(color, n, sel);
      let m = existingByPid.get(p.id);
      if (!m) {
        m = L.marker(mapProjector.toMap(p.lat, p.lon), { icon: makeIcon(state.selected === p.id), autoPanOnFocus: false });
        m._placeId = p.id;
        m.bindPopup(popupHtml(p), { closeButton: true, autoPan: false });
        m.on('click', () => selectMarkerOnMap(p.id, m));
        m.addTo(routesGroup);
      }
      iconMakerById.set(p.id, makeIcon);
      markerById.set(p.id, m);
      pts.push(mapProjector.toMap(p.lat, p.lon));
      bounds.push(mapProjector.toMap(p.lat, p.lon));
    }
    if (!route.branch && pts.length > 1) {
      routePolyline = L.polyline(pts, { color, weight: 3, opacity: 0.75, dashArray: '8 6' }).addTo(routesGroup);
    }
  } else {
    for (const item of nextItems) {
      if (!state.region || regionOf(item.p, regionIndex) === state.region) bounds.push(mapProjector.toMap(item.p.lat, item.p.lon));
    }
  }

  syncRegionVisibility();
  // 选中点位的图层若仍在地图上且未由 BottomSheet 接管，重开弹窗（reopenSelectedPopup 内部已守卫详情开着时直接 return）
  if (state.selected && map.hasLayer(markerById.get(state.selected))) reopenSelectedPopup();
  // 视图钥匙变化时才 fitBounds（筛选/切换页签/选动线），点选/高亮/打卡不移动地图
  const key = state.tab + '|' + state.city + '|' + state.region + '|' + (route ? route.id : '');
  if (bounds.length && !suppressFit && key !== lastFitKey) {
    map.fitBounds(L.latLngBounds(bounds).pad(0.15), { animate: false });
    lastFitKey = key;
  }
  suppressFit = false;
  stats.total = markerRecords.size;
  window.__mapMarkerDebug__ = { last: stats, refresh: refreshMarkers }; // 增量行为断言钩子（供 C12 行为门读取）
  drawMyLoc();
  if (miniCards) miniCards.refresh();
  if (mapMobileShell) mapMobileShell.refresh();
}

// 自绘「我的位置」：state.myLoc 存 WGS 原始值，绘制时过 mapProjector.toMap() 做 GCJ 补偿
// 切换底图/区域时随 refreshMarkers 重画，保证蓝点始终贴地
function drawMyLoc() {
  (window.__myLocLayers__ || []).forEach((l) => map.removeLayer(l));
  window.__myLocLayers__ = [];
  if (!state.myLoc || !map) return;
  const c = mapProjector.toMap(state.myLoc.lat, state.myLoc.lng);
  const layers = [];
  if (state.myAcc) {
    layers.push(L.circle(c, {
      radius: state.myAcc, color: '#2A7AE2', weight: 1, opacity: 0.5,
      fillColor: '#2A7AE2', fillOpacity: 0.12, interactive: false,
    }));
  }
  layers.push(L.circleMarker(c, { radius: 7, color: '#fff', weight: 2.5, fillColor: '#2A7AE2', fillOpacity: 1 })
    .bindPopup(`你在这里${state.myAcc ? `（误差 ±${Math.round(state.myAcc)} 米）` : ''}`));
  layers.forEach((l) => l.addTo(map));
  window.__myLocLayers__ = layers;
}

// 飞到点位并弹窗（手机端自动收起侧栏，让地图露出来）
function flyToPoint(p) {
  suppressFit = true;
  selectionStore.select(p.id);
  closeSidebarMobile();
  refreshMarkers();
  renderSidebar();
  map.flyTo(mapProjector.toMap(p.lat, p.lon), 14, { duration: 0.8 });
  setTimeout(() => {
    const m = markerById.get(p.id);
    if (!m) return;
    if (state.tab === 'routes') m.openPopup();
    else {
      const g = groupByPoint.get(p.id);
      if (g && map.hasLayer(g)) g.zoomToShowLayer(m, () => m.openPopup());
    }
  }, 850);
}

// 手机端收起侧栏（桌面端不动）
function closeSidebarMobile() {
  if (window.innerWidth >= 768) return;
  const sb = document.getElementById('sidebar');
  sb.classList.add('closed');
  document.getElementById('sidebar-toggle').textContent = '▶ 展开';
}

// ===== 键盘操作（j/k 逐条飞向点位；r 循环板块；b 侧栏；/ 搜索） =====
let kbdIdx = -1;

function stepPoint(step) {
  // 侧栏是四级折叠分组，默认没有可见的 .point-row：直接按分组后的顺序取点位
  const pts = groupedByRegion().flatMap(g => g.cities.flatMap(c => c.clusters.flatMap(cl => cl.points)));
  if (!pts.length) return;
  kbdIdx = (kbdIdx + step + pts.length) % pts.length;
  const p = pts[kbdIdx];
  if (!p) return;
  const row = document.querySelector(`#sb-body .point-row[data-pid="${CSS.escape(p.id)}"]`);
  if (row) row.scrollIntoView({ block: 'center' });
  flyToPoint(p);
}

function cycleRegion() {
  const chips = [...document.querySelectorAll('.region-chips .region-chip[data-region]')];
  if (chips.length < 2) return;   // 单板块时不循环，避免误触
  const cur = chips.findIndex(c => c.classList.contains('active'));
  chips[(cur + 1) % chips.length].click();
}

// 侧栏收起时先展开，否则搜索框不可见；无侧栏搜索（动线页签）时退到地图控件搜索
function focusSidebarSearch() {
  const sb = document.getElementById('sidebar');
  const focus = () => {
    const el = sb.querySelector('.sb-search') || (window.__geoControl__ && window.__geoControl__.searchElement
      ? window.__geoControl__.searchElement.input : null);
    if (el) el.focus();
  };
  if (sb.classList.contains('closed')) {
    document.getElementById('sidebar-toggle').click();
    setTimeout(focus, 280);   // 等侧栏宽度过渡结束再聚焦，避免焦点被隐藏元素吞掉
  } else focus();
}

// ===== 统计 / 图例 / 城市胶囊 =====
function renderChrome() {
  const done = geoPoints().filter(p => state.checked.has(p.id)).length;
  document.getElementById('sb-stats').textContent =
    `${geoPoints().length} 点位 · ${routes.length} 条动线 · 已打卡 ${done} · 待核 ${pendingPoints().length}`;

  const pills = ['全部', ...sortCities(meta.cities)];
  document.getElementById('city-pills').innerHTML = pills.map(c => {
    const color = c === '全部' ? 'var(--text-1)' : (meta.cityColors[c] || CITY_FALLBACK);
    const active = state.city === c;
    return `<button data-city="${esc(c)}" class="${active ? 'active' : ''}" style="border:1.5px solid ${color};background:${active ? color : 'transparent'};color:${active ? 'var(--surface)' : 'var(--text-1)'}">${esc(c)}</button>`;
  }).join('');

  const cp = document.getElementById('city-pills');
  cp.classList.toggle('expanded', !!state.citiesExpanded);
  const ct = document.getElementById('cities-toggle');
  if (ct) {
    ct.style.display = pills.length > 5 ? 'block' : 'none';
    ct.textContent = state.citiesExpanded ? '▴ 收起城市' : '▾ 展开全部城市';
  }

  document.getElementById('tab-points').classList.toggle('active', state.tab === 'points');
  document.getElementById('tab-routes').classList.toggle('active', state.tab === 'routes');
  document.getElementById('tab-life').classList.toggle('active', state.tab === 'life');
}

// ===== 地图初始化 =====
async function initMap() {
  map = L.map('map', { zoomControl: false, attributionControl: false }).setView([56.5, 37.6], 5);
  window.__map__ = map; // 调试/自动化测试入口
  window.__popupHtml__ = (id) => { const p = pointById.get(id); return p ? popupHtml(p) : ''; }; // 弹窗内容测试钩子
  L.control.attribution({ prefix: false, position: 'bottomright' })
    .addAttribution('© OpenStreetMap contributors · Esri · 天地图 · 高德 · 腾讯')
    .addTo(map);
  L.control.zoom({ position: 'bottomright' }).addTo(map);

  const esriTopo = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', {
    attribution: '&copy; Esri &mdash; Source: Esri, USGS, NOAA, Garmin, OpenStreetMap contributors', maxZoom: 19,
  });
  const esriStreet = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
    attribution: '&copy; Esri &mdash; Source: Esri, HERE, Garmin, OpenStreetMap contributors', maxZoom: 19,
  });
  const osm = L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors, tiles courtesy of OpenStreetMap.de', maxZoom: 19,
  });
  osm.addTo(map);
  window.__worldBase__ = osm;
  // 供 layers.js 的图层控件引用
  window.__osmDeLayer__ = osm;
  window.__esriStreetLayer__ = esriStreet;
  window.__esriTopoLayer__ = esriTopo;

  // OSM 瓦片偶发加载失败：连续出错自动切换 Esri 备用图层
  let osmErrors = 0;
  osm.on('tileerror', () => {
    if (++osmErrors >= 6 && map.hasLayer(osm)) {
      map.removeLayer(osm);
      esriStreet.addTo(map);
      window.__worldBase__ = esriStreet;
      mapToast('OSM 瓦片加载失败，已切换 Esri 备用图层（右上角可切回）');
    }
  });

  // 点位聚合层按板块拆分为多个 markerClusterGroup（见 refreshMarkers），这里只建路线层
  routesGroup = L.layerGroup().addTo(map);
  initBoundaries({ L, map });

  // 数据驱动覆盖层（水上巴士航线等，来自 data/overlays.json）
  drawOverlays(L, map);

  // 定位到我（自绘控件：leaflet.locatecontrol 不支持坐标变换，GCJ 底图上蓝点会偏 ~500m，故弃用）
  const locateCtl = L.control({ position: 'bottomright' });
  locateCtl.onAdd = () => {
    const btn = L.DomUtil.create('a', 'leaflet-bar locate-btn');
    btn.href = '#';
    btn.title = '定位到我的位置';
    btn.setAttribute('role', 'button');
    btn.setAttribute('aria-label', '定位到我的位置');
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/><path d="M12 1.5v3.5M12 19v3.5M1.5 12H5M19 12h3.5"/></svg>';
    L.DomEvent.disableClickPropagation(btn);
    L.DomEvent.on(btn, 'click', (e) => {
      L.DomEvent.preventDefault(e);
      map.locate({ enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
    });
    return btn;
  };
  locateCtl.addTo(map);

  // 全屏（原生失败自动降级伪全屏）
  new SafeFullScreen({ position: 'bottomright', title: '全屏显示', titleCancel: '退出全屏' }).addTo(map);

  // 图层方案（世界/中国）、刷新控件、城市快跳、区域遮罩
  initLayers({ L, map, toast: mapToast, refreshMarkers, meta, geoPoints, regionIndex });

  // 打卡点搜索（本地点位库，中/俄/英；不再走 Nominatim 地址搜索）
  // 须在 initLayers 之后注册：保持在左上角控件列末尾（线上顺序：图层/快跳/刷新/方案/搜索）
  map.addControl(
    (window.__geoControl__ = new GeoSearchControl({
      provider: {
        search: (e) => {
          if (e && e.data && e.data.x != null) return Promise.resolve([e.data]);
          const q = ((e && e.query) || '').trim();
          return Promise.resolve(
            matchPoints(q).slice(0, 6).map(({ p }) => {
              const [y, x] = mapProjector.toMap(p.lat, p.lon);
              return { label: `${p.name}${p.name_en ? ` · ${p.name_en}` : ''}｜${p.cluster} · ${p.type}`, x, y };
            }),
          );
        },
      },
      style: 'button',
      position: 'topleft',
      showMarker: true,
      showPopup: true,
      autoClose: true,
      retainZoomLevel: false,
      animateZoom: true,
      keepResult: false,
      searchLabel: window.innerWidth < 768 ? '搜索打卡点（中/俄/英）' : '搜索打卡点（中/俄/英，如 红场 / Red Square）',
      notFoundMessage: '没有匹配的打卡点',
    })),
  );

  // 搜索框输入自动提交（防抖 200ms）+ 结果项点击直接落点
  (() => {
    const ctl = window.__geoControl__;
    if (ctl && ctl.searchElement && ctl.searchElement.input) {
      const input = ctl.searchElement.input;
      let timer;
      input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (input.value.trim()) ctl.searchElement.onSubmit({ preventDefault() {} });
        }, 200);
      });
      document.addEventListener('click', (e) => {
        const item = e.target.closest('[data-key]');
        if (!item) return;
        const c = window.__geoControl__;
        if (!c || !c.searchElement) return;
        const r = c.searchElement.results
          ? c.searchElement.results[[...item.parentElement.children].indexOf(item)]
          : null;
        if (r) {
          e.stopPropagation();
          e.preventDefault();
          c.searchElement.input.value = r.label;
          c.showResult(r, { query: r.label });
        }
      }, true);
    }
  })();

  // 定位成功：记住位置（WGS 原始值），自绘标记过 mapProjector.toMap() 补偿，侧栏显示"距我 X"并可按距离排序
  map.on('locationfound', (e) => {
    const first = !state.myLoc;
    state.myLoc = e.latlng;
    state.myAcc = e.accuracy;
    drawMyLoc();
    map.flyTo(mapProjector.toMap(e.latlng.lat, e.latlng.lng), Math.max(map.getZoom(), 15), { duration: 0.8 });
    renderSidebar();
    mapToast(first ? '定位成功：清单已显示各点位距离，可按距离排序' : '已更新到我的位置');
  });
  map.on('locationerror', () => mapToast('定位失败：请检查浏览器定位权限'));
}

// 地图底部提示条
function mapToast(text) {
  const el = document.createElement('div');
  el.className = 'map-toast';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('show'), 30);
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, 3600);
}

// ===== 事件 =====
function bindEvents() {
  const sidebar = document.getElementById('sidebar');
  const toggleBtn = document.getElementById('sidebar-toggle');
  const syncToggle = () => {
    const closed = sidebar.classList.contains('closed');
    toggleBtn.textContent = closed ? '▶ 展开' : '◀';
  };
  toggleBtn.addEventListener('click', () => {
    sidebar.classList.toggle('closed');
    syncToggle();
    setTimeout(() => map.invalidateSize(), 260);
  });
  if (window.innerWidth < 768) sidebar.classList.add('closed');
  syncToggle();

  document.getElementById('tab-points').addEventListener('click', () => {
    if (state.tab === 'points') return;
    state.tab = 'points'; state.routeId = null; selectionStore.select(null);
    renderSidebar(); refreshMarkers(); renderChrome();
  });
  document.getElementById('tab-routes').addEventListener('click', () => {
    if (state.tab === 'routes') return;
    state.tab = 'routes'; selectionStore.select(null);
    renderSidebar(); refreshMarkers(); renderChrome();
  });
  document.getElementById('tab-life').addEventListener('click', () => {
    if (state.tab === 'life') return;
    state.tab = 'life'; state.routeId = null; selectionStore.select(null);
    renderSidebar(); refreshMarkers(); renderChrome();
  });
  document.getElementById('city-pills').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-city]');
    if (!btn) return;
    state.city = btn.dataset.city;
    state.routeId = null; selectionStore.select(null);
    refreshMarkers(); renderSidebar(); renderChrome();
  });
  const citiesToggle = document.getElementById('cities-toggle');
  if (citiesToggle) {
    citiesToggle.addEventListener('click', () => {
      state.citiesExpanded = !state.citiesExpanded;
      renderChrome();
    });
  }

  // 侧栏内容：事件委托
  const body = sbBody();
  // 搜索框：150ms 防抖；中文输入法合成期间不触发（compositionend 兜底）
  (() => {
    const run = () => {
      clearTimeout(window.__sbQTimer__);
      window.__sbQTimer__ = setTimeout(() => {
        const el = body.querySelector('.sb-search');
        if (!el) return;
        state.query = el.value;
        const pos = el.selectionStart;
        renderSidebar();
        const input = body.querySelector('.sb-search');
        if (input) {
          input.focus();
          input.setSelectionRange(pos, pos);
        }
      }, 150);
    };
    body.addEventListener('input', (e) => {
      if (e.target.classList.contains('sb-search')) {
        state.query = e.target.value;
        if (!e.isComposing) run();
      }
    });
    body.addEventListener('compositionend', (e) => {
      if (e.target.classList.contains('sb-search')) {
        state.query = e.target.value;
        run();
      }
    });
  })();

  body.addEventListener('change', async (e) => {
    const id = e.target.dataset?.check;
    if (!id) return;
    await toggleVisitById(id);
  });

  body.addEventListener('click', (e) => {
    const viewBtn = e.target.closest('[data-sb-view]');
    if (viewBtn) {
      sbViewMode = viewBtn.dataset.sbView === 'cards' ? 'cards' : 'tree';
      try { localStorage.setItem('map.sb.view.v1', sbViewMode); } catch { /* 忽略 */ }
      renderSidebar();
      return;
    }
    const icBtn = e.target.closest('[data-ic-act]');
    if (icBtn) {
      const pid = icBtn.dataset.pid;
      const p = pointById.get(pid);
      if (p) {
        if (icBtn.dataset.icAct === 'locate') flyToPoint(p);
        else {
          selectMarkerOnMap(p.id, markerById.get(pid));
          closeSidebarMobile();
          if (detailPresenter) detailPresenter.open(p);
        }
      }
      return;
    }
    // 动线播放
    if (e.target.closest('[data-play]')) {
      e.stopPropagation();
      e.preventDefault();
      playRoute();
      return;
    }
    // 板块 chips / 定位按钮：只改视野与分组，不动已有筛选与打卡状态
    const focusBtn = e.target.closest('[data-focus-region]');
    if (focusBtn) {
      e.stopPropagation();
      focusRegion(focusBtn.dataset.focusRegion);
      return;
    }
    const regBtn = e.target.closest('[data-region]');
    if (regBtn) {
      const id = regBtn.dataset.region;
      state.region = state.region === id ? '' : id;
      syncRegionVisibility();          // 只显隐板块图层，不重建标记
      if (state.region) {
        focusRegion(state.region);     // flyTo 中心/缩放 + 换边界 + 底图策略
      } else {
        clearRegionBoundary();
        syncRegionBasemap(null);       // 全部板块 → 回世界底图
      }
      renderSidebar();
      reopenSelectedPopup();
      return;
    }
    // 标签筛选 chips——须放在 input/button 提前返回之前（chips 是 button）
    const catBtn = e.target.closest('[data-cat-chip]');
    if (catBtn) {
      const id = catBtn.dataset.catChip;
      if (state.catFilter.has(id)) state.catFilter.delete(id);
      else state.catFilter.add(id);
      refreshMarkers(); renderSidebar();
      return;
    }
    const facBtn = e.target.closest('[data-facet-chip]');
    if (facBtn) {
      const key = facBtn.dataset.facetChip;
      if (state.facetFilter.has(key)) state.facetFilter.delete(key);
      else state.facetFilter.add(key);
      refreshMarkers(); renderSidebar();
      return;
    }
    // 标签展开/收起
    if (e.target.closest('[data-tags-toggle]')) {
      state.tagsExpanded = !state.tagsExpanded;
      refreshMarkers(); renderSidebar();
      return;
    }
    // 排序切换（按距离）——须放在 input/button 提前返回之前
    if (e.target.closest('[data-sort]')) {
      state.sortBy = state.sortBy === 'distance' ? 'default' : 'distance';
      renderSidebar();
      return;
    }
    // 复选框等控件：不触发飞向点位（避免 change 前侧栏重渲染导致打卡丢失）
    if (e.target.closest('input,button,a') && !e.target.closest('.star-btn,.route-back')) return;
    // ⭐ 高亮按钮（阻止冒泡到标题的折叠）
    const star = e.target.closest('.star-btn');
    if (star) {
      e.stopPropagation();
      const type = star.dataset.star;
      const value = star.dataset.value;
      const city = star.dataset.city;
      const cur = state.highlight;
      const same = cur && cur.type === type && cur.value === value && (type === 'city' || cur.city === city);
      state.highlight = same ? null : (type === 'city' ? { type, value } : { type, value, city });
      refreshMarkers(); renderSidebar();
      return;
    }
    // 国家/点位群标题：折叠切换；城市标题：默认折叠，点开后进 opened
    const head = e.target.closest('[data-toggle]');
    if (head) {
      const key = head.dataset.toggle;
      if (key.indexOf('city:') === 0) {
        if (state.opened.has(key)) state.opened.delete(key);
        else state.opened.add(key);
      } else {
        if (state.collapsed.has(key)) state.collapsed.delete(key);
        else state.collapsed.add(key);
      }
      renderSidebar();
      return;
    }
    // 动线卡片 / 返回（先停播放）
    const card = e.target.closest('.route-card[data-route]');
    if (card) {
      stopPlay();
      state.routeId = card.dataset.route;
      selectionStore.select(null);
      refreshMarkers(); renderSidebar();
      return;
    }
    if (e.target.closest('.route-back')) {
      stopPlay();
      state.routeId = null; selectionStore.select(null);
      refreshMarkers(); renderSidebar();
      return;
    }
    // 点位行 / 动线步骤：飞向点位
    const row = e.target.closest('[data-pid]');
    if (row) {
      const p = pointById.get(row.dataset.pid);
      if (p) flyToPoint(p);
    }
  });
}

// ===== 启动 =====
async function main() {
  L.Marker.mergeOptions({ autoPanOnFocus: false }); // 关闭 Leaflet 默认聚焦平移（否则点击图针先触发 _panOnFocus -> panInside 移地图）
  if (typeof window === 'undefined' || !document.getElementById('map')) {
    throw new Error('当前页面不存在 #map 容器，拒绝启动地图模块');
  }
  window.L = L;
  try { mapLensState = loadLensFilter(localStorage); } catch { mapLensState = loadLensFilter(null); }
  try { sbViewMode = localStorage.getItem('map.sb.view.v1') === 'cards' ? 'cards' : 'tree'; } catch { sbViewMode = 'tree'; }
  selectionStore.subscribe(onSelectionStoreChange);
  // markercluster 的 UMD 引用全局 L，须在设置 window.L 后动态加载
  await import('leaflet.markercluster');
  initTheme(); // 先应用本机保存的信号黄/纯黄主题变量，再渲染地图壳

  // Visit repository 启动时会通过 legacy-import 做一次性迁移；之后打卡只读 IndexedDB 分区库内存投影
  let overlays = [];
  // 全命名解构（不用跳逗号，避免漏项错位白屏）；所有页面离线预缓存由 SW 负责
  const placeDir = getPlaceDirectory();
  const [rVisitRepo, rPoints, rRoutes, rMeta, rOverlays, chinaBoundaryData, ratingsData, rRegionIndex, rGitCategoryOverrides] = await Promise.all([
    openVisitRepository({
      onChange: (checkins) => {
        state.checked = new Set(Object.keys(checkins));
        if (map) { refreshMarkers(); renderSidebar(); renderChrome(); }
      },
    }),
    placeDir.getAll(),
    placeDir.getRoutes(),
    placeDir.getMeta(),
    placeDir.getOverlays(),
    fetch('./data/china-boundary.json').then(r => r.json()).catch(() => null),
    placeDir.getRatings(),
    loadRegions(),
    placeDir.getCategoryOverrides().catch(() => ({})),
  ]);
  visitRepo = rVisitRepo; points = rPoints; routes = rRoutes; meta = rMeta; overlays = rOverlays;
  regionIndex = rRegionIndex;
  window.__chinaBoundary__ = chinaBoundaryData;
  window.__ratings__ = ratingsData;
  // 关闭板块（enabled=false）的点位不进地图、不计入统计；数据文件本身保留（当前全部板块含中国 cn 均已启用）
  points = filterVisiblePoints(points, regionIndex);
  taxCloud = bootstrapTaxonomySync({
    points,
    gitCategoryOverrides: rGitCategoryOverrides || {},
    personalSyncFactory: ({ index }) => createTaxonomyPersonalSyncController({
      index,
      engineProvider: () => import('../client/storage/runtime-sync.js').then((m) => m.getUserSyncEngine()).then((r) => (r && r.engine) || null),
    }),
  }); taxRuntime = taxCloud.index;
  if (placeDir && placeDir.attachTaxonomy) placeDir.attachTaxonomy(taxCloud.index);
  if (meta && Array.isArray(meta.cities)) meta.cities = meta.cities.filter(c => points.some(p => p.city === c));
  state.checked = new Set(Object.keys(visitRepo.getCheckins()));
  if (visitRepo.degraded) showDegradedBanner('IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限');
  else void initDataSafety({ store: visitRepo.store }).catch(() => {});
  window.__overlaysData__ = overlays || [];
  pointByName = new Map(points.map(p => [p.name, p]));
  pointById = new Map(points.map(p => [p.id, p]));

  installAppNav({ variant: 'sidebar' });
  await initMap();
  map.on('popupopen', onPopupOpenMoments);
  map.on('popupopen', bindPopupButtons);
  map.on('popupopen', bindTaxonomyEditor);
  // 个人云端拉取或公共覆盖刷新时：只原地换受影响 marker 图标并刷新一次侧栏，不重建 marker、不关弹窗
  taxRuntime.onChange((ids) => {
    for (const id of ids || []) {
      const m = markerById.get(id);
      const maker = iconMakerById.get(id);
      if (m && maker) m.setIcon(maker(state.selected === id));
    }
    renderSidebar();
  });
  // 信标配色切换控件（Leaflet 原生角落控件，DOM 事件绑定符合 CSP；切换不触发 fitBounds 拉回视野）
{
  const modes = [
    ['category', '信标：多彩分类'],
    ['titanium', '信标：深钛黑'],
    ['city', '信标：按城市色'],
  ];
  const PinModeControl = L.Control.extend({
    onAdd() {
      const btn = L.DomUtil.create('button', 'pin-mode-legacy-btn');
      btn.type = 'button';
      btn.style.cssText = 'background:var(--surface);color:var(--text-1);border:1px solid var(--border);border-radius:8px;padding:6px 10px;cursor:pointer;box-shadow:var(--e2);font:12px system-ui';
      let idx = 0;
      btn.textContent = modes[idx][1];
      L.DomEvent.on(btn, 'click', L.DomEvent.stop);
      btn.addEventListener('click', () => {
        idx = (idx + 1) % modes.length;
        pinCoatingMode = modes[idx][0];
        btn.textContent = modes[idx][1];
        refreshMarkers();
      });
      return btn;
    },
  });
  new PinModeControl({ position: 'topright' }).addTo(map);
  installGpxToolboxEntry({ map, LRef: L }); // GPX 工具箱：懒加载分包，本地解析零上传
  installTrackCalendarEntry({ map, LRef: L }); // 跑步日历：独立懒加载分包，游客纯本机、成员后台云端补拉
  const shareTokenFromUrl = new URLSearchParams(location.search).get('trackShare'); // 公开轨迹只读分享快照：有参数才懒加载查看器
  if (shareTokenFromUrl) import('./map/track/share-viewer.js').then((m) => m.mountTrackShareViewer({ map, LRef: L, token: shareTokenFromUrl })).catch(() => {});

  initPlayer({ map, state, markerById, routePoints, currentRoute, renderSidebar });
  let allowLegacyPopup = false; // 仅「完整档案」显式请求时放行旧弹窗（autoPan:false 也不移地图）；其余统一进悬浮 BottomSheet
  // 地图页唯一共享 OverlayStack：详情、Lens、工具栈全部进同一栈，Esc 与安卓返回由这一处 installBackHandlers 统一按 LIFO 消费
  mapOverlayStack = getAppOverlayStack(document);
  installAppBackHandlers({
    doc: document,
    onBeforeClose: (reason) => {
      if (mapOverlayStack.count() > 0) return false; // 有浮层在栈内时优先关栈顶浮层（closeTop）
      if (checkinArm && checkinArm.isArmed()) { checkinArm.disarm(reason === 'escape' ? 'escape' : 'back'); return true; }
      return false;
    },
  });
  detailPresenter = createDetailPresenter({
    map,
    overlayStack: mapOverlayStack,
    getNavTarget: (p) => navHref(p, navLinks(p)),
    onOpenLegacyPopup: (p) => {
      const m = markerById.get(p.id);
      if (!m || !map.hasLayer(m)) return;
      if (detailPresenter) detailPresenter.close();
      allowLegacyPopup = true;
      const pop = m.getPopup && m.getPopup();
      if (pop) pop.options.autoPan = false; // 铁律：打开任何详情/弹窗都不自动平移地图
      try { selectMarkerOnMap(p.id, m); m.openPopup(); } finally { allowLegacyPopup = false; }
    },
    onModalChange: (open) => { if (miniCards) miniCards.setModalOpen(open); },
    onLayoutChange: () => { if (miniCards) miniCards.refresh(); },
    isVisited: (p) => state.checked.has(p.id),
    onToggleVisit: (id) => toggleVisitById(id),
    getStore: () => (visitRepo ? visitRepo.store : null),
    getPlatformEntry: (p) => ((window.__ratings__ && window.__ratings__.items) ? window.__ratings__.items[p.id] : null),
    getLoggedIn: () => !!readToken(),
    onAfterSave: async () => {
      const b = await import('../client/storage/runtime-sync.js').then((m) => m.getUserSyncEngine()).catch(() => null);
      if (b && b.engine && typeof b.engine.syncNow === 'function') await b.engine.syncNow().catch(() => {});
    },
    onDetailClosed: () => {
      if (selectionStore && typeof selectionStore.getSelectedId === 'function' && selectionStore.getSelectedId()) selectionStore.select(null);
    },
  });
  // 一次选点打卡模式：纯状态机 + 底部悬浮提示；Esc 与返回键统一由上方共享 OverlayStack 的 onBeforeClose 处理
  checkinArm = createCheckinArmMachine();
  checkinArmView = createCheckinArmView({ map, mapWrap: document.querySelector('.map-wrap'), onCancel: () => checkinArm.disarm('cancel-btn') });
  checkinArm.subscribe((armed) => checkinArmView.sync(armed));

  map.on('popupopen', (e) => {
    if (checkinArm && checkinArm.isArmed()) {
      const src = e.popup && e.popup._source;
      let pid = null;
      for (const [id, mk] of markerById) { if (mk === src) { pid = id; break; } }
      if (map) map.closePopup(e.popup);
      if (pid) void runArmedPick(pid);
      return;
    }
    if (!detailPresenter) return;
    if (allowLegacyPopup) { detailPresenter.close(); return; }
    const src = e.popup && e.popup._source;
    let pid = null;
    for (const [id, mk] of markerById) { if (mk === src) { pid = id; break; } }
    const p = pid && pointById.get(pid);
    if (!p) { if (map) map.closePopup(e.popup); return; }
    if (map) map.closePopup(e.popup); // 立即关掉旧 popup，只展示悬浮 BottomSheet（旧 popup autoPan:false 从未平移地图）
    selectionStore.select(pid);
    detailPresenter.open(p);
  });
  miniCards = installMiniCards({
    map, L,
    getMarkers: () => Array.from(markerById.entries()).map(([id, m]) => ({ p: pointById.get(id), m })).filter((x) => x.p),
    getSelectedId: () => selectionStore.getSelectedId(),
    getDistanceMeters: (p) => myDist(p),
    onOpenPoint: (pid) => { if (checkinArm && checkinArm.isArmed()) { void runArmedPick(pid); return; } const p = pointById.get(pid); if (p && detailPresenter) detailPresenter.open(p); },
    onSummaryActivate: (info) => { // 用户显式点击聚合摘要卡才主动放大到该群组中心
      if (info && Number.isFinite(info.lat) && Number.isFinite(info.lng)) map.flyTo([info.lat, info.lng], Math.min(map.getZoom() + 2, 13));
    },
    onToggleToast: (on) => mapToast(on ? '点位简要小卡已开启（仅本机记忆）' : '点位简要小卡已关闭'),
    openSettings: async () => {
      const { openThemeDialog } = await import('../shared/theme/dialog.js');
      miniCards?.setModalOpen(true);
      openThemeDialog({ onClose: () => miniCards?.setModalOpen(false) });
    },
    getClusterGroups: () => Array.from(regionGroups.values()),
  });
  // 详情 BottomSheet 挂在外部 OverlayStack host 下（不在 mapWrap 内），通过 LayoutArbiter registerZone 注册保留区让小卡避让
  if (miniCards && typeof miniCards.registerZone === 'function') {
    miniCards.registerZone('place-detail-sheet', () => {
      const el = document.querySelector('[data-place-detail]');
      if (!el || !el.isConnected) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    });
  }
  rebuildLensPred();
  mapMobileShell = mountMapMobileShell({
    overlayStack: mapOverlayStack,
    map,
    mapWrap: document.querySelector('.map-wrap'),
    points,
    isMember: () => !!readToken(),
    getVisibleCount: () => visiblePoints().length,
    onFilterApplied: (lens, meta) => {
      mapLensState = lens;
      rebuildLensPred();
      refreshMarkers();
      if (meta && meta.fitView) fitLensBounds();
    },
    onSearch: (q) => matchPoints(q).map((x) => x.p),
    onPickPoint: (p) => {
      // 搜索命中 Lens 之外的点位时先放开地图筛选（applyLens 内部统一刷新一次），再飞行，避免多重刷新抖动
      const reset = reduceLensFilter(mapLensState, { type: 'reset' });
      if (mapMobileShell) { mapMobileShell.applyLens(reset, { save: true, fit: false }); mapMobileShell.closeLens('pick'); }
      else { mapLensState = reset; rebuildLensPred(); refreshMarkers(); }
      flyToPoint(p);
    },
    onOpenTheme: async () => {
      const { openThemeDialog } = await import('../shared/theme/dialog.js');
      miniCards?.setModalOpen(true);
      openThemeDialog({ onClose: () => miniCards?.setModalOpen(false) });
    },
    onToast: (s) => mapToast(s),
    onArmCheckin: () => { if (detailPresenter) detailPresenter.close(); if (checkinArm) checkinArm.arm(); },
    isCheckinArmed: () => !!(checkinArm && checkinArm.isArmed()),
    onDisarmCheckin: (reason) => { if (checkinArm) checkinArm.disarm(reason || 'back'); },
    isDetailOpen: () => !!(detailPresenter && detailPresenter.isOpen()),
    onDetailClose: () => { if (detailPresenter) detailPresenter.close(); },
  });
  // 非地图页展开式工具栈「GPX 与跑步」跨页直达：消费一次 ?tool=gpx 参数
  if (new URLSearchParams(location.search).get('tool') === 'gpx') {
    try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
    setTimeout(() => {
      const b = document.querySelector('[data-gpx-entry]');
      if (b && !b.textContent.startsWith('收起')) b.click();
    }, 450);
  }
}

  bindEvents();
  refreshMarkers();
  renderSidebar();
  renderChrome();
  installShortcuts({
    search: focusSidebarSearch,
    region: cycleRegion,
    nextPoint: () => stepPoint(1),
    prevPoint: () => stepPoint(-1),
    sidebar: () => document.getElementById('sidebar-toggle').click(),
    today: () => { location.href = './today.html'; },
    plan: () => { location.href = './plan.html'; },
  });
}

// 页面挂载入口：模块被 import 时顶层零 DOM / window / localStorage 写入 / 订阅副作用。
// 由 src/entries/map.js（仅 map.html 加载）显式调用 mountMapPage()；幂等返回同一 Promise。
let mountPromise = null;
export function mountMapPage() {
  if (mountPromise) return mountPromise;
  mountPromise = main().catch(err => {
    console.error(err);
    const statsEl = typeof document !== 'undefined' ? document.getElementById('sb-stats') : null;
    if (statsEl) statsEl.textContent = '⚠️ 加载失败:' + ((err && err.message) || '未知错误');
  });
  return mountPromise;
}
