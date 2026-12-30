#!/usr/bin/env node
// 单源生成质量门（Phase 3）：
// 1) data/points.json 与 points.base.json + data/facts 严格一致（手改生成产物立刻红）；
// 2) data/ratings.json 与 ratings.base.json + 两份 manual 严格一致（手改生成产物立刻红）；
// 3) base 不重复存放账本已管理的键 / 不含人工来源评分；
// 4) 合并纯函数确定性、幂等、人工优先且不改入参。
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { buildPointsFromSources, initBaseFromPoints, loadLedgerMap, LEDGER_FIELDS, normalizeCategoryOverrides } from './build-points.mjs';
import { LEDGER_FACT_TO_POINT_KEY } from '../src/domain/place/place-schema.js';
import { extractCategoryOverrideMap } from './import-category-overrides.mjs';
import { categoryIdForPoint } from '../src/domain/taxonomy/registry.js';
import { buildRatingsData, stripManualFromRatings, MANUAL_SOURCES } from './build-ratings.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (rel) => JSON.parse(readFileSync(resolve(root, rel), 'utf8'));
let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad++; };
const ok = (m) => console.log('✅ ' + m);

// 1) 生成产物一致性（--check 子进程，口径与 CI/发布完全一致）
for (const script of ['tools/build-points.mjs', 'tools/build-ratings.mjs']) {
  try {
    execFileSync(process.execPath, [script, '--check'], { cwd: root, stdio: 'pipe' });
    ok(`${script} --check 通过（生成产物未被手改）`);
  } catch (e) {
    fail(`${script} --check 失败：${(e.stderr || e.message || '').toString()}`);
  }
}

// 2) base 干净性
{
  const ledgerMap = loadLedgerMap(root);
  const base = readJson('data/points.base.json');
  let leaked = 0;
  for (const p of base) {
    for (const f of LEDGER_FIELDS) { const pk = LEDGER_FACT_TO_POINT_KEY[f]; if (ledgerMap.has(`${p.id}|${f}`) && Object.prototype.hasOwnProperty.call(p, pk)) leaked++; }
  }
  if (!leaked) ok(`points.base.json 无账本重复字段（账本管理 ${ledgerMap.size} 个键）`);
  else fail(`points.base.json 重复存放了 ${leaked} 个账本已管理字段`);

  const rbase = readJson('data/ratings.base.json');
  let manualLeak = 0;
  for (const rec of Object.values(rbase.items || {})) {
    for (const r of rec.ratings || []) if (MANUAL_SOURCES.has(r.src)) manualLeak++;
  }
  if (!manualLeak) ok('ratings.base.json 不含人工来源评分');
  else fail(`ratings.base.json 混入 ${manualLeak} 条人工来源评分`);
}

// 3) 纯函数契约
{
  const base = [
    { id: 'a', name: 'A', ticket: '免费' },            // 账本未管理 ticket → 必须保留
    { id: 'b', name: 'B' },                            // 账本管理 openCalendar + ticket
  ];
  const ledgerMap = new Map([
    ['b|openCalendar', { alwaysOpen: true }],
    ['b|ticket', '100 RUB'],
  ]);
  const built = buildPointsFromSources({ base, ledgerMap });
  assert.equal(built[0].ticket, '免费');
  assert.deepStrictEqual(built[1].openCalendar, { alwaysOpen: true });
  assert.equal(built[1].ticket, '100 RUB');
  assert.equal(Object.prototype.hasOwnProperty.call(base[1], 'openCalendar'), false, '不得改 base 入参');
  // 往返幂等：initBase 再 build 结果不变
  const reBase = initBaseFromPoints(built, ledgerMap);
  assert.deepStrictEqual(buildPointsFromSources({ base: reBase, ledgerMap }), built);
  const factBase = [{ id: 'd1', name: '时长点', estimatedDuration: 40, type: '餐饮' }, { id: 'd2', name: '时长点', estimatedDuration: 60 }];
  const factLedger = new Map([['d1|duration', 90], ['d1|name_local', 'Тест']]);
  const fbBuilt = buildPointsFromSources({ base: factBase, ledgerMap: factLedger });
  assert.equal(fbBuilt[0].estimatedDuration, 90, '账本 duration 必须写入点位 estimatedDuration');
  assert.equal(fbBuilt[0].name_local, 'Тест', '账本 name_local 必须写入点位 name_local');
  assert.equal(fbBuilt[1].estimatedDuration, 60, '未进账本的 base estimatedDuration 原样保留');
  const fbRe = initBaseFromPoints(fbBuilt, factLedger);
  assert.equal(fbRe[0].estimatedDuration, undefined, '账本已管理 estimatedDuration 必须从 base 剥离');
  assert.deepStrictEqual(buildPointsFromSources({ base: fbRe, ledgerMap: factLedger }), fbBuilt, 'duration/name_local 账本映射往返幂等');
  ok('buildPointsFromSources 保留非账本字段、账本 duration/name_local 单源映射不漂移、往返幂等');
}

