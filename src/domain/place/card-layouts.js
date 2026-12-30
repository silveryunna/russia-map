// 卡片与表单布局预设（纯数据 + 纯函数，零 DOM；与字段字典 place-schema 解耦）
// 布局只声明「显示哪些字段 key、按什么顺序、如何拼接/逐项」，不重复声明字段类型与格式化规则。
// - mode: 'items' → 逐项返回数组（档案格、标签区等）；
// - mode: 'text'  → 按 groups（二维数组：组内回退取第一个非空字段、组间用 join 拼接）拼成一段文本。
import { evalVisibility, evalEnablement, hasShowRule, hasEnableRule } from './ui-rules.js';

export const CARD_FIELD_LAYOUTS = {
  detail: {
    subtitle: { mode: 'text', groups: [['cluster', 'city'], ['typeLabel']], join: ' · ' },
    foreign: { mode: 'items', fields: ['foreignName'] },
    body: { mode: 'items', fields: ['highlight'] },
    note: { mode: 'items', fields: ['note'] },
    tags: { mode: 'items', fields: ['tags'] },
    meta: { mode: 'items', fields: ['openCalendar', 'estimatedDuration', 'ticket', 'coords'] },
    // 更多档案：默认折叠，点位拥有对应非空字段时展示（后续加档案字段只改这一行数组）
    moreMeta: { mode: 'items', fields: ['aliases'] },
  },
  mini: {
    title: { mode: 'text', groups: [['shortLabel', 'name']] },
    shortNote: { mode: 'text', groups: [['shortNote']] },
  },
  tile: {
    badge: { mode: 'text', groups: [['categoryLabel', 'typeLabel']] },
    hl: { mode: 'text', groups: [['highlight']] },
    footLeft: { mode: 'text', groups: [['city']] },
  },
  row: {
    subline: { mode: 'text', groups: [['typeLabel'], ['highlight']], join: ' · ' },
  },
};

export const FORM_PRESETS = {
  // 新建/编辑共用一份表单骨架：主区少量必填/常用项，高级区默认收起且「有值自动展开」
  placeEdit: {
    title: '点位资料',
    main: ['name', 'categoryId', 'type', 'city', 'lat', 'lon', 'estimatedDuration'],
    advanced: ['name_local', 'name_en', 'aliases', 'shortLabel', 'shortNote', 'hours', 'ticket', 'highlight', 'note', 'url', 'durationBasis'],
  },
};

function layoutFieldsOf(spec) {
  if (!spec) return [];
  if (spec.mode === 'text') return (spec.groups || []).flat();
  return Array.isArray(spec.fields) ? [...spec.fields] : [];
}

/** 从 CARD_FIELD_LAYOUTS 派生 detail 各 placement 对应的字段 placements 元数据（供 FIELD_SPECS 兼容展示） */
export function derivePlacementsForField(fieldKey) {
  const out = [];
  const d = CARD_FIELD_LAYOUTS.detail || {};
  for (const [slot, spec] of Object.entries(d)) {
    if (slot === 'moreMeta') continue; // moreMeta 归入 meta 之外的附属槽，不重复写 placements
    if (layoutFieldsOf(spec).includes(fieldKey)) out.push(slot);
  }
  return out;
}

/**
 * 解析单个槽位：resolveFieldFn(fieldKey) 必须返回 { key, label, text, subText?, muted?, hidden?, tags? } | null
 * 返回 { items: [...], text: string }——items 模式 text 为空串，text 模式按 groups 拼接且 items 为各组胜出的项。
 */
export function resolveSlotSpec(spec, resolveFieldFn) {
  if (!spec || typeof resolveFieldFn !== 'function') return { items: [], text: '' };
  if (spec.mode === 'text') {
    const items = [];
    for (const group of spec.groups || []) {
      let chosen = null;
      for (const k of group) {
        const it = resolveFieldFn(k);
        if (it && !it.hidden && it.text !== '' && it.text !== undefined && it.text !== null) { chosen = it; break; }
      }
      if (chosen) items.push(chosen);
    }
    return { items, text: items.map((i) => String(i.text)).filter(Boolean).join(spec.join || '') };
  }
  const items = [];
  for (const k of (spec.fields || [])) {
    const it = resolveFieldFn(k);
    if (it && !it.hidden && it.text !== '' && it.text !== undefined && it.text !== null) items.push(it);
  }
  return { items, text: items.map((i) => String(i.text)).join('') };
}

