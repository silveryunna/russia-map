// type 受控词表迁移工具（已重构：绝不直写生成产物 data/points.json）
// 单源规则在 src/domain/taxonomy/type-normalize.js；可选声明式精确改名在 data/type-migrations.json。
// 用法：
//   node tools/migrate-types.mjs --dry          （只看映射，不改文件）
//   node tools/migrate-types.mjs --apply        （只改写源文件 points.base.json，随后自动 build-points + check-data）
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { mapFreeType } from '../src/domain/taxonomy/type-normalize.js';
import { TYPE_VOCAB } from './type-vocab.mjs';

export const mapType = (t, name) => mapFreeType(t, name);

export function loadExactRenames(rootDir) {
  const p = resolve(rootDir, 'data/type-migrations.json');
  if (!existsSync(p)) return {};
  const doc = JSON.parse(readFileSync(p, 'utf8'));
  const raw = (doc && doc.exactRenames) || {};
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!TYPE_VOCAB.includes(v)) throw new Error(`data/type-migrations.json 目标 type 不在受控词表：${k} -> ${v}`);
    if (k) out[k] = v;
  }
  return out;
}

export function planTypeMigration(basePoints, exactRenames = {}) {
  const changes = [];
  const next = basePoints.map((p) => {
    const nextType = exactRenames[p.type] || mapFreeType(p.type, p.name);
    if (nextType !== p.type) changes.push([p.id, p.name, p.type, nextType]);
    return { ...p, type: nextType };
  });
  return { next, changes };
}

export function runMigrateTypes(argv = process.argv.slice(2), rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')) {
  const apply = argv.includes('--apply') || argv.includes('--apply-to-base');
  const exactRenames = loadExactRenames(rootDir);
  const basePath = resolve(rootDir, 'data/points.base.json');
  const base = JSON.parse(readFileSync(basePath, 'utf8'));
  const { next, changes } = planTypeMigration(base, exactRenames);

  const byCat = {};
  for (const p of next) byCat[p.type] = (byCat[p.type] || 0) + 1;
  console.log('=== 迁移后词表分布 ===');
  Object.entries(byCat).sort((a, b) => b[1] - a[1]).forEach(([c, n]) => console.log(String(n).padStart(4), c));
  console.log(`\n源文件 points.base.json 共 ${base.length} 个点位，将改写 ${changes.length} 个 type（仅源文件，不碰生成产物 points.json）`);
  for (const [id, name, from, to] of changes.slice(0, 40)) console.log(`  ${id} ${name}: ${from} → ${to}`);
  if (changes.length > 40) console.log(`  …其余 ${changes.length - 40} 条略`);

  const unknown = next.map((p) => p.type).filter((t) => !TYPE_VOCAB.includes(t));
  if (unknown.length) { console.error('❌ 归类结果不在受控词表：' + [...new Set(unknown)].join('、')); process.exit(1); }

  if (apply) {
    writeFileSync(basePath, JSON.stringify(next, null, 2) + '\n', 'utf8');
    console.log('已写回源文件 data/points.base.json，开始重建与校验…');
    execFileSync(process.execPath, ['tools/build-points.mjs'], { cwd: rootDir, stdio: 'inherit' });
    execFileSync(process.execPath, ['tools/check-data.mjs', './data'], { cwd: rootDir, stdio: 'inherit' });
    console.log('✅ type 迁移、重建与 check-data 全部完成');
  } else {
    console.log('（dry-run，未改文件；加 --apply 写入 points.base.json 并自动重建校验）');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runMigrateTypes();
}
