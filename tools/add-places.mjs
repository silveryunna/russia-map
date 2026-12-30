#!/usr/bin/env node
// 公共点位快速入库器（方案 A/B 共用底座）
// 用法：
//   node tools/add-places.mjs --in points.csv                 # 预检预览（默认 --dry，不写任何文件）
//   node tools/add-places.mjs --in points.kml --apply         # 确认入库（只写源文件并自动 build+check）
//   node tools/add-places.mjs --in list.json --include-suspects --apply
//   node tools/add-places.mjs --in names.csv --enrich-amap    # 可选：用环境变量 AMAP_WEB_SERVICE_KEY 给缺坐标行补坐标
// 铁律：绝不直接写生成产物 data/points.json；只写源文件 points.base.json（及新城市配色 meta.json），随后跑 build-points 生成。

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { normalizePlaceDraft, partitionDraftForSources } from '../src/domain/place/place-draft.js';
import { validatePlaceDraft, formatDraftErrors } from '../src/domain/place/place-validator.js';
import { findDuplicateCandidates, mergePairKey } from '../src/domain/place/place-merge.js';
import { loadImportRows, enrichRowsWithAmap } from './lib/place-io.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IGNORES_PATH = resolve(ROOT, 'data/place-dedup-ignores.json');

export function loadIgnoredPairSet() {
  if (!existsSync(IGNORES_PATH)) return new Set();
  const doc = JSON.parse(readFileSync(IGNORES_PATH, 'utf8'));
  return new Set(Array.isArray(doc?.ignoredPairs) ? doc.ignoredPairs.filter((x) => typeof x === 'string') : []);
}

