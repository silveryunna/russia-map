#!/usr/bin/env node
// 打包 Chunk 隔离质量门（P0 架构红线）：
// 背景事故（2026-12-29 线上实证）：rolldown/runtime 帮助模块被并入 map.html 入口 chunk，
// 其它 chunk 为引用它而静态 import map 入口 chunk，导致 map.js 顶层启动代码在 plan/notes 执行并抛错。
// 本门直接做内存 Vite 构建并检查真实 chunk 图 + 模块归属图，不锁任何哈希文件名：
//   1) 任意页面入口的静态依赖闭包，不得包含其它 HTML 入口 chunk；
//   2) 闭包内任何 chunk 的模块表里，不得混入其它页面的页面入口/业务根模块（防 Rolldown 直接合并两页入口模块）；
//   3) rolldown/runtime 帮助模块不得落在任何 HTML 入口 chunk 内（必须在非入口 vendor chunk）。
// 并内置负向自检：人为构造「plan 入口闭包含 map 页面模块」的合成图，验证判定函数必判违规（防门假绿）。

export function evaluateChunkIsolation({ chunks, entries }) {
  // chunks: Map<id, { imports: string[], modules: string[], isEntry: boolean, facade?: string }>
  // entries: Array<{ label, chunkId, ownModules: string[] }>  ownModules 为该页面允许挂载的本页入口模块路径后缀
  const violations = [];
  for (const e of entries) {
    const seen = new Set([e.chunkId]);
    const q = [e.chunkId];
    while (q.length) {
      const cur = q.pop();
      for (const imp of (chunks.get(cur)?.imports || [])) {
        if (chunks.has(imp) && !seen.has(imp)) { seen.add(imp); q.push(imp); }
      }
    }
    // 1) 闭包不得含其它 HTML 入口 chunk
    for (const other of entries) {
      if (other.chunkId !== e.chunkId && seen.has(other.chunkId)) {
        violations.push(`${e.label} 静态闭包含其它页面入口 chunk（${other.label}）`);
      }
    }
    // 2) 闭包内模块归属检查：src/pages/<root>.js 与 src/entries/<name>.js 只允许本页自己的
    const ownSet = new Set(e.ownModules.map((m) => m.replace(/\\/g, '/')));
    for (const cid of seen) {
      for (const modRaw of chunks.get(cid)?.modules || []) {
        const mod = modRaw.replace(/\\/g, '/');
        if (mod.includes('/node_modules/')) continue;
        const isRootPageModule = /(?:^|\/)src\/pages\/[^/]+\.js$/.test(mod) || /(?:^|\/)src\/entries\/[^/]+\.js$/.test(mod);
        if (!isRootPageModule) continue;
        const mine = [...ownSet].some((own) => mod.endsWith(own));
        if (!mine) violations.push(`${e.label} 的静态闭包模块表混入非本页入口模块：${mod}`);
      }
    }
    // 3) rolldown/runtime 不得位于任何 HTML 入口 chunk
  }
  for (const [id, c] of chunks) {
    if (!c.facade || !c.facade.replace(/\\/g, '/').endsWith('.html')) continue;
    for (const modRaw of c.modules) {
      const mod = modRaw.replace(/\\/g, '/');
      if (/rolldown[\\/]+runtime|rolldown.*[\\/]runtime/.test(mod)) {
        violations.push(`HTML 入口 chunk ${id} 内混入运行时帮助模块：${mod}`);
      }
    }
  }
  return [...new Set(violations)];
}