/** 表单可见/可编辑字段计算（使用 JSONForms MIT Rule 求值；有值的高级字段自动展开提示由调用方结合草稿判定） */
export function formFieldState(fieldSpec, draft = {}) {
  const input = (fieldSpec && fieldSpec.input) || {};
  const uiSchema = { rule: input.rule };
  const visible = input.rule && hasShowRule(uiSchema) ? evalVisibility(uiSchema, draft) : true;
  const enabled = input.rule && hasEnableRule(uiSchema) ? evalEnablement(uiSchema, draft) : true;
  return { visible, enabled };
}

/** 按 FORM_PRESETS 解析表单主区与高级区字段列表（高级区有值字段默认展开集合一并给出） */
export function resolveFormPreset(name, draft = {}, { advancedOpen = false, fieldMap = null } = {}) {
  const preset = FORM_PRESETS[name] || FORM_PRESETS.placeEdit;
  const pick = (keys) => (keys || []).filter((k) => {
    const f = fieldMap ? fieldMap.get(k) : null;
    if (!f) return false;
    return formFieldState(f, draft).visible;
  });
  const advancedKeys = (preset.advanced || []).filter((k) => {
    const f = fieldMap ? fieldMap.get(k) : null;
    if (!f || !formFieldState(f, draft).visible) return false;
    const pk = f.pointKey || f.key;
    let v = draft[pk];
    if (v === undefined && Array.isArray(f.readKeys)) { for (const rk of f.readKeys) if (draft[rk] !== undefined) { v = draft[rk]; break; } }
    const hasValue = Array.isArray(v) ? v.length > 0 : (v !== undefined && v !== null && !(typeof v === 'string' && v.trim() === '') && !(typeof v === 'object' && Object.keys(v).length === 0));
    // openCalendar='unknown' / ticket='unknown' 不算已填有效值，避免新建空白点全部自动展开高级区
    const meaningful = (v === 'unknown' || (f.default !== undefined && v === f.default)) ? false : hasValue;
    return advancedOpen || meaningful;
  });
  return {
    title: preset.title || '点位资料',
    mainKeys: pick(preset.main),
    advancedKeys: pick(preset.advanced),
    expandedAdvancedKeys: advancedKeys,
  };
}

/** 纯校验：布局与表单预设引用的字段 key 必须存在、mode 合法、无未知规则 */
export function validateLayouts(fieldMap) {
  const errors = [];
  const checkSpec = (where, spec) => {
    if (!spec || typeof spec !== 'object') { errors.push(`${where} 布局不是对象`); return; }
    if (spec.mode !== 'items' && spec.mode !== 'text') { errors.push(`${where} 未知 mode：${spec.mode}`); return; }
    const keys = layoutFieldsOf(spec);
    const seen = new Set();
    for (const k of keys) {
      if (!fieldMap.has(k)) errors.push(`${where} 引用了未注册字段：${k}`);
      if (seen.has(k)) errors.push(`${where} 重复引用字段：${k}`);
      seen.add(k);
    }
    if (!keys.length) errors.push(`${where} 未声明任何字段`);
  };
  for (const [layoutId, slots] of Object.entries(CARD_FIELD_LAYOUTS)) {
    for (const [slot, spec] of Object.entries(slots || {})) checkSpec(`CARD_FIELD_LAYOUTS.${layoutId}.${slot}`, spec);
  }
  for (const [name, p] of Object.entries(FORM_PRESETS)) {
    for (const group of ['main', 'advanced']) {
      const keys = Array.isArray(p[group]) ? p[group] : [];
      if (!keys.length && group === 'main') errors.push(`FORM_PRESETS.${name}.main 不能为空`);
      const seen = new Set();
      for (const k of keys) {
        if (!fieldMap.has(k)) errors.push(`FORM_PRESETS.${name}.${group} 引用了未注册字段：${k}`);
        if (seen.has(k)) errors.push(`FORM_PRESETS.${name} 主/高级区重复或自身重复引用字段：${k}`);
        seen.add(k);
      }
    }
    const overlap = (p.main || []).filter((k) => (p.advanced || []).includes(k));
    if (overlap.length) errors.push(`FORM_PRESETS.${name} 主区与高级区字段重叠：${overlap.join(',')}`);
  }
  return errors;
}
