// 点位分类与 Facet 领域绑定模型（纯函数、零 IO、零浏览器全局）
import { getCategoryNode, CATEGORY_NODES, categoryIdForPoint } from './registry.js';
import { computeLegacyFacets, EDITABLE_FACET_KEYS } from './facets.js';

// 从旧 Place/Point 数据一次性水合出领域绑定：分类 id + 干净 Facet Set
const KNOWN_CATEGORY_IDS = new Set(CATEGORY_NODES.map((c) => c.id));

export function computeBaseBinding(p) {
  return {
    categoryId: getCategoryNode(categoryIdFor(p)).id,
    facets: computeLegacyFacets(p),
  };
}

// 已水合/已迁移数据若显式携带合法 categoryId，优先采信；否则从旧 type 推导一次
function categoryIdFor(p) {
  if (p && p.categoryId && KNOWN_CATEGORY_IDS.has(p.categoryId)) return p.categoryId;
  return categoryIdForPoint(p);
}

export function validateTaxonomyDraft(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['草稿必须是对象'] };
  const node = getCategoryNode(raw.categoryId);
  const validCats = new Set(CATEGORY_NODES.filter((c) => c.filterableInExplorer).map((c) => c.id));
  if (!raw.categoryId || !validCats.has(raw.categoryId) || node.id !== raw.categoryId) errors.push('非法主分类 id: ' + String(raw.categoryId));
  if (!Array.isArray(raw.facets)) errors.push('facets 必须是数组');
  const cleanFacets = Array.isArray(raw.facets) ? [...new Set(raw.facets)] : [];
  for (const k of cleanFacets) if (!EDITABLE_FACET_KEYS.has(k)) errors.push('非法或可派生受保护 Facet: ' + String(k));
  if (errors.length) return { ok: false, errors };
  return { ok: true, errors: [], value: { categoryId: raw.categoryId, facets: cleanFacets } };
}

// 个人分类行级同步实体（taxonomy_personal，id = placeId）的标准传输/落库载荷（纯函数，前后端与本地 Outbox 共用）
export function personalTaxonomySyncData(data = {}, id = null) {
  const pid = String(id || data.id || '');
  const v = validateTaxonomyDraft({ categoryId: data.categoryId, facets: Array.isArray(data.facets) ? data.facets : [] });
  return { id: pid, categoryId: v.ok ? v.value.categoryId : data.categoryId, facets: v.ok ? v.value.facets : [...(data.facets || [])] };
}

// 个人分类行校验（供服务端 EntityAdapter validate 与本地主库业务写共用）：返回 '' 表示合法，否则中文错误原因
export function validatePersonalTaxonomyData(data, id) {
  const pid = String(id || '');
  if (!pid || pid === 'self' || pid.length > 80) return '个人分类点位 id 非法';
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'data 必须是对象';
  if (data.id !== pid) return 'data.id 必须与变更 id 一致';
  const v = validateTaxonomyDraft({ categoryId: data.categoryId, facets: data.facets });
  if (!v.ok) return '个人分类覆盖校验失败：' + v.errors.join('；');
  return '';
}

// 草稿叠加：人工分类与可编辑 Facet 覆盖；由日历推导出的 calendar.monday-closed 作为客观事实自动保留
export function applyDraftToBinding(base, draft) {
  if (!draft) return { categoryId: base.categoryId, facets: new Set(base.facets) };
  const facets = new Set((draft.facets || []).filter((k) => EDITABLE_FACET_KEYS.has(k)));
  if (base.facets.has('calendar.monday-closed')) facets.add('calendar.monday-closed');
  return { categoryId: draft.categoryId, facets };
}

// 导出迁移器可直接吸收的 categoryOverrides（只导出主分类确实发生变化的条目，干净最小）
export function draftsToCategoryOverrides(draftMap, baseMap) {
  const categoryOverrides = {};
  for (const [id, d] of draftMap.entries()) {
    const base = baseMap.get(id);
    if (base && d.categoryId !== base.categoryId) categoryOverrides[id] = d.categoryId;
  }
  return { version: 1, categoryOverrides };
}

// 字典级批量校验（公共覆盖表、个人云端同步共用）：整表非合法对象则拒绝；逐条清洗并保留干净字段
export function validateDraftsMap(raw, { maxEntries = 3000 } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['覆盖表必须是对象'], value: null };
  const keys = Object.keys(raw);
  if (keys.length > maxEntries) return { ok: false, errors: ['覆盖条目数超过上限 ' + maxEntries], value: null };
  const value = {};
  const errors = [];
  for (const key of keys) {
    if (!key || key.length > 80 || /[\x00-\x1f]/.test(key)) { errors.push('非法点位 id: ' + String(key).slice(0, 20)); continue; }
    const v = validateTaxonomyDraft(raw[key]);
    if (v.ok) value[key] = v.value;
    else errors.push(String(key) + ': ' + v.errors[0]);
  }
  return { ok: errors.length === 0, errors: errors.slice(0, 10), value };
}

// 三层优先级合成：官方基础基准 → 公共目录修正层 → 个人偏好覆盖层（日历周一闭馆客观事实逐层保留）
export function composeLayeredBinding(base, publicDraft, personalDraft) {
  const afterPublic = applyDraftToBinding(base, publicDraft || null);
  return applyDraftToBinding(afterPublic, personalDraft || null);
}
