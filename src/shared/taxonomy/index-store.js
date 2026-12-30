// 双层分类运行时索引（纯状态容器：不触碰 localStorage、DOM、网络、Leaflet）
// 有效绑定优先级：官方基础基准 base → 公共目录修正 publicMap → 个人偏好覆盖 personalMap。
// 持久化只针对“个人偏好层”：通过 onPersistPersonal（兼容别名 onPersist）端口注入，公共层由调用方同步服务端后调用 replacePublicDrafts。
// onChange 契约：fn(changedIds: string[]) —— 单次操作只批量通知一次，changedIds 为绑定实际发生变化的点位 id 列表。
import { computeBaseBinding, composeLayeredBinding, validateTaxonomyDraft } from '../../domain/taxonomy/model.js';

function cleanDraftMap(rawMap) {
  const out = new Map();
  for (const [id, raw] of Object.entries(rawMap || {})) {
    const v = validateTaxonomyDraft(raw);
    if (v.ok) out.set(id, v.value);
  }
  return out;
}

function bindingSig(b) {
  return b.categoryId + '|' + [...b.facets].sort().join(',');
}

export function createTaxonomyIndex({ points = [], drafts, personalDrafts, publicDrafts = {}, onPersist, onPersistPersonal } = {}) {
  const persistPersonalFn = onPersistPersonal || onPersist || null;
  const personalInit = personalDrafts !== undefined ? personalDrafts : drafts;
  const baseMap = new Map();
  const publicMap = new Map();
  const personalMap = new Map();
  const effectiveMap = new Map();
  const listeners = new Set();

  for (const p of points) {
    if (!p || !p.id) continue;
    baseMap.set(p.id, computeBaseBinding(p));
  }
  for (const [id, d] of cleanDraftMap(publicDrafts)) publicMap.set(id, d);
  for (const [id, d] of cleanDraftMap(personalInit)) personalMap.set(id, d);
  for (const id of baseMap.keys()) effectiveMap.set(id, recomputeOne(id));

  function recomputeOne(id) {
    const eff = composeLayeredBinding(baseMap.get(id), publicMap.get(id) || null, personalMap.get(id) || null);
    effectiveMap.set(id, eff);
    return eff;
  }

  function notify(ids) {
    if (!ids || !ids.length) return;
    for (const fn of listeners) fn(ids);
  }

  function persistPersonalNow() {
    if (typeof persistPersonalFn !== 'function') return true;
    try { return persistPersonalFn(serializeDrafts()) !== false; } catch { return false; }
  }

  function serializeDrafts() {
    const out = {};
    for (const [id, d] of personalMap.entries()) out[id] = { categoryId: d.categoryId, facets: [...d.facets] };
    return out;
  }

  function publicDraftsMap() {
    const out = {};
    for (const [id, d] of publicMap.entries()) out[id] = { categoryId: d.categoryId, facets: [...d.facets] };
    return out;
  }

  function replaceLayer(mapRef, rawMap) {
    const nextClean = new Map();
    for (const [id, raw] of Object.entries(rawMap || {})) {
      const v = validateTaxonomyDraft(raw);
      if (v.ok && id.length <= 80) nextClean.set(id, v.value);
    }
    // 不在当前可见点位集合里的键（如其它成员不可见板块的点）也必须保留在字典里参与整表回写，避免误删远端数据；
    // 只对当前已水合的点位重算有效绑定与触发图标刷新。
    const affected = [...new Set([...mapRef.keys(), ...nextClean.keys()])].filter((id) => baseMap.has(id));
    const oldSigs = new Map();
    for (const id of affected) oldSigs.set(id, bindingSig(effectiveMap.get(id)));
    mapRef.clear();
    for (const [id, d] of nextClean) mapRef.set(id, d);
    for (const id of affected) recomputeOne(id);
    const changed = affected.filter((id) => bindingSig(effectiveMap.get(id)) !== oldSigs.get(id));
    notify(changed);
    return { ok: true, count: nextClean.size, changedIds: changed };
  }

  function bindingOf(placeId) {
    return effectiveMap.get(placeId) || null;
  }

  function categoryIdOfPoint(p) {
    const b = p && effectiveMap.get(p.id);
    return b ? b.categoryId : computeBaseBinding(p).categoryId;
  }

  function matches(p, catFilter, facetFilter) {
    // 未在 baseMap 水合的新点（如刚新增的私有自定义点）回退计算基础绑定，绝不误杀为不匹配
    const b = p && (effectiveMap.get(p.id) || computeBaseBinding(p));
    if (!b) return false;
    const cats = catFilter || new Set();
    const facs = facetFilter || new Set();
    if (cats.size && !cats.has(b.categoryId)) return false;
    if (!facs.size) return true;
    for (const key of facs) if (b.facets.has(key)) return true;
    return false;
  }

  // 编辑器表单初始值：优先取本层已存草稿；未设置过则取当前生效绑定（剔除受保护日历标签）便于在其基础上微调
  function formDraftFor(placeId, layer = 'personal') {
    const eff = effectiveMap.get(placeId);
    if (!eff) return null;
    const stored = layer === 'public' ? publicMap.get(placeId) : personalMap.get(placeId);
    if (stored) return { categoryId: stored.categoryId, facets: [...stored.facets] };
    return { categoryId: eff.categoryId, facets: [...eff.facets].filter((k) => k !== 'calendar.monday-closed') };
  }

  function effectiveDraftFor(placeId) {
    return formDraftFor(placeId, 'effective');
  }

  function applyDraft(placeId, rawDraft, opts = {}) {
    if (!baseMap.has(placeId)) return { ok: false, errors: ['未知点位 ' + placeId], persisted: false };
    const v = validateTaxonomyDraft(rawDraft);
    if (!v.ok) return { ok: false, errors: v.errors, persisted: false };
    personalMap.set(placeId, v.value);
    recomputeOne(placeId);
    const persisted = opts.persist === false ? true : persistPersonalNow();
    notify([placeId]);
    return { ok: true, errors: [], persisted };
  }

  function resetDraft(placeId, opts = {}) {
    if (!baseMap.has(placeId)) return { ok: false, persisted: false };
    personalMap.delete(placeId);
    recomputeOne(placeId);
    const persisted = opts.persist === false ? true : persistPersonalNow();
    notify([placeId]);
    return { ok: true, persisted };
  }

  // 显式导入（如“导入本机游客调整”）：合并进个人层、触发一次个人持久化与一次批量通知；由订阅方决定是否上云
  function importPersonalDrafts(rawMap, opts = {}) {
    const ids = [];
    for (const [id, raw] of Object.entries(rawMap || {})) {
      if (!baseMap.has(id)) continue;
      const v = validateTaxonomyDraft(raw);
      if (!v.ok) continue;
      personalMap.set(id, v.value);
      recomputeOne(id);
      ids.push(id);
    }
    const persisted = opts.persist === false ? true : persistPersonalNow();
    notify(ids);
    return { ok: true, count: ids.length, ids, persisted };
  }

  /** 增量/全量对齐基础点位集合（供私有自定义点增删改后热更新分类索引；保留 personalMap 草稿，重算受影响绑定并一次批量通知） */
  function reconcileBasePoints(nextPoints = []) {
    const nextBase = new Map();
    for (const p of nextPoints || []) if (p && p.id) nextBase.set(p.id, computeBaseBinding(p));
    const affectedIds = new Set([...baseMap.keys(), ...nextBase.keys()]);
    const changed = [];
    const allIds = new Set([...affectedIds, ...personalMap.keys()]);
    for (const id of affectedIds) {
      const prev = effectiveMap.has(id) ? effectiveMap.get(id) : null;
      if (nextBase.has(id)) {
        baseMap.set(id, nextBase.get(id));
        const eff = recomputeOne(id);
        if (!prev || bindingSig(prev) !== bindingSig(eff)) changed.push(id);
      } else {
        baseMap.delete(id);
        effectiveMap.delete(id);
        if (prev) changed.push(id);
      }
    }
    notify(changed);
    return { ok: true, changedIds: changed, count: nextBase.size };
  }

  return {
    categoryIdOfPoint,
    reconcileBasePoints,
    bindingOf,
    matches,
    formDraftFor,
    effectiveDraftFor,
    hasDraft: (id) => personalMap.has(id),
    hasPersonalDraft: (id) => personalMap.has(id),
    hasPublicDraft: (id) => publicMap.has(id),
    applyDraft,
    resetDraft,
    importPersonalDrafts,
    replacePersonalDrafts: (map) => replaceLayer(personalMap, map),
    replacePublicDrafts: (map) => replaceLayer(publicMap, map),
    publicDraftsMap,
    serializeDrafts,
    publicOverridesPayload: () => {
      const categoryOverrides = {};
      for (const [id, d] of publicMap) categoryOverrides[id] = d.categoryId;
      return { version: 1, categoryOverrides };
    },
    overridesPayload: () => {
      const categoryOverrides = {};
      for (const [id, d] of publicMap) categoryOverrides[id] = d.categoryId;
      return { version: 1, categoryOverrides };
    },
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
