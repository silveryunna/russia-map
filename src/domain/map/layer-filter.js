// 地图统一筛选模型（纯函数 reducer + 统一可见要素计算，零 DOM/storage 全局）
// 唯一事实源：波轮 Lens、侧栏城市胶囊、板块 chip、分类 facet、动线预览全部归并到这一个 MapFilterState。
// HUD 计数/范围、地图渲染、小卡候选全部从 computeMapView 同一份输出读取，杜绝「HUD 报 134、图上画 0」。
import {
  ALL_COUNTRY, ALL_CITY, sanitizeLensFilter, reduceLensFilter, createLensPredicate, countryOfPoint, countryOfCity,
} from './lens-filter.js';

export { ALL_COUNTRY, ALL_CITY, countryOfPoint, countryOfCity };

export function defaultMapFilter() {
  return {
    country: ALL_COUNTRY,
    city: ALL_CITY,
    groups: [],
    done: 'all',
    catFilter: [],
    facetFilter: [],
    lifeOnly: false,
    mode: 'explore',      // 'explore' 普通点位探索 | 'route' 单条动线预览
    routeId: null,
    exemptPid: null,      // ?pid= 深链临时豁免（只放行这一个点，不改写本机 Lens 持久化）
  };
}

export function sanitizeMapFilter(raw) {
  const base = defaultMapFilter();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const l = sanitizeLensFilter({ country: raw.country, city: raw.city, groups: raw.groups, done: raw.done });
  // 国家与城市一致性兜底：具体城市不属于当前具体国家时把城市放回全部
  let city = l.city;
  if (l.country !== ALL_COUNTRY && city !== ALL_CITY && countryOfCity(city, '') !== l.country) city = ALL_CITY;
  const mode = raw.mode === 'route' && typeof raw.routeId === 'string' && raw.routeId ? 'route' : 'explore';
  const cleanArr = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.length > 0))] : []);
  return {
    country: l.country,
    city,
    groups: l.groups,
    done: l.done,
    catFilter: cleanArr(raw.catFilter),
    facetFilter: cleanArr(raw.facetFilter),
    lifeOnly: mode === 'route' ? false : !!raw.lifeOnly,
    mode,
    routeId: mode === 'route' ? raw.routeId : null,
    exemptPid: typeof raw.exemptPid === 'string' && raw.exemptPid ? raw.exemptPid : null,
  };
}

/** 只抽取需要持久化进 map.filter.v1 的 Lens 四字段（保持既有存储 schema 不变） */
export function pickLensPersist(state) {
  const s = sanitizeMapFilter(state);
  return { country: s.country, city: s.city, groups: s.groups, done: s.done };
}

/**
 * 统一 reducer：所有地图筛选变更的唯一入口。
 * D2 拍板：在动线预览态改变国家或城市 Lens（含侧栏城市胶囊）→ 自动退出单条动线回到 explore。
 */
export function reduceMapFilter(state, action) {
  const s = sanitizeMapFilter(state);
  const a = action || {};
  const type = a.type;

  if (type === 'lens' || ['set-country', 'set-city', 'toggle-group', 'set-done', 'reset'].includes(type)) {
    const lensAction = type === 'lens' ? a.action : a;
    if (lensAction && lensAction.type === 'reset') return defaultMapFilter();
    const prevLens = sanitizeLensFilter(s);
    const nextLens = reduceLensFilter(prevLens, lensAction || {});
    const locChanged = nextLens.country !== s.country || nextLens.city !== s.city;
    const next = {
      ...s,
      country: nextLens.country,
      city: nextLens.city,
      groups: nextLens.groups,
      done: nextLens.done,
      exemptPid: locChanged ? null : s.exemptPid,
    };
    if (locChanged && next.mode === 'route') {
      next.mode = 'explore'; next.routeId = null; // D2：自动退动线
    }
    return sanitizeMapFilter(next);
  }

  if (type === 'set-city-pill') {
    const rawCity = String(a.city || '').trim();
    const city = !rawCity || rawCity === '全部' ? ALL_CITY : rawCity;
    return reduceMapFilter(s, { type: 'set-city', city });
  }

  if (type === 'apply-lens') {
    // 给 commitLensFilter(next) 兼容入口用：直接按目标 Lens 四字段合并并走同一咬合/退动线规则
    const target = sanitizeLensFilter(a.next);
    const locChanged = target.country !== s.country || target.city !== s.city;
    const next = {
      ...s,
      country: target.country, city: target.city, groups: target.groups, done: target.done,
      exemptPid: locChanged ? null : s.exemptPid,
    };
    if (locChanged && next.mode === 'route') { next.mode = 'explore'; next.routeId = null; }
    return sanitizeMapFilter(next);
  }

  if (type === 'toggle-cat') {
    const id = String(a.id || '');
    if (!id) return s;
    const has = s.catFilter.includes(id);
    return { ...s, catFilter: has ? s.catFilter.filter((x) => x !== id) : [...s.catFilter, id] };
  }
  if (type === 'set-cat-filter') return { ...s, catFilter: Array.isArray(a.ids) ? a.ids.slice() : [] };

  if (type === 'toggle-facet') {
    const key = String(a.key || '');
    if (!key) return s;
    const has = s.facetFilter.includes(key);
    return { ...s, facetFilter: has ? s.facetFilter.filter((x) => x !== key) : [...s.facetFilter, key] };
  }

  if (type === 'set-life') {
    const lifeOnly = !!a.lifeOnly;
    return sanitizeMapFilter({ ...s, lifeOnly, ...(lifeOnly ? { mode: 'explore', routeId: null } : {}) });
  }

  if (type === 'set-view-mode') {
    if (a.view === 'life') return sanitizeMapFilter({ ...s, lifeOnly: true, mode: 'explore', routeId: null });
    return sanitizeMapFilter({ ...s, lifeOnly: false, mode: 'explore', routeId: null });
  }

  if (type === 'open-route') {
    const routeId = typeof a.routeId === 'string' && a.routeId ? a.routeId : null;
    if (!routeId) return { ...s, mode: 'explore', routeId: null };
    return { ...s, mode: 'route', routeId, lifeOnly: false, exemptPid: null };
  }

  if (type === 'close-route') return { ...s, mode: 'explore', routeId: null };
  if (type === 'set-exempt') return { ...s, exemptPid: typeof a.pid === 'string' && a.pid ? a.pid : null };
  if (type === 'reveal-point') {
    const pid = typeof a.pid === 'string' && a.pid ? a.pid : null;
    if (!pid) return s;
    return sanitizeMapFilter({ ...s, exemptPid: pid, mode: 'explore', routeId: null, lifeOnly: false });
  }
  return s;
}

