#!/usr/bin/env node
// P2.3 PlaceDirectory 与公共分类 Git 单源收口专项测试：
//  - PlaceDirectory 数据源/baseUrl 可注入（未来 APK 切源契约）、懒加载缓存只拉一次、getById/getAll/query、
//    挂载个人分类后按生效分类过滤、预留 customPlacesProvider 个人自定义点统一查询出口；
//  - 全站不再裸 fetch('./data/points.json')（静态源码扫描守卫）；import-category-overrides CLI 显式拒绝 --from-url 退出非零且不动账本。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createPlaceDirectory, createHttpPlaceSource } from '../src/shared/place-directory.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// 1) 可注入 source 与懒加载缓存
{
  let calls = { points: 0, meta: 0, overrides: 0 };
  const mockSource = {
    loadPoints: async () => {
      calls.points += 1;
      return [
        { id: 'p1', name: '红场', city: '莫斯科', type: '景点', categoryId: 'culture.sight', tags: [] },
        { id: 'p2', name: '小面馆', city: '伊宁', type: '餐厅', categoryId: 'food.dining', tags: [] },
        { id: 'p3', name: '待核点', city: '莫斯科', pending: true, categoryId: 'culture.sight', tags: [] },
      ];
    },
    loadMeta: async () => { calls.meta += 1; return { cities: ['莫斯科', '伊宁'] }; },
    loadCategoryOverrides: async () => { calls.overrides += 1; return { version: 1, categoryOverrides: { p2: 'food.dining' } }; },
  };
  let customProviderCalls = 0;
  const dir = createPlaceDirectory({
    source: mockSource,
    customPlacesProvider: async () => {
      customProviderCalls += 1;
      return [{ id: 'cp_custom_1', name: '朋友私藏秘境', city: '伊宁', categoryId: 'nature.park', tags: [] }];
    },
  });
  const all1 = await dir.getAll();
  const all2 = await dir.getAll();
  assert.equal(all1.length, 4, '合并公共点位与注入的自定义点（不含重复 id）');
  assert.equal(all2.length, 4);
  assert.equal(calls.points, 1, '多次读取点位只加载一次（Promise 缓存去重）');

  const byId = await dir.getById('cp_custom_1');
  assert.ok(byId && byId.name === '朋友私藏秘境', 'getById 统一查到个人自定义点');
  const yiNing = await dir.query({ city: '伊宁' });
  assert.equal(yiNing.length, 2, 'query 按城市过滤同时含公共与自定义点');
  const noPending = await dir.query({ city: '莫斯科', includePending: false });
  assert.equal(noPending.length, 1, 'includePending=false 排除待核无坐标点');
  const byCat = await dir.query({ categoryId: 'food.dining' });
  assert.equal(byCat.length, 1);
  const qText = await dir.query({ text: '秘境' });
  assert.equal(qText.length, 1);

  // 挂载个人分类 index：query({ categoryId }) 走生效分类
  const fakeTaxIndex = { categoryIdOfPoint: (p) => (p.id === 'p1' ? 'food.dining' : p.categoryId) };
  dir.attachTaxonomy(fakeTaxIndex);
  const afterTax = await dir.query({ categoryId: 'food.dining' });
  assert.ok(afterTax.some((p) => p.id === 'p1'), '挂载个人分类后 query 按生效分类过滤');

  const ov1 = await dir.getCategoryOverrides();
  const ov2 = await dir.getCategoryOverrides();
  ov1.p9 = 'x'; // 返回副本不污染内部缓存
  assert.equal(ov2.p9, undefined);
  assert.equal(calls.overrides, 1);
  console.log('✅ 1) PlaceDirectory 懒加载缓存、合并查询与自定义点/个人分类扩展口通过');
}

// 2) HTTP source 的 baseUrl 与 fetchImpl 注入（未来 APK 本地 origin / 远端 API baseUrl 契约）
{
  const requested = [];
  const fakeFetch = async (url) => {
    requested.push(url);
    return { ok: true, json: async () => [{ id: 'p_local', name: '本地包点位' }] };
  };
  const src = createHttpPlaceSource({ baseUrl: 'https://julyyunna.art/', fetchImpl: fakeFetch });
  const dir = createPlaceDirectory({ source: src });
  const list = await dir.getAll({ includeCustom: false });
  assert.equal(list[0].id, 'p_local');
  assert.deepEqual(requested, ['https://julyyunna.art/data/points.json'], 'baseUrl 注入决定公共数据请求地址');
  console.log('✅ 2) PlaceDirectory baseUrl/fetchImpl 可注入契约通过（支持未来 APK 切源）');
}

// 3) 全站源码静态守卫：页面与模块不再裸 fetch('./data/points.json')；在线公共写模块已不存在
{
  const walk = (dirPath) => readdirSync(dirPath, { withFileTypes: true }).flatMap((e) => {
    const p = resolve(dirPath, e.name);
    return e.isDirectory() ? walk(p) : (e.name.endsWith('.js') ? [p] : []);
  });
  const offenders = [];
  for (const f of walk(resolve(root, 'src'))) {
    const raw = readFileSync(f, 'utf8');
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    if (/fetch\(\s*['"]\.\/data\/points\.json['"]/.test(code)) offenders.push(f);
  }
  assert.deepEqual(offenders, [], 'src/ 严禁绕过 PlaceDirectory 裸 fetch ./data/points.json：' + offenders.join(', '));
  assert.ok(!existsSync(resolve(root, 'src/shared/taxonomy/public-publish.js')));
  assert.ok(!existsSync(resolve(root, 'src/client/api/modules/taxonomy.js')));
  assert.ok(!existsSync(resolve(root, 'server/modules/taxonomy.js')) && !existsSync(resolve(root, 'server/modules/preferences.js')), '旧偏好/分类 REST 兼容壳模块已物理删除');
  for (const f of readdirSync(resolve(root, 'server/modules')).filter((x) => x.endsWith('.js'))) {
    const code = readFileSync(resolve(root, 'server/modules', f), 'utf8');
    assert.ok(!code.includes("'/api/v1/catalog/taxonomy-overrides'") && !code.includes("'/api/v1/admin/catalog/taxonomy-overrides'"), `服务端模块 ${f} 不得注册公共在线读写路由`);
  }
  console.log('✅ 3) Git 单源静态守卫（无裸 fetch points.json、无公共在线读写路由）通过');
}

// 4) 真实 CLI：--from-url 必须拒绝退出非零；--in 提案文件 --dry-run 正常解析
{
  const r1 = spawnSync(process.execPath, ['tools/import-category-overrides.mjs', '--from-url', 'http://127.0.0.1:1'], { cwd: root, encoding: 'utf8' });
  assert.notEqual(r1.status, 0, '--from-url 在线搬运必须以非零码拒绝执行');
  assert.ok((r1.stderr || '').includes('退役'), 'stderr 明确提示 --from-url 已退役：' + r1.stderr);

  const r2 = spawnSync(process.execPath, ['tools/import-category-overrides.mjs', '--in', 'data/category-overrides.json', '--dry-run'], { cwd: root, encoding: 'utf8' });
  assert.equal(r2.status, 0, '--in 本地提案文件 --dry-run 正常工作：' + r2.stderr);
  console.log('✅ 4) import-category-overrides CLI 拒绝 --from-url、支持 --in 本地文件通过');
}

console.log('P2.3 PlaceDirectory 与公共分类 Git 单源收口测试全部通过');
