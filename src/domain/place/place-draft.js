// 点位草稿归一（PlaceDraft）与来源归属划分（纯函数，不改入参）
// 目标：调用方最少只给 name / city / lat / lon（+ 可选 type 或 categoryId），其余由本模块确定性补齐：
//  - type 别名归一、categoryId 推导（显式合法 categoryId 优先并反推合法 type）、country/region/cluster；
//  - 未填停留时长时按分类给保守默认 estimate 时长并标 durationBasis='estimate'（UI 自动带「未核实」小字、排程可选中）；
//  - 支持 GCJ-02 输入自动转 WGS-84（datum: 'gcj02'，只转一次）。
import { findCategoryNode, categoryIdForType, defaultDurationForCategory, CONTROLLED_TYPES } from '../taxonomy/registry.js';
import { canonicalTypeForInput } from '../taxonomy/type-normalize.js';
import { countryForCity, regionIdForCountry } from './city-registry.js';
import { gcj2wgs } from '../geo/coords.js';
import { LEDGER_FACT_TO_POINT_KEY } from './place-schema.js';

export function parseCoordinatePairText(raw) {
  if (typeof raw !== 'string') return null;
  const parts = raw.trim().split(/[,，;；\s]+/).filter(Boolean).map(Number);
  if (parts.length !== 2 || !parts.every((n) => Number.isFinite(n))) return null;
  // 判断哪一个是纬度（|值|<=90 且另一个为经度；两者都<=90 时按 lat,lon 惯例）
  const [a, b] = parts;
  if (Math.abs(a) <= 90 && Math.abs(b) <= 180) return { lat: a, lon: b };
  if (Math.abs(b) <= 90 && Math.abs(a) <= 180) return { lat: b, lon: a };
  return null;
}

function toFiniteNumberOr(v, fallback) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return fallback;
}

