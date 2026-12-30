// 方案 A 刀2：地图 Lens 纯模型隔离性、3D 鼓面几何/吸附、OverlayStack 栈模型与装配守护
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  LENS_STORAGE_KEY, ALL_COUNTRY, ALL_CITY,
  countryOfPoint, sanitizeLensFilter, reduceLensFilter,
  lensActiveCount, lensDetailCount, createLensPredicate,
  loadLensFilter, saveLensFilter, countriesFromPoints, citiesFromPoints,
} from '../src/domain/map/lens-filter.js';
import {
  computeDrumCell, computeSnapDelta, wrapIndex, formatDrumLabel, DRUM_CELL_WIDTH, drumOffsetsForCount,
} from '../src/domain/map/drum-math.js';
import { createStackModel } from '../src/shared/ui/overlay-stack.js';
import { createCheckinArmMachine } from '../src/domain/map/checkin-arm.js';
import { FAN_ITEMS, resolveFanItemMeta } from '../src/shared/ui/expand-dock.js';
import { shellKeyForFile, SHELL_ROUTES } from '../src/shared/ui/shell-nav.js';

const read = (rel) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8');

// 1. 国家归一化与边界清洗
assert.equal(countryOfPoint({ country: 'KZ', city: '阿拉木图' }), '哈萨克斯坦');
assert.equal(countryOfPoint({ country: 'RU', city: '莫斯科' }), '俄罗斯');
assert.equal(countryOfPoint({ country: 'CN', city: '三亚' }), '中国');
assert.deepEqual(sanitizeLensFilter({ country: 1, groups: ['food', 'food', 3], done: 'bad' }), { country: ALL_COUNTRY, city: ALL_CITY, groups: ['food'], done: 'all' });

// 2. 切国家强制重置城市（杜绝「俄罗斯+三亚」脏组合）
let s = reduceLensFilter(undefined, { type: 'set-country', country: '中国' });
s = reduceLensFilter(s, { type: 'set-city', city: '三亚' });
assert.equal(lensActiveCount(s), 2);
s = reduceLensFilter(s, { type: 'set-country', country: '俄罗斯' });
assert.equal(s.city, ALL_CITY, '切国家必须重置城市');
assert.equal(lensDetailCount(s), 0);
s = reduceLensFilter(s, { type: 'toggle-group', group: 'food' });
s = reduceLensFilter(s, { type: 'set-done', done: 'done' });
assert.equal(lensActiveCount(s), 3);
assert.equal(lensDetailCount(s), 2, '更多筛选角标只计分类与打卡维数');
const coupled = reduceLensFilter(reduceLensFilter(undefined, { type: 'reset' }), { type: 'set-city', city: '阿拉木图' });
assert.equal(coupled.country, '哈萨克斯坦', '拨到具体城市必须同步咬合所属国家鼓');

// 3. 谓词：国家/城市/分类组/打卡三态
const p1 = { id: 'a', city: '莫斯科', country: 'RU' };
const p2 = { id: 'b', city: '三亚', country: '中国' };
const pts = [p1, p2];
const visitedIds = new Set(['b']);
const pred = createLensPredicate({ country: '中国', city: ALL_CITY, groups: ['food'], done: 'done' }, {
  groupOfPoint: (p) => (p.id === 'b' ? 'food' : 'sight'),
  isVisited: (p) => visitedIds.has(p.id),
});
assert.equal(pred(p1), false);
assert.equal(pred(p2), true);
assert.deepEqual(countriesFromPoints(pts), [ALL_COUNTRY, '中国', '俄罗斯']);
assert.ok(citiesFromPoints(pts, '中国').includes('三亚') && !citiesFromPoints(pts, '中国').includes('莫斯科'));

// 4. 本机存储隔离：只写 map.filter.v1，绝不触碰任何 Prefs/云键
const writes = [];
const mem = new Map();
const fakeStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => { writes.push(k); mem.set(k, v); } };
saveLensFilter(fakeStorage, s);
assert.deepEqual(writes, [LENS_STORAGE_KEY]);
assert.deepEqual(loadLensFilter(fakeStorage), sanitizeLensFilter(s));
assert.equal(LENS_STORAGE_KEY, 'map.filter.v1');

// 5. 3D 鼓面几何与吸附符号：居中格中心 x=0；左滑取下一项 delta>0；字心居中偏移为负半宽
const c0 = computeDrumCell('city', 0);
assert.equal(c0.x, 0);
assert.equal(c0.z, 0);
assert.equal(c0.isCenter, true);
assert.ok(computeDrumCell('city', 1).x > 0);
assert.equal(computeSnapDelta(-46, 'city'), 1);
assert.equal(computeSnapDelta(46, 'country'), -1);
assert.equal(computeSnapDelta(-5, 'city'), 0, '微动松手回弹原格');
assert.equal(wrapIndex(-1, 5), 4);
assert.ok(formatDrumLabel('大诺夫哥罗德').length <= 4);
assert.equal(formatDrumLabel(ALL_CITY), '全部');
assert.ok(DRUM_CELL_WIDTH.city % 2 === 0, '字格宽为偶数保证 margin-left 精确半宽对针');
assert.deepEqual(drumOffsetsForCount(2), [0]);
assert.deepEqual(drumOffsetsForCount(3), [-1, 0, 1]);
assert.equal(new Set(drumOffsetsForCount(2)).size, 1);

