// 点位字段契约单源（place-schema）：字段本质、读写键、账本归属/映射、格式化、表单控件元数据全部在此声明一次。
// 布局（哪些字段出现在哪张卡/哪个表单的哪个位置）在 card-layouts.js，本文件通过槽位查询与布局配合。
// 派生铁律：
//  - 凡带 factField 的字段自动进入账本管理清单（LEDGER_FACT_FIELDS / LEDGER_FACT_TO_POINT_KEY），
//    build-points 的合并键与 check-facts 的交叉校验读取/映射都由此派生，不再两处手写。
import { getCategoryNode, findCategoryNode, categoryIdForPoint, CATEGORY_NODES, CONTROLLED_TYPES } from '../taxonomy/registry.js';
import { formatHoursText, formatTicketText, formatDurationText, formatCoordsConfidence, formatOpenCalendarBrief } from './format-fields.js';
import { CARD_FIELD_LAYOUTS, FORM_PRESETS, resolveSlotSpec, validateLayouts, derivePlacementsForField, resolveFormPreset } from './card-layouts.js';

const hasOwn = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

/** 按字段读写键声明从对象取值：先读主键 pointKey/key，再按 readKeys 顺序读兼容别名键 */
export function readFieldRaw(field, obj = {}) {
  const keys = [field.pointKey || field.key, ...(field.readKeys || [])].filter(Boolean);
  for (const k of keys) if (hasOwn(obj, k) && obj[k] !== undefined) return obj[k];
  return undefined;
}

const textOrEmpty = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '');
const textFmt = (v) => {
  const s = typeof v === 'string' ? v.trim() : (v === undefined || v === null ? '' : String(v).trim());
  return { text: s, hidden: !s };
};

