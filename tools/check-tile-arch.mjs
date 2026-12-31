#!/usr/bin/env node
// 瓦片与图层架构防退化 lint 门（进 npm test；思想借鉴 TREK 的离线核心层 lint，代码完全原创自写）：
//  1) 主地图目录内只能由 BasemapController（layers.js）通过 OfflineTileLayer 建底图图层，禁任何 L.tileLayer( 直建与全局图层变量；
//  2) 前端页面/客户端代码禁硬编码 /tdt/DataServer 路径（URL 单源在 domain 目录生成）；
//  3) 所有 src/*.html 禁手写私有 CSP meta（构建期 unifiedCsp 单源注入）；
//  4) SW 退出瓦片拦截与瓦片缓存；原生 NiumaWebViewClient 零在线瓦片网络代理、零 200 假透明像素；
//  5) 许可证红线：不引入 AGPL(TREK) 或 LGPL(leaflet.offline) 源码/依赖。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad += 1; };
const ok = (m) => console.log('✅ ' + m);

// 1) 主地图目录图层单一所有者
{
  const mapDir = join(ROOT, 'src/pages/map');
  const files = readdirSync(mapDir).filter((f) => f.endsWith('.js'));
  const viol = [];
  for (const f of files) {
    const code = stripComments(read(`src/pages/map/${f}`));
    if (/\bL\.tileLayer\s*\(/.test(code)) viol.push(`${f}: 私调 L.tileLayer()`);
    if (/\bwindow\.__(worldBase|osmDeLayer|esriStreetLayer|esriTopoLayer)__/.test(code)) viol.push(`${f}: 写全局底图变量`);
  }
  if (viol.length) fail('主地图目录违反图层单一所有者：' + viol.join('；'));
  else ok('主地图目录零 L.tileLayer() 私建与全局底图变量（全走 BasemapController + OfflineTileLayer）');
}

// 2) 天地图 URL 单源
{
  const hits = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.js')) {
        const code = stripComments(readFileSync(p, 'utf8'));
        if (code.includes('/tdt/DataServer')) hits.push(p.slice(ROOT.length + 1).replace(/\\/g, '/'));
      }
    }
  };
  walk(join(ROOT, 'src/pages'));
  walk(join(ROOT, 'src/client'));
  if (hits.length) fail('页面/客户端代码硬编码 /tdt/DataServer（必须经 BasemapCatalog/tile-grid 生成）：' + hits.join(', '));
  else ok('天地图 URL 只在 domain 单源生成，页面/客户端无硬编码 /tdt/DataServer');
}

// 3) HTML 无私有 CSP 漂移
{
  const badHtml = readdirSync(join(ROOT, 'src')).filter((f) => f.endsWith('.html')).filter((f) => read(`src/${f}`).includes('Content-Security-Policy'));
  if (badHtml.length) fail('HTML 手写私有 CSP meta（须由 vite unifiedCsp 单源注入）：' + badHtml.join(', '));
  else ok('全部 src/*.html 无手写 CSP meta，CSP 由构建期单源注入');
}

// 4) SW 与原生拦截器退出在线瓦片网络业务
{
  const sw = read('sw.js');
  if (sw.includes('isTileUrl') || sw.includes('trip-tile-precache')) fail('sw.js 仍含瓦片拦截或 trip-tile-precache 代码');
  else ok('SW 无瓦片拦截与 trip-tile-precache 下载器');

  const wv = stripComments(read('android/app/src/main/java/art/julyyunna/niuma/NiumaWebViewClient.java'));
  if (/webrd|gtimg|openstreetmap\.de|resolveForWebView|TRANSPARENT_PNG|startsWith\("tdt:"\)/.test(wv)) {
    fail('NiumaWebViewClient 仍代理在线公网瓦片或返回假像素');
  } else ok('原生 NiumaWebViewClient 只提供 tiles.niuma.local 本地库流式读图，零在线瓦片代理');
}

// 5) 许可证红线
{
  const pkg = read('package.json');
  if (/leaflet\.offline|@allartk|\btrek\b/i.test(pkg)) fail('package.json 引入了 AGPL/LGPL 地图参考依赖');
  const third = read('THIRD-PARTY.md');
  if (!existsSync(join(ROOT, 'THIRD-PARTY.md')) || third.length < 100) fail('THIRD-PARTY.md 缺失');
  else ok('许可证依赖检查通过（未引入 TREK/leaflet.offline 包）');
}

if (bad) { console.error(`\n瓦片架构防退化门失败 ${bad} 项`); process.exit(1); }
console.log('\n瓦片与图层架构防退化门全部通过');
