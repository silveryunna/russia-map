#!/usr/bin/env node
// 点位平台级架构适应度门（Architecture Fitness Gate，进 npm test）
// 守四条长期铁律：
//  1) src/domain/place/** 与 taxonomy 纯模块禁引外部 npm 包：server/ 在 VPS 只安装 server/package.json 依赖、无根 node_modules，
//     领域模块一旦 import 外部 npm 包会导致 VPS 后端运行时 import 崩溃回滚；
//  2) 外部平台 Key（如 AMAP_WEB_SERVICE_KEY）绝不出现在 src/ 前端代码里（只允许 server/ 与 tools/ 从环境变量读取）；
//  3) 契约与布局单源不回潮：禁止复活双源 fields.js、禁止 profile-vm 手拼 subtitleParts、禁止 place-card 壳硬编码实例变量/rank 特判；
//  4) 列表/小卡文案走统一 CARD_FIELD_LAYOUTS（place-tile / mini-cards 不出现直拼 p.shortLabel || p.name）。
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad++; };
const ok = (m) => console.log('✅ ' + m);

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.js') || e.name.endsWith('.mjs')) out.push(p);
  }
  return out;
}

const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

// 1) 领域点位与分类模块零外部 npm 依赖（Node 原生 import 与 Vite bundle 都无需 node_modules 解析第三方包）
{
  const files = [
    ...walk(resolve(ROOT, 'src/domain/place')),
    ...walk(resolve(ROOT, 'src/domain/taxonomy')),
  ];
  const bareImports = [];
  for (const f of files) {
    const code = stripComments(readFileSync(f, 'utf8'));
    for (const m of code.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
      if (!m[1].startsWith('.')) bareImports.push(`${f.replace(ROOT + '/', '')}: ${m[1]}`);
    }
  }
  if (bareImports.length) fail(`领域 place/taxonomy 模块引入了外部 npm 包（VPS 后端无根 node_modules 会崩）：${bareImports.join('、')}`);
  else ok(`领域 place/taxonomy ${files.length} 个模块零外部 npm 依赖（前后端/CLI 三端可直接 import）`);
}

// 2) 前端代码零外部 Key 环境变量名
{
  const offenders = [];
  for (const f of walk(resolve(ROOT, 'src'))) {
    const text = readFileSync(f, 'utf8');
    for (const badKey of ['AMAP_WEB_SERVICE_KEY', 'AMAP_WEB_KEY']) {
      if (text.includes(badKey)) offenders.push(`${f.replace(ROOT + '/', '')} 含 ${badKey}`);
    }
  }
  if (offenders.length) fail(`前端 src/ 出现外部搜索 Key 名称（Key 只允许在 server/ 或 tools/ 环境变量）：${offenders.join('、')}`);
  else ok('前端 src/ 零外部 POI 搜索 Key 泄漏（Key 只在服务端/工具侧）');
}

// 3) 单源契约不回潮静态门
{
  if (existsSync(resolve(ROOT, 'src/domain/place/fields.js'))) fail('旧双源文件 src/domain/place/fields.js 被复活（应直接使用 place-schema.js）');
  const pvm = readFileSync(resolve(ROOT, 'src/domain/place/profile-vm.js'), 'utf8');
  const pc = readFileSync(resolve(ROOT, 'src/client/ui/place-card.js'), 'utf8');
  const pt = readFileSync(resolve(ROOT, 'src/shared/ui/place-tile.js'), 'utf8');
  const mc = readFileSync(resolve(ROOT, 'src/pages/map/mini-cards.js'), 'utf8');
  if (/subtitleParts\s*=/.test(stripComments(pvm))) fail('profile-vm.js 回潮手拼 subtitleParts（应由 detail.subtitle 布局槽位生成）');
  for (const token of ['ratingsInst', 'taxInst', 'headerInst']) {
    if (pc.includes(token)) fail(`place-card.js 回潮硬编码实例变量 ${token}`);
  }
  if (/rank\s*=\s*\(k\)/.test(pc)) fail('place-card.js 回潮魔法 rank 排序（应由 SECTION_NEEDS 拓扑排序）');
  if (mc.includes('p.shortLabel || p.name')) fail('mini-cards.js 回潮直读 p.shortLabel（应由 mini.title 布局槽位生成）');
  if (!pt.includes('fieldTextForSlot(')) fail('place-tile.js 未走统一 fieldTextForSlot 布局槽位');
  if (!pc.includes('onEditCustomPlace: opts.onEditCustomPlace')) fail('place-card.js getActions 漏传 onEditCustomPlace 桥接');
  if (!bad) ok('字段/布局/详情卡/小卡单源静态契约全部保持（无 fields.js 复活、无 subtitleParts/rank/实例变量回潮）');
}


