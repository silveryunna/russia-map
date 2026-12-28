#!/usr/bin/env node
// 统一测试执行器（1A-2）：从 tools/test-manifest.mjs 读取唯一清单，子进程并行执行。
// 用法:
//   node tools/run-tests.mjs                    # 跑 kind !== 'report' 的全部质量门 + META_GATES
//   node tools/run-tests.mjs --kind report      # 只跑 kind === 'report' 的报告项
//   node tools/run-tests.mjs --concurrency 6    # 指定并发数（默认 4）
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { MANIFEST, META_GATES } from './test-manifest.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argVal = (flag, def) => {
  const i = argv.indexOf(flag);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};
const kind = argVal('--kind', 'test');
const concurrency = Math.max(1, Number(argVal('--concurrency', '4')) || 4);
const TIMEOUT_MS = 120_000;

function runOne(cmd) {
  return new Promise((resolvePromise) => {
    const start = Date.now();
    const child = spawn(process.execPath, cmd, {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* ignore */ }
    }, TIMEOUT_MS);
    child.on('error', (e) => {
      clearTimeout(timer);
      resolvePromise({ cmd, code: 1, out, err: err + String(e), ms: Date.now() - start });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      const timedOut = code === null;
      resolvePromise({
        cmd,
        code: timedOut ? 1 : (code ?? 1),
        out,
        err: err + (timedOut ? `\n[run-tests] 超时 ${TIMEOUT_MS}ms（signal=${signal}）已终止` : ''),
        ms: Date.now() - start,
      });
    });
  });
}

async function runPool(items, limit, label) {
  const results = new Array(items.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      const r = await runOne(items[idx]);
      results[idx] = r;
      done++;
      const tag = r.code === 0 ? '✅' : '❌';
      const shown = items[idx].join(' ');
      console.log(`${tag} [${label} ${done}/${items.length}] ${shown} (${r.ms}ms)`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

const t0 = Date.now();
const selected = MANIFEST
  .filter((item) => (kind === 'report' ? item.kind === 'report' : item.kind !== 'report'))
  .map((item) => item.cmd);

if (!selected.length) {
  console.error(`清单中没有 kind=${kind} 的条目`);
  process.exit(1);
}

console.log(`开始执行 ${selected.length} 项（kind=${kind}，并发 ${concurrency}）…`);
const parallelResults = await runPool(selected, concurrency, '并行');
let metaResults = [];
if (kind !== 'report') {
  metaResults = [];
  for (const cmd of META_GATES) {
    metaResults.push(await runOne(cmd));
    const r = metaResults[metaResults.length - 1];
    console.log(`${r.code === 0 ? '✅' : '❌'} [meta] ${cmd[0]} (${r.ms}ms)`);
  }
}

const all = [...parallelResults, ...metaResults];
const failed = all.filter((r) => r.code !== 0);
if (failed.length) {
  console.error(`\n===== ${failed.length} 项失败详情 =====`);
  for (const f of failed) {
    console.error(`\n--- 失败: ${f.cmd.join(' ')} (exit=${f.code}) ---`);
    if (f.out.trim()) console.error(f.out.trimEnd());
    if (f.err.trim()) console.error(f.err.trimEnd());
  }
  console.error(`\n共 ${all.length} 项，失败 ${failed.length} 项，耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  process.exit(1);
}

console.log(`\n全部 ${all.length} 项通过（kind=${kind}，耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s）`);
