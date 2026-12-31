// 城市注册表单源（纯数据 + 纯函数，零 DOM / 零外部 npm 依赖）：
// 收编原先散落在 lens-filter(CITY_COUNTRY)、trip/migrate(CITY_TIME_ZONES 与写死 currency)、navigation(LEGACY_CN_EXTRA) 的城市国家/时区/币种/GCJ 知识。
// 颜色仍只存 data/meta.json 的 cityColors（不进 JS，守 design-lint L1JS 颜色棘轮）。

export const CODE_COUNTRY = { RU: '俄罗斯', KZ: '哈萨克斯坦', GE: '格鲁吉亚', CN: '中国', TR: '土耳其' };
export const KNOWN_COUNTRY_NAMES = ['中国', '俄罗斯', '哈萨克斯坦', '格鲁吉亚', '土耳其'];

// [城市名, 国家, IANA 时区, 默认行程币种]
const RAW_CITIES = [
  ['莫斯科', '俄罗斯', 'Europe/Moscow', 'RUB'],
  ['莫斯科州/近郊', '俄罗斯', 'Europe/Moscow', 'RUB'],
  ['圣彼得堡', '俄罗斯', 'Europe/Moscow', 'RUB'],
  ['叶卡捷琳堡', '俄罗斯', 'Asia/Yekaterinburg', 'RUB'],
  ['勒热夫', '俄罗斯', 'Europe/Moscow', 'RUB'],
  ['大诺夫哥罗德', '俄罗斯', 'Europe/Moscow', 'RUB'],
  ['摩尔曼斯克', '俄罗斯', 'Europe/Moscow', 'RUB'],
  ['雅罗斯拉夫尔', '俄罗斯', 'Europe/Moscow', 'RUB'],
  ['哈尔滨', '中国', 'Asia/Shanghai', 'CNY'],
  ['伊宁', '中国', 'Asia/Shanghai', 'CNY'],
  ['三亚', '中国', 'Asia/Shanghai', 'CNY'],
  ['赛里木湖', '中国', 'Asia/Shanghai', 'CNY'],
  ['博乐', '中国', 'Asia/Shanghai', 'CNY'],
  ['阿拉山口', '中国', 'Asia/Shanghai', 'CNY'],
  ['霍尔果斯', '中国', 'Asia/Shanghai', 'CNY'],
  ['乌鲁木齐', '中国', 'Asia/Shanghai', 'CNY'],
  ['丽江', '中国', 'Asia/Shanghai', 'CNY'],
  ['香格里拉', '中国', 'Asia/Shanghai', 'CNY'],
  ['德钦', '中国', 'Asia/Shanghai', 'CNY'],
  // 原 navigation.js LEGACY_CN_EXTRA 补充的国内城市，正式并入注册表
  ['文昌', '中国', 'Asia/Shanghai', 'CNY'],
  ['海口', '中国', 'Asia/Shanghai', 'CNY'],
  ['北京', '中国', 'Asia/Shanghai', 'CNY'],
  ['上海', '中国', 'Asia/Shanghai', 'CNY'],
  ['阿拉木图', '哈萨克斯坦', 'Asia/Almaty', 'KZT'],
  ['第比利斯', '格鲁吉亚', 'Asia/Tbilisi', 'GEL'],
];

export const CITY_REGISTRY = Object.freeze(Object.fromEntries(RAW_CITIES.map(([city, country, timeZone, currency]) => [
  city,
  Object.freeze({ city, country, timeZone, currency, gcj: country === '中国' }),
])));

const COUNTRY_TO_REGION_ID = { 俄罗斯: 'ru', 中国: 'cn', 哈萨克斯坦: 'kz', 格鲁吉亚: 'ge' };

export function getCityInfo(city) {
  return CITY_REGISTRY[city] || null;
}

export function countryForCity(city, fallbackCountry = '') {
  const info = CITY_REGISTRY[city];
  if (info && info.country) return info.country;
  const c = String(fallbackCountry || '').trim();
  if (CODE_COUNTRY[c]) return CODE_COUNTRY[c];
  if (KNOWN_COUNTRY_NAMES.includes(c)) return c;
  return c || '其他';
}

export function normalizeCountryName(country) {
  const c = String(country || '').trim();
  if (CODE_COUNTRY[c]) return CODE_COUNTRY[c];
  if (KNOWN_COUNTRY_NAMES.includes(c)) return c;
  return c;
}

export function timeZoneForCity(city) {
  const info = CITY_REGISTRY[city];
  return info ? info.timeZone : '';
}

export function currencyForCity(city, fallback = 'RUB') {
  const info = CITY_REGISTRY[city];
  return info && info.currency ? info.currency : fallback;
}

export function isChinaCityName(city) {
  return countryForCity(city, '') === '中国';
}

export function regionIdForCountry(country) {
  const c = normalizeCountryName(country);
  return COUNTRY_TO_REGION_ID[c] || 'other';
}
