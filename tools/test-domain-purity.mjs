#!/usr/bin/env node
// 领域层纯度门（1A 架构铁律）：
// src/domain/** 必须前后端（浏览器与 Node）通用——禁止 DOM / Web Storage / IndexedDB 全局，
// 且相对 import 不得越出 src/domain（不许反向依赖 pages/modules/shared）。
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const domainDir = resolve(root, 'src/domain');

function walk(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith('.js') || e.name.endsWith('.mjs')) out.push(p);
  }
  return out;
}

const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

let bad = 0;
const files = walk(domainDir);
const GLOBAL_RE = /\b(window|document|localStorage|sessionStorage|indexedDB)\b/;
for (const file of files) {
  const rel = relative(root, file).replace(/\\/g, '/');
  const code = stripComments(readFileSync(file, 'utf8'));
  const m = code.match(GLOBAL_RE);
  if (m) {
    console.error(`❌ ${rel} 引用了浏览器全局 ${m[1]}（domain 必须纯函数/纯数据）`);
    bad++;
  }
  for (const im of code.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
    const target = relative(domainDir, resolve(dirname(file), im[1])).replace(/\\/g, '/');
    if (target.startsWith('..')) {
      console.error(`❌ ${rel} 越界 import：${im[1]}（domain 只能依赖 domain 内部或纯 npm 包）`);
      bad++;
    }
  }
}

if (bad) { console.error(`\n领域纯度门失败：${bad} 处违规`); process.exit(1); }
console.log(`领域纯度门通过（${files.length} 个 domain 模块无 DOM/storage、无越界 import）`);
