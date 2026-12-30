// 点位去重与差异合并纯函数（借鉴 TREK 软去重/忽略配对/非破坏刷新的机制思想，clean-room 自写）
// 原则：
//  - 外部平台 ID（externalRefs.amap/osm/wikidata）优先于名称与坐标判重；
//  - 疑似同名/近邻只做「候选提示」软确认，不在领域函数里直接拒绝保存；
//  - 忽略配对键持久化后，同一对点不再反复提示；
//  - 外部资料刷新只默认填空字段，已有非空值不自动覆盖，来源为空的字段绝不清空。

export const DEDUP_DEFAULTS = Object.freeze({ exactNameRadiusMeters: 80, similarNameRadiusMeters: 250, mergeNearNameMaxChars: 30 });

export function haversineMeters(lat1, lon1, lat2, lon2) {
  if (![lat1, lon1, lat2, lon2].every((n) => Number.isFinite(Number(n)))) return null;
  const rad = Math.PI / 180;
  const dLat = (Number(lat2) - Number(lat1)) * rad;
  const dLon = (Number(lon2) - Number(lon1)) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(Number(lat1) * rad) * Math.cos(Number(lat2) * rad) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a))));
}

export function normalizeNameForCompare(s) {
  return String(s || '').toLowerCase().replace(/[\s\-—·・,，。.]/g, '').trim();
}

export function baseNameForCompare(s) {
  const raw = String(s || '').replace(/（[^）]*）/g, ' ').replace(/\([^)]*\)/g, ' ').trim();
  return normalizeNameForCompare(raw || s);
}

export function externalRefsOf(obj = {}) {
  const out = {};
  const raw = obj && obj.externalRefs && typeof obj.externalRefs === 'object' ? obj.externalRefs : {};
  for (const k of ['amap', 'osm', 'wikidata']) {
    const v = raw[k] !== undefined && raw[k] !== null ? String(raw[k]).trim() : '';
    if (v) out[k] = v.slice(0, 120);
  }
  if (!out.amap && obj.amapPoiId) out.amap = String(obj.amapPoiId).trim();
  if (!out.osm && obj.osmId) out.osm = String(obj.osmId).trim();
  return out;
}

export function externalRefsOverlap(a = {}, b = {}) {
  const ra = externalRefsOf(a), rb = externalRefsOf(b);
  for (const k of ['amap', 'osm', 'wikidata']) {
    if (ra[k] && rb[k] && ra[k] === rb[k]) return k;
  }
  return null;
}

export function mergePairKey(idA, idB) {
  return [String(idA || ''), String(idB || '')].sort().join('|');
}

/** 找疑似重复候选（忽略 ignoreId 自身与 ignoredPairs 中的 mergePairKey） */
export function findDuplicateCandidates(candidate = {}, existingPoints = [], options = {}) {
  if (!candidate || typeof candidate !== 'object') return [];
  const cfg = { ...DEDUP_DEFAULTS, ...(options || {}) };
  const ignored = options.ignoredPairs instanceof Set ? options.ignoredPairs : new Set(Array.isArray(options.ignoredPairs) ? options.ignoredPairs : []);
  const selfId = options.ignoreId !== undefined ? String(options.ignoreId) : (candidate.id ? String(candidate.id) : null);
  const cName = normalizeNameForCompare(candidate.name);
  const cBase = baseNameForCompare(candidate.name);
  const hasCoord = Number.isFinite(Number(candidate.lat)) && Number.isFinite(Number(candidate.lon)) && !(candidate.lat === 0 && candidate.lon === 0);
  const out = [];

  for (const p of existingPoints || []) {
    if (!p || (selfId !== null && String(p.id) === selfId)) continue;
    if (ignored.has(mergePairKey(candidate.id || candidate.name || '', p.id || ''))) continue;
    const extKey = externalRefsOverlap(candidate, p);
    const pCoord = Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)) && !(p.lat === 0 && p.lon === 0);
    const dist = hasCoord && pCoord ? haversineMeters(candidate.lat, candidate.lon, p.lat, p.lon) : null;
    const pName = normalizeNameForCompare(p.name);
    const sameCity = !!candidate.city && candidate.city === p.city;

    if (extKey) {
      out.push({ point: p, reason: 'external_id', externalKey: extKey, distanceMeters: dist });
      continue;
    }
    if (cName && pName && cName === pName) {
      if (dist !== null && dist <= cfg.exactNameRadiusMeters) {
        out.push({ point: p, reason: 'name_nearby', distanceMeters: dist });
      } else if (dist === null && sameCity) {
        out.push({ point: p, reason: 'name_nearby', distanceMeters: null });
      }
      continue;
    }
    const pBase = baseNameForCompare(p.name);
    const similar = (cBase.length >= 2 && pBase && (cBase === pBase || (cBase.length >= 3 && pBase.includes(cBase)) || (pBase.length >= 3 && cBase.includes(pBase))));
    if (similar && dist !== null && dist <= cfg.similarNameRadiusMeters) {
      out.push({ point: p, reason: 'similar_nearby', distanceMeters: dist });
    }
  }

  const rank = { external_id: 0, name_nearby: 1, similar_nearby: 2 };
  return out.sort((a, b) => (rank[a.reason] - rank[b.reason]) || ((a.distanceMeters ?? 999999) - (b.distanceMeters ?? 999999)));
}

export function canonicalStableStringify(value) {
  if (value === undefined) return 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalStableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalStableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** 轻量 FNV-1a 32 位稳定哈希（判脏比较用，非密码学用途） */
export function stableValueHash(value) {
  const s = canonicalStableStringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function isEmptyFieldValue(v) {
  return v === undefined || v === null || (typeof v === 'string' && (!v.trim() || v.trim() === 'unknown'));
}

/**
 * 非破坏差异合并计划（外部刷新 / 来源重查）：
 * - 只处理 incoming 里非空值字段；空值/unknown 绝不覆盖现有值；
 * - current 为空 → autoApply=true（默认勾选）；
 * - 当前值已被人工改过（protectedFields 或 sourceHashes 与当前值哈希不符）→ 标 manual_override，不自动覆盖；
 * - 其余非空差异 → autoApply=false（needs_confirm），交由用户显式勾选。
 */
export function planNonDestructiveMerge({ current = {}, incoming = {}, fields = [], protectedFields = [], sourceHashes = {} } = {}) {
  const protectedSet = new Set(protectedFields || []);
  const decisions = [];
  const patch = {};
  const keys = fields.length ? fields : Object.keys(incoming || {});
  for (const field of keys) {
    if (!Object.prototype.hasOwnProperty.call(incoming, field)) continue;
    const nextVal = incoming[field];
    if (isEmptyFieldValue(nextVal)) continue; // 来源空值绝不清空
    const curVal = current ? current[field] : undefined;
    if (curVal === nextVal || canonicalStableStringify(curVal) === canonicalStableStringify(nextVal)) continue;
    if (isEmptyFieldValue(curVal)) {
      patch[field] = nextVal;
      decisions.push({ field, currentValue: curVal, incomingValue: nextVal, autoApply: true, reason: 'fill_empty' });
      continue;
    }
    const hashMismatch = sourceHashes && sourceHashes[field] && stableValueHash(curVal) !== sourceHashes[field];
    const manual = protectedSet.has(field) || hashMismatch;
    decisions.push({ field, currentValue: curVal, incomingValue: nextVal, autoApply: false, reason: manual ? 'manual_override' : 'needs_confirm' });
  }
  return { patch, decisions };
}
