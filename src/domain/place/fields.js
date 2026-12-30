// FieldSpec 点位字段描述符注册表（纯函数零 DOM；吸收 OSM iD fields 的 type/options/条件显示与 owner 归属思想）
// 每个字段只声明一次：存储归属 owner（base / facts / category / personal）、显示格式化 format、允许出现位置 placements。
// 详情卡副标题、正文、标签、档案格都只从本注册表按 placement 取字段，从机制上杜绝一个字段重复显示两处。
import { getCategoryNode, categoryIdForPoint } from '../taxonomy/registry.js';
import { formatHoursText, formatTicketText, formatDurationText, formatCoordsConfidence } from './format-fields.js';

/**
 * FieldSpec:
 *  key 唯一键；label 中文标签；type 控件类型（供 W5 Point Studio 表单生成复用）；
 *  owner 数据主人：'base' → data/points.base.json；'facts' → data/facts/{city}.json 账本；'category' → category-overrides；'computed' → 派生不落库；
 *  editable 是否可在 Point Studio 编辑；placements 允许出现的展示位置数组（同 preset 内唯一性由门禁校验）；
 *  value(p, ctx) 取值；format(v, p) 返回 { text, muted?, hidden? } 或字符串；options 可选下拉选项（值与文案分离）。
 */
export const FIELD_SPECS = [
  {
    key: 'city', label: '城市', type: 'text', owner: 'base', editable: true, placements: ['subtitle'],
    value: (p) => p.city || '',
    format: (v) => (v ? { text: String(v) } : { text: '', hidden: true }),
  },
  {
    key: 'cluster', label: '区域群', type: 'text', owner: 'base', editable: true, placements: ['subtitle'],
    value: (p) => (p.cluster && p.cluster !== '独立点位' ? p.cluster : ''),
    format: (v) => (v ? { text: String(v) } : { text: '', hidden: true }),
  },
  {
    key: 'typeLabel', label: '类型', type: 'text', owner: 'base', editable: false, placements: ['subtitle'],
    value: (p) => p.type || '',
    format: (v) => (v ? { text: String(v) } : { text: '', hidden: true }),
  },
  {
    key: 'foreignName', label: '外文名', type: 'text', owner: 'base', editable: true, placements: ['foreign'],
    value: (p) => (p.name_local || p.name_en || ''),
    format: (v) => (v ? { text: String(v) } : { text: '', hidden: true }),
  },
  {
    key: 'highlight', label: '介绍正文', type: 'textarea', owner: 'base', editable: true, placements: ['body'],
    value: (p) => (typeof p.highlight === 'string' ? p.highlight.trim() : ''),
    format: (v) => (v ? { text: String(v) } : { text: '', hidden: true }),
  },
  {
    key: 'note', label: '备注与交通', type: 'textarea', owner: 'base', editable: true, placements: ['note'],
    value: (p) => (typeof p.note === 'string' ? p.note.trim() : ''),
    format: (v) => (v ? { text: String(v) } : { text: '', hidden: true }),
  },
  {
    key: 'tags', label: '公共标签', type: 'tags', owner: 'base', editable: true, placements: ['tags'],
    value: (p) => (Array.isArray(p.tags) ? p.tags.filter((t) => typeof t === 'string' && t.trim()).slice(0, 6) : []),
    format: (v) => ({ text: (Array.isArray(v) ? v : []).join(' '), tags: Array.isArray(v) ? v : [], hidden: !Array.isArray(v) || !v.length }),
  },
  {
    key: 'openCalendar', label: '开放时段', type: 'schedule', owner: 'facts', editable: true, placements: ['meta'],
    value: (p) => formatHoursText(p),
    format: (r) => ({ label: '开放', text: r.text, muted: !!r.unknown, hidden: false }),
  },
  {
    key: 'estimatedDuration', label: '建议停留', type: 'integer', owner: 'base', editable: true, placements: ['meta'], minValue: 1, maxValue: 720,
    value: (p) => formatDurationText(p),
    // 5A+5B：仅 durationBasis === 'measured' 视为人工实证；estimate/缺省未实证统一附小字后缀 subText（数据经 points.base.json 维护）
    format: (v, p) => {
      const text = v ? String(v).replace(/^建议停留约\s*/, '').replace(/\s*分钟$/, ' 分钟') : '';
      const unverified = !p || p.durationBasis !== 'measured';
      return { label: '停留', text, subText: text && unverified ? '（未核实）' : '', hidden: !v };
    },
  },
  {
    key: 'ticket', label: '票价', type: 'text', owner: 'facts', editable: true, placements: ['meta'],
    value: (p) => formatTicketText(p),
    // prerequisite：票价为 unknown 时不占位显示（也可按需要加回「未知」项，这里保持紧凑）
    format: (r) => (r && r.known ? { label: '票价', text: r.text, hidden: false } : { text: '', hidden: true }),
  },
  {
    key: 'coords', label: '坐标与精度', type: 'coords', owner: 'base', editable: true, placements: ['meta'],
    value: (p) => formatCoordsConfidence(p),
    format: (r) => ({ label: '坐标', text: r.text, muted: !!r.pending, hidden: !r.text }),
  },
];

export const FIELD_MAP = new Map(FIELD_SPECS.map((f) => [f.key, f]));

export function getFieldSpec(key) { return FIELD_MAP.get(key) || null; }

/** 按位置获取已格式化字段列表（声明式保证一个字段只出现在声明过的 placement 中） */
export function pickFieldsForPlacement(placement, point = {}, ctx = {}) {
  const out = [];
  for (const f of FIELD_SPECS) {
    if (!Array.isArray(f.placements) || !f.placements.includes(placement)) continue;
    const raw = f.value(point, ctx);
    const fmt = f.format(raw, point, ctx);
    if (!fmt || fmt.hidden || fmt.text === '') continue;
    const item = { key: f.key, label: fmt.label !== undefined ? fmt.label : f.label, text: String(fmt.text), muted: !!fmt.muted, tags: fmt.tags || null };
    if (fmt.subText) item.subText = String(fmt.subText);
    out.push(item);
  }
  return out;
}

export function effectiveCategoryLabel(point = {}, effectiveCategoryId = '') {
  const cid = effectiveCategoryId || point.categoryId || categoryIdForPoint(point);
  const label = (getCategoryNode(cid) || {}).label || '';
  return label.startsWith('系统兜底') ? '' : label;
}