// type: 表单控件语义（text / textarea / integer / number / select / combo / tags / url / schedule / triState / coords）
const RAW_FIELDS = [
  {
    key: 'name', label: '名称', type: 'text', owner: 'base', editable: true, required: true,
    value: (p) => (typeof p.name === 'string' ? p.name.trim() : ''),
    format: (v) => textFmt(v),
    input: { widget: 'text', placeholder: '点位中文常用名', group: 'main', order: 1, maxLength: 120 },
  },
  {
    key: 'city', label: '城市', type: 'text', owner: 'base', editable: true, required: true,
    value: (p) => p.city || '', format: (v) => textFmt(v),
    input: { widget: 'text', placeholder: '如：莫斯科 / 伊宁', group: 'main', order: 4, maxLength: 40 },
  },
  {
    key: 'cluster', label: '区域群', type: 'text', owner: 'base', editable: true,
    value: (p) => (p.cluster && p.cluster !== '独立点位' ? p.cluster : ''),
    format: (v) => textFmt(v),
    input: { widget: 'text', placeholder: '如：红场核心群（可留空）', group: 'advanced' },
  },
  {
    key: 'typeLabel', label: '类型', type: 'text', owner: 'computed', derived: true, editable: false,
    value: (p) => p.type || '', format: (v) => textFmt(v),
  },
  {
    key: 'categoryLabel', label: '主分类', type: 'text', owner: 'computed', derived: true, editable: false,
    value: (p, ctx = {}) => ctx.effectiveCategoryLabel || effectiveCategoryLabel(p, ctx.effectiveCategoryId || ''),
    format: (v) => textFmt(v),
  },
  {
    key: 'categoryId', label: '主分类', type: 'select', owner: 'category', editable: true,
    value: (p) => (p && (p.categoryId || categoryIdForPoint(p))) || '',
    format: (v, p) => {
      const n = findCategoryNode(v) || findCategoryNode(categoryIdForPoint(p));
      return { text: n && !n.label.startsWith('系统兜底') ? n.label : '', hidden: !n || n.id === 'uncategorized' };
    },
    options: () => CATEGORY_NODES.filter((n) => n.filterableInExplorer !== false).map((n) => ({ value: n.id, label: n.label })),
    input: { widget: 'select', group: 'main', order: 2, dynamicOptions: 'category' },
  },
  {
    key: 'type', label: '细分类型', type: 'combo', owner: 'base', editable: true,
    options: () => [...CONTROLLED_TYPES].map((t) => ({ value: t, label: t })),
    value: (p) => p.type || '', format: (v) => textFmt(v),
    input: { widget: 'combo', group: 'main', order: 3, placeholder: '选择或输入类型（可自动归类）', optionsFrom: () => [...CONTROLLED_TYPES] },
  },
  {
    key: 'foreignName', label: '外文名', type: 'text', owner: 'computed', derived: true, editable: false,
    value: (p) => (p.name_local || p.name_en || ''),
    format: (v) => textFmt(v),
  },
  {
    key: 'name_local', label: '当地文字名', type: 'text', owner: 'facts', factField: 'name_local', editable: true,
    value: (p) => readFieldRaw({ key: 'name_local' }, p) || '',
    format: (v) => textFmt(v),
    input: { widget: 'text', placeholder: '如：Московский Кремль（可搜索）', group: 'advanced', maxLength: 160 },
  },
  {
    key: 'name_en', label: '英文/国际名', type: 'text', owner: 'base', editable: true,
    value: (p) => p.name_en || '', format: (v) => textFmt(v),
    input: { widget: 'text', placeholder: '英文或拉丁转写名', group: 'advanced', maxLength: 160 },
  },
  {
    key: 'shortLabel', label: '小卡短名', type: 'text', owner: 'base', editable: true,
    value: (p) => p.shortLabel || '', format: (v) => textFmt(v),
    input: { widget: 'text', placeholder: '地图悬浮小卡短标题（留空用名称）', group: 'advanced', maxLength: 24 },
  },
  {
    key: 'shortNote', label: '小卡短签', type: 'text', owner: 'base', editable: true,
    value: (p) => p.shortNote || '', format: (v) => textFmt(v),
    input: { widget: 'text', placeholder: '地图小卡一句话短签（留空自动摘要）', group: 'advanced', maxLength: 40 },
  },
  {
    key: 'aliases', label: '搜索别名', type: 'tags', owner: 'base', editable: true,
    value: (p) => (Array.isArray(p.aliases) ? p.aliases.filter((s) => typeof s === 'string' && s.trim()).slice(0, 20) : []),
    format: (v) => {
      const arr = Array.isArray(v) ? v.filter(Boolean) : [];
      return { label: '别名', text: arr.join('、'), tags: arr, hidden: !arr.length };
    },
    input: { widget: 'tags', placeholder: '逗号分隔多个别名/俗称（可被搜索）', group: 'advanced' },
  },
  {
    key: 'highlight', label: '介绍正文', type: 'textarea', owner: 'base', editable: true,
    value: (p) => (typeof p.highlight === 'string' ? p.highlight.trim() : ''),
    format: (v) => textFmt(v),
    input: { widget: 'textarea', placeholder: '看点、亮点、机位提示', group: 'advanced', maxLength: 600 },
  },
  {
    key: 'note', label: '备注与交通', type: 'textarea', owner: 'base', editable: true,
    value: (p) => (typeof p.note === 'string' ? p.note.trim() : ''),
    format: (v) => textFmt(v),
    input: { widget: 'textarea', placeholder: '交通、预约、避雷等补充说明', group: 'advanced', maxLength: 600 },
  },
  {
    key: 'tags', label: '公共标签', type: 'tags', owner: 'base', editable: true,
    value: (p) => (Array.isArray(p.tags) ? p.tags.filter((t) => typeof t === 'string' && t.trim()).slice(0, 6) : []),
    format: (v) => ({ text: (Array.isArray(v) ? v : []).join(' '), tags: Array.isArray(v) ? v : [], hidden: !Array.isArray(v) || !v.length }),
    input: { widget: 'tags', placeholder: '逗号分隔标签', group: 'advanced' },
  },
  {
    key: 'hours', label: '开放时间说明', type: 'text', owner: 'base', editable: true,
    value: (p) => (typeof p.hours === 'string' && p.hours.trim() ? p.hours.trim() : formatOpenCalendarBrief(p.openCalendar)),
    format: (v) => textFmt(v),
    input: { widget: 'text', placeholder: '如 周二至周日 10:00-18:00（也可由在线搜索带入）', group: 'advanced', maxLength: 80 },
  },
  {
    key: 'openCalendar', label: '开放时段', type: 'schedule', owner: 'facts', factField: 'openCalendar', editable: true,
    value: (p) => formatHoursText(p),
    format: (r) => ({ label: '开放', text: r.text, muted: !!r.unknown, hidden: false }),
    input: { widget: 'text', placeholder: '如：周二至周日 10:00–18:00（留空记未核实）', group: 'advanced' },
  },
  {
    key: 'estimatedDuration', label: '建议停留', pointKey: 'estimatedDuration', readKeys: ['duration'], factField: 'duration',
    type: 'integer', owner: 'base', editable: true, minValue: 1, maxValue: 720,
    value: (p) => formatDurationText(p),
    format: (v, p) => {
      const text = v ? String(v).replace(/^建议停留约\s*/, '').replace(/\s*分钟$/, ' 分钟') : '';
      const unverified = !p || p.durationBasis !== 'measured';
      return { label: '停留', text, subText: text && unverified ? '（未核实）' : '', hidden: !v };
    },
    input: { widget: 'number', placeholder: '分钟（1–720，未实测自动标未核实）', group: 'main', order: 7, min: 1, max: 720 },
  },
  {
    key: 'durationBasis', label: '停留依据', type: 'select', owner: 'base', editable: true, default: 'estimate',
    options: () => [{ value: 'estimate', label: '估算（标未核实）' }, { value: 'measured', label: '人工实测' }],
    value: (p) => (p.durationBasis === 'measured' ? 'measured' : (p.estimatedDuration ? 'estimate' : '')),
    format: (v) => textFmt(v === 'measured' ? '人工实测' : (v === 'estimate' ? '估算' : '')),
    input: { widget: 'select', group: 'advanced' },
  },
  {
    key: 'ticket', label: '票价', type: 'text', owner: 'facts', factField: 'ticket', editable: true,
    value: (p) => formatTicketText(p),
    format: (r) => (r && r.known ? { label: '票价', text: r.text, hidden: false } : { text: '', hidden: true }),
    input: { widget: 'text', placeholder: '如：1100 ₽；不确定留空记未核实', group: 'advanced' },
  },
  {
    key: 'url', label: '官网', type: 'url', owner: 'base', editable: true,
    value: (p) => (typeof p.url === 'string' ? p.url.trim() : ''), format: (v) => textFmt(v),
    input: { widget: 'url', placeholder: 'https://…（选填）', group: 'advanced', maxLength: 300 },
  },
  {
    key: 'coords', label: '坐标与精度', type: 'coords', owner: 'computed', derived: true, editable: false,
    value: (p) => formatCoordsConfidence(p),
    format: (r) => ({ label: '坐标', text: r.text, muted: !!r.pending, hidden: !r.text }),
  },
  {
    key: 'lat', label: '纬度', type: 'number', owner: 'base', editable: true, required: true,
    value: (p) => (typeof p.lat === 'number' ? p.lat : ''),
    format: (v) => textFmt(v),
    input: { widget: 'number', step: 'any', min: -90, max: 90, placeholder: 'WGS84 纬度，如 55.75124', group: 'main', order: 5 },
  },
  {
    key: 'lon', label: '经度', type: 'number', owner: 'base', editable: true, required: true,
    value: (p) => (typeof p.lon === 'number' ? p.lon : ''),
    format: (v) => textFmt(v),
    input: { widget: 'number', step: 'any', min: -180, max: 180, placeholder: 'WGS84 经度，如 37.61842', group: 'main', order: 6 },
  },
  {
    key: 'externalRefs', label: '外部平台标识', type: 'text', owner: 'base', editable: false, formHidden: true,
    value: (p) => (p.externalRefs && typeof p.externalRefs === 'object' ? p.externalRefs : {}),
    format: () => ({ text: '', hidden: true }),
  },
];