// 6. 栈模型 LIFO：同 id 重开置顶多实例唯一，remove/closeTop 顺序正确
const m = createStackModel();
m.push({ id: 'lens', modal: false });
m.push({ id: 'fan', modal: true });
m.push({ id: 'lens', modal: false });
assert.deepEqual(m.list().map((x) => x.id), ['fan', 'lens']);
assert.equal(m.top().id, 'lens');
assert.equal(m.remove('fan'), true);
assert.equal(m.remove('fan'), false);

// 7. 展开工具栈权限元数据与跨页路由白名单
assert.deepEqual(FAN_ITEMS.map((x) => x.id), ['checkin', 'note', 'gpx', 'photo']);
assert.equal(resolveFanItemMeta('photo', { isMember: false }).hintOnly, true);
assert.equal(resolveFanItemMeta('photo', { isMember: true }).hintOnly, false);
assert.equal(shellKeyForFile('/today.html'), 'plan');
assert.equal(shellKeyForFile('/plan.html'), 'plan');
assert.equal(shellKeyForFile('/map.html'), 'map');
for (const href of Object.values(SHELL_ROUTES)) assert.ok(!href.includes('friend') && !href.includes('admin'));

// 8. 装配静态守护：旧 mobile-dock 删除、地图无旧 import、Lens 键零侵入 Prefs 云模型、禁压区更新
import { readMapSourceBundle } from './map-source-bundle.mjs';
const mapJs = readMapSourceBundle();
assert.ok(!mapJs.includes('mobile-dock'), 'map.js 不得再引用旧 mobile-dock');
assert.ok(mapJs.includes('mountMapMobileShell'), 'map.js 必须装配新地图移动壳');
assert.ok(!existsSync(new URL('../src/pages/map/mobile-dock.js', import.meta.url)), '旧 mobile-dock.js 已删除');
assert.ok(!existsSync(new URL('../src/pages/map/mobile-dock.css', import.meta.url)), '旧 mobile-dock.css 已删除');
for (const rel of ['src/shared/prefs/service.js', 'src/domain/prefs/model.js', 'server/sync/extra-adapters.js']) {
  assert.ok(!read(rel).includes(LENS_STORAGE_KEY), `${rel} 不得读写本机地图筛选键（不上云）`);
}
const stackSrc = read('src/shared/ui/overlay-stack.js');
assert.ok(stackSrc.includes('onBeforeClose'), 'OverlayStack 必须支持详情层优先拦截关闭钩子');
assert.ok(!read('src/shared/ui/overlay-stack.js').includes("import '@capacitor"), '禁止静态 import @capacitor');
assert.ok(read('src/pages/map/layout-arbiter.js').includes('.mc-top-root'), 'LayoutArbiter 必须把新顶头纳入小卡禁压扫描');


// 9. 一次选点打卡模式：幂等进入/退出、理由透传；打卡写入口唯一收敛 visitRepo.toggle
{
  const arm = createCheckinArmMachine();
  const ev = [];
  arm.subscribe((a, r) => ev.push(`${a}:${r}`));
  assert.equal(arm.disarm(), false);
  assert.equal(arm.arm(), true);
  assert.equal(arm.arm(), false);
  assert.equal(arm.isArmed(), true);
  assert.equal(arm.disarm('picked'), true);
  assert.deepEqual(ev, ['true:arm', 'false:picked']);
  assert.ok(mapJs.includes('async function toggleVisitById(id)') && (mapJs.includes('await visitRepo.toggle(id)') || mapJs.includes('await ctx.visitRepo.toggle(id)')));
  assert.ok((mapJs.match(/visitRepo\.toggle\(/g) || []).length === 1, 'map.js 内 visitRepo.toggle 只能由统一函数调用一次');
  assert.ok(!/setItem\(['"]travel-checkin-v2/.test(mapJs), '禁止直写旧打卡键');
  const dp = read('src/client/ui/detail-presenter.js');
  const pc = read('src/client/ui/place-card.js');
  assert.ok(dp.includes('onToggleVisit') && pc.includes('data-pc-visit') && pc.includes('onToggleVisit(statePoint.id)'), '详情面板（PlaceCard）必须提供真实打卡按钮并走注入的统一 onToggleVisit');
}
console.log('✅ test-map-lens-overlay 选点打卡模式守护通过');

const shellSrc = read('src/pages/map/lens/mobile-shell.js');
assert.ok(shellSrc.includes("id: 'mc-gpx-actions'") && shellSrc.includes('data-gpx-native-recorder') && shellSrc.includes('data-gpx-file'), 'GPX 胶囊必须打开三选一面板并精准定位原生记录/导入锚点');
console.log('✅ test-map-lens-overlay 全部通过');
