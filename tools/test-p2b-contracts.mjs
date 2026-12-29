#!/usr/bin/env node
// P2-B 页面收敛、PWA 安装项与静态轨退役契约测试
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { michelinDimsForPoint, summarizeMemberRatings } from '../src/domain/rating-summary.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// 1) 8 个 HTML 精确集合 + Vite input 同步
const EXPECTED = ['account.html', 'album.html', 'index.html', 'list.html', 'map.html', 'notes.html', 'plan.html', 's.html', 'today.html'];
const srcHtml = readdirSync(resolve(root, 'src')).filter((f) => f.endsWith('.html')).sort();
assert.deepEqual(srcHtml, EXPECTED, `src/*.html 必须恰好是 9 个保留页：${srcHtml}`);

const viteSrc = readFileSync(resolve(root, 'vite.config.js'), 'utf8');
assert(!viteSrc.includes('admin.html') && !viteSrc.includes('friend.html'), 'vite.config.js 不得再引用 admin/friend 入口');

// 2) 退役文件全部不存在
for (const gone of [
  'src/admin.html', 'src/pages/admin.js', 'src/pages/admin.css', 'src/friend.html', 'src/pages/friend.js',
  'src/pages/notes2.js', 'content/notes/index.json', 'content/notes/example.md', 'data/field.json', 'photos/index.json',
  'tools/publish-content.mjs', 'tools/api-smoke.mjs',
  'api/index.php', 'server/modules/trips.js', 'src/domain/contracts/sync.js',
  'src/client/storage/track-sync-coordinator.js', 'src/shared/prefs/cloud-sync.js', 'src/shared/taxonomy/sync-personal.js',
  'src/shared/taxonomy/public-publish.js', 'src/client/api/modules/taxonomy.js',
]) {
  assert(!existsSync(resolve(root, gone)), `退役文件仍存在：${gone}`);
}
assert(!existsSync(resolve(root, 'content/notes')), 'content/notes 静态笔记目录已删除');
assert(!existsSync(resolve(root, 'api')), '仓库旧 api/ PHP 目录已正式删除（后端单轨为 server/ Node API）');

// 3) PWA 安装项：manifest id/lang/maskable + 8 页 viewport-fit=cover 与 apple-touch-icon
const manifest = JSON.parse(readFileSync(resolve(root, 'manifest.json'), 'utf8'));
assert.equal(typeof manifest.id, 'string');
assert.ok(manifest.id.length > 0);
assert.equal(manifest.lang, 'zh-CN');
assert.ok(manifest.icons.some((i) => String(i.purpose || '').includes('maskable')), 'manifest 包含 maskable 图标');
for (const h of EXPECTED) {
  const s = readFileSync(resolve(root, 'src', h), 'utf8');
  assert(s.includes('viewport-fit=cover'), `${h} viewport 缺 viewport-fit=cover`);
  assert(s.includes('apple-touch-icon'), `${h} 缺 apple-touch-icon`);
}

// 4) 全 src/ 不再链接已删页面或读取静态退役轨
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = resolve(dir, e.name);
  return e.isDirectory() ? walk(p) : (/\.(js|html|css)$/.test(e.name) ? [p] : []);
});
const badRefs = [];
for (const f of walk(resolve(root, 'src'))) {
  const s = readFileSync(f, 'utf8');
  if (/friend\.html|admin\.html|content\/notes|data\/field\.json|photos\/index\.json|notes2\.js/.test(s)) {
    badRefs.push(f);
  }
}
assert.deepEqual(badRefs, [], `src/ 仍有指向已删页面/静态轨的引用：${badRefs.join(', ')}`);

// 5) 私人米其林维度映射与成员评分聚合纯函数
assert.deepEqual(michelinDimsForPoint({ type: '餐厅' }), ['口味', '性价比', '等位', '环境']);
assert.deepEqual(michelinDimsForPoint({ type: '咖啡馆' }), ['口味', '性价比', '等位', '环境']);
assert.deepEqual(michelinDimsForPoint({ type: '酒店/旅馆' }), ['位置', '景观', '服务', '性价比']);
assert.deepEqual(michelinDimsForPoint({ type: '纪念地' }), ['出片', '清净', '可达', '票价']);

assert.deepEqual(summarizeMemberRatings([]), { count: 0, overall: null, dims: {} });
const agg = summarizeMemberRatings([5, { 口味: 4, 性价比: 2 }, 'bad', null, { 口味: 6 }]);
assert.equal(agg.count, 2);
assert.equal(agg.overall, 4); // (5 + 3) / 2 = 4
assert.deepEqual(agg.dims, { 口味: 4, 性价比: 2 });

// 6) app-nav 链接只指向 8 页
const navSrc = readFileSync(resolve(root, 'src/shared/app-nav.js'), 'utf8');
assert(!navSrc.includes('friend.html') && !navSrc.includes('admin.html'));

console.log('P2-B 页面收敛 / PWA 安装项 / 静态轨退役契约通过');
