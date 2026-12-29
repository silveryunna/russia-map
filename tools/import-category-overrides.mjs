#!/usr/bin/env node
// 公共分类覆盖收口工具（P2 数据库公共覆盖 → Git 种子 P1 固化）：
// 输入支持三种形式：
//   1) 弹窗导出的 { version: 1, categoryOverrides: { pid: categoryId } }
//   2) 公共接口 GET /api/v1/catalog/taxonomy-overrides 返回的 { revision, overrides: { pid: { categoryId, facets } } }
//   3) 裸映射 { pid: categoryId } 或 { pid: { categoryId } }
// 用法：
//   node tools/import-category-overrides.mjs --in exported.json [--replace] [--dry-run]
//   node tools/import-category-overrides.mjs --from-url http://127.0.0.1:8787 [--replace] [--dry-run]
// 默认合并进 data/category-overrides.json（--replace 整表替换），随后自动调用 build-points.mjs 重新生成 data/points.json。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { normalizeCategoryOverrides } from './build-points.mjs';

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

/** 纯函数：从各种导出/接口响应形态提取 { pid: categoryId } 映射 */
export function extractCategoryOverrideMap(payload) {
  let src = payload;
  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    if (payload.categoryOverrides && typeof payload.categoryOverrides === 'object') src = payload.categoryOverrides;
    else if (payload.overrides && typeof payload.overrides === 'object') src = payload.overrides;
  }
  if (!src || typeof src !== 'object' || Array.isArray(src)) throw new Error('无法从输入识别分类覆盖映射');
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    out[k] = typeof v === 'string' ? v : (v && typeof v === 'object' ? v.categoryId : undefined);
  }
  return out;
}

async function runCli(argv) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const inIdx = argv.indexOf('--in');
  const urlIdx = argv.indexOf('--from-url');
  const inPath = inIdx >= 0 ? argv[inIdx + 1] : '';
  const fromUrl = urlIdx >= 0 ? argv[urlIdx + 1] : '';
  const replaceAll = argv.includes('--replace');
  const dryRun = argv.includes('--dry-run');

  if (!inPath && !fromUrl) {
    throw new Error('请提供 --in <json文件> 或 --from-url <站点或后端地址>');
  }

  let incoming = {};
  if (inPath) incoming = { ...incoming, ...extractCategoryOverrideMap(readJson(resolve(inPath))) };
  if (fromUrl) {
    const base = fromUrl.replace(/\/+$/, '');
    const r = await fetch(base + '/api/v1/catalog/taxonomy-overrides', { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('拉取公共覆盖失败：HTTP ' + r.status);
    const j = await r.json();
    incoming = { ...incoming, ...extractCategoryOverrideMap(j) };
  }

  const targetPath = resolve(root, 'data/category-overrides.json');
  const existingDoc = existsSync(targetPath) ? readJson(targetPath) : { version: 1, categoryOverrides: {} };
  const existing = existingDoc.categoryOverrides || {};
  const merged = replaceAll ? incoming : { ...existing, ...incoming };
  const basePoints = readJson(resolve(root, 'data/points.base.json'));
  const baseIds = new Set(basePoints.map((p) => p.id));
  const clean = normalizeCategoryOverrides(merged, baseIds);
  const doc = { version: 1, categoryOverrides: clean };

  console.log(`解析到 ${Object.keys(incoming).length} 条公共分类覆盖；${replaceAll ? '整表替换' : '合并'}后共 ${Object.keys(clean).length} 条${dryRun ? '（dry-run 未写文件）' : ''}`);
  if (dryRun) {
    console.log(JSON.stringify(doc, null, 2));
    return;
  }
  writeFileSync(targetPath, JSON.stringify(doc, null, 2) + '\n');
  execFileSync(process.execPath, ['tools/build-points.mjs'], { cwd: root, stdio: 'inherit' });
  console.log('已更新 data/category-overrides.json 并重建 data/points.json。提交前请运行 npm test / npm run check-data。');
}

if (isMain) {
  runCli(process.argv.slice(2)).catch((e) => { console.error('❌ ' + (e && e.message || e)); process.exit(1); });
}
