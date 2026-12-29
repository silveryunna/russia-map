// 受控 Facet 与周一闭馆日历推导（纯数据 + 纯函数，映射口径与迁移器 TAG_TO_FACET 完全一致）
import { categoryIdForPoint } from './registry.js';

export const TAG_TO_FACET = {
  '免费': 'feature.free',
  '文学': 'theme.literature',
  '拍照': 'theme.photography',
  '需预约': 'feature.reservation-required',
  '网红机位': 'view.photo-spot',
  '网红打卡': 'view.photo-spot',
  '地堡': 'theme.bunker',
  '亲子': 'feature.family-friendly',
  '市集': 'theme.market',
  '日落': 'view.sunset',
  '海鲜': 'cuisine.seafood',
  '海景': 'view.sea',
  '礁石': 'view.reef',
  '婚纱摄影': 'theme.wedding-photo',
  '夜宵': 'meal.late-night',
  '夜游': 'experience.night-tour',
  '游艇': 'experience.yacht',
  '玻璃船': 'experience.glass-boat',
  '航拍': 'theme.aerial',
  '潜水': 'activity.diving',
  '玻璃海': 'view.clear-sea',
  '小众': 'theme.hidden-gem',
  '海岛': 'geo.island',
  '稻田': 'view.rice-field',
  '备用': 'meta.backup',
  '本地烟火': 'theme.local-life',
  '本地体验': 'theme.local-life',
  'City Walk': 'theme.citywalk',
};

const FACET_LABELS = {
  'facility.dining': '内有餐饮/咖啡',
  'facility.lodging': '含住宿功能',
  'feature.free': '免费',
  'feature.reservation-required': '需预约',
  'feature.family-friendly': '亲子友好',
  'theme.literature': '文学主题',
  'theme.photography': '摄影拍照',
  'theme.aerial': '航拍',
  'theme.wedding-photo': '婚纱旅拍',
  'view.photo-spot': '网红机位/打卡',
  'theme.local-life': '本地体验/烟火',
  'theme.citywalk': 'City Walk',
  'theme.hidden-gem': '小众秘境',
  'theme.bunker': '地堡/地下工事',
  'theme.market': '市集',
  'view.sunset': '日落观景',
  'view.sea': '海景',
  'view.reef': '礁石海岸',
  'view.clear-sea': '玻璃海',
  'view.rice-field': '稻田景观',
  'cuisine.seafood': '海鲜餐饮',
  'meal.late-night': '夜宵',
  'experience.night-tour': '夜游体验',
  'experience.yacht': '游艇',
  'experience.glass-boat': '玻璃船',
  'activity.diving': '潜水',
  'geo.island': '海岛目的地',
  'calendar.monday-closed': '周一闭馆',
};

// 对用户公开展示的受控 Facet 列表：退役 type 同义标签不进来，内部 meta.backup 不外显
const publicKeys = [...new Set([...Object.values(TAG_TO_FACET).filter((k) => k !== 'meta.backup'), 'calendar.monday-closed'])];

const TAGS_BY_FACET = {};
for (const [tag, key] of Object.entries(TAG_TO_FACET)) {
  if (!TAGS_BY_FACET[key]) TAGS_BY_FACET[key] = [];
  TAGS_BY_FACET[key].push(tag);
}

export const PUBLIC_FACET_DEFS = publicKeys.map((key) => ({ key, label: FACET_LABELS[key] || key }));
export const EDITABLE_FACET_DEFS = PUBLIC_FACET_DEFS.filter((x) => x.key !== 'calendar.monday-closed');
export const EDITABLE_FACET_KEYS = new Set(EDITABLE_FACET_DEFS.map((x) => x.key));

export function isClosedOnMonday(openCalendar) {
  if (!openCalendar || typeof openCalendar !== 'object') return false;
  const days = typeof openCalendar.days === 'string' ? openCalendar.days.trim() : '';
  if (!days) return false;
  const order = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const openSet = new Set();
  for (const tok of days.split(',').map((s) => s.trim()).filter(Boolean)) {
    const range = tok.split('-').map((s) => s.trim());
    if (range.length === 2 && order.includes(range[0]) && order.includes(range[1])) {
      let i = order.indexOf(range[0]);
      const end = order.indexOf(range[1]);
      while (true) {
        openSet.add(order[i]);
        if (i === end) break;
        i = (i + 1) % 7;
      }
    } else if (order.includes(tok)) {
      openSet.add(tok);
    }
  }
  return !openSet.has('Mo');
}

// 一次性水合：从旧 tag/type/日历原料算出干净的 Facet Set（运行态后续只读这个 Set，不再反复扫字符串）
// 规则与迁移器逐条对齐：type 冗余的餐饮/住宿 tag 不产生设施 facet；meta.backup 内部标记不进公共集合；日历闭馆自动派生。
export function computeLegacyFacets(p) {
  const out = new Set();
  const tags = Array.isArray(p.tags) ? p.tags : [];
  for (const t of tags) {
    if (t === '地铁站' || t === '机场' || t === '水上巴士' || t === '交通枢纽' || t === '演出' || t === '周一闭馆') continue;
    if (t === '餐厅/咖啡') { if (p.type !== '餐饮') out.add('facility.dining'); continue; }
    if (t === '酒店/旅馆') { if (p.type !== '酒店住宿') out.add('facility.lodging'); continue; }
    const mapped = TAG_TO_FACET[t];
    if (mapped && mapped !== 'meta.backup') out.add(mapped);
  }
  if (isClosedOnMonday(p.openCalendar)) out.add('calendar.monday-closed');
  return out;
}

export function pointMatchesFacet(p, facetKey) {
  return computeLegacyFacets(p).has(facetKey);
}

// 兼容函数：基于预水合集合做匹配（新代码优先使用 runtime.matches 走已缓存 Set）
export function matchCategoryAndFacets(p, catFilter, facetFilter) {
  const cats = catFilter || new Set();
  const facs = facetFilter || new Set();
  if (cats.size && !cats.has(categoryIdForPoint(p))) return false;
  if (!facs.size) return true;
  const facSet = computeLegacyFacets(p);
  for (const key of facs) if (facSet.has(key)) return true;
  return false;
}