// 5) P4 custom_place 跨层注册一致性（根治「服务端注册了同步实体，但客户端 trip-store 白名单漏改导致静默丢拉」）
{
  const { ENTITY_STORE_MAP, TRIP_STORES } = await import('../src/client/storage/trip-store.js');
  const adaptersTxt = readFileSync(resolve(ROOT, 'server/sync/adapters.js'), 'utf8');
  const storeTxt = readFileSync(resolve(ROOT, 'src/client/storage/trip-store.js'), 'utf8');
  if (!adaptersTxt.includes("entityType: 'custom_place'")) fail('server/sync/adapters.js 未注册 custom_place');
  if (ENTITY_STORE_MAP.custom_place !== 'customPlaces') fail('trip-store ENTITY_STORE_MAP 缺少 custom_place → customPlaces 映射');
  if (!TRIP_STORES.includes('customPlaces')) fail('trip-store TRIP_STORES 缺少 customPlaces 表');
  for (const key of ['customPlaces', 'listCustomPlaces', 'saveCustomPlace', 'deleteCustomPlace']) {
    if (!storeTxt.includes(key)) fail(`trip-store 缺少 ${key}`);
  }
  if (!existsSync(resolve(ROOT, 'server/db/migrations/018_custom_places.sql'))) fail('缺少迁移 018_custom_places.sql');
  for (const e of ['trip', 'visit', 'leg', 'place_rating', 'taxonomy_personal', 'custom_place']) {
    if (!ENTITY_STORE_MAP[e]) fail(`ENTITY_STORE_MAP 缺少默认行同步实体 ${e}`);
  }
  if (!bad) ok('custom_place 跨层注册一致（服务端 adapter、迁移 018、ENTITY_STORE_MAP、TRIP_STORES、CRUD 全部齐备）');
}

// 6) 后端可达 src/ 子图零外部 npm import（VPS 后端只 npm ci server/package.json，不装根 node_modules）
{
  function collectFiles(dir, out = []) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const fp = resolve(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') collectFiles(fp, out); }
      else if (e.name.endsWith('.js')) out.push(fp);
    }
    return out;
  }
  const resolveRel = (fromFile, spec) => {
    if (!spec || !spec.startsWith('.')) return null;
    const b = resolve(dirname(fromFile), spec);
    for (const cand of [b, b + '.js', b + '.mjs']) if (existsSync(cand)) return cand;
    return null;
  };
  const specsOf = (code) => {
    const clean = stripComments(code);
    const arr = [];
    for (const m of clean.matchAll(/(?:import|export)\s+(?:[\w*$,\s{}]+\s+from\s+)?['"]([^'"]+)['"]/g)) arr.push(m[1]);
    for (const m of clean.matchAll(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) arr.push(m[1]);
    return arr;
  };
  const seenSrc = new Set();
  const queue = [];
  for (const sf of collectFiles(resolve(ROOT, 'server'))) {
    for (const s of specsOf(readFileSync(sf, 'utf8'))) {
      const r = resolveRel(sf, s);
      if (r && r.replace(/\\/g, '/').includes('/src/') && !seenSrc.has(r)) { seenSrc.add(r); queue.push(r); }
    }
  }
  const npmHits = [];
  while (queue.length) {
    const f = queue.pop();
    const code = readFileSync(f, 'utf8');
    for (const s of specsOf(code)) {
      if (!s.startsWith('.')) npmHits.push(`${f.slice(ROOT.length + 1).replace(/\\/g, '/')}: ${s}`);
      const r = resolveRel(f, s);
      if (r && r.replace(/\\/g, '/').includes('/src/') && !seenSrc.has(r)) { seenSrc.add(r); queue.push(r); }
    }
  }
  if (npmHits.length) fail(`后端 server/ 可达的 src/ 共享模块引入了根 node_modules 外部包（VPS 部署会 import 崩溃）：${npmHits.join('、')}`);
  else ok(`后端可达的 ${seenSrc.size} 个 src/ 共享模块零外部 npm import（VPS 后端运行时零缺包风险）`);
}

if (bad) { console.error(`\n点位架构适应度门失败 ${bad} 项`); process.exit(1); }
console.log('\n点位平台级架构适应度门全部通过');
