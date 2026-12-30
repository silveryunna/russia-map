#!/usr/bin/env node
// 点位库同源筛选纯模型 + 工具注册表同源与深链穿透静态契约测试
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LIST_FILTER_STORAGE_KEY, WHEEL_CAT_DEFS, LIST_PRESETS,
  sanitizeListFilter, reduceListFilter, activePresetId, countActiveListFilters, filterListPoints, loadListFilter, saveListFilter,
} from '../src/domain/list/list-filter.js';
import { loadLensFilter, saveLensFilter, reduceLensFilter, LENS_STORAGE_KEY } from '../src/domain/map/lens-filter.js';
import { MAP_TOOLS, MAP_TOOL_GROUPS, MAP_DRAWER_FOOT_ACTIONS, sanitizeRecentIds, pushRecentId } from '../src/domain/map/tools-registry.js';
import { createMapToolRunner } from '../src/pages/map/map-tools-runner.js';
import { getCategoryNode } from '../src/domain/taxonomy/registry.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// 1) 5×2 圆盘定义必须全部来自真实可筛选子类，预设与圆盘引用真实 id
assert.equal(WHEEL_CAT_DEFS.length, 10, '5×2 圆盘恰好 10 个分类');
for (const d of WHEEL_CAT_DEFS) {
  const node = getCategoryNode(d.id);
  assert.ok(node && node.filterableInExplorer, `圆盘分类 ${d.id} 必须是真实可筛选分类节点`);
}
for (const p of LIST_PRESETS) for (const c of p.cats) assert.ok(getCategoryNode(c), `预设 ${p.id} 的分类 ${c} 必须真实存在`);

// 2) 同源 reducer + 派生高亮一致性（固定伪随机序列压测：任何状态都不能出现「假亮 Tab」）
let s = sanitizeListFilter(null);
assert.equal(activePresetId(s), 'all');
s = reduceListFilter(s, { type: 'apply-preset', presetId: 'food.dining' });
assert.deepEqual(s.cats, ['food.dining']);
assert.equal(activePresetId(s), 'food.dining');
s = reduceListFilter(s, { type: 'toggle-cat', catId: 'culture.museum' });
assert.equal(s.cats.length, 2);
assert.equal(activePresetId(s), null, '跨类多选后不得假亮任何预设 Tab');
s = reduceListFilter(s, { type: 'toggle-cat', catId: 'culture.museum' });
assert.deepEqual(s.cats, ['food.dining']);
assert.equal(activePresetId(s), 'food.dining', '取消多余分类后正确恢复预设高亮');

let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const actions = [
  { type: 'apply-preset', presetId: 'all' },
  { type: 'apply-preset', presetId: 'culture.museum' },
  { type: 'apply-preset', presetId: 'sight.landmark' },
  { type: 'toggle-cat', catId: 'food.dining' },
  { type: 'toggle-cat', catId: 'nature.park' },
  { type: 'toggle-cat', catId: 'culture.museum' },
  { type: 'set-done', done: 'done' },
  { type: 'set-done', done: 'all' },
  { type: 'toggle-facet', facetKey: 'feature.free' },
  { type: 'toggle-facet', facetKey: 'feature.free' },
  { type: 'reset' },
];
for (let i = 0; i < 2000; i++) {
  s = reduceListFilter(s, actions[Math.floor(rnd() * actions.length)]);
  const act = activePresetId(s);
  if (act !== null) {
    const preset = LIST_PRESETS.find((p) => p.id === act);
    assert.deepEqual([...s.cats].sort(), [...preset.cats].sort(), '高亮预设时 cats 必须与预设完全一致');
  } else {
    const exact = LIST_PRESETS.find((p) => p.cats.length === s.cats.length && p.cats.every((c) => s.cats.includes(c)));
    assert.equal(exact, undefined, '若 cats 恰好等于某预设而 activePresetId 返回 null 则不一致');
  }
}

// 3) list.filter.v1 与 map.filter.v1 本机存储物理隔离，互不污染
const mem = new Map();
const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
saveLensFilter(storage, reduceLensFilter(loadLensFilter(storage), { type: 'set-country', country: '俄罗斯' }));
const beforeLensRaw = storage.getItem(LENS_STORAGE_KEY);
saveListFilter(storage, reduceListFilter(filterStateInit(), { type: 'apply-preset', presetId: 'food.dining' }));
function filterStateInit() { return loadListFilter(storage); }
assert.equal(storage.getItem(LENS_STORAGE_KEY), beforeLensRaw, '修改点位库筛选绝不影响 map.filter.v1');
assert.equal(LIST_FILTER_STORAGE_KEY, 'list.filter.v1');
assert.notEqual(LIST_FILTER_STORAGE_KEY, LENS_STORAGE_KEY);
assert.deepEqual(loadListFilter(storage).cats, ['food.dining']);
storage.setItem(LIST_FILTER_STORAGE_KEY, '{bad json');
assert.deepEqual(loadListFilter(storage).cats, [], '损坏 JSON 安全回默认');

