#!/usr/bin/env node
// CI / 本地质量门一致性门（1A-2 改为以 tools/test-manifest.mjs 为单一事实源）
// 规则：
//  1) CI 必须在 npm ci 之后调用 npm test（统一跑 manifest 里的非 report 项与 META_GATES）；
//  2) CI_ONLY 中每个脚本必须在 check.yml 正文（非注释）真实出现；
//  3) check.yml 中出现的每个 tools/*.mjs 脚本，要么在 manifest/META_GATES，要么登记在 CI_ONLY；
//  4) 所有被引用的脚本文件必须存在。
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { MANIFEST, META_GATES } from './test-manifest.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');

const CI_ONLY = new Set([
  'tools/check-data.mjs',       // 单独跑 + pre-commit 跑
  'tools/mutation-test.mjs',    // 变异测试较慢，单独在 CI 跑
  'tools/check-esm.mjs',        // 需要 --experimental-vm-modules
  'tools/check-build-sync.mjs', // 需要 npm ci + vite build
  'tools/smoke-test.mjs',       // 需要 Playwright 与静态服务器（smoke job）
  'tools/design-audit.mjs',     // 需要 Playwright（smoke job）
  'tools/behavior-contract-test.mjs', // R0 浏览器行为契约与性能基线（Playwright，smoke job）
]);

let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad++; };
const ok = (m) => console.log('✅ ' + m);

const manifestScripts = new Set([
  ...MANIFEST.filter((i) => i.kind !== 'report').map((i) => i.cmd[0]),
  ...META_GATES.map((c) => c[0]),
]);
ok(`manifest 非 report 项覆盖 ${manifestScripts.size} 个脚本`);

const ciRaw = read('.github/workflows/check.yml');
const ciText = ciRaw.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

if (!/(^|\s)npm\s+ci(\s|$)/m.test(ciText)) fail('check.yml 未执行 npm ci');
const ciIdx = ciText.search(/(^|\s)npm\s+ci(\s|$)/m);
const testIdx = ciText.search(/(^|\s)npm\s+test(\s|$)/m);
if (testIdx < 0) fail('check.yml 未调用 npm test');
else if (ciIdx < 0 || ciIdx > testIdx) fail('check.yml 中 npm ci 必须排在 npm test 之前');
else ok('check.yml 在 npm ci 之后调用 npm test');

const ciGates = new Set(
  [...ciText.matchAll(/tools\/([\w.-]+\.mjs)/g)].map((m) => 'tools/' + m[1]),
);

const staleCiOnly = [...CI_ONLY].filter((g) => !ciGates.has(g));
if (staleCiOnly.length) fail(`CI_ONLY 登记的脚本未在 check.yml 执行：${staleCiOnly.join('、')}`);
else ok(`CI_ONLY ${CI_ONLY.size} 项均在 check.yml 中执行`);

const notLocal = [...ciGates].filter((g) => !manifestScripts.has(g) && !CI_ONLY.has(g));
if (notLocal.length) fail(`CI 执行但未在 manifest 或 CI_ONLY 登记：${notLocal.join('、')}`);
else ok('check.yml 直接调用的脚本均已在 manifest 或 CI_ONLY 登记');

const referenced = new Set([...manifestScripts, ...CI_ONLY, ...ciGates]);
const ghosts = [...referenced].filter((g) => !existsSync(resolve(root, g)));
if (ghosts.length) fail(`引用了不存在的脚本：${ghosts.join('、')}`);
else ok(`${referenced.size} 个被引用的脚本文件都存在`);

if (bad) { console.error(`\n${bad} 处 CI 与本地质量门不一致`); process.exit(1); }
console.log('\nCI 一致性门通过');
