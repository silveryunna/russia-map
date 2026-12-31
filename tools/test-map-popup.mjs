#!/usr/bin/env node
// 地图点位详情与 CSP 回归门（V2 唯一详情卡版）
// 守护：图针点击统一进 onPointMarkerClick → 选点打卡模式优先 / 其余原地打开悬浮 PlaceCard；
//      点位主图针不再 bindPopup / 不再有 popupopen 转发路由 / 不调用 refreshMarkers 或移动地图；
//      旧 popupHtml / map-popup-taxonomy / window.__popupHtml__ 已彻底退役；代码无内联 on* 事件属性。
import { readFileSync } from 'node:fs';
import { readMapSourceBundle } from './map-source-bundle.mjs';

let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad++; };
const ok = (m) => console.log('✅ ' + m);
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

const mapJs = readMapSourceBundle();
const markersSrc = read('src/pages/map/map-markers-ops.js');
const listJs = read('src/pages/list.js');
const cardJs = read('src/client/ui/place-card.js') + '\n' + read('src/client/ui/place-sections/sections-core.js') + '\n' + read('src/client/ui/place-sections/sections-panels.js');

if (mapJs.includes('map-popup-taxonomy') || mapJs.includes('popupHtml') || mapJs.includes('__popupHtml__')) fail('旧 popupHtml / map-popup-taxonomy 仍残留在地图源码中');
else ok('旧 popupHtml 与 popupopen 分类/心得转发器已彻底退役');

const myLocStart = markersSrc.indexOf('  function drawMyLoc() {');
const myLocEnd = myLocStart >= 0 ? markersSrc.indexOf('\n  function ', myLocStart + 10) : -1;
const nonMyLocSrc = myLocStart >= 0 && myLocEnd > myLocStart ? markersSrc.slice(0, myLocStart) + markersSrc.slice(myLocEnd) : markersSrc;
if (/bindPopup\(/.test(nonMyLocSrc)) fail('点位主图针 map-markers-ops.js 仍绑定 Leaflet bindPopup（点位详情应只走唯一 BottomSheet）');
else ok('点位主图针不再 bindPopup（统一走 DetailPresenter 唯一详情卡）');

if (!/function onPointMarkerClick\(pid,\s*m\)[\s\S]{0,400}detailPresenter\.open\(p\)/.test(markersSrc)) fail('onPointMarkerClick 未直连 detailPresenter.open(p)');
else ok('图针点击函数 onPointMarkerClick 直连唯一详情卡');
if (!/onPointMarkerClick\(pid,\s*m\)[\s\S]{0,200}checkinArm[\s\S]{0,200}runArmedPick\(pid\)/.test(markersSrc)) fail('选点打卡模式未在打开详情前优先截获');
else ok('选点打卡模式优先截获图针点击，不误开详情');

const fnMatch = markersSrc.match(/function selectMarkerOnMap\([\s\S]*?\n[ \t]*\}/);
if (!fnMatch) fail('缺少 selectMarkerOnMap 函数');
else {
  const body = fnMatch[0];
  if (/setPopupContent\(|bindPopup\(|refreshMarkers\(|\.flyTo\(|\.panTo\(|\.setView\(/.test(body)) fail('selectMarkerOnMap 含弹窗改写/图层重建/移动视野调用');
  else ok('selectMarkerOnMap 只更新选中态，不重建图层、不移动视野');
}

if (/bindPopup\(/.test(cardJs)) fail('详情卡代码含 Leaflet bindPopup');
else ok('唯一详情卡不依赖 Leaflet popup');

for (const [name, code] of [['map bundle', mapJs], ['src/pages/list.js', listJs], ['place-card modules', cardJs]]) {
  if (/\son(click|change|error|input)=/i.test(code)) fail(`${name} 含内联 on* 事件属性（会被 CSP script-src 'self' 拦截）`);
  else ok(`${name} 无内联 on* 事件属性（符合 CSP）`);
}

const { buildCspContent } = await import('../src/domain/security/csp-policy.js');
const mapHtml = read('src/map.html');
if (!buildCspContent().includes("script-src 'self'")) fail('统一 CSP 策略未保持 script-src self');
else ok('统一 CSP script-src self 保持');
if (/http-equiv="Content-Security-Policy"/i.test(mapHtml)) fail('map.html 不得再手写私有 CSP meta（须由 vite unifiedCsp 单源注入）');
else ok('map.html 无私有 CSP 漂移（CSP 构建期单源注入）');

if (bad) { console.error(`\n${bad} 项详情卡/弹窗回归测试失败`); process.exit(1); }
console.log('\n地图唯一详情卡与 CSP 回归质量门通过');