export const FIELDS = Object.freeze(RAW_FIELDS.map((f) => {
  const placements = derivePlacementsForField(f.key);
  return Object.freeze({ ...f, placements: Object.freeze(placements) });
}));

export const FIELD_MAP = new Map(FIELDS.map((f) => [f.key, f]));
// 兼容旧消费方：FIELD_SPECS 与 FIELD_MAP/getFieldSpec 同对象引用（FieldSpec 只是 FIELDS 的既有命名）
export const FIELD_SPECS = FIELDS;

export function getFieldSpec(key) { return FIELD_MAP.get(key) || null; }

export function effectiveCategoryLabel(point = {}, effectiveCategoryId = '') {
  const cid = effectiveCategoryId || point.categoryId || categoryIdForPoint(point);
  const node = findCategoryNode(cid) || getCategoryNode(cid);
  const label = (node || {}).label || '';
  return label.startsWith('系统兜底') || label === '待归类' ? '' : label;
}

function resolveOneField(key, point, ctx = {}) {
  const f = FIELD_MAP.get(key);
  if (!f) return null;
  const mergedCtx = {
    ...ctx,
    effectiveCategoryLabel: ctx.effectiveCategoryLabel !== undefined
      ? ctx.effectiveCategoryLabel
      : effectiveCategoryLabel(point, ctx.effectiveCategoryId || ''),
  };
  const raw = f.value(point, mergedCtx);
  const fmt = f.format(raw, point, mergedCtx);
  if (!fmt) return null;
  const obj = { label: fmt.label !== undefined ? fmt.label : f.label, text: fmt.text === undefined || fmt.text === null ? '' : String(fmt.text) };
  if (fmt.muted) obj.muted = true;
  if (fmt.hidden) obj.hidden = true;
  if (fmt.subText) obj.subText = String(fmt.subText);
  if (fmt.tags) obj.tags = fmt.tags;
  return { key: f.key, ...obj };
}

