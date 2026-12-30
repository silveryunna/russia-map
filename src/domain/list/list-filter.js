// 点位库（list.html）同源筛选纯模型（零 DOM / 零 storage 全局依赖，可 Node 单测）
// 边界：只读写本机 list.filter.v1（由调用方注入 storage），绝不进 PrefsService 云同步，与地图 map.filter.v1 完全隔离。
// 同源铁律：文字 Tab 不是独立状态，只是 cats 的预设写入器与实时派生指示；分类圆盘直接读写同一份 cats（子类 categoryId）。
import { categoryIdForPoint } from '../taxonomy/registry.js';
import { matchCategoryAndFacets } from '../taxonomy/facets.js';

export const LIST_FILTER_STORAGE_KEY = 'list.filter.v1';

// 5×2 分类圆盘：全部来自 CATEGORY_NODES 中真实可筛选子类 id（label 短名供紧凑圆盘下方展示）
export const WHEEL_CAT_DEFS = [
  { id: 'sight.landmark', short: '地标' },
  { id: 'sight.architecture', short: '建筑' },
  { id: 'culture.museum', short: '博物' },
  { id: 'culture.religion', short: '宗教' },
  { id: 'culture.memorial', short: '纪念' },
  { id: 'nature.park', short: '自然' },
  { id: 'food.dining', short: '餐饮' },
  { id: 'stay.lodging', short: '住宿' },
  { id: 'ent.performance', short: '演出' },
  { id: 'transit.metro', short: '地铁' },
];
export const WHEEL_CAT_IDS = WHEEL_CAT_DEFS.map((x) => x.id);

// 文字频道 Tab 预设：cats 与预设一一对应，保证「点 Tab 圆盘同步亮、点单个圆盘 Tab 同步亮」
export const LIST_PRESETS = [
  { id: 'all', label: '全部', cats: [] },
  { id: 'sight.landmark', label: '地标', cats: ['sight.landmark'] },
  { id: 'culture.museum', label: '博物', cats: ['culture.museum'] },
  { id: 'food.dining', label: '餐饮', cats: ['food.dining'] },
  { id: 'culture.religion', label: '古建', cats: ['culture.religion'] },
  { id: 'nature.park', label: '自然', cats: ['nature.park'] },
];

export function defaultListFilter() {
  return { cats: [], done: 'all', facets: [], query: '', region: '' };
}

export function sanitizeListFilter(raw) {
  const base = defaultListFilter();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const strArr = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x))] : []);
  return {
    cats: strArr(raw.cats),
    done: ['all', 'todo', 'done'].includes(raw.done) ? raw.done : 'all',
    facets: strArr(raw.facets),
    query: typeof raw.query === 'string' ? raw.query.slice(0, 80) : '',
    region: typeof raw.region === 'string' ? raw.region : '',
  };
}

export function reduceListFilter(state, action) {
  const s = sanitizeListFilter(state);
  const a = action || {};
  if (a.type === 'apply-preset') {
    const p = LIST_PRESETS.find((x) => x.id === a.presetId);
    if (!p) return s;
    return { ...s, cats: [...p.cats], done: 'all' };
  }
  if (a.type === 'toggle-cat') {
    const id = String(a.catId || '');
    if (!id) return s;
    return { ...s, cats: s.cats.includes(id) ? s.cats.filter((x) => x !== id) : [...s.cats, id] };
  }
  if (a.type === 'set-done') {
    const done = ['all', 'todo', 'done'].includes(a.done) ? a.done : 'all';
    return { ...s, done };
  }
  if (a.type === 'toggle-facet') {
    const k = String(a.facetKey || '');
    if (!k) return s;
    return { ...s, facets: s.facets.includes(k) ? s.facets.filter((x) => x !== k) : [...s.facets, k] };
  }
  if (a.type === 'set-query') {
    return { ...s, query: typeof a.query === 'string' ? a.query : '' };
  }
  if (a.type === 'set-region') {
    return { ...s, region: typeof a.region === 'string' ? a.region : '' };
  }
  if (a.type === 'reset') {
    return defaultListFilter();
  }
  return s;
}

function sameMembers(a, b) {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((x) => set.has(x));
}

// 实时派生当前 cats 匹配的预设 id（done/facets/query/region 是正交叠加条件，不改变分类预设高亮；仅 cats 组合非预设时返回 null）
export function activePresetId(state) {
  const s = sanitizeListFilter(state);
  const hit = LIST_PRESETS.find((p) => sameMembers(p.cats, s.cats));
  return hit ? hit.id : null;
}

export function countActiveListFilters(state) {
  const s = sanitizeListFilter(state);
  return s.cats.length + (s.done !== 'all' ? 1 : 0) + s.facets.length + (s.region ? 1 : 0);
}

// 统一筛选谓词：分类圆盘/Tab 的 cats 与 facets 走同一逻辑（与地图匹配器口径一致，支持注入个人分类覆盖后的 categoryIdOf）
export function filterListPoints(points, state, { isChecked = () => false, categoryIdOf = null, regionOf = null } = {}) {
  const s = sanitizeListFilter(state);
  const list = Array.isArray(points) ? points : [];
  const cats = new Set(s.cats);
  const facs = new Set(s.facets);
  const q = s.query.trim().toLowerCase();
  return list.filter((p) => {
    if (!p || p.pending) return false;
    if (s.region && regionOf && regionOf(p) !== s.region) return false;
    const cid = categoryIdOf ? categoryIdOf(p) : (p.categoryId || categoryIdForPoint(p));
    if (cats.size && !cats.has(cid)) return false;
    if (s.done === 'done' && !isChecked(p)) return false;
    if (s.done === 'todo' && isChecked(p)) return false;
    if (facs.size && !matchCategoryAndFacets(p, new Set(), facs)) return false;
    if (q) {
      const hay = [p.name, p.cluster, p.type, p.highlight, p.city, ...((p.tags && Array.isArray(p.tags)) ? p.tags : [])]
        .map((x) => String(x || '').toLowerCase()).join(' ');
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function loadListFilter(storage) {
  if (!storage) return defaultListFilter();
  try {
    const raw = storage.getItem(LIST_FILTER_STORAGE_KEY);
    return raw ? sanitizeListFilter(JSON.parse(raw)) : defaultListFilter();
  } catch { return defaultListFilter(); }
}

export function saveListFilter(storage, state) {
  const s = sanitizeListFilter(state);
  try { if (storage) storage.setItem(LIST_FILTER_STORAGE_KEY, JSON.stringify(s)); } catch { /* 隐私模式/配额满时仅内存生效 */ }
  return s;
}
