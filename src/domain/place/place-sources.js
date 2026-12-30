// 外部建点来源（place-sources）纯函数层：地图链接/坐标串解析、SSRF 跳转白名单、OSM tags→分类映射、多源候选合并
// 浏览器与 Node 服务端共用；零 DOM / 零 fetch / 零外部 npm import。
import { gcj2wgs } from '../geo/coords.js';
import { canonicalTypeForInput } from '../taxonomy/type-normalize.js';
import { findCategoryNode, categoryIdForType } from '../taxonomy/registry.js';
import { parseCoordinatePairText } from './place-draft.js';
import { normalizeNameForCompare, haversineMeters, externalRefsOverlap } from './place-merge.js';

const ALLOWED_LINK_HOST_SUFFIXES = [
  'amap.com', 'autonavi.com', 'goo.gl', 'google.com', 'google.cn', 'maps.google.com',
];

export function isAllowedMapLinkUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    return ALLOWED_LINK_HOST_SUFFIXES.some((s) => host === s || host.endsWith('.' + s));
  } catch { return false; }
}

export function extractCoordsFromText(text) {
  const s = String(text || '');
  // 1) Google @lat,lon
  let m = s.match(/@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)(?:,|\?|$|[\s"'<>])/);
  if (m) {
    const lat = Number(m[1]), lon = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon, datum: 'wgs84' };
  }
  // 2) Google !3dlat!4dlon
  m = s.match(/!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/);
  if (m) {
    const lat = Number(m[1]), lon = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon, datum: 'wgs84' };
  }
  // 3) 查询参数 ll= / query= / q= / center= 的 lat,lon（仅 google 链接调用时上下文明确）
  m = s.match(/(?:[?&](?:q|query|ll|center|destination)=)(-?\d{1,2}(?:\.\d+)?)%2C(-?\d{1,3}(?:\.\d+)?)|(?:[?&](?:q|query|ll|center)=)(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/i);
  if (m) {
    const lat = Number(m[1] || m[3]), lon = Number(m[2] || m[4]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { lat, lon, datum: 'wgs84' };
  }
  return null;
}

/**
 * 解析用户粘贴内容：坐标对 / 高德 marker 链接 / 高德 place 链接 / Google 坐标链接 / 短链（交服务端白名单解析）
 * 返回：
 *  { kind: 'coords', lat, lon, provider? }（恒为 WGS84）
 *  { kind: 'amap-poi', poiId }
 *  { kind: 'redirect', url }
 *  { kind: 'unsupported', reason }
 */
export function parseMapLinkOrCoords(input) {
  const s = String(input || '').trim();
  if (!s) return { kind: 'unsupported', reason: 'empty' };
  // 纯坐标串（注意 uri.amap 等链接含 & 参数不能被误拆成坐标，先判 URL）
  if (!/^https?:\/\//i.test(s)) {
    const p = parseCoordinatePairText(s);
    if (p) return { kind: 'coords', lat: p.lat, lon: p.lon };
  }
  // 高德链接：position=lon,lat 是 GCJ-02！
  if (/(?:^|\/)?(?:uri\.)?amap\.com|autonavi\.com/i.test(s) || /amap\.com/i.test(s)) {
    const posMatch = s.match(/[?&]position=(-?\d+(?:\.\d+)?)%2C(-?\d+(?:\.\d+)?)|[?&]position=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/i);
    if (posMatch) {
      const gLon = Number(posMatch[1] || posMatch[3]);
      const gLat = Number(posMatch[2] || posMatch[4]);
      const [wLat, wLon] = gcj2wgs(gLat, gLon);
      return { kind: 'coords', lat: Math.round(wLat * 1e7) / 1e7, lon: Math.round(wLon * 1e7) / 1e7, provider: '高德链接', convertedFrom: 'gcj02' };
    }
    const idMatch = s.match(/\/place\/([A-Za-z0-9]{6,24})|[?&]poiid=([A-Za-z0-9]{6,24})|[?&]poiId=([A-Za-z0-9]{6,24})/i);
    if (idMatch) return { kind: 'amap-poi', poiId: idMatch[1] || idMatch[2] || idMatch[3] };
  }
  const c = extractCoordsFromText(s);
  if (c) return { kind: 'coords', lat: c.lat, lon: c.lon, provider: '地图链接' };
  if (/^https?:\/\//i.test(s)) {
    if (isAllowedMapLinkUrl(s)) return { kind: 'redirect', url: s };
    return { kind: 'unsupported', reason: 'domain-not-allowed' };
  }
  return { kind: 'unsupported', reason: 'unrecognized' };
}

// OSM tags → 本站主分类/受控 type 映射（顺序即优先级，先具体后宽泛）
const OSM_TAG_CATEGORY_RULES = [
  ['aeroway', ['aerodrome'], 'transit.airport'],
  ['railway', ['subway_entrance'], 'transit.metro'],
  ['station', ['subway'], 'transit.metro'],
  ['railway', ['station', 'halt'], 'transit.rail'],
  ['public_transport', ['station', 'stop_position', 'platform'], 'transit.hub'],
  ['amenity', ['bus_station', 'ferry_terminal'], 'transit.water'],
  ['amenity', ['restaurant', 'cafe', 'bar', 'fast_food', 'food_court', 'pub', 'coffee_shop', 'biergarten', 'ice_cream'], 'food.dining'],
  ['tourism', ['hotel', 'hostel', 'guest_house', 'motel', 'alpine_hut', 'chalet'], 'stay.lodging'],
  ['tourism', ['museum', 'gallery'], 'culture.museum'],
  ['amenity', ['arts_centre', 'exhibition_centre', 'planetarium'], 'culture.museum'],
  ['amenity', ['place_of_worship'], 'culture.religion'],
  ['historic', ['castle', 'palace', 'fort'], 'culture.palace'],
  ['historic', ['monument', 'memorial'], 'culture.memorial'],
  ['historic', ['industrial', 'factory', 'mine', 'railway', 'bridge', 'watermill', 'windmill'], 'culture.heritage-industry'],
  ['man_made', ['tower', 'lighthouse'], 'sight.landmark'],
  ['historic', ['archaeological_site', 'ruins', 'citywalls', 'wayside_cross', 'boundary_stone'], 'sight.urban-memory'],
  ['amenity', ['library'], 'sight.library'],
  ['shop', ['books'], 'sight.library'],
  ['shop', ['mall', 'department_store', 'supermarket', 'clothes', 'souvenir', 'gift'], 'ent.shopping'],
  ['amenity', ['theatre', 'cinema', 'arts_centre', 'concert_hall'], 'ent.performance'],
  ['leisure', ['park', 'garden', 'nature_reserve', 'forest'], 'nature.park'],
  ['natural', ['beach'], 'nature.beach'],
  ['tourism', ['viewpoint'], 'sight.viewpoint'],
  ['tourism', ['attraction', 'theme_park', 'zoo', 'aquarium'], 'sight.landmark'],
  ['place', ['square'], 'sight.landmark'],
  ['amenity', ['marketplace'], 'ent.shopping'],
];

export function mapOsmTagsToCategory(tags = {}, typeVocab = null) {
  for (const [k, vals, cid] of OSM_TAG_CATEGORY_RULES) {
    const v = tags[k];
    if (v !== undefined && vals.includes(String(v))) {
      const node = findCategoryNode(cid);
      const t = node && node.legacyTypes && node.legacyTypes[0] ? node.legacyTypes[0] : '地标';
      return { categoryId: cid, type: t };
    }
  }
  return null;
}

export function osmTagsToCandidateFields(tags = {}) {
  const cat = mapOsmTagsToCategory(tags);
  const out = { ...cat };
  const opening = tags.opening_hours;
  if (opening && String(opening).trim()) out.hours = String(opening).trim().slice(0, 120);
  const site = tags.website || tags['contact:website'];
  if (site && /^https?:\/\//i.test(String(site).trim())) out.url = String(site).trim();
  if (tags.wikidata) out.externalRefs = { wikidata: String(tags.wikidata).trim() };
  return out;
}

export function amapTypeToCategory(amapTypeStr) {
  const firstSeg = String(amapTypeStr || '').split(';')[0].trim();
  const type = canonicalTypeForInput(firstSeg, {});
  const cid = categoryIdForType(type);
  return { type: cid !== 'uncategorized' ? type : '地标', categoryId: cid !== 'uncategorized' ? cid : 'sight.landmark' };
}

/** 多源搜索结果合并：按列表传入顺序优先保留，去重规则：共享 externalRefs 或（距离 ≤60m 且归一化同名/互相包含） */
export function mergePlaceCandidates(lists = [], { dedupMeters = 60 } = {}) {
  const out = [];
  for (const list of lists) {
    for (const cand of (Array.isArray(list) ? list : [])) {
      if (!cand || !Number.isFinite(Number(cand.lat)) || !Number.isFinite(Number(cand.lon))) continue;
      const cName = normalizeNameForCompare(cand.name);
      let dup = false;
      for (const prev of out) {
        if (externalRefsOverlap(cand.externalRefs || {}, prev.externalRefs || {})) { dup = true; break; }
        const dist = haversineMeters(Number(cand.lat), Number(cand.lon), Number(prev.lat), Number(prev.lon));
        const pName = normalizeNameForCompare(prev.name);
        const nameNear = cName && pName && (cName === pName || (cName.length >= 2 && pName.includes(cName)) || (pName.length >= 2 && cName.includes(pName)));
        if (dist !== null && dist <= dedupMeters && nameNear) { dup = true; break; }
      }
      if (!dup) out.push(cand);
    }
  }
  return out;
}