/** 按 CARD_FIELD_LAYOUTS 槽位路径取渲染项：slotPath 形如 'detail.meta' / 'mini.title' / 'row.subline' */
export function pickFieldsForLayout(slotPath, point = {}, ctx = {}) {
  const [layoutId, slotKey] = String(slotPath || '').split('.');
  const spec = layoutId && CARD_FIELD_LAYOUTS[layoutId] ? CARD_FIELD_LAYOUTS[layoutId][slotKey] : null;
  if (!spec) return { items: [], text: '' };
  return resolveSlotSpec(spec, (k) => resolveOneField(k, point, ctx));
}

/** 兼容旧接口：取 detail 布局对应 placement 的逐项数组（subtitle 请用 pickFieldsForLayout('detail.subtitle').text） */
export function pickFieldsForPlacement(placement, point = {}, ctx = {}) {
  return pickFieldsForLayout(`detail.${placement}`, point, ctx).items;
}

export function fieldTextForSlot(slotPath, point = {}, ctx = {}) {
  return pickFieldsForLayout(slotPath, point, ctx).text;
}

// ---------- 账本字段自动派生（与 data/facts/*.json、check-facts 共用） ----------
const LEDGER_FACT_ORDER = ['openCalendar', 'ticket', 'duration', 'name_local'];
const FACT_SPECS = FIELDS.filter((f) => f.factField).sort((a, b) => LEDGER_FACT_ORDER.indexOf(a.factField) - LEDGER_FACT_ORDER.indexOf(b.factField));
export const LEDGER_FACT_FIELDS = FACT_SPECS.map((f) => f.factField);
export const LEDGER_FACT_TO_POINT_KEY = Object.freeze(Object.fromEntries(FACT_SPECS.map((f) => [f.factField, f.pointKey || f.key])));
export const LEDGER_POINT_KEY_FOR_FACT = LEDGER_FACT_TO_POINT_KEY;