// 4) filterListPoints：分类、打卡状态、query、pending 排除与注入个人分类 categoryIdOf
const pts = [
  { id: 'a', name: '餐厅甲', city: '伊宁', type: '餐饮', highlight: '抓饭好吃', categoryId: 'food.dining' },
  { id: 'b', name: '博物馆乙', city: '莫斯科', type: '博物馆', highlight: '看画', categoryId: 'culture.museum' },
  { id: 'c', name: '待核点', city: '三亚', type: '餐饮', highlight: '', categoryId: 'food.dining', pending: true },
];
const doneIds = new Set(['a']);
assert.deepEqual(filterListPoints(pts, { ...sanitizeListFilter(null), cats: ['food.dining'] }, { isChecked: (p) => doneIds.has(p.id) }).map((p) => p.id), ['a'], 'pending 点不进主卡流');
assert.deepEqual(filterListPoints(pts, { ...sanitizeListFilter(null), done: 'todo' }, { isChecked: (p) => doneIds.has(p.id) }).map((p) => p.id), ['b']);
assert.deepEqual(filterListPoints(pts, { ...sanitizeListFilter(null), query: '抓饭' }).map((p) => p.id), ['a']);
assert.deepEqual(filterListPoints(pts, { ...sanitizeListFilter(null), region: 'ru' }, { regionOf: (p) => (p.city === '莫斯科' ? 'ru' : 'other') }).map((p) => p.id), ['b'], 'region 板块筛选生效');
assert.equal(activePresetId(reduceListFilter(reduceListFilter(sanitizeListFilter(null), { type: 'apply-preset', presetId: 'food.dining' }), { type: 'set-done', done: 'done' })), 'food.dining', '叠加打卡状态不改变分类预设高亮');
assert.deepEqual(filterListPoints(pts, { ...sanitizeListFilter(null), cats: ['food.dining'] }, { categoryIdOf: (p) => (p.id === 'b' ? 'food.dining' : p.categoryId) }).map((p) => p.id), ['a', 'b'], '注入生效分类 id 后按个人覆盖分类筛选');
assert.ok(countActiveListFilters({ ...sanitizeListFilter(null), cats: ['a'], done: 'done' }) === 2);

// 5) 工具注册表与分发器唯一性、最近查看去重
assert.equal(new Set(MAP_TOOLS.map((t) => t.id)).size, MAP_TOOLS.length, '工具 id 唯一');
assert.ok(MAP_TOOLS.some((t) => t.id === 'theme'), '注册表含 theme（行为门 C13 依赖）');
for (const t of MAP_TOOLS) assert.ok(MAP_TOOL_GROUPS.some((g) => g.id === t.group), `工具 ${t.id} 归属合法分组`);
assert.equal(MAP_DRAWER_FOOT_ACTIONS.length, 3);
const called = [];
const runner = createMapToolRunner(Object.fromEntries(MAP_TOOLS.map((t) => [t.id, (id) => called.push(id)])));
assert.equal(runner('not-registered-tool'), false, '非注册表工具 id 一律拒绝执行');
assert.equal(runner('theme'), true);
assert.deepEqual(called, ['theme']);
assert.deepEqual(pushRecentId(['p2', 'p1'], 'p1'), ['p1', 'p2']);
assert.deepEqual(sanitizeRecentIds(['a', 'a', 3, 'b']), ['a', 'b']);

// 6) 静态防回潮守卫：套娃已删、胶囊筛选已出点位库、两端同源引用 registry
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const listJs = read('src/pages/list.js');
assert.ok(!listJs.includes('filterChipsHtml'), '点位库不得再挂 filterChipsHtml 胶囊海');
assert.ok(!listJs.includes('href="./map.html"'), '点位库禁止裸跳 ./map.html 不带点位 id');
assert.ok(listJs.includes("from '../domain/list/list-filter.js'"), '点位库必须接同源 list-filter store');

const shellJs = ['src/pages/map/lens/mobile-shell.js', 'src/pages/map/lens/lens-sheets.js', 'src/pages/map/lens/lens-search.js'].map(read).join('\n');
assert.ok(!shellJs.includes('function openCatalog'), '手机壳必须删除目录套娃函数');
assert.ok(!shellJs.includes('mc-catalog'), '手机壳必须删除 mc-catalog 假节点浮层');
assert.ok(shellJs.includes('tools-registry.js'), '手机抽屉必须使用同源 tools-registry');

const deskJs = read('src/pages/map/desk-rail.js');
assert.ok(deskJs.includes('tools-registry.js'), '桌面工具轨必须使用同源 tools-registry');
assert.ok(deskJs.includes('createMapToolRunner'), '桌面工具轨必须使用同源 runner');

const mobileCss = read('src/pages/map/lens/mobile-shell.css');
assert.ok(mobileCss.includes('html.mc-mobile-on .map-layout #sidebar { display: none !important; }'), '手机端 #sidebar 目录抽屉必须完全隐藏');
console.log('✅ 点位库同源筛选模型、Lens 隔离、工具注册表同源与深链静态契约全部通过');
