#!/usr/bin/env node
// 点位契约单源 / 布局预设 / JSONForms MIT Rule 改编 / Section 拓扑依赖 质量门（进 npm test）
import assert from 'node:assert/strict';
import {
  FIELDS, FIELD_SPECS, FIELD_MAP, getFieldSpec, readFieldRaw,
  LEDGER_FACT_FIELDS, LEDGER_FACT_TO_POINT_KEY,
  pickFieldsForLayout, pickFieldsForPlacement, validatePlaceSchemaContract, formLayoutFor,
} from '../src/domain/place/place-schema.js';
import { FACT_FIELDS } from '../src/domain/plan/facts.js';
import { CARD_FIELD_LAYOUTS, FORM_PRESETS } from '../src/domain/place/card-layouts.js';
import { RuleEffect, evalVisibility, evalEnablement, evalReadonly } from '../src/domain/place/ui-rules.js';
import { SECTION_REGISTRY, CARD_PRESETS, SECTION_NEEDS, orderSectionsForCreate, validatePresets } from '../src/client/ui/place-sections/registry.js';
import { buildPointProfileVM } from '../src/domain/place/profile-vm.js';

// 1) 契约与布局一致性
assert.deepEqual(validatePlaceSchemaContract(), [], 'place-schema 与 card-layouts 契约自检必须零错误');
assert.ok(FIELDS.length >= 25 && FIELD_SPECS === FIELDS, 'FIELDS 与兼容导出 FIELD_SPECS 为同一单源');
assert.deepEqual(LEDGER_FACT_FIELDS, ['openCalendar', 'ticket', 'duration', 'name_local'], '账本字段派生顺序保持 canonical 不变');
assert.deepEqual(FACT_FIELDS, ['openCalendar', 'ticket', 'duration', 'name_local'], 'facts.js FACT_FIELDS 由 place-schema 自动派生');
assert.equal(LEDGER_FACT_TO_POINT_KEY.duration, 'estimatedDuration', '账本 duration 映射到点位 estimatedDuration');
assert.equal(LEDGER_FACT_TO_POINT_KEY.name_local, 'name_local');

// 2) 读写键 keys 兼容（读兼容别名键、写主键）
const durSpec = getFieldSpec('estimatedDuration');
assert.equal(readFieldRaw(durSpec, { duration: 55 }), 55, '草稿带旧键 duration 时能读出 55');
assert.equal(readFieldRaw(durSpec, { estimatedDuration: 80, duration: 55 }), 80, '主键优先于兼容键');

// 3) 布局槽位：subtitle 与旧「集群或城市 · 类型」等价、meta 不重复、moreMeta 有别名才出现
const pCluster = { name: '红场', city: '莫斯科', cluster: '红场核心群', type: '地标', ticket: 'unknown', estimatedDuration: 60, durationBasis: 'estimate' };
assert.equal(pickFieldsForLayout('detail.subtitle', pCluster).text, '红场核心群 · 地标');
const pNoCluster = { ...pCluster, cluster: '独立点位' };
assert.equal(pickFieldsForLayout('detail.subtitle', pNoCluster).text, '莫斯科 · 地标', 'cluster 为独立点位时回退 city 槽位字段');
assert.equal(pickFieldsForPlacement('moreMeta', pCluster).length, 0, '无 aliases 时 moreMeta 为空不占位');
assert.equal(pickFieldsForPlacement('moreMeta', { ...pCluster, aliases: ['Красная', '洋葱头广场'] }).length, 1);

// 分类评分维度随生效分类变化；历史已填维度合并保留不丢
const vmCatFood = buildPointProfileVM({ point: pCluster, effectiveCategoryId: 'food.dining' });
assert.deepEqual(vmCatFood.dimsSpec, ['口味', '性价比', '等位', '环境'], '个人分类改为餐饮后评分维度切到餐饮');
const vmWithOldDims = buildPointProfileVM({ point: pCluster, effectiveCategoryId: 'food.dining', localMine: { overall: 4, dims: { 出片: 4 } } });
assert.ok(vmWithOldDims.dimsSpec.includes('出片') && vmWithOldDims.dimsSpec.includes('口味'), '改分类后旧维度分仍在表单可见不被丢');

