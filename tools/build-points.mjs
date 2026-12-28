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

/** 纯函数：base（数组） + ledgerMap → points 数组（保持 base 点位顺序，浅拷贝不污染输入） */
export function buildPointsFromSources({ base, ledgerMap }) {
  if (!Array.isArray(base)) throw new Error('points.base.json 必须是数组');
  const out = base.map((bp) => {
    const p = { ...bp };
    for (const field of LEDGER_FIELDS) {
      const k = ledgerKey(bp.id, field);
      if (ledgerMap.has(k)) p[field] = ledgerMap.get(k);
    }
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
    const built = buildPointsFromSources({ base: readJson(basePath), ledgerMap });
    if (args.includes('--check')) {
      try {
        assert.deepStrictEqual(readJson(outPath), built);
        console.log(`✅ points.json 与单源生成结果一致（${built.length} 个点位，账本键 ${ledgerMap.size} 个）`);
      } catch {
        console.error('❌ data/points.json 与 points.base.json + data/facts 不一致（疑似手改了生成产物）。请改源文件后运行 npm run build:data');
        process.exit(1);
      }
    } else {
      writeFileSync(outPath, JSON.stringify(built, null, 2) + '\n');
      console.log(`已生成 data/points.json（${built.length} 个点位）`);
    }
  }
}
