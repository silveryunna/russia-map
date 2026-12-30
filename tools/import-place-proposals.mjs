#!/usr/bin/env node
// 私有自建点「导出公共提案」转公共点位 CLI（薄封装复用 add-places.mjs 同一管道，零重复归一/去重/构建逻辑）
// 用法：
//   node tools/import-place-proposals.mjs --in 公共点位提案.json             # 默认 --dry 预检（不写任何文件）
//   node tools/import-place-proposals.mjs --in 公共点位提案.json --apply     # 写入 points.base.json 并自动 build+check
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { main as addPlacesMain } from './add-places.mjs';

export async function importPlaceProposals(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h') || (!argv.includes('--in') && !argv.includes('-i'))) {
    console.log('用法：node tools/import-place-proposals.mjs --in <公共点位提案.json> [--apply] [--include-suspects]');
    console.log('提案文件来自 App/网页「我的自建点 → 导出公共提案」。默认预检不写文件，确认后加 --apply 转公共源文件。');
    return null;
  }
  return addPlacesMain(argv);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  importPlaceProposals().catch((err) => { console.error('❌ 提案导入失败：' + ((err && err.message) || err)); process.exit(1); });
}