{
  const base = {
    updated: '2026-11-03', source: '携程/大众点评', nodata: ['p2'],
    items: { p1: { ratings: [{ src: '携程', score: 4.5, count: 10 }] } }, resolved: {},
  };
  const baseSnapshot = structuredClone(base);
  const points = [{ id: 'p1', type: '餐厅', tags: ['餐厅/咖啡'], name: '测试餐厅' }, { id: 'p2', type: '景点', tags: [], name: '测试景点' }];
  const dianpingManual = {
    p1: { score: 4.7, count: 88, xhs: { verdict: '好', note: '不错<a>' } },
    pEmpty: { score: 0, count: 0 },
  };
  const michelinManual = {
    p1: { overall: 5, dims: { 口味: 5, 票价: 9, 不存在维度: 3 }, visited: '2026-10' },
    pBad: { overall: 9 },
  };
  const args = { base, dianpingManual, michelinManual, points };
  const r1 = buildRatingsData(args);
  const r2 = buildRatingsData(args);
  assert.deepStrictEqual(r1, r2, '两次合并必须完全相同');
  assert.deepStrictEqual(base, baseSnapshot, '不得 mutate base');
  const p1r = r1.items.p1.ratings;
  assert.equal(p1r[0].src, '大众点评', 'ratings.json 纯平台分：餐饮优先大众点评');
  assert.ok(p1r.every((r) => r.src !== '站长' && !r.dims), 'michelin-manual 第一方评分绝不混入第三方平台分文件');
  assert.ok(p1r.some((r) => r.src === '携程' && r.score === 4.5), '保留携程分');
  assert.ok(r1.items.p1.ratings.find((r) => r.src === '小红书').note === '不错a');
  assert.ok(!r1.items.pEmpty, '空占位不建条目');
  // 再合并自身作为 base 不会重复或漂移（幂等）
  const again = buildRatingsData({ ...args, base: stripManualFromRatings(r1) });
  assert.deepStrictEqual(again, r1);
  ok('buildRatingsData 确定性/幂等/维度白名单/防注入/排序优先级全部符合契约');
}

{
  const ledgerMap = new Map();
  const base = [{ id: 'x1', name: '测试餐饮点', type: '餐饮', ticket: '50' }];
  const plain = buildPointsFromSources({ base, ledgerMap });
  assert.equal(plain[0].categoryId, 'food.dining', '默认由旧 type 确定性派生 categoryId');
  const rb = initBaseFromPoints(plain, ledgerMap);
  assert.equal(rb[0].categoryId, undefined, '派生 categoryId 不落 points.base.json');
  assert.deepStrictEqual(buildPointsFromSources({ base: rb, ledgerMap }), plain, 'categoryId 派生往返幂等');
  const overridden = buildPointsFromSources({ base, ledgerMap, categoryOverrides: { x1: 'culture.museum' } });
  assert.equal(overridden[0].categoryId, 'culture.museum', 'categoryOverrides 覆盖派生分类');
  assert.equal(overridden[0].type, '餐饮', '旧 type 原样保留不破坏排程与动线契约');
  const sorted = normalizeCategoryOverrides({ version: 1, categoryOverrides: { b: 'food.dining', a: 'stay.lodging' } }, new Set(['a', 'b']));
  assert.deepStrictEqual(Object.keys(sorted), ['a', 'b'], '覆盖键排序确定');
  assert.throws(() => normalizeCategoryOverrides({ bad: 'not.a.cat' }), '非法分类被拦截');
  assert.throws(() => normalizeCategoryOverrides({ p_missing: 'food.dining' }, new Set(['x1'])), '未知点位 id 被拦截');
  ok('categoryId 派生/覆盖/往返幂等与覆盖表严格校验契约通过');
}

{
  const a = extractCategoryOverrideMap({ version: 1, categoryOverrides: { p1: 'food.dining' } });
  const b = extractCategoryOverrideMap({ overrides: { p1: { categoryId: 'food.dining', facets: ['feature.free'] } } });
  const c = extractCategoryOverrideMap({ p1: { categoryId: 'food.dining' } });
  assert.deepStrictEqual(a, { p1: 'food.dining' });
  assert.deepStrictEqual(b, a);
  assert.deepStrictEqual(c, a);
  const builtPts = readJson('data/points.json');
  const ovDoc = readJson('data/category-overrides.json');
  const ovs = ovDoc.categoryOverrides || {};
  const baseById = new Map(readJson('data/points.base.json').map((b) => [b.id, b]));
  for (const pt of builtPts) assert.equal(pt.categoryId, ovs[pt.id] || (baseById.get(pt.id) || {}).categoryId || categoryIdForPoint(pt), `点位 ${pt.id} categoryId 与权威派生/覆盖一致`);
  ok(`points.json 全部 ${builtPts.length} 个点位均携带权威 categoryId 且与覆盖表一致`);
}

if (bad) { console.error(`\n${bad} 项单源生成测试失败`); process.exit(1); }
console.log('\n单源生成质量门通过');
