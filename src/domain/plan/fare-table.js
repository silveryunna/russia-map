// 城市级打车费用估算表（仅用于规划比较，不是报价）
// 量级参考 2026 年公开均价，未逐城核价；换城市/换年份后需复核 reviewAfter。
const meta = { confidence: 'estimate', collectedAt: '2026-10-30', reviewAfter: '2027-04-30' };
const fare = (currency, base, perKm, minimum, roundTo, scoreUnit) => ({
  currency, base, perKm, minimum, roundTo, scoreUnit, ...meta,
});

export const TAXI_FARES = {
  '莫斯科': fare('RUB', 250, 30, 300, 10, 10),
  '莫斯科州/近郊': fare('RUB', 250, 30, 300, 10, 10),
  '圣彼得堡': fare('RUB', 250, 30, 300, 10, 10),
  '叶卡捷琳堡': fare('RUB', 200, 25, 250, 10, 10),
  '阿拉木图': fare('KZT', 700, 180, 800, 100, 60),
  '哈尔滨': fare('CNY', 10, 2.4, 10, 1, 1),
  '伊宁': fare('CNY', 8, 2, 8, 1, 1),
  '三亚': fare('CNY', 10, 2.5, 10, 1, 1),
  // 新疆走廊（博乐/阿拉山口/霍尔果斯/赛里木湖/乌鲁木齐）：口岸与景区城市，打车供给少、
  // 数值按 2026 年公开均价量级估计（同表头口径，未逐城核价）
  '乌鲁木齐': fare('CNY', 10, 2, 10, 1, 1),
  '博乐': fare('CNY', 7, 1.8, 7, 1, 1),
  '阿拉山口': fare('CNY', 6, 1.5, 6, 1, 1),
  '霍尔果斯': fare('CNY', 6, 1.5, 6, 1, 1),
  '赛里木湖': fare('CNY', 8, 2, 8, 1, 1),
  // 云南丽江/香格里拉/德钦：2026-12 新增区域，按国内旅游城市公开均价量级估算（未逐城核价，表头 estimate 口径）
  '丽江': fare('CNY', 8, 2.4, 8, 1, 1),
  '香格里拉': fare('CNY', 8, 2, 8, 1, 1),
  '德钦': fare('CNY', 8, 2, 8, 1, 1),
};

export const CURRENCY_SYMBOLS = { RUB: '₽', KZT: '₸', CNY: '¥' };

export function taxiFareFor(city) {
  return TAXI_FARES[city] || null;
}

export function currencySymbol(code) {
  return CURRENCY_SYMBOLS[code] || code || '';
}
