#!/usr/bin/env node
// 「终末地风主题模型 + 点位小卡自适应副行与排布」纯函数回归门
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LEMON_RGB, PURE_RGB, INK_RGB, THEME_PRESETS, defaultTheme, themeFromPreset,
  sanitizeTheme, parseStoredTheme, signalRgbForTheme, resolveSignalStyle,
  contrastRatio, gridOpacityForTheme, readMiniCardsFlag, formatMiniCardsFlag,
} from '../src/domain/theme/model.js';
import {
  resolveSubline, scoreFromRatings, layoutMiniCards, rectsOverlap,
} from '../src/domain/map/callout.js';

let n = 0;
const ok = (msg) => { n++; console.log('✅ ' + msg); };
const hex = (rgb) => '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

// 1) 预设精确色值与黑字对比度
assert.equal(hex(LEMON_RGB), '#DFF200');
assert.equal(hex(PURE_RGB), '#FCEB00');
assert.equal(hex(signalRgbForTheme(defaultTheme())), '#DFF200');
assert.equal(hex(signalRgbForTheme(themeFromPreset('pure'))), '#FCEB00');
for (const p of THEME_PRESETS) assert.ok(p.contrast > 14, `${p.label} 黑字对比度应 >14`);
assert.ok(resolveSignalStyle(themeFromPreset('pure')).ok);
assert.ok(contrastRatio(PURE_RGB, [255, 255, 255]) < 1.5, '黄底压白字对比度极低，绝不能反白');
ok('柠檬/纯黄预设色值精确，黑字对比度 >14:1 且白字反白风险有回归护栏');

// 2) 冷暖插值与脏数据清洗
const end0 = { ...themeFromPreset('lemon'), preset: 'custom', params: { ...defaultTheme().params, yellowWarmth: 0 } };
const end100 = { ...defaultTheme(), preset: 'custom', params: { ...defaultTheme().params, yellowWarmth: 100 } };
assert.equal(hex(signalRgbForTheme(end0)), '#DFF200');
assert.equal(hex(signalRgbForTheme(end100)), '#FCEB00');
const mid = signalRgbForTheme({ ...defaultTheme(), preset: 'custom', params: { ...defaultTheme().params, yellowWarmth: 50 } });
assert.ok(mid.every((v) => Number.isInteger(v) && v >= 0 && v <= 255));
assert.ok(contrastRatio(mid, INK_RGB) >= 7);

const dirty = sanitizeTheme({ preset: 'evil', params: { yellowWarmth: 999, paperTone: -20, gridStrength: 'x', cardTopBand: 'yes' }, sublineMode: 'bad' });
assert.equal(dirty.preset, 'lemon');
assert.equal(dirty.params.yellowWarmth, 0);
assert.equal(dirty.params.paperTone, 0);
assert.equal(dirty.params.gridStrength, 50);
assert.equal(dirty.params.cardTopBand, true);
assert.equal(dirty.sublineMode, 'smart');
assert.deepEqual(parseStoredTheme('{broken json'), defaultTheme());
assert.equal(gridOpacityForTheme(themeFromPreset('pure')), gridOpacityForTheme(themeFromPreset('lemon')));
assert.equal(readMiniCardsFlag(formatMiniCardsFlag(true)), true);
assert.equal(readMiniCardsFlag(formatMiniCardsFlag(false)), false);
ok('custom 冷暖两端锁精确预设色，非法 preset/越界数值/坏 JSON 全部安全回退');

// 3) 评分解析口径
assert.equal(scoreFromRatings({ ratings: [{ src: '携程', score: 4.8, count: 3 }] }), null, '点评数不足不算有效分');
assert.equal(scoreFromRatings({ ratings: [{ src: '大众点评', score: 4.7, count: 5 }] }), 4.7);
assert.equal(scoreFromRatings({ ratings: [{ src: '站长', overall: 4.6, dims: { 出片: 5 } }] }), 4.6);
assert.equal(scoreFromRatings({ ratings: [{ src: '小红书', verdict: '推荐' }] }), null, '文字 verdict 不当数字分');
ok('评分提取与平台门槛一致，文字推荐与低样本分不冒充分数');

