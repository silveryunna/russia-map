#!/usr/bin/env node
// 旧 localStorage 多轨封禁守卫（Phase 2 起替代旧「checkin.js 只读」门）：
// 1) 孤儿/退役模块文件必须不存在（modules/checkin.js、pages/plan/store.js、storage-persist.js、ai-key-status 等）；
// 2) 全 src/ 除 legacy-import.js 外，任何文件都不得出现 'travel-checkin-v2' / 'travel-plans-v1' 字面量（防第二轨复活）；
// 3) 全 src/ 任何文件都不允许向这两个键 setItem（legacy-import 也只删不写）；
// 4) 页面/模块层不得再出现 api/index.php。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const GONE_FILES = [
  'src/modules/checkin.js',
  'src/pages/plan/store.js',
  'src/shared/storage-persist.js',
  'src/shared/ai-key-status.js',
  'src/shared/report.js',
  'src/modules/ai-models.js',
];

let bad = 0;
for (const f of GONE_FILES) {
  if (existsSync(resolve(root, f))) { console.error(`❌ 退役模块仍存在：${f}`); bad++; }
}
if (!bad) console.log(`✅ ${GONE_FILES.length} 个退役模块文件均已移除`);

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = resolve(dir, e.name);
    return e.isDirectory() ? walk(p) : (e.name.endsWith('.js') ? [p] : []);
  });
}
const allSrc = walk(resolve(root, 'src'));
const LEGACY_KEY_RE = /(?:getItem|setItem|removeItem)\(\s*['"]travel-(?:checkin|plans)-v\d/;
const offenders = [];
const writers = [];
const phpRefs = [];

for (const file of allSrc) {
  const rel = relative(root, file).replace(/\\/g, '/');
  const src = readFileSync(file, 'utf8');
  const isLegacyImporter = rel.endsWith('src/client/storage/legacy-import.js');
  if (!isLegacyImporter && LEGACY_KEY_RE.test(src)) offenders.push(rel);
  if (/\.setItem\(\s*['"]travel-(?:checkin|plans)-/.test(src)) writers.push(rel);
  if (rel.startsWith('src/pages/') || rel.startsWith('src/modules/')) {
    if (src.includes('api/index.php')) phpRefs.push(rel);
  }
}

if (offenders.length) console.error('❌ 非 legacy-import 文件引用旧 localStorage 键：', offenders);
else console.log('✅ 除 legacy-import.js 外无任何 src 文件引用 travel-checkin-v2 / travel-plans-v1');
if (writers.length) console.error('❌ 发现向旧 localStorage 键写入的代码：', writers);
else console.log('✅ 无任何向旧 localStorage 键 setItem 的代码');
if (phpRefs.length) console.error('❌ 页面仍调用 PHP api/index.php：', phpRefs);
else console.log('✅ 页面层零 PHP api/index.php 引用');

if (bad || offenders.length || writers.length || phpRefs.length) process.exit(1);
console.log('\n单一存储与单一 API 轨守卫通过');
