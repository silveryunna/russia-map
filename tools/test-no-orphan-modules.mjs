#!/usr/bin/env node
// 孤儿模块自动检测门（瘦身治理 2026-12-30）：src/ 下任何 JS/CSS 模块必须被「前端 9 个入口（含动态 import 与 HTML 引用）」
// 或「server/ 生产代码 import」引用；只靠测试 import 活着的养尸模块一律判红。零白名单。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');

function walk(d) {
  let out = [];
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) out = out.concat(walk(p));
    else out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/');

function resolveSpec(fromFile, spec) {
  if (!spec || !spec.startsWith('.')) return null;
  const b = path.resolve(path.dirname(fromFile), spec);
  for (const c of [b, b + '.js', b + '.css', b + '.webp', path.join(b, 'index.js')]) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) return rel(c);
  }
  return null;
}

function jsDeps(text) {
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const specs = [];
  for (const m of clean.matchAll(/(?:^|[;\n])\s*import\s+(?:[\w*$,\s{}]+\s+from\s+)?['"]([^'"\n]+)['"]/g)) specs.push(m[1]);
  for (const m of clean.matchAll(/\bexport\s+(?:\*|\{[^}]*\})\s+from\s*['"]([^'"\n]+)['"]/g)) specs.push(m[1]);
  for (const m of clean.matchAll(/\bimport\s*\(\s*['"]([^'"\n]+)['"]\s*\)/g)) specs.push(m[1]);
  return specs;
}

const allAssets = walk(SRC).filter((f) => /\.(js|css|webp)$/.test(f)).map(rel);
const edges = new Map();
for (const r of allAssets) {
  const abs = path.join(ROOT, r);
  const t = fs.readFileSync(abs, 'utf8');
  const deps = new Set();
  if (r.endsWith('.js')) {
    for (const s of jsDeps(t)) { const x = resolveSpec(abs, s); if (x) deps.add(x); }
  } else if (r.endsWith('.css')) {
    for (const m of t.matchAll(/@import\s+(?:url\()?['"]?([^'"\)\s]+)['"]?\)?/g)) { const x = resolveSpec(abs, m[1]); if (x) deps.add(x); }
    for (const m of t.matchAll(/url\(\s*['"]?([^'"\)]+)['"]?\s*\)/g)) { const x = resolveSpec(abs, m[1]); if (x) deps.add(x); }
  }
  edges.set(r, deps);
}

// 入口根 1：src/entries/*.js 与 src/*.html 直接引用
const roots = new Set();
for (const e of fs.readdirSync(path.join(SRC, 'entries')).filter((f) => f.endsWith('.js'))) roots.add('src/entries/' + e);
for (const h of fs.readdirSync(SRC).filter((f) => f.endsWith('.html'))) {
  const t = fs.readFileSync(path.join(SRC, h), 'utf8');
  for (const m of t.matchAll(/(?:src|href)=["']\.\/([^"']+)["']/g)) {
    const p = 'src/' + m[1];
    if (/\.(js|css)$/.test(p) && fs.existsSync(path.join(ROOT, p))) roots.add(p);
  }
}

const frontReach = new Set();
const q = [...roots];
while (q.length) {
  const cur = q.pop();
  if (frontReach.has(cur)) continue;
  frontReach.add(cur);
  for (const n of (edges.get(cur) || [])) if (!frontReach.has(n)) q.push(n);
}
const reach = new Set(frontReach);

// 入口根 2：server/ 生产代码 import 的 src 文件（前后端共享纯模块）也视为合法被消费
const serverReachOnly = new Set();
for (const sf of walk(path.join(ROOT, 'server')).filter((f) => f.endsWith('.js'))) {
  const abs = sf;
  for (const s of jsDeps(fs.readFileSync(abs, 'utf8'))) {
    const x = resolveSpec(abs, s);
    if (x && x.startsWith('src/')) {
      // 将 server 引用的 src 子图并入可达检查（它们确实被生产后端消费）
      const qq = [x];
      while (qq.length) {
        const c = qq.pop();
        if (reach.has(c)) continue;
        reach.add(c);
        serverReachOnly.add(c);
        for (const n of (edges.get(c) || [])) if (!reach.has(n)) qq.push(n);
      }
    }
  }
}

const orphans = allAssets.filter((r) => !reach.has(r));
if (orphans.length) {
  console.error('❌ 发现未被前端入口或 server 生产代码引用的孤儿模块（含只靠测试存活的养尸模块）：');
  for (const o of orphans) console.error('  - ' + o);
  console.error('处置：确认废弃则连同专属测试删除；若为懒加载请确认 import 使用字面量相对路径。');
  process.exit(1);
}
// server/ 内部生产孤儿门：从 server/index.js 与 server/app.js 沿相对 import（含动态字面量 import）可达的 server/ 内 .js 才算生产存活
{
  const serverFiles = walk(path.join(ROOT, 'server')).filter((f) => f.endsWith('.js')).map(rel);
  const serverSet = new Set(serverFiles);
  const sRoots = ['server/index.js', 'server/app.js'].filter((r) => serverSet.has(r));
  const sReach = new Set(sRoots);
  const sq = [...sRoots];
  while (sq.length) {
    const cur = sq.pop();
    const abs = path.join(ROOT, cur);
    for (const s of jsDeps(fs.readFileSync(abs, 'utf8'))) {
      const r = resolveSpec(abs, s);
      if (r && r.startsWith('server/') && !sReach.has(r)) { sReach.add(r); sq.push(r); }
    }
  }
  const sOrphans = serverFiles.filter((f) => !sReach.has(f));
  if (sOrphans.length) {
    console.error('❌ 发现未被 server/index.js / server/app.js 生产引用链覆盖的 server/ 内部孤儿 JS：');
    for (const o of sOrphans) console.error('  - ' + o);
    process.exit(1);
  }
  console.log(`✅ 孤儿模块检测通过：src 共 ${allAssets.length} 个模块前端/共享可达；server 内部 ${serverFiles.length} 个 JS 生产全可达`);
}