// 4) 自适应副行：无评分绝不凑假星
const pBase = { name: '测试点', type: '海岸景观', highlight: '临海栈道尽头，日落前四十分钟最好看。第二句忽略', tags: ['日落观景', '礁石', '重复', '日落观景'] };
assert.equal(resolveSubline({ ...pBase, shortNote: '退潮能走到礁石滩' }, 'smart', { rating: 4.8 }), '退潮能走到礁石滩');
assert.equal(resolveSubline(pBase, 'smart', { rating: 4.8 }), '4.8分 · 日落观景 · 礁石');
assert.equal(resolveSubline(pBase, 'smart', { rating: null }), '日落观景 · 礁石');
assert.equal(resolveSubline({ ...pBase, tags: [] }, 'smart', { rating: null }), '临海栈道尽头，日落前四十分钟最好看');
assert.equal(resolveSubline({ type: '补给站', tags: [] }, 'smart', { rating: null, distanceMeters: 1800, categoryLabel: '饮水补给' }), '饮水补给 · 1.8 km');
assert.equal(resolveSubline(pBase, 'tags', { rating: 4.8 }), '日落观景 · 礁石');
assert.equal(resolveSubline(pBase, 'score', { rating: 4.8, distanceMeters: 1500 }), '4.8分 · 1.5 km');
assert.equal(resolveSubline(pBase, 'score', { rating: null }), '日落观景 · 礁石');
for (const mode of ['smart', 'tags', 'score', 'invalid']) {
  const s = resolveSubline({ type: '点位' }, mode, {});
  assert.ok(!s.includes('★') && !s.includes('☆'), '无评分模式不得出现星号');
  assert.ok(!s.includes('undefined') && !s.includes('null') && !s.includes('NaN'));
}
ok('副行覆盖短签/评分关键词混排/纯关键词/一句话亮点/元信息兜底，无评分零假星');

// 5) 排布纯模型：上限、排除矩形、不互叠、选中去优先、确定性
const excl = [{ left: 0, top: 0, right: 390, bottom: 110 }];
const cands = Array.from({ length: 36 }, (_, i) => ({ id: 'p' + i, x: 40 + (i % 6) * 58, y: 118 + Math.floor(i / 6) * 42, priority: i % 3 }));
const layOpts = { width: 390, height: 640, cardWidth: 172, cardHeight: 52, maxCount: 4, selectedId: 'p20', exclusions: excl, candidates: cands };
const placed = layoutMiniCards(layOpts);
assert.ok(placed.length > 0 && placed.length <= 4);
assert.ok(placed.some((b) => b.id === 'p20'), '选中点位应优先铺出');
for (const b of placed) {
  assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 390 && b.y + b.h <= 640, '小卡不得越出地图容器');
  assert.ok(!rectsOverlap(b, excl[0], 0), '小卡不得压 HUD 排除矩形');
}
for (let i = 0; i < placed.length; i++) {
  for (let j = i + 1; j < placed.length; j++) assert.ok(!rectsOverlap(placed[i], placed[j], 0), '小卡之间不得重叠');
  assert.ok(Number.isFinite(bVal(placed[i].lineX1)) && Number.isFinite(bVal(placed[i].lineY2)), '引线坐标有限');
}
function bVal(v) { return v; }
assert.deepEqual(layoutMiniCards(layOpts), placed, '相同输入必须得到完全相同的排布');
assert.deepEqual(layoutMiniCards({ ...layOpts, width: 100 }), [], '容器比卡窄时宁可不铺卡');
assert.deepEqual(layoutMiniCards({ ...layOpts, maxCount: 0 }), [], 'maxCount=0 不铺卡');
// 邻针禁压：所有可见针点的 38×38 占位框不得被其它卡片覆盖
const pins = cands.map((c) => ({ id: c.id, x: c.x, y: c.y }));
const placedPins = layoutMiniCards({ ...layOpts, pins });
for (const b of placedPins) {
  for (const pr of pins) {
    if (pr.id === b.id) continue;
    const prBox = { left: pr.x - 19, top: pr.y - 19, right: pr.x + 19, bottom: pr.y + 19 };
    assert.ok(!rectsOverlap(b, prBox, 0), '小卡不得遮挡其它信标针');
  }
}
ok('排布满足上限、排除区零压盖、卡片零互叠、选中优先与确定性');

// 6) 边界静态守护：偏好零上云、小卡不重建 marker 不移视野
const rt = readFileSync(new URL('../src/shared/theme/runtime.js', import.meta.url), 'utf8');
assert.ok(!rt.includes('/api/') && !rt.includes('fetch('), '主题运行时不得发任何网络请求');
const mc = readFileSync(new URL('../src/pages/map/mini-cards.js', import.meta.url), 'utf8');
assert.ok(!mc.includes('refreshMarkers(') && !mc.includes('setPopupContent') && !mc.includes('.flyTo('), '小卡控制器不得重建图层或改弹窗/视野');
assert.ok(!/\son(click|change|error|input)=/i.test(mc), '小卡控制器不得写内联 on* 事件（CSP）');
ok('主题偏好纯本机零网络请求，小卡不碰 marker 重建/弹窗重写/视野移动');

console.log(`\n终末地主题与小卡纯模型回归全部通过（${n} 组断言）`);
