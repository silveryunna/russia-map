#!/usr/bin/env node
// 页面生命周期规范质量门（P3.3：mount(el, ctx) → dispose + 模块顶层零副作用）：
// 每迁完一页把 { html, entry, pageMod, mountName } 加进 MOUNT_MIGRATED，该门就永久守住它：
//  1) HTML 通过 src/entries/<base>.js 显式挂载，入口内显式调 mount 与 registerSW()；
//  2) 页面模块只导出 mount 函数并返回含 dispose 的对象；
//  3) 页面模块大括号深度 0 的顶层语句不得出现 document./window./localStorage/.registerSW(/IIFE 自执行（import 纯函数声明除外）。
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const MOUNT_MIGRATED = [
  { html: 'index.html', entry: 'src/entries/home.js', pageMod: 'src/pages/home.js', mountName: 'mountHomePage' },
  { html: 'list.html', entry: 'src/entries/list.js', pageMod: 'src/pages/list.js', mountName: 'mountListPage' },
  { html: 'notes.html', entry: 'src/entries/notes.js', pageMod: 'src/pages/notes.js', mountName: 'mountNotesPage' },
  { html: 'today.html', entry: 'src/entries/today.js', pageMod: 'src/pages/today.js', mountName: 'mountTodayPage' },
  { html: 'account.html', entry: 'src/entries/account.js', pageMod: 'src/pages/account.js', mountName: 'mountAccountPage' },
  { html: 'album.html', entry: 'src/entries/album.js', pageMod: 'src/pages/album.js', mountName: 'mountAlbumPage' },
  { html: 'plan.html', entry: 'src/entries/plan.js', pageMod: 'src/pages/plan.js', mountName: 'mountPlanPage' },
  { html: 's.html', entry: 'src/entries/share-pack-page.js', pageMod: 'src/pages/share-pack-page.js', mountName: 'mountSharePackPage' },
];

/** 提取 JS 顶层（大括号深度 0，精确跳过字符串/模板字面量/注释/import 块）的非空语句行 */
function topLevelStatements(src) {
  let s = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i], next = src[i + 1];
    if (ch === '/' && next === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (ch === '/' && next === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++; i += 2; continue; }
    if (ch === "'" || ch === '"') { i++; while (i < src.length && src[i] !== ch) { if (src[i] === '\\') i++; i++; } i++; continue; }
    if (ch === '`') {
      i++;
      while (i < src.length && src[i] !== '`') {
        if (src[i] === '\\') { i += 2; continue; }
        if (src[i] === '$' && src[i + 1] === '{') {
          let d = 1; i += 2;
          while (i < src.length && d > 0) { if (src[i] === '{') d++; else if (src[i] === '}') d--; i++; }
          continue;
        }
        i++;
      }
      i++;
      continue;
    }
    if (ch === '\n') s += '\n'; else s += ' ';
    i++;
  }
  const out = [];
  let depth = 0, inImport = false;
  for (const rawLine of s.split('\n')) {
    // 取原始行文本用于报错展示（同样长度因 s 把字符串换为空格，只用来判开头关键字即可）
    const line = rawLine.trim();
    if (!line) continue;
    if (inImport) { if (line.includes(';') || /\s+\S+/.test(line)) inImport = false; continue; }
    if (line.startsWith('import')) {
      const origLines = src.split('\n'); void origLines;
      if (!line.endsWith(';')) inImport = true;
      continue;
    }
    if (depth === 0) out.push(line);
    for (const c of line) { if (c === '{') depth++; else if (c === '}') depth--; }
  }
  return out;
}

for (const item of MOUNT_MIGRATED) {
  const html = readFileSync(resolve(root, 'src', item.html), 'utf8');
  const entryPath = item.entry.replace(/^src\//, './');
  assert.ok(html.includes(`src="${entryPath}"`), `${item.html} 必须经显式入口 ${entryPath} 挂载`);
  assert.ok(existsSync(resolve(root, item.entry)), `入口文件不存在：${item.entry}`);
  const entrySrc = readFileSync(resolve(root, item.entry), 'utf8');
  assert.ok(entrySrc.includes(`${item.mountName}(`), `${item.entry} 必须显式调用 ${item.mountName}()`);
  assert.ok(/registerSW\s*\(\s*\)/.test(entrySrc), `${item.entry} 必须显式注册 SW`);

  const pageSrc = readFileSync(resolve(root, item.pageMod), 'utf8');
  assert.ok(pageSrc.includes(`export function ${item.mountName}(`), `${item.pageMod} 必须导出 ${item.mountName}()`);
  assert.ok(/dispose\s*\(\)\s*\{/.test(pageSrc), `${item.pageMod} 返回对象必须含 dispose()`);

  const topLines = topLevelStatements(pageSrc);
  const SIDE_EFFECT_RE = /\b(document|window|localStorage|indexedDB)\b|addEventListener|registerSW\s*\(|fetch\s*\(|import\s*\(|setInterval\s*\(|setTimeout\s*\(|openTripStore|openVisitRepository/;
  for (const line of topLines) {
    if (/^(export\s+)?(async\s+)?function\b/.test(line)) continue; // 纯函数声明
    if (/^(export\s+)?(const|let)\s+\w+\s*=/.test(line) && !SIDE_EFFECT_RE.test(line)) continue; // 纯常量/纯函数表达式赋值
    assert.fail(`${item.pageMod} 存在顶层副作用语句（import 即执行）：${line}`);
  }
}

console.log(`✅ 页面生命周期门通过：${MOUNT_MIGRATED.length} 个已迁页面（mount/dispose + 入口显式挂载 + 模块顶层零副作用）`);