function nextIdAllocator(basePoints) {
  const used = new Set(basePoints.map((p) => p && p.id).filter(Boolean));
  let maxNum = 0;
  for (const id of used) {
    const m = /^p(\d{3,4})$/.exec(id);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  let next = maxNum + 1;
  return () => {
    let id = '';
    do {
      if (next > 9999) throw new Error('公共点位 id 已用满 p9999，需扩容编号规则');
      id = `p${String(next).padStart(3, '0')}`;
      next++;
    } while (used.has(id));
    used.add(id);
    return id;
  };
}

/**
 * 纯函数预检计划（不写盘、不改入参）：
 * 返回 { items: [{ index, name, status, draft?, warnings, errors?, duplicates? }], summary }
 * status: 'new' | 'suspect' | 'duplicate_external' | 'invalid' | 'ignored_pair'
 */
export function planPlaceImport(rawRows = [], { basePoints = [], existingFactKeys = new Set(), ignoredPairs = new Set(), includeSuspects = false, defaultType = '' } = {}) {
  const allocator = nextIdAllocator(basePoints);
  const working = [...basePoints];
  const items = [];

  rawRows.forEach((raw, index) => {
    const input = { ...normalizePlaceDraftInputShape(raw) };
    const label = String(input.name || '').trim() || `#${index + 1}`;
    // 未给 type/categoryId 时的友好兜底：先参考已有同名点分类，其次 --default-type
    if (!input.type && !input.categoryId) {
      const nameHint = basePoints.find((p) => p && p.name === input.name && p.type);
      if (nameHint) input.type = nameHint.type;
      else if (defaultType) input.type = defaultType;
    }
    const { draft, warnings, meta } = normalizePlaceDraft(input);
    // 先做 external_id 幂等去重（重复外部平台 ID 直接跳过，不因可省字段未填报格式错）
    const earlyExt = findDuplicateCandidates({ ...draft, id: draft.id }, working, { ignoredPairs }).filter((d) => d.reason === 'external_id');
    if (earlyExt.length) {
      items.push({ index, name: label, status: 'duplicate_external', warnings, duplicates: earlyExt.map((d) => ({ id: d.point.id, name: d.point.name, reason: d.reason, distanceMeters: d.distanceMeters })), message: '与已有点位共享外部平台 ID（externalRefs），按幂等去重跳过' });
      return;
    }
    const v = validatePlaceDraft(draft, { requireCoords: true });
    if (!v.ok) {
      items.push({ index, name: label, status: 'invalid', errors: formatDraftErrors(v), warnings: [...warnings, ...v.warnings] });
      return;
    }
    const dups = findDuplicateCandidates(draft, working, { ignoredPairs });
    const extDups = [];
    const suspects = dups.filter((d) => d.reason !== 'external_id');
    const dupBrief = (list) => list.map((d) => ({
      id: d.point.id,
      name: d.point.name,
      reason: d.reason,
      distanceMeters: d.distanceMeters,
    }));

    if (extDups.length) {
      items.push({
        index, name: label, status: 'duplicate_external', warnings,
        duplicates: dupBrief(extDups),
        message: '与已有点位共享外部平台 ID（externalRefs），按幂等去重跳过',
      });
      return;
    }
    if (suspects.length && !includeSuspects) {
      items.push({
        index, name: label, status: 'suspect', draft, warnings,
        duplicates: dupBrief(suspects),
        message: '疑似同名/近邻重复：默认跳过待人工确认；确认不是同一处请加 --include-suspects 重跑',
      });
      return;
    }

    draft.id = allocator();
    working.push(draft);
    items.push({
      index, name: label, status: 'new', draft,
      warnings: meta.defaultDurationApplied ? [...warnings, `未填时长：已按分类默认 ${draft.estimatedDuration} 分钟（未核实）`] : warnings,
      duplicates: dupBrief(suspects),
      partitionPreview: partitionDraftForSources(draft, { pointId: draft.id, existingFactKeys }).baseFields,
    });
  });

  const summary = {
    total: items.length,
    newCount: items.filter((i) => i.status === 'new').length,
    suspectCount: items.filter((i) => i.status === 'suspect').length,
    duplicateExternalCount: items.filter((i) => i.status === 'duplicate_external').length,
    invalidCount: items.filter((i) => i.status === 'invalid').length,
  };
  return { items, summary };
}

function normalizePlaceDraftInputShape(raw) {
  return raw && typeof raw === 'object' ? raw : {};
}

function parseArgs(argv) {
  const out = { apply: false, includeSuspects: false, enrichAmap: false, in: '', jsonReport: '', defaultType: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--in' || a === '-i') out.in = argv[++i] || '';
    else if (a === '--apply') out.apply = true;
    else if (a === '--dry') out.apply = false;
    else if (a === '--include-suspects') out.includeSuspects = true;
    else if (a === '--enrich-amap') out.enrichAmap = true;
    else if (a === '--json-report') out.jsonReport = argv[++i] || '';
    else if (a === '--default-type') out.defaultType = argv[++i] || '';
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return out;
}

function syncReadmePointCount(newCount) {
  const readmePath = resolve(ROOT, 'README.md');
  if (!existsSync(readmePath)) return;
  const raw = readFileSync(readmePath, 'utf8');
  let t = raw.replace(/\*\*(\d+)\s*个打卡点位\*\*/, `**${newCount} 个打卡点位**`)
    .replace(/(data\/\s+points\/routes\/ratings 等 JSON 数据（)(\d+)(\s*点位）)/g, `$1${newCount}$3`);
  if (t !== raw) writeFileSync(readmePath, t, 'utf8');
}

function mergeNewCitiesMeta(newCities, metaDoc) {
  if (!newCities.size) return { changed: false, meta: metaDoc };
  const meta = JSON.parse(JSON.stringify(metaDoc));
  meta.cities = Array.isArray(meta.cities) ? [...meta.cities] : [];
  meta.cityColors = meta.cityColors && typeof meta.cityColors === 'object' ? { ...meta.cityColors } : {};
  const palette = [...new Set(Object.values(meta.cityColors))];
  if (!palette.length) throw new Error('meta.cityColors 为空，无法给新城市分配默认配色');
  let changed = false;
  for (const city of [...newCities].sort()) {
    if (!meta.cities.includes(city)) { meta.cities.push(city); changed = true; }
    if (!meta.cityColors[city]) {
      let h = 0;
      for (let i = 0; i < city.length; i++) h = (Math.imul(h, 31) + city.charCodeAt(i)) >>> 0;
      meta.cityColors[city] = palette[h % palette.length];
      changed = true;
    }
  }
  return { changed, meta };
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.help || !args.in) {
    console.log('用法：node tools/add-places.mjs --in <csv/json/geojson/kml/kmz> [--apply] [--include-suspects] [--enrich-amap] [--json-report report.json]');
    console.log('默认只做预检预览不写文件；--apply 只写 points.base.json/meta.json 源文件，并自动 build:data + check-data + check-facts。');
    if (!args.in) process.exitCode = 1;
    return null;
  }

  let rows = loadImportRows(args.in);
  if (args.enrichAmap) {
    const key = process.env.AMAP_WEB_SERVICE_KEY || process.env.AMAP_WEB_KEY || '';
    if (!key) {
      console.error('❌ 使用了 --enrich-amap 但未在环境变量设置 AMAP_WEB_SERVICE_KEY（Key 不会入库也不会打印）');
      process.exit(2);
    }
    const enriched = await enrichRowsWithAmap(rows, { apiKey: key, cacheFile: resolve(ROOT, 'tools/.cache/add-places-amap.json') });
    rows = enriched.rows;
    console.log(`高德外部补全完成：本次新查询 ${enriched.fetchedCount} 次（其余命中本地缓存 tools/.cache/）`);
  }

  const basePath = resolve(ROOT, 'data/points.base.json');
  const metaPath = resolve(ROOT, 'data/meta.json');
  const basePoints = JSON.parse(readFileSync(basePath, 'utf8'));
  const metaDoc = JSON.parse(readFileSync(metaPath, 'utf8'));
  const { loadLedgerMap } = await import('./build-points.mjs');
  const ledgerMap = loadLedgerMap(ROOT);
  const existingFactKeys = new Set(ledgerMap.keys());
  const ignoredPairs = loadIgnoredPairSet();

  const plan = planPlaceImport(rows, { basePoints, existingFactKeys, ignoredPairs, includeSuspects: args.includeSuspects, defaultType: args.defaultType });
  const { summary, items } = plan;

  console.log(`\n预检结果：共 ${summary.total} 行 → 可新增 ${summary.newCount}｜疑似重复待确认 ${summary.suspectCount}｜外部ID重复跳过 ${summary.duplicateExternalCount}｜硬错误 ${summary.invalidCount}\n`);
  for (const it of items) {
    const tag = { new: '✅ 新增', suspect: '⚠️  疑似重复(跳过)', duplicate_external: '⏭️  外部ID重复', invalid: '❌ 格式错误' }[it.status] || it.status;
    const coord = it.draft ? `${it.draft.city || ''} (${it.draft.lat?.toFixed(5) ?? '?'},${it.draft.lon?.toFixed(5) ?? '?'}) → ${it.draft.categoryId} / ${it.draft.type}` : '';
    console.log(`  ${tag}  ${it.name}  ${coord}`);
    if (it.duplicates && it.duplicates.length) {
      for (const d of it.duplicates.slice(0, 3)) {
        console.log(`      候选重复：${d.id} ${d.name}（${d.reason}${d.distanceMeters !== null ? '，距离 ' + d.distanceMeters + 'm' : ''}）`);
      }
    }
    for (const e of it.errors || []) console.log(`      错误：${e}`);
    for (const w of it.warnings || []) if (it.status === 'new' || it.status === 'invalid') console.log(`      提示：${w}`);
  }

  if (args.jsonReport) {
    const rp = resolve(args.jsonReport);
    writeFileSync(rp, JSON.stringify({ generatedAt: new Date().toISOString(), sourceFile: args.in, summary, items }, null, 2) + '\n', 'utf8');
    console.log(`报告已写出：${rp}`);
  }

  if (!args.apply) {
    console.log('\n当前为 --dry 预检，未改动任何文件。确认「新增」清单无误后加 --apply 正式入库（疑似重复默认跳过，确认后加入请连同 --include-suspects）。');
    return plan;
  }

  const toAdd = items.filter((i) => i.status === 'new');
  if (!toAdd.length) {
    console.log('\n没有可写入的新增点位（全部被去重跳过或校验失败），未改动文件。');
    return plan;
  }

  const newCities = new Set(toAdd.map((i) => i.draft.city).filter(Boolean));
  const nextBase = [...basePoints, ...toAdd.map((i) => partitionDraftForSources(i.draft, { pointId: i.draft.id, existingFactKeys }).baseFields)];
  // meta 先算但不落盘，等 build/check 全部通过后再一次性提交写入（失败不产生半成品文件）
  const metaMerged = mergeNewCitiesMeta(newCities, metaDoc);
  writeFileSync(basePath, JSON.stringify(nextBase, null, 2) + '\n', 'utf8');
  if (metaMerged.changed) writeFileSync(metaPath, JSON.stringify(metaMerged.meta, null, 1) + '\n', 'utf8');
  console.log(`\n已写入源文件：points.base.json（新增 ${toAdd.length} 条）${metaMerged.changed ? '、meta.json（新城市配色/城市清单）' : ''}`);

  execFileSync(process.execPath, ['tools/build-points.mjs'], { cwd: ROOT, stdio: 'inherit' });
  execFileSync(process.execPath, ['tools/check-data.mjs', './data'], { cwd: ROOT, stdio: 'inherit' });
  execFileSync(process.execPath, ['tools/check-facts.mjs', './data'], { cwd: ROOT, stdio: 'inherit' });
  syncReadmePointCount(nextBase.length);
  console.log(`\n✅ 入库与数据质量门全部通过（当前公共点位总数 ${nextBase.length}）。下一步：git add -A && git commit 后执行 npm run publish 上线。`);
  return plan;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((err) => { console.error('❌ 入库失败：' + ((err && err.message) || err)); process.exit(1); });
}