export function findRouteById(routes, routeId) {
  return (routes || []).find((r) => r && r.id === routeId) || null;
}

function resolveRouteStops(route, pointById, pointByName) {
  const out = [];
  let n = 0;
  for (const st of (route && Array.isArray(route.steps) ? route.steps : [])) {
    const p = (st && st.pointId && pointById.get(st.pointId)) || (st && st.point && pointByName.get(st.point)) || null;
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
    n += 1;
    out.push({ p, n, stepNote: st.note || '' });
  }
  return out;
}

function overlayInViewport(lat, lon, viewportWgs) {
  if (!viewportWgs || typeof viewportWgs !== 'object') return true;
  const { minLat, maxLat, minLon, maxLon } = viewportWgs;
  if (![minLat, maxLat, minLon, maxLon].every(Number.isFinite)) return true;
  return lat >= minLat && lat <= maxLat && lon >= minLon && lon <= maxLon;
}

/**
 * 统一可见要素计算（纯函数）：
 *  - mode==='explore'：点位主层按 Lens（国家/城市/分类组/打卡）+ 侧栏分类 facet + lifeOnly 过滤；深链 exemptPid 临时豁免并回；
 *  - mode==='route'：点位主层不重复画普通针（动线站标由 routeFeatures 给出编号站标与连线），避免双层重叠；
 *  - 覆盖层（水上巴士航线/码头）：国家上下文优先用 Lens 国家，route 模式无 Lens 国家时用动线所属国家；「全部」时只显示当前视野内的覆盖层。
 */
