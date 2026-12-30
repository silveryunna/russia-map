import { canonicalTypeForInput } from './type-normalize.js';
// 分类注册表与旧 type 映射（纯数据 + 纯函数，供地图、清单、评分与排程共用）
// 原则：主分类由旧 type 查表决定，不再靠 tags 字符串猜图标（修复带酒店 tag 的建筑被打成酒店图标的旧错配）。
export const CATEGORY_GROUPS = [
  {
    "id": "food",
    "label": "餐饮美食"
  },
  {
    "id": "stay",
    "label": "住宿"
  },
  {
    "id": "culture",
    "label": "文化历史"
  },
  {
    "id": "sight",
    "label": "城市与景观"
  },
  {
    "id": "nature",
    "label": "自然休闲"
  },
  {
    "id": "ent",
    "label": "体验与消费"
  },
  {
    "id": "transit",
    "label": "交通枢纽"
  },
  {
    "id": "meta",
    "label": "系统兜底（不出现在公网图例）"
  }
];

const RAW_CATEGORY_NODES = [
  {
    "id": "food.dining",
    "groupId": "food",
    "label": "餐饮美食",
    "coatKey": "food-dining",
    "colorToken": "--cat-food-dining",
    "groupColorToken": "--cat-food",
    "legacyTypes": [
      "餐饮"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "stay.lodging",
    "groupId": "stay",
    "label": "酒店住宿",
    "coatKey": "stay-lodging",
    "colorToken": "--cat-stay-lodging",
    "groupColorToken": "--cat-stay",
    "legacyTypes": [
      "酒店住宿"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "culture.museum",
    "groupId": "culture",
    "label": "博物馆展馆",
    "coatKey": "culture-museum",
    "colorToken": "--cat-culture-museum",
    "groupColorToken": "--cat-culture",
    "legacyTypes": [
      "博物馆"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "culture.religion",
    "groupId": "culture",
    "label": "宗教场所",
    "coatKey": "culture-religion",
    "colorToken": "--cat-culture-religion",
    "groupColorToken": "--cat-culture",
    "legacyTypes": [
      "宗教场所"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "culture.palace",
    "groupId": "culture",
    "label": "宫殿庄园",
    "coatKey": "culture-palace",
    "colorToken": "--cat-culture-palace",
    "groupColorToken": "--cat-culture",
    "legacyTypes": [
      "宫殿庄园"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "culture.memorial",
    "groupId": "culture",
    "label": "纪念地",
    "coatKey": "culture-memorial",
    "colorToken": "--cat-culture-memorial",
    "groupColorToken": "--cat-culture",
    "legacyTypes": [
      "纪念地"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "culture.heritage-industry",
    "groupId": "culture",
    "label": "工业遗产",
    "coatKey": "culture-heritage-industry",
    "colorToken": "--cat-culture-heritage-industry",
    "groupColorToken": "--cat-heritage",
    "legacyTypes": [
      "工业遗产"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "culture.tech-heritage",
    "groupId": "culture",
    "label": "科技遗迹",
    "coatKey": "culture-tech-heritage",
    "colorToken": "--cat-culture-tech-heritage",
    "groupColorToken": "--cat-heritage",
    "legacyTypes": [
      "科技遗迹"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "sight.architecture",
    "groupId": "sight",
    "label": "建筑地标",
    "coatKey": "sight-architecture",
    "colorToken": "--cat-sight-architecture",
    "groupColorToken": "--cat-arch",
    "legacyTypes": [
      "建筑"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "sight.landmark",
    "groupId": "sight",
    "label": "地标打卡",
    "coatKey": "sight-landmark",
    "colorToken": "--cat-sight-landmark",
    "groupColorToken": "--cat-arch",
    "legacyTypes": [
      "地标"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "sight.urban-memory",
    "groupId": "sight",
    "label": "城市记忆",
    "coatKey": "sight-urban-memory",
    "colorToken": "--cat-sight-urban-memory",
    "groupColorToken": "--cat-urban",
    "legacyTypes": [
      "城市记忆"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "sight.neighborhood",
    "groupId": "sight",
    "label": "街区漫步",
    "coatKey": "sight-neighborhood",
    "colorToken": "--cat-sight-neighborhood",
    "groupColorToken": "--cat-urban",
    "legacyTypes": [
      "街区"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "sight.viewpoint",
    "groupId": "sight",
    "label": "观景机位",
    "coatKey": "sight-viewpoint",
    "colorToken": "--cat-sight-viewpoint",
    "groupColorToken": "--cat-view",
    "legacyTypes": [
      "观景"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "sight.library",
    "groupId": "sight",
    "label": "图书馆书店",
    "coatKey": "sight-library",
    "colorToken": "--cat-sight-library",
    "groupColorToken": "--cat-culture",
    "legacyTypes": [
      "图书馆书店"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "nature.park",
    "groupId": "nature",
    "label": "公园自然",
    "coatKey": "nature-park",
    "colorToken": "--cat-nature-park",
    "groupColorToken": "--cat-nature",
    "legacyTypes": [
      "公园自然"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "nature.beach",
    "groupId": "nature",
    "label": "海滩海岛",
    "coatKey": "nature-beach",
    "colorToken": "--cat-nature-beach",
    "groupColorToken": "--cat-nature",
    "legacyTypes": [
      "海滩"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "ent.performance",
    "groupId": "ent",
    "label": "演出剧场",
    "coatKey": "ent-performance",
    "colorToken": "--cat-ent-performance",
    "groupColorToken": "--cat-ent",
    "legacyTypes": [
      "演出"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "ent.shopping",
    "groupId": "ent",
    "label": "购物市集",
    "coatKey": "ent-shopping",
    "colorToken": "--cat-ent-shopping",
    "groupColorToken": "--cat-ent",
    "legacyTypes": [
      "购物"
    ],
    "isTransport": false,
    "filterableInExplorer": true
  },
  {
    "id": "transit.metro",
    "groupId": "transit",
    "label": "地铁站",
    "coatKey": "transit-metro",
    "colorToken": "--cat-transit-metro",
    "groupColorToken": "--cat-transit",
    "legacyTypes": [
      "地铁站"
    ],
    "isTransport": true,
    "filterableInExplorer": true
  },
  {
    "id": "transit.rail",
    "groupId": "transit",
    "label": "火车站",
    "coatKey": "transit-rail",
    "colorToken": "--cat-transit-rail",
    "groupColorToken": "--cat-transit",
    "legacyTypes": [
      "火车站"
    ],
    "isTransport": true,
    "filterableInExplorer": true
  },
  {
    "id": "transit.airport",
    "groupId": "transit",
    "label": "机场",
    "coatKey": "transit-airport",
    "colorToken": "--cat-transit-airport",
    "groupColorToken": "--cat-transit",
    "legacyTypes": [
      "机场"
    ],
    "isTransport": true,
    "filterableInExplorer": true
  },
  {
    "id": "transit.hub",
    "groupId": "transit",
    "label": "综合交通枢纽",
    "coatKey": "transit-hub",
    "colorToken": "--cat-transit-hub",
    "groupColorToken": "--cat-transit",
    "legacyTypes": [
      "交通枢纽"
    ],
    "isTransport": true,
    "filterableInExplorer": true
  },
  {
    "id": "transit.water",
    "groupId": "transit",
    "label": "水上巴士码头",
    "coatKey": "transit-water",
    "colorToken": "--cat-transit-water",
    "groupColorToken": "--cat-transit",
    "legacyTypes": [
      "水上巴士"
    ],
    "isTransport": true,
    "filterableInExplorer": true
  },
  {
    "id": "uncategorized",
    "groupId": "meta",
    "label": "待归类",
    "coatKey": "uncategorized",
    "colorToken": "--cat-muted",
    "groupColorToken": "--cat-muted",
    "legacyTypes": [
      "其他"
    ],
    "isTransport": false,
    "filterableInExplorer": false
  }
];

// 分类运行画像：评分维度组 ratingGroup（food/hotel/sight）、默认估计停留 defaultDurationMin（分钟，均按 estimate 未核实处理）、
// 搜索关键词 terms（中文口语 + 英文关键词，部分英文关键词参考自 @openstreetmap/id-tagging-schema 的 ISC 预设 terms，见 THIRD-PARTY.md）、
// stencilKey（默认取分类 id，新增分类可复用任一已有图标键）与 paletteKey（默认取 coatKey，可复用既有调色板，新增分类免改 tokens.css）。
const CATEGORY_PROFILES = {
  'food.dining': { ratingGroup: 'food', defaultDurationMin: 60, terms: ['餐厅', '咖啡', '咖啡馆', '美食', '吃饭', 'cafe', 'coffee', 'restaurant', 'dining'] },
  'stay.lodging': { ratingGroup: 'hotel', defaultDurationMin: 30, terms: ['酒店', '宾馆', '民宿', '住宿', 'hotel', 'inn', 'lodge'] },
  'culture.museum': { ratingGroup: 'sight', defaultDurationMin: 120, terms: ['博物馆', '展馆', '美术馆', '展览', 'museum', 'gallery', 'exhibition'] },
  'culture.religion': { ratingGroup: 'sight', defaultDurationMin: 45, terms: ['教堂', '寺庙', '清真寺', '修道院', 'church', 'cathedral', 'mosque', 'temple'] },
  'culture.palace': { ratingGroup: 'sight', defaultDurationMin: 90, terms: ['宫殿', '庄园', '城堡', '克里姆林', 'palace', 'castle'] },
  'culture.memorial': { ratingGroup: 'sight', defaultDurationMin: 30, terms: ['纪念地', '纪念碑', '广场', '纪念堂', 'monument', 'memorial'] },
  'culture.heritage-industry': { ratingGroup: 'sight', defaultDurationMin: 60, terms: ['工业遗产', '工厂', '厂房', 'factory', 'industrial'] },
  'culture.tech-heritage': { ratingGroup: 'sight', defaultDurationMin: 60, terms: ['科技遗迹', '航天', '天文台', '科技', 'science', 'space'] },
  'sight.architecture': { ratingGroup: 'sight', defaultDurationMin: 30, terms: ['建筑', '大楼', '特色建筑', 'architecture', 'building'] },
  'sight.landmark': { ratingGroup: 'sight', defaultDurationMin: 30, terms: ['地标', '打卡', '景点', 'landmark', 'attraction'] },
  'sight.urban-memory': { ratingGroup: 'sight', defaultDurationMin: 30, terms: ['城市记忆', '旧址', '历史', 'history', 'heritage'] },
  'sight.neighborhood': { ratingGroup: 'sight', defaultDurationMin: 60, terms: ['街区', '漫步', '胡同', '街道', 'neighborhood', 'street'] },
  'sight.viewpoint': { ratingGroup: 'sight', defaultDurationMin: 30, terms: ['观景', '机位', '俯瞰', '全景', 'viewpoint', 'view', 'scenic'] },
  'sight.library': { ratingGroup: 'sight', defaultDurationMin: 45, terms: ['图书馆', '书店', 'library', 'bookstore'] },
  'nature.park': { ratingGroup: 'sight', defaultDurationMin: 90, terms: ['公园', '花园', '自然', '森林', 'park', 'garden', 'nature'] },
  'nature.beach': { ratingGroup: 'sight', defaultDurationMin: 120, terms: ['海滩', '沙滩', '海边', '海岛', 'beach', 'sea', 'coast'] },
  'ent.performance': { ratingGroup: 'sight', defaultDurationMin: 120, terms: ['演出', '剧院', '歌剧', '芭蕾', '马戏', 'theater', 'theatre', 'opera', 'show'] },
  'ent.shopping': { ratingGroup: 'sight', defaultDurationMin: 90, terms: ['购物', '商场', '市集', '市场', 'shopping', 'market', 'mall'] },
  'transit.metro': { ratingGroup: 'sight', defaultDurationMin: 15, terms: ['地铁', '地铁站', 'metro', 'subway'] },
  'transit.rail': { ratingGroup: 'sight', defaultDurationMin: 15, terms: ['火车', '火车站', 'railway', 'train', 'station'] },
  'transit.airport': { ratingGroup: 'sight', defaultDurationMin: 30, terms: ['机场', '航站楼', 'airport'] },
  'transit.hub': { ratingGroup: 'sight', defaultDurationMin: 15, terms: ['交通枢纽', '车站', '口岸', 'transit', 'hub', 'bus station'] },
  'transit.water': { ratingGroup: 'sight', defaultDurationMin: 15, terms: ['码头', '水上巴士', '轮渡', 'ferry', 'pier'] },
  'uncategorized': { ratingGroup: 'sight', defaultDurationMin: 60, terms: ['其他', '待归类', 'other'] },
};

export const CATEGORY_NODES = RAW_CATEGORY_NODES.map((n) => {
  const prof = CATEGORY_PROFILES[n.id] || {};
  return {
    ...n,
    ratingGroup: prof.ratingGroup || 'sight',
    defaultDurationMin: prof.defaultDurationMin || 60,
    terms: [...(prof.terms || [])],
    stencilKey: prof.stencilKey || n.id,
    paletteKey: prof.paletteKey || n.coatKey || n.id.replace(/\./g, '-'),
  };
});

const byId = new Map(CATEGORY_NODES.map((c) => [c.id, c]));
const byLegacyType = new Map();
for (const c of CATEGORY_NODES) {
  for (const t of c.legacyTypes || []) byLegacyType.set(t, c.id);
}
byLegacyType.set('其他', 'uncategorized');

export const CONTROLLED_TYPES = [...new Set(CATEGORY_NODES.flatMap((n) => n.legacyTypes || []))];
export const CATEGORY_PALETTE_KEYS = [...new Set(RAW_CATEGORY_NODES.map((n) => n.coatKey).filter(Boolean))];

export function getCategoryNode(categoryId) {
  return byId.get(categoryId) || byId.get('uncategorized');
}

/** 严格按 id 查分类（不存在返回 null，不回退 uncategorized，供写入校验与区分真实归属） */
export function findCategoryNode(categoryId) {
  return byId.get(categoryId) || null;
}

export function isValidCategoryId(categoryId, { filterableOnly = false } = {}) {
  const n = findCategoryNode(categoryId);
  if (!n) return false;
  return filterableOnly ? n.filterableInExplorer !== false : true;
}

export function categoryIdForType(legacyType) {
  return byLegacyType.get(legacyType) || 'uncategorized';
}

export function categoryIdForPoint(p) {
  if (p && p.categoryId && byId.has(p.categoryId) && p.categoryId !== 'uncategorized') return p.categoryId;
  if (p && p.type && byLegacyType.has(p.type)) return byLegacyType.get(p.type);
  // 非受控 type 仅在 type 文本本身可明确归类时归一（绝不看 tags 猜主分类）
  const ct = p && p.type ? canonicalTypeForInput(p.type, { typeVocab: CONTROLLED_TYPES }) : '其他';
  return byLegacyType.get(ct) || 'uncategorized';
}

export function isTransportCategoryId(categoryId) {
  const n = findCategoryNode(categoryId);
  return !!(n && n.isTransport);
}

/** 生效评分维度组：优先显式生效分类 categoryId → 点位 categoryId → legacyTypes 推导 */
export function ratingGroupForPoint(p = {}, effectiveCategoryId = '') {
  const cid = effectiveCategoryId || p.categoryId || categoryIdForPoint({ type: p.type });
  const n = findCategoryNode(cid);
  return n && n.ratingGroup ? n.ratingGroup : 'sight';
}

export function defaultDurationForCategory(categoryId) {
  const n = findCategoryNode(categoryId);
  return n && Number.isInteger(n.defaultDurationMin) ? n.defaultDurationMin : 60;
}