// 负向自检（纯函数级，秒级）：合成图必须被抓出违规，干净图必须通过
{
  const cleanChunks = new Map([
    ['map', { imports: ['runtime'], modules: ['src/entries/map.js', 'src/pages/map.js'], isEntry: true, facade: '/x/src/map.html' }],
    ['plan', { imports: ['runtime'], modules: ['src/pages/plan.js'], isEntry: true, facade: '/x/src/plan.html' }],
    ['runtime', { imports: [], modules: ['\0rolldown/runtime.js'], isEntry: false, facade: '' }],
  ]);
  const cleanEntries = [
    { label: 'map', chunkId: 'map', ownModules: ['src/entries/map.js', 'src/pages/map.js'] },
    { label: 'plan', chunkId: 'plan', ownModules: ['src/pages/plan.js'] },
  ];
  const c0 = evaluateChunkIsolation({ chunks: cleanChunks, entries: cleanEntries });
  if (c0.length) { console.error('❌ 负向自检基线干净图被误判：' + c0.join('；')); process.exit(1); }
  const dirtyChunks = new Map(cleanChunks);
  dirtyChunks.set('plan', { imports: ['map'], modules: ['src/pages/plan.js'], isEntry: true, facade: '/x/src/plan.html' });
  const c1 = evaluateChunkIsolation({ chunks: dirtyChunks, entries: cleanEntries });
  if (!c1.length) { console.error('❌ 负向自检失败：跨入口 chunk import 未被检出'); process.exit(1); }
  const dirtyMerge = new Map(cleanChunks);
  dirtyMerge.set('plan', { imports: [], modules: ['src/pages/plan.js', 'src/pages/map.js'], isEntry: true, facade: '/x/src/plan.html' });
  const c2 = evaluateChunkIsolation({ chunks: dirtyMerge, entries: cleanEntries });
  if (!c2.length) { console.error('❌ 负向自检失败：两页入口合并同一 chunk 未被检出'); process.exit(1); }
  const dirtyRt = new Map(cleanChunks);
  dirtyRt.set('map', { imports: [], modules: ['src/entries/map.js', '\0rolldown/runtime.js'], isEntry: true, facade: '/x/src/map.html' });
  const c3 = evaluateChunkIsolation({ chunks: dirtyRt, entries: cleanEntries });
  if (!c3.length) { console.error('❌ 负向自检失败：运行时帮助模块并入 HTML 入口未被检出'); process.exit(1); }
  console.log('✅ chunk 隔离判定函数负向自检通过（跨 chunk 引用、模块合并、runtime 混入 3 类变异全部捕获）');
}

// 真实内存构建检查
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(resolve(root, 'package.json'));
const { build } = await import(pathToFileURL(require.resolve('vite')).href);

let captured = null;
const capturePlugin = {
  name: 'chunk-isolation-capture',
  generateBundle(_opts, bundle) { captured = bundle; },
};
await build({
  root: root,
  configFile: resolve(root, 'vite.config.js'),
  logLevel: 'silent',
  plugins: [capturePlugin],
  build: { write: false },
});

const chunks = new Map();
for (const out of Object.values(captured)) {
  if (out.type !== 'chunk') continue;
  chunks.set(out.fileName, {
    imports: out.imports || [],
    modules: Object.keys(out.modules || {}),
    isEntry: !!out.isEntry,
    facade: out.facadeModuleId || '',
  });
}

const entries = [];
for (const htmlFile of readdirSync(resolve(root, 'src')).filter((f) => f.endsWith('.html'))) {
  const html = readFileSync(resolve(root, 'src', htmlFile), 'utf8');
  const m = html.match(/<script[^>]+type="module"[^>]+src="\.\/([^"]+)"/);
  if (!m) { console.error(`❌ ${htmlFile} 无 module 入口`); process.exit(1); }
  const scriptMod = ('src/' + m[1]).replace(/\\/g, '/');
  const ownModules = [scriptMod];
  if (scriptMod.startsWith('src/entries/')) {
    const baseName = scriptMod.slice('src/entries/'.length);
    ownModules.push('src/pages/' + baseName); // entries/<base>.js 挂载的 pages/<base>.js 归本页所有（通用规则）
  }
  const entry = Object.entries(captured).find(([, out]) =>
    out.type === 'chunk' && out.isEntry && out.facadeModuleId && out.facadeModuleId.replace(/\\/g, '/').endsWith('/src/' + htmlFile));
  if (!entry) { console.error(`❌ 找不到 ${htmlFile} 的入口 chunk`); process.exit(1); }
  entries.push({ label: htmlFile, chunkId: entry[0], ownModules });
}

const violations = evaluateChunkIsolation({ chunks, entries });
if (violations.length) {
  console.error('❌ Chunk 隔离违规：\n' + violations.map((v) => '  - ' + v).join('\n'));
  process.exit(1);
}
console.log(`✅ Chunk 隔离门通过：${entries.length} 个 HTML 入口静态闭包互不包含其它页面入口/模块，rolldown/runtime 均在非入口 vendor chunk`);
