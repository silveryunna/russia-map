#!/usr/bin/env node
// 点位单源生成（Phase 3）：data/points.base.json（非账本基础字段） + data/facts/*.json（账本字段）
//   → data/points.json（生成产物，禁止手改；CI 用 --check 拦截手改漂移）。
// 规则：
// - 账本白名单字段 openCalendar / ticket：凡账本（manifest.files 登记文件）里出现 `${pointId}|${field}`，
//   该值只认账本 `fact.value`，points.base.json 中不得重复存放同键字段（--init-base 自动剥离）。
// - 账本未管理的点位字段原样保留（含 points.json 里那 6 个非账本的已知 ticket，绝不误删成 unknown）。
// 用法：
//   node tools/build-points.mjs              生成 data/points.json
//   node tools/build-points.mjs --check      只校验生成文件与源一致（质量门）
//   node tools/build-points.mjs --init-base  从现有 data/points.json 抽取生成 data/points.base.json（一次性迁移用）
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { categoryIdForPoint } from '../src/domain/taxonomy/registry.js';
import { validateTaxonomyDraft } from '../src/domain/taxonomy/model.js';

export const LEDGER_FIELDS = ['openCalendar', 'ticket'];

export function ledgerKey(pointId, field) {
  return `${pointId}|${field}`;
}

/** 从 facts manifest 读取账本，返回 Map<`${pointId}|${field}`, value>（按 manifest.files 顺序，后者覆盖前者同键） */
export function loadLedgerMap(rootDir, readJson = (p) => JSON.parse(readFileSync(p, 'utf8'))) {
  const dataDir = resolve(rootDir, 'data');
  const manifest = readJson(resolve(dataDir, 'facts/manifest.json'));
  const files = Array.isArray(manifest && manifest.files) ? manifest.files : [];
  const map = new Map();
  for (const f of files) {
    if (typeof f !== 'string' || !f || f.includes('..') || f.startsWith('/')) {
      throw new Error(`facts/manifest.json 含非法文件名：${f}`);
    }
    const doc = readJson(resolve(dataDir, 'facts', f));
    for (const fact of Array.isArray(doc.facts) ? doc.facts : []) {
      if (!fact || !fact.pointId || !LEDGER_FIELDS.includes(fact.field)) continue;
      map.set(ledgerKey(fact.pointId, fact.field), fact.value);
    }
  }
  return map;
}

/** 规范化并校验公共分类覆盖表：支持 { version, categoryOverrides } 包装或直接 { pid: categoryId } 映射；返回按 pid 排序的纯净映射 */
export function normalizeCategoryOverrides(raw, baseIds = null) {
  const mapRaw = raw && typeof raw === 'object' && !Array.isArray(raw) && Object.prototype.hasOwnProperty.call(raw, 'categoryOverrides')
    ? raw.categoryOverrides
    : raw;
  if (!mapRaw || typeof mapRaw !== 'object' || Array.isArray(mapRaw)) throw new Error('category-overrides 必须是对象或含 categoryOverrides 对象');
  const out = {};
  for (const k of Object.keys(mapRaw).sort()) {
    const cid = mapRaw[k];
    if (!k || k.length > 80) throw new Error('非法覆盖点位 id: ' + String(k));
    if (baseIds && !baseIds.has(k)) throw new Error('category-overrides 引用了不存在的点位 id: ' + k);
    if (!validateTaxonomyDraft({ categoryId: cid, facets: [] }).ok) throw new Error('category-overrides 非法主分类 ' + k + ' → ' + String(cid));
    out[k] = cid;
  }
  return out;
}

export function loadCategoryOverrides(rootDir, readJson = (p) => JSON.parse(readFileSync(p, 'utf8'))) {
  const p = resolve(rootDir, 'data/category-overrides.json');
  if (!existsSync(p)) return {};
  return normalizeCategoryOverrides(readJson(p));
}

/** 纯函数：base（数组） + ledgerMap + categoryOverrides → points 数组（保持 base 点位顺序，浅拷贝不污染输入）
 *  categoryId 为派生字段：默认由旧 type 推导一次写入产物，data/category-overrides.json 可对指定点位纠偏；'uncategorized' 不落盘。
 */
export function buildPointsFromSources({ base, ledgerMap, categoryOverrides = {} }) {
  if (!Array.isArray(base)) throw new Error('points.base.json 必须是数组');
  const out = base.map((bp) => {
    const p = { ...bp };
    for (const field of LEDGER_FIELDS) {
      const k = ledgerKey(bp.id, field);
      if (ledgerMap.has(k)) p[field] = ledgerMap.get(k);
    }
    const ovCat = categoryOverrides[bp.id];
    if (ovCat !== undefined && !validateTaxonomyDraft({ categoryId: ovCat, facets: [] }).ok) {
      throw new Error('点位 ' + bp.id + ' 的分类覆盖非法: ' + String(ovCat));
    }
    const catId = ovCat || categoryIdForPoint(bp);
    if (catId && catId !== 'uncategorized') p.categoryId = catId;
    else delete p.categoryId;
    return p;
  });
  // 按 base 原有键位顺序重排输出键，使未变点位的序列化 diff 最小
  return out.map((p, i) => {
    const bp = base[i];
    const ordered = {};
    const keys = new Set([...Object.keys(bp), ...Object.keys(p)]);
    for (const k of keys) if (Object.prototype.hasOwnProperty.call(p, k)) ordered[k] = p[k];
    return ordered;
  });
}

export function initBaseFromPoints(points, ledgerMap) {
  return points.map((p) => {
    const rest = { ...p };
    for (const field of LEDGER_FIELDS) {
      if (ledgerMap.has(ledgerKey(p.id, field))) delete rest[field];
    }
    delete rest.categoryId; // categoryId 为派生字段，不重复存进 points.base.json
    return rest;
  });
}
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const basePath = resolve(root, 'data/points.base.json');
  const outPath = resolve(root, 'data/points.json');
  const ledgerMap = loadLedgerMap(root);
  const args = process.argv.slice(2);
  const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

  if (args.includes('--init-base')) {
    const current = readJson(outPath);
    writeFileSync(basePath, JSON.stringify(initBaseFromPoints(current, ledgerMap), null, 2) + '\n');
    console.log(`已生成 ${basePath}（剥离 ${ledgerMap.size} 个账本字段键，保留其余字段）`);
  } else {
    if (!existsSync(basePath)) {
      console.error('❌ 缺少 data/points.base.json（先运行 node tools/build-points.mjs --init-base）');
      process.exit(1);
    }
    const baseArr = readJson(basePath);
    const categoryOverrides = loadCategoryOverrides(root, readJson);
    const baseIds = new Set(baseArr.map((x) => x.id));
    normalizeCategoryOverrides(categoryOverrides, baseIds);
    const built = buildPointsFromSources({ base: baseArr, ledgerMap, categoryOverrides });
    if (args.includes('--check')) {
      try {
        assert.deepStrictEqual(readJson(outPath), built);
        console.log(`✅ points.json 与单源生成结果一致（${built.length} 个点位，账本键 ${ledgerMap.size} 个，分类覆盖 ${Object.keys(categoryOverrides).length} 条）`);
      } catch {
        console.error('❌ data/points.json 与 points.base.json + data/facts 不一致（疑似手改了生成产物）。请改源文件后运行 npm run build:data');
        process.exit(1);
      }
    } else {
      writeFileSync(outPath, JSON.stringify(built, null, 2) + '\n');
      console.log(`已生成 data/points.json（${built.length} 个点位，公共分类覆盖 ${Object.keys(categoryOverrides).length} 条）`);
    }
  }
}
