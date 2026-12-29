#!/usr/bin/env node
// 地图弹窗与 CSP 内联事件回归门（2026-12-28 手机实测 bug 修复守护）
// 历史 bug：marker click 调 refreshMarkers() 销毁 marker，且循环里 map.hasLayer(g) 恒为 false，
// 导致点位变成选中样式但弹窗永远打不开。另弹窗复制按钮内联 onclick 被 CSP script-src 'self' 拦截。
import { readFileSync, readdirSync, existsSync } from 'node:fs';

let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad++; };
const ok = (m) => console.log('✅ ' + m);
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

import { readMapSourceBundle } from './map-source-bundle.mjs';
const mapJs = readMapSourceBundle();
// R0：图针绑定未来可迁入 src/map-core/ 增量图层模块，静态契约扫描合并读取候选实现文件，不再锁死单文件与 lambda 字面量
const coreDir = new URL('../src/map-core/', import.meta.url);
const coreSrc = existsSync(coreDir) ? readdirSync(coreDir).filter((f) => f.endsWith('.js')).map((f) => read('src/map-core/' + f)).join('\n') : '';
const markerImplSrc = mapJs + '\n' + coreSrc;
const listJs = read('src/pages/list.js');

if (!/\.on\(['"]click['"],[\s\S]{0,160}selectMarkerOnMap\(p\.id,\s*m\)/.test(markerImplSrc)) fail('地图点位 click 未接入 selectMarkerOnMap（允许包装函数或迁入 map-core 模块，真实点击行为由 behavior-contract-test 守护）');
else ok('地图点位 click 统一走 selectMarkerOnMap');

const fnMatch = markerImplSrc.match(/(?:async )?function selectMarkerOnMap\([\s\S]*?\n[ \t]*\}/);
if (!fnMatch) fail('缺少 selectMarkerOnMap 函数');
else {
  const body = fnMatch[0];
  if (/setPopupContent\(|bindPopup\(/.test(body)) fail('selectMarkerOnMap 重写弹窗内容（会抹掉 popupopen 绑定的按钮与心得 DOM）');
  else ok('selectMarkerOnMap 不重写弹窗 DOM（保留 popupopen 已绑定的按钮与心得容器）');
  if (/refreshMarkers\(|\.flyTo\(|\.panTo\(|\.setView\(|zoomToShowLayer/.test(body)) fail('selectMarkerOnMap 含重建图层或移动视野调用');
  else ok('selectMarkerOnMap 不重建图层、不移动地图视野（autoPan:false）');
}

if (!mapJs.includes('autoPan: false')) fail('地图弹窗未设置 autoPan:false');
else ok('弹窗保持 autoPan:false（不因弹窗自动平移地图）');

for (const [name, code] of [['src/pages/map.js', mapJs], ['src/pages/list.js', listJs]]) {
  if (/\son(click|change|error|input)=/i.test(code)) fail(`${name} 含内联 on* 事件属性（会被 CSP script-src 'self' 拦截）`);
  else ok(`${name} 无内联 on* 事件属性（符合 CSP）`);
}
if (mapJs.includes('data-copy-en') && mapJs.includes('bindPopupButtons')) ok('弹窗复制按钮使用 data-copy-en + popupopen 事件绑定');
else fail('弹窗复制按钮未改用事件监听');

if (bad) { console.error(`\n${bad} 项地图弹窗回归测试失败`); process.exit(1); }
console.log('\n地图弹窗回归质量门通过');