export function computeMapView(state, data = {}, helpers = {}) {
  const s = sanitizeMapFilter(state);
  const points = (Array.isArray(data.points) ? data.points : []).filter((p) => p && !p.pending);
  const pointById = data.pointById || new Map(points.map((p) => [p.id, p]));
  const pointByName = data.pointByName || new Map(points.map((p) => [p.name, p]));
  const isVisited = typeof helpers.isVisited === 'function' ? helpers.isVisited : () => false;
  const matchesFacet = typeof helpers.matchesFacet === 'function' ? helpers.matchesFacet : () => true;
  const lifeCat = typeof helpers.lifeCat === 'function' ? helpers.lifeCat : () => null;
  const countryOf = typeof helpers.countryOfPoint === 'function' ? helpers.countryOfPoint : (p) => countryOfPoint(p);
  const visitedSet = helpers.visitedSet || null;
  const visitedOf = (p) => (visitedSet ? visitedSet.has(p.id) : !!isVisited(p));

  // 用官方 Lens 谓词统一过滤（与 Lens 持久化口径完全一致，groups 经注入 groupOfPoint 判定）
  const groupOfPoint = typeof helpers.groupOfPoint === 'function' ? helpers.groupOfPoint : () => null;
  const lensPred = createLensPredicate(s, { groupOfPoint, isVisited: visitedOf });

  const activeRoute = s.mode === 'route' ? findRouteById(data.routes, s.routeId) : null;
  const mode = activeRoute ? 'route' : 'explore';
  const effectiveState = mode === 'explore' && s.mode === 'route'
    ? { ...s, mode: 'explore', routeId: null }
    : s;

  let placeItems = [];
  let routeFeatures = null;

  if (mode === 'route' && activeRoute) {
    const route = activeRoute;
    const rawStops = resolveRouteStops(route, pointById, pointByName);
    const stops = rawStops.map(({ p, n, stepNote }) => ({
      uid: `r:${route.id}:${n}`,
      pointId: p.id,
      n,
      lat: p.lat,
      lon: p.lon,
      label: String(n),
      stepNote,
      p,
    }));
    const routeCountry = stops.length ? countryOf(stops[0].p) : countryOfCity(route.city || '', '');
    routeFeatures = {
      routeId: route.id,
      name: route.name || route.city || route.id,
      city: route.city || '',
      country: routeCountry && routeCountry !== '其他' ? routeCountry : '',
      stops,
      lineWgs: stops.map((st) => [st.lat, st.lon]),
    };
  } else {
    placeItems = points.filter((p) => {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return false;
      const baseOk = lensPred(p) && matchesFacet(p) && (!effectiveState.lifeOnly || !!lifeCat(p));
      if (baseOk) return true;
      if (effectiveState.exemptPid && p.id === effectiveState.exemptPid) return true;
      return false;
    }).map((p) => ({
      id: p.id,
      uid: 'p:' + p.id,
      pointId: p.id,
      layerKey: 'places',
      lat: p.lat,
      lon: p.lon,
      country: countryOf(p),
      city: p.city || '',
      p,
    }));
  }

  // 覆盖层（航线 + 码头）：中国上下文绝不显示俄罗斯航线/码头
  let effectiveCountry = effectiveState.country !== ALL_COUNTRY ? effectiveState.country : null;
  if (!effectiveCountry && routeFeatures && routeFeatures.country) effectiveCountry = routeFeatures.country;
  const overlayFeatures = { polylines: [], stops: [] };
  for (const n of (Array.isArray(data.overlays) ? data.overlays : [])) {
    if (!n || typeof n !== 'object') continue;
    const oCountry = countryOfCity(n.city || '', n.country || '');
    if (effectiveCountry) {
      if (oCountry !== effectiveCountry) continue;
    } else {
      // 全部范围时只画落在当前视野扩展框内的线路，避免国外码头铺满全球缩略图
      const pts = Array.isArray(n.pts) ? n.pts : [];
      const inView = pts.some((pt) => Array.isArray(pt) && overlayInViewport(pt[0], pt[1], data.viewportWgs || null));
      if (!inView) continue;
    }
    /* 设计门 L1 · 例外 · Leaflet SVG stroke 属性不解析 CSS var · 覆盖层数据缺 color 时兜底色 */
    const color = /^#[0-9a-fA-F]{6}$/.test(n.color || '') ? n.color : '#00796B';
    const titlePlain = String(n.title || n.popup || n.city || '线路')
      .replace(/<[^>]*>/g, ' ')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
    const latlngsWgs = (Array.isArray(n.pts) ? n.pts : [])
      .filter((pt) => Array.isArray(pt) && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
      .map((pt) => [pt[0], pt[1]]);
    if (latlngsWgs.length >= 2) {
      overlayFeatures.polylines.push({
        key: 'ovline:' + (n.id || titlePlain),
        layerKey: 'overlays',
        latlngsWgs,
        color, weight: Number(n.weight) || 3, opacity: Number(n.opacity) || 0.8, dashArray: n.dash || '2 8',
        title: titlePlain || `${n.city || ''}线路`,
      });
    }
    (Array.isArray(n.stops) ? n.stops : []).forEach((st, i) => {
      if (!st || !Number.isFinite(st.lat) || !Number.isFinite(st.lon)) return;
      if (!effectiveCountry && !overlayInViewport(st.lat, st.lon, data.viewportWgs || null)) return;
      overlayFeatures.stops.push({
        uid: `ovstop:${n.id || i}:${i}`,
        pointId: null,
        overlayId: n.id || '',
        layerKey: 'overlays',
        kind: 'overlay-stop',
        lat: st.lat,
        lon: st.lon,
        color,
        label: String(st.label || titlePlain || '码头'),
        lineTitle: titlePlain || `${n.city || ''}线路`,
      });
    });
  }

  let scopeLabel;
  if (routeFeatures) scopeLabel = `动线 · ${routeFeatures.name}`;
  else if (effectiveState.city !== ALL_CITY) scopeLabel = `${effectiveState.country} · ${effectiveState.city}`;
  else if (effectiveState.country !== ALL_COUNTRY) scopeLabel = effectiveState.country;
  else scopeLabel = '全部范围';

  return {
    filter: effectiveState,
    mode,
    placeItems,
    routeFeatures,
    overlayFeatures,
    summary: {
      scopeLabel,
      // 点位计数永远与探索态真实上图点位同源；动线预览态显式显示站数（范围文字同样写「动线 · 名」，绝不拼假口径）
      countLabel: routeFeatures ? routeFeatures.stops.length : placeItems.length,
      visiblePointCount: placeItems.length,
      overlayStopCount: overlayFeatures.stops.length,
    },
  };
}