/** 账本字段缺失时在消费口径中的默认占位（保持 check-facts 既有口径不变） */
export const LEDGER_MISSING_DEFAULT = Object.freeze({ openCalendar: 'unknown', ticket: 'unknown', duration: null, name_local: '' });

export function factFieldForPointKey(pointKey) {
  const f = FACT_SPECS.find((x) => (x.pointKey || x.key) === pointKey);
  return f ? f.factField : null;
}

/** 从点位消费口径读取某账本字段的值（供 check-facts 与构建共用同一映射） */
export function factValueFromPoint(point, factField) {
  if (!point) return undefined;
  const pk = LEDGER_FACT_TO_POINT_KEY[factField];
  if (!pk) return undefined;
  if (point[pk] === undefined) return LEDGER_MISSING_DEFAULT[factField];
  return point[pk];
}

/** 账本 fact.value 写入点位对象时的键与值转换（返回 [pointKey, value]，null duration 表示移除该时长键） */
export function pointPatchFromFact(factField, factValue) {
  const pk = LEDGER_FACT_TO_POINT_KEY[factField];
  if (!pk) return null;
  if (factField === 'duration' && factValue === null) return { [pk]: undefined };
  return { [pk]: factValue };
}

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** 账本字段值合法性（原 check-facts checkValue 单源上移，保证构建与校验同一规则） */
export function validateFactValue(field, value) {
  if (field === 'openCalendar') {
    if (value === 'unknown') return null;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return 'openCalendar 需要对象或 "unknown"';
    if (value.alwaysOpen !== undefined) {
      if (typeof value.alwaysOpen !== 'boolean') return 'openCalendar.alwaysOpen 需布尔值';
      if (value.alwaysOpen === true) return null;
    }
    for (const k of ['days', 'open', 'close']) if (typeof value[k] !== 'string' || !value[k]) return `openCalendar 缺 ${k}`;
    for (const k of ['open', 'close']) if (!TIME_RE.test(value[k])) return `openCalendar.${k} 需 HH:MM`;
    if (value.lastEntry !== undefined && !TIME_RE.test(value.lastEntry)) return 'openCalendar.lastEntry 需 HH:MM';
    if (value.crossDay !== undefined && typeof value.crossDay !== 'boolean') return 'openCalendar.crossDay 需布尔值';
    return null;
  }
  if (field === 'ticket') {
    if (typeof value !== 'string' || !value.trim()) return 'ticket 需要非空字符串或 "unknown"';
    return null;
  }
  if (field === 'duration') {
    if (value === null) return null;
    if (!Number.isInteger(value) || value <= 0 || value > 720) return 'duration 需要 1–720 的整数或 null';
    return null;
  }
  if (field === 'name_local') {
    if (typeof value !== 'string' || !value.trim()) return 'name_local 需要非空字符串';
    return null;
  }
  return `未知账本字段 ${field}`;
}

/** 表单布局解析门面（供 PlaceDirectory 暴露给 UI；内部经 JSONForms MIT Rule 求值显隐） */
export function formLayoutFor(name = 'placeEdit', draft = {}, opts = {}) {
  return resolveFormPreset(name, draft, { ...opts, fieldMap: FIELD_MAP });
}

export function validatePlaceSchemaContract() {
  const errors = validateLayouts(FIELD_MAP);
  const keys = FIELDS.map((f) => f.key);
  if (new Set(keys).size !== keys.length) errors.push('FIELDS key 重复');
  const pkSeen = new Set();
  for (const f of FIELDS) {
    if (f.derived) continue;
    const pk = f.pointKey || f.key;
    if (pkSeen.has(pk)) errors.push(`非派生字段存储主键重复：${pk}`);
    pkSeen.add(pk);
  }
  for (const ff of LEDGER_FACT_FIELDS) {
    const pk = LEDGER_FACT_TO_POINT_KEY[ff];
    const f = FIELDS.find((x) => x.factField === ff);
    if (!f || (f.pointKey || f.key) !== pk) errors.push(`账本字段映射不一致：${ff}`);
  }
  return errors;
}
