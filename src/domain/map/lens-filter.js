// 地图专属「双机械波轮」筛选纯模型（零 DOM / 零 storage 全局依赖，可 Node 单测）
// 边界：只写本机 map.filter.v1，绝不进 PrefsService 云同步，与 list.html 点位库筛选完全隔离。
export const LENS_STORAGE_KEY = 'map.filter.v1';
export const ALL_COUNTRY = '全部';
export const ALL_CITY = '全部城市';

const CODE_COUNTRY = { RU: '俄罗斯', KZ: '哈萨克斯坦', GE: '格鲁吉亚', CN: '中国', TR: '土耳其' };
const CITY_COUNTRY = {
  莫斯科: '俄罗斯', '莫斯科州/近郊': '俄罗斯', 圣彼得堡: '俄罗斯', 叶卡捷琳堡: '俄罗斯',
  勒热夫: '俄罗斯', 大诺夫哥罗德: '俄罗斯', 摩尔曼斯克: '俄罗斯', 雅罗斯拉夫尔: '俄罗斯',
  哈尔滨: '中国', 伊宁: '中国', 三亚: '中国', 赛里木湖: '中国', 博乐: '中国', 阿拉山口: '中国',
  霍尔果斯: '中国', 乌鲁木齐: '中国', 阿拉木图: '哈萨克斯坦', 第比利斯: '格鲁吉亚',
};

export function countryOfPoint(point) {
  const p = point || {};
  return countryOfCity(p.city, p.country);
}

// 全站唯一「城市/国家字段 → 标准国家中文名」判定（layers.js 旧 countryOf 也委托到这里，禁止第二份映射表漂移）
export function countryOfCity(city, fallbackCountry = '') {
  const byCity = CITY_COUNTRY[city];
  if (byCity) return byCity;
  const c = String(fallbackCountry || '').trim();
  if (CODE_COUNTRY[c]) return CODE_COUNTRY[c];
  if (['中国', '俄罗斯', '哈萨克斯坦', '格鲁吉亚', '土耳其'].includes(c)) return c;
  return c || '其他';
}

export function sanitizeLensFilter(raw) {
  const base = { country: ALL_COUNTRY, city: ALL_CITY, groups: [], done: 'all' };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const groups = Array.isArray(raw.groups) ? [...new Set(raw.groups.filter((g) => typeof g === 'string' && g.length > 0))] : [];
  const done = ['all', 'todo', 'done'].includes(raw.done) ? raw.done : 'all';
  return {
    country: typeof raw.country === 'string' && raw.country ? raw.country : ALL_COUNTRY,
    city: typeof raw.city === 'string' && raw.city ? raw.city : ALL_CITY,
    groups,
    done,
  };
}

// 纯 reducer：切国家自动重置城市为「全部城市」，防止「俄罗斯 + 文昌」脏组合
export function reduceLensFilter(state, action) {
  const s = sanitizeLensFilter(state);
  const a = action || {};
  if (a.type === 'set-country') {
    const country = typeof a.country === 'string' && a.country ? a.country : ALL_COUNTRY;
    if (country === s.country) return s;
    return { ...s, country, city: ALL_CITY };
  }
  if (a.type === 'set-city') {
    const city = typeof a.city === 'string' && a.city ? a.city : ALL_CITY;
    if (city === s.city) return s;
    if (city === ALL_CITY) return { ...s, city };
    // 机械联动：拨到具体城市时国家鼓同步咬合到该城所属国家
    const derived = countryOfPoint({ city, country: '' });
    return { ...s, city, country: derived && derived !== '其他' ? derived : s.country };
  }
  if (a.type === 'toggle-group') {
    const g = a.group;
    if (typeof g !== 'string' || !g) return s;
    return { ...s, groups: s.groups.includes(g) ? s.groups.filter((x) => x !== g) : [...s.groups, g] };
  }
  if (a.type === 'set-done') {
    const done = ['all', 'todo', 'done'].includes(a.done) ? a.done : 'all';
    return { ...s, done };
  }
  if (a.type === 'reset') return baseState();
  return s;
}
function baseState() { return sanitizeLensFilter(null); }

export function lensActiveCount(state) {
  const s = sanitizeLensFilter(state);
  return (s.country !== ALL_COUNTRY ? 1 : 0) + (s.city !== ALL_CITY ? 1 : 0) + (s.groups.length ? 1 : 0) + (s.done !== 'all' ? 1 : 0);
}

export function lensDetailCount(state) {
  const s = sanitizeLensFilter(state);
  return s.groups.length + (s.done !== 'all' ? 1 : 0);
}

// ctx 注入：groupOfPoint(p) -> 分类 groupId；isVisited(p) -> boolean
export function createLensPredicate(state, ctx = {}) {
  const s = sanitizeLensFilter(state);
  const groupOf = ctx.groupOfPoint || (() => null);
  const visited = ctx.isVisited || (() => false);
  return (p) => {
    if (s.country !== ALL_COUNTRY && countryOfPoint(p) !== s.country) return false;
    if (s.city !== ALL_CITY && p.city !== s.city) return false;
    if (s.groups.length && !s.groups.includes(groupOf(p))) return false;
    if (s.done !== 'all') { const done = !!visited(p); if (s.done === 'done' ? !done : done) return false; }
    return true;
  };
}

export function loadLensFilter(storage) {
  try {
    const raw = storage && storage.getItem ? storage.getItem(LENS_STORAGE_KEY) : null;
    if (!raw) return baseState();
    return sanitizeLensFilter(JSON.parse(raw));
  } catch { return baseState(); }
}

export function saveLensFilter(storage, state) {
  const clean = sanitizeLensFilter(state);
  try { if (storage && storage.setItem) storage.setItem(LENS_STORAGE_KEY, JSON.stringify(clean)); } catch { /* 隐私模式退内存 */ }
  return clean;
}

export function countriesFromPoints(points) {
  const seen = new Set();
  for (const p of points || []) seen.add(countryOfPoint(p));
  const rank = { 中国: 0, 俄罗斯: 1, 哈萨克斯坦: 2, 格鲁吉亚: 3, 其他: 9 };
  return [ALL_COUNTRY, ...[...seen].sort((a, b) => (rank[a] ?? 5) - (rank[b] ?? 5) || a.localeCompare(b))];
}

export function citiesFromPoints(points, country) {
  const set = new Set();
  for (const p of points || []) {
    if (country && country !== ALL_COUNTRY && countryOfPoint(p) !== country) continue;
    if (p.city) set.add(p.city);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}
