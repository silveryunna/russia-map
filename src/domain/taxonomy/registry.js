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

export const CATEGORY_NODES = [
  {
    "id": "food.dining",
    "groupId": "food",
    "label": "餐饮美食",
    "iconKey": "utensils",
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
    "iconKey": "bed-double",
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
    "iconKey": "landmark",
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
    "iconKey": "church",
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
    "iconKey": "castle",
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
    "iconKey": "monument",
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
    "iconKey": "factory",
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
    "iconKey": "rocket",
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
    "iconKey": "building-2",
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
    "iconKey": "map-pin-star",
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
    "iconKey": "history",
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
    "iconKey": "footprints",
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
    "iconKey": "binoculars",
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
    "iconKey": "book-open",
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
    "iconKey": "trees",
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
    "iconKey": "waves",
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
    "iconKey": "ticket",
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
    "iconKey": "shopping-bag",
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
    "iconKey": "subway",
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
    "iconKey": "train-front",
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
    "iconKey": "plane",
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
    "iconKey": "signpost",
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
    "iconKey": "ferry",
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
    "iconKey": "help-circle",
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

const byId = new Map(CATEGORY_NODES.map((c) => [c.id, c]));
const byLegacyType = new Map();
for (const c of CATEGORY_NODES) {
  for (const t of c.legacyTypes) byLegacyType.set(t, c.id);
}
byLegacyType.set('其他', 'uncategorized');

export function getCategoryNode(categoryId) {
  return byId.get(categoryId) || byId.get('uncategorized');
}

export function categoryIdForType(legacyType) {
  return byLegacyType.get(legacyType) || 'uncategorized';
}

export function categoryIdForPoint(p) {
  return categoryIdForType(p && p.type);
}
