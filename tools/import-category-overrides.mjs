#!/usr/bin/env node
// 公共分类覆盖 Git 导入工具（P2.3 公共分类 Git 单源：只接受本地提案 JSON 文件，彻底退役 `--from-url` 在线双向搬运）：
// 输入 JSON 支持三种形式：
//   1) 网页导出的提案/导出文件 `{ version: 1, categoryOverrides: { pid: categoryId } }`
//   2) 旧的 `{ overrides: { pid: { categoryId, facets } } }` 形态（仅取 categoryId 合入 Git 主分类账本）
//   3) 裸映射 `{ pid: categoryId }`
// 用法：
//   node tools/import-category-overrides.mjs --in exported.json [--replace] [--dry-run]
// 默认合并进 `data/category-overrides.json`（`--replace` 整表替换），随后自动调用 `build-points.mjs` 重建 `data/points.json`，
// 接着走 `npm run publish` 全员生效（可追溯、可 diff、可回滚）。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { normalizeCategoryOverrides } from './build-points.mjs';

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

/** 纯函数：从导出/提案文件提取 { pid: categoryId } 映射 */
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

  if (urlIdx >= 0) {
    throw new Error('--from-url 在线双向搬运已于 P2.3 退役（公共分类唯一事实源为 Git data/category-overrides.json）。请用网页导出的提案文件改走 --in <json文件> 导入，严禁从线上接口拉回搬运。');
  }
  if (!inPath) {
    throw new Error('请提供 --in <提案json文件>（可先用网页「公共 Git 提案」下载文件，或在编辑器中导出提案文本）');
  }

  const incoming = extractCategoryOverrideMap(readJson(resolve(inPath)));
  const targetPath = resolve(root, 'data/category-overrides.json');
  const existingDoc = existsSync(targetPath) ? readJson(targetPath) : { version: 1, categoryOverrides: {} };
  const existing = existingDoc.categoryOverrides || {};
  const replaceAll = argv.includes('--replace');
  const dryRun = argv.includes('--dry-run');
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
  console.log('已更新 data/category-overrides.json 并重建 data/points.json。提交前请运行 npm test / npm run check-data，发布后全员生效。');
}

if (isMain) {
  runCli(process.argv.slice(2)).catch((e) => { console.error('❌ ' + (e && e.message || e)); process.exit(1); });
}