function cleanStrList(v, { maxItems = 20, maxLen = 60 } = {}) {
  const arr = Array.isArray(v) ? v : (typeof v === 'string' ? v.split(/[,，、;；]/g) : []);
  const out = [];
  for (const item of arr) {
    const s = String(item || '').trim().slice(0, maxLen);
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * 归一点位草稿 → { draft, warnings, meta }
 * 输入支持普通点位字段或精简表单字段（含 coords 文本/coordsArray）；datum='gcj02' 时坐标自动转 WGS84。
 */
export function normalizePlaceDraft(input = {}, options = {}) {
  const warnings = [];
  const src = { ...(input || {}) };
  const draft = {};

  // 1) 坐标解析与 datum 归一（输出恒为 WGS84）
  let lat = toFiniteNumberOr(src.lat, undefined);
  let lon = toFiniteNumberOr(src.lon, undefined);
  if ((lat === undefined || lon === undefined) && src.coords !== undefined) {
    const pair = Array.isArray(src.coords) && src.coords.length >= 2
      ? { lat: Number(src.coords[0]), lon: Number(src.coords[1]) }
      : parseCoordinatePairText(String(src.coords));
    if (pair && Number.isFinite(pair.lat) && Number.isFinite(pair.lon)) { lat = pair.lat; lon = pair.lon; }
  }
  const datum = String(src.datum || src.coordsDatum || 'wgs84').toLowerCase();
  if (lat !== undefined && lon !== undefined) {
    if (datum === 'gcj02' || datum === 'gcj-02') {
      const [wLat, wLon] = gcj2wgs(lat, lon);
      lat = Math.round(wLat * 1e7) / 1e7;
      lon = Math.round(wLon * 1e7) / 1e7;
      warnings.push('坐标已从 GCJ-02 转换为 WGS84 存储');
      draft.coordsConvertedFrom = 'gcj02';
    }
    draft.lat = lat;
    draft.lon = lon;
  }

  // 2) categoryId 与 type 双向协调
  const rawCid = typeof src.categoryId === 'string' ? src.categoryId.trim() : '';
  let catNode = rawCid ? findCategoryNode(rawCid) : null;
  if (catNode && catNode.filterableInExplorer === false && rawCid !== 'uncategorized') catNode = null;
  const effectiveRawType = src.type || options.defaultType || '';
  let type = canonicalTypeForInput(effectiveRawType, { name: src.name, typeVocab: CONTROLLED_TYPES });
  if (catNode && catNode.id !== 'uncategorized') {
    // 若 type 是空/其他且该分类有明确 legacyType，优先从分类反推一致的受控 type
    if ((!effectiveRawType || type === '其他') && Array.isArray(catNode.legacyTypes) && catNode.legacyTypes.length) {
      type = catNode.legacyTypes[0];
    }
  }
  if (!CONTROLLED_TYPES.includes(type)) type = '其他';
  draft.type = type;
  const resolvedCid = catNode && catNode.id !== 'uncategorized' ? catNode.id : categoryIdForType(type);
  draft.categoryId = resolvedCid;
  catNode = findCategoryNode(resolvedCid) || catNode;

  // 3) 文本基础字段
  const copyTrim = (k, max = 400) => {
    if (src[k] !== undefined && src[k] !== null) {
      const s = String(src[k]).trim().slice(0, max);
      if (s) draft[k] = s;
    }
  };
  copyTrim('name', 120);
  copyTrim('city', 40);
  copyTrim('name_en', 160);
  copyTrim('name_local', 160);
  copyTrim('shortLabel', 24);
  copyTrim('shortNote', 40);
  copyTrim('highlight', 600);
  copyTrim('note', 600);
  copyTrim('hours', 80);
  copyTrim('cluster', 80);
  if (!draft.cluster) draft.cluster = '独立点位';
  if (src.url !== undefined && src.url !== null && String(src.url).trim()) draft.url = String(src.url).trim().slice(0, 300);

  if (src.aliases !== undefined) draft.aliases = cleanStrList(src.aliases, { maxItems: 20, maxLen: 60 });
  if (src.tags !== undefined) draft.tags = cleanStrList(src.tags, { maxItems: 12, maxLen: 30 });

  // 4) 国家 / 板块
  const country = countryForCity(draft.city || '', src.country || '');
  if (country && country !== '其他') draft.country = country;
  draft.region = src.region ? String(src.region) : regionIdForCountry(country);

  // 5) 停留时长与依据（未填一律默认分类 estimate 时长 + 显式未核实）
  const dRaw = src.estimatedDuration;
  if (dRaw !== undefined && dRaw !== null && dRaw !== '') {
    const d = Number(dRaw);
    if (Number.isInteger(d) && d >= 1 && d <= 720) draft.estimatedDuration = d;
    else warnings.push('停留时长无效，已改用分类默认估计时长（未核实）');
  }
  if (draft.estimatedDuration === undefined) draft.estimatedDuration = defaultDurationForCategory(resolvedCid);
  draft.durationBasis = src.durationBasis === 'measured' && src.estimatedDuration !== undefined && src.estimatedDuration !== null
    ? 'measured'
    : 'estimate';
  if (draft.durationBasis === 'estimate') {
    // 显式 estimate 保留用户标记；未填时长而自动补的默认 estimate 在 notes 里提示
  }

  // 6) 外部平台标识
  if (src.sourceHashes && typeof src.sourceHashes === 'object' && !Array.isArray(src.sourceHashes)) draft.sourceHashes = { ...src.sourceHashes };
  if (src.externalRefs && typeof src.externalRefs === 'object' && !Array.isArray(src.externalRefs)) {
    const refs = {};
    for (const k of ['amap', 'osm', 'wikidata']) {
      const v = src.externalRefs[k];
      if (v !== undefined && v !== null && String(v).trim()) refs[k] = String(v).trim().slice(0, 120);
    }
    if (Object.keys(refs).length) draft.externalRefs = refs;
  }

  // 7) 排程事实字段（若显式给出有效值则携带；缺省不硬写 unknown 字符串到 base，由 partition 决定归属）
  if (src.openCalendar !== undefined && src.openCalendar !== null && src.openCalendar !== '') draft.openCalendar = src.openCalendar;
  if (src.ticket !== undefined && src.ticket !== null && String(src.ticket).trim() !== '') draft.ticket = String(src.ticket).trim();
  if (src.confidence !== undefined) {
    const c = Number(src.confidence);
    if ([0, 75, 100].includes(c)) draft.confidence = c;
  }

  const id = src.id !== undefined && src.id !== null ? String(src.id).trim() : '';
  if (id) draft.id = id;

  return {
    draft,
    warnings,
    meta: { defaultDurationApplied: !(dRaw !== undefined && dRaw !== null && dRaw !== ''), coordsConvertedFromGcj: draft.coordsConvertedFrom === 'gcj02' },
  };
}

/**
 * 外部来源候选（搜索结果 / 周边吸附 / 链接解析）填入草稿（纯函数，不改原 draft）：
 *  - 定位核心组（name / lat / lon / categoryId / type）：只要用户未手动敲过该字段（!manualTouched）即可由候选更新；
 *  - 资料补充组（name_local / name_en / hours / url / aliases）：只在草稿当前为空或 overwrite=true 时填入，绝不冲掉已有资料；
 *  - 外部填入的字段同步记录 sourceHashes（值哈希判脏标记，供后续来源刷新识别人工修改）；用户手改时由 UI 清除对应 sourceHashes。
 * 返回 { draft: 新草稿, skippedManual: [...字段中文名] }。
 */
export function applyCandidateToDraft(draft = {}, candidate = {}, { manualTouched = new Set(), overwrite = false } = {}) {
  const next = { ...draft };
  const sourceHashes = { ...(draft.sourceHashes || {}) };
  const skipped = new Set();
  const labelOf = { name: '名称', lat: '纬度', lon: '经度', categoryId: '分类', type: '类型', name_local: '当地名', name_en: '英文名', hours: '开放时间', url: '官网' };

  const canCore = (k) => overwrite || !manualTouched.has(k);
  const canFillOnly = (k) => overwrite || (!manualTouched.has(k) && (next[k] === undefined || next[k] === null || next[k] === '' || (Array.isArray(next[k]) && !next[k].length)));

  if (candidate.name && String(candidate.name).trim()) {
    if (canCore('name')) { next.name = String(candidate.name).trim(); sourceHashes.name = candidate.name.trim(); }
    else skipped.add('名称');
  }
  if (Number.isFinite(Number(candidate.lat)) && Number.isFinite(Number(candidate.lon))) {
    if (canCore('lat') && canCore('lon')) {
      next.lat = Number(candidate.lat);
      next.lon = Number(candidate.lon);
      delete next.coordsConvertedFrom;
      sourceHashes.lat = next.lat; sourceHashes.lon = next.lon;
    } else { skipped.add('坐标'); }
  }
  if (candidate.categoryId && findCategoryNode(candidate.categoryId)) {
    if (canCore('categoryId')) {
      next.categoryId = candidate.categoryId;
      sourceHashes.categoryId = candidate.categoryId;
      if (candidate.type && CONTROLLED_TYPES.includes(candidate.type)) {
        if (canCore('type')) { next.type = candidate.type; sourceHashes.type = candidate.type; }
      } else if (!manualTouched.has('type')) {
        const n = findCategoryNode(candidate.categoryId);
        if (n && n.legacyTypes && n.legacyTypes[0]) { next.type = n.legacyTypes[0]; sourceHashes.type = next.type; }
      }
    } else skipped.add('分类');
  } else if (candidate.type && CONTROLLED_TYPES.includes(candidate.type) && canCore('type')) {
    next.type = candidate.type;
    sourceHashes.type = candidate.type;
    const cid = categoryIdForType(candidate.type);
    if (cid !== 'uncategorized' && !manualTouched.has('categoryId')) { next.categoryId = cid; sourceHashes.categoryId = cid; }
  }

  for (const k of ['name_local', 'name_en', 'hours', 'url', 'city', 'country']) {
    const v = candidate[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      if (canFillOnly(k)) {
        next[k] = String(v).trim();
        sourceHashes[k] = next[k];
      } else skipped.add(labelOf[k] || k);
    }
  }
  if (candidate.aliases && canFillOnly('aliases')) {
    next.aliases = Array.isArray(candidate.aliases) ? [...candidate.aliases] : [];
  }
  if (candidate.externalRefs && typeof candidate.externalRefs === 'object') {
    const refs = { ...(next.externalRefs || {}) };
    for (const [rk, rv] of Object.entries(candidate.externalRefs)) {
      if (rv && (!refs[rk] || overwrite)) refs[rk] = rv;
    }
    next.externalRefs = refs;
  }
  next.sourceHashes = sourceHashes;
  return { draft: next, skippedManual: [...skipped] };
}

/**
 * 将归一后的草稿字段拆分为「写入 points.base.json」与「写入事实账本」两部分：
 * - 只有当该点位某账本字段（openCalendar/ticket/duration/name_local）已被现有账本管理（existingFactKeys 含 `${pointId}|${factField}`）时，
 *   才写入账本并从 base 剥离对应 pointKey（守 test-build-sources 无重复账本键门禁）；
 * - 未被账本管理的字段一律写 points.base.json（保持自包含，不制造冗余账本记录）。
 * 返回 { baseFields, ledgerValues }：ledgerValues 形如 { duration: 90, openCalendar: {...} }。
 */
export function partitionDraftForSources(draft = {}, { pointId = '', existingFactKeys = new Set() } = {}) {
  const baseFields = { ...draft };
  const ledgerValues = {};
  for (const [factField, pointKey] of Object.entries(LEDGER_FACT_TO_POINT_KEY)) {
    if (!pointId || !existingFactKeys.has(`${pointId}|${factField}`)) continue;
    if (!Object.prototype.hasOwnProperty.call(baseFields, pointKey)) continue;
    let val = baseFields[pointKey];
    delete baseFields[pointKey];
    if (factField === 'openCalendar' || factField === 'ticket') {
      if (factField === 'ticket' && val === undefined) val = 'unknown';
      if (factField === 'openCalendar' && (val === undefined || val === null || val === '')) val = 'unknown';
    }
    if (factField === 'name_local' && (typeof val !== 'string' || !val.trim())) continue; // 账本要求非空字符串
    ledgerValues[factField] = val;
  }
  // category-overrides 拥有最高分类纠偏权；baseFields 中保留显式 categoryId 供显式基础分类读取（若同时进 categoryOverrides，构建时 overrides 优先）
  return { baseFields, ledgerValues };
}