// 4) 表单布局解析（JSONForms Rule 显隐 + 高级字段有值自动展开、unknown 不算有值）
const formEmpty = formLayoutFor('placeEdit', { ticket: 'unknown', openCalendar: 'unknown' });
assert.ok(formEmpty.mainKeys.includes('name') && formEmpty.mainKeys.includes('lat'), '主区包含核心字段');
assert.equal(formEmpty.expandedAdvancedKeys.length, 0, 'unknown 占位不算已填值，不自动展开高级区');
const formFilled = formLayoutFor('placeEdit', { name_local: 'Москва', estimatedDuration: 90 });
assert.ok(formFilled.expandedAdvancedKeys.includes('name_local') && !formFilled.expandedAdvancedKeys.includes('name_en'), '已有值高级字段自动展开，空高级字段仍收起');
assert.ok(FORM_PRESETS.placeEdit.main.length <= 7, '表单主区保持精简（≤7 项）');

// 5) JSONForms MIT Rule 改编模块单测（LEAF / AND / OR / schema / validate 与显隐/启停/只读）
const ruleShowIfCafe = { rule: { effect: RuleEffect.SHOW, condition: { type: 'LEAF', scope: '#/properties/categoryId', expectedValue: 'food.dining' } } };
assert.equal(evalVisibility(ruleShowIfCafe, { categoryId: 'food.dining' }), true);
assert.equal(evalVisibility(ruleShowIfCafe, { categoryId: 'stay.lodging' }), false);

const ruleHideIfTransit = { rule: { effect: RuleEffect.HIDE, condition: { type: 'AND', conditions: [
  { type: 'LEAF', scope: '#/properties/isTransit', expectedValue: true },
  { type: 'LEAF', scope: '#/properties/forceShow', expectedValue: false },
] } } };
assert.equal(evalVisibility(ruleHideIfTransit, { isTransit: true, forceShow: false }), false, 'HIDE 条件满足时应隐藏');
assert.equal(evalVisibility(ruleHideIfTransit, { isTransit: true, forceShow: true }), true);

const ruleSchemaOr = { rule: { effect: RuleEffect.DISABLE, condition: { type: 'OR', conditions: [
  { scope: '#/properties/duration', schema: { type: 'integer', minimum: 1 } },
  { scope: '#/properties/name', validate: ({ data }) => data === '特批' },
] } } };
assert.equal(evalEnablement(ruleSchemaOr, { duration: 30 }), false, 'schema 条件命中 → DISABLE 生效不可编辑');
assert.equal(evalEnablement(ruleSchemaOr, { duration: 0, name: '特批' }), false, 'validate 函数条件命中 → DISABLE');
assert.equal(evalEnablement(ruleSchemaOr, { duration: 0, name: '普通' }), true, 'OR 均不命中 → 默认可编辑');

const ruleReadonly = { rule: { effect: RuleEffect.READONLY, condition: { type: 'LEAF', scope: '#/properties/locked', expectedValue: true } } };
assert.equal(evalReadonly(ruleReadonly, { locked: true }), true);
assert.equal(evalReadonly(ruleReadonly, { locked: false }), false);

// 6) Section 插件拓扑创建顺序与 Preset 校验
assert.deepEqual(validatePresets(SECTION_REGISTRY, CARD_PRESETS), []);
const customPreset = ['header', 'taxonomy', 'quick', 'ratings'];
const createOrder = orderSectionsForCreate(customPreset, SECTION_NEEDS);
assert.ok(createOrder.indexOf('taxonomy') < createOrder.indexOf('header'), 'taxonomy 先于依赖它的 header 创建');
assert.ok(createOrder.indexOf('ratings') < createOrder.indexOf('quick'), 'ratings 先于依赖它的 quick 创建');
assert.throws(() => orderSectionsForCreate(['a', 'b'], { a: ['b'], b: ['a'] }), /循环依赖/, '循环依赖抛错');

console.log('✅ place-schema / card-layouts / ui-rules / Section 拓扑契约专项测试全部通过');
