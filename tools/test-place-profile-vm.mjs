#!/usr/bin/env node
// 唯一详情卡纯领域层与 Section 插件预设质量门（进 npm test）：
// - FieldSpec 字段 key 唯一、placements 合法；
// - buildPointProfileVM 档案格字段（开放/停留/票价/坐标）各至多一项不重复（根绝 116 点票价重复显示事故）；
// - 文案与格式化：票价 unknown 不占位、开放 unknown 提示未核实不冒充全天、分类兜底不外露；
// - 导航纯函数：国内默认高德（GCJ 坐标单次转换，与 nav.amapNav 一致）、俄罗斯默认 Yandex、其它默认 Google；次级链接不与主按钮文案重复；
// - Section 注册表与 CARD_PRESETS 完整无重复；note 绝对图片 URL 与原生虚拟源 URL 生成器分流正确。
import assert from 'node:assert/strict';
import { FIELD_SPECS } from '../src/domain/place/place-schema.js';
import { formatOpenCalendarBrief } from '../src/domain/place/format-fields.js';
import { navLinks, navHref, mapAppLaunchFor, secondaryNavLinks } from '../src/domain/place/navigation.js';
import { buildPointProfileVM } from '../src/domain/place/profile-vm.js';
import { wgs2gcj } from '../src/domain/geo/coords.js';
import { SECTION_REGISTRY, CARD_PRESETS, validatePresets } from '../src/client/ui/place-sections/registry.js';
import { photoImageUrl, photoMarkdownSnippet, PHOTO_SERVER_ORIGIN } from '../src/client/media/photo-url.js';

const keys = FIELD_SPECS.map((f) => f.key);
assert.equal(new Set(keys).size, keys.length, 'FieldSpec key 必须唯一');
assert.deepEqual(validatePresets(SECTION_REGISTRY, CARD_PRESETS), [], 'CARD_PRESETS 必须全部注册且同预设不重复');
assert.ok(CARD_PRESETS.detail.includes('media') && CARD_PRESETS.detail.includes('taxonomy'), '默认详情卡预设包含照片区与内嵌分类区');

// 带票价与开放日历的典型点位：副标题、meta 格字段 key 唯一且票价只出现一次
const sample = {
  id: 'p_t1', name: '测试旅馆', name_en: 'Test Hotel', city: '三亚', type: '酒店',
  highlight: '这是一段完整介绍正文，包含历史与看点。', note: '地铁 1 号线直达，步行 5 分钟。',
  ticket: '成人票 120 元', estimatedDuration: 90, tags: ['酒店/旅馆', '海景'],
  openCalendar: { days: 'Tu-Su', closed: ['Mo'], open: '09:00', close: '18:00' },
  lat: 18.25, lon: 109.5, confidence: 100, categoryId: 'stay.hotel',
};
const vm = buildPointProfileVM({ point: sample, loggedIn: true });
assert.equal(vm.highlight, sample.highlight, '完整介绍正文原样进入视图模型');
assert.equal(vm.note, sample.note, '备注交通原样进入视图模型');
const metaKeys = vm.metaItems.map((x) => x.key);
assert.equal(new Set(metaKeys).size, metaKeys.length, 'meta 格字段 key 不重复');
const ticketCount = vm.metaItems.filter((x) => x.key === 'ticket').length;
assert.equal(ticketCount, 1, '票价在档案格只出现一次');
assert.ok(!vm.subtitleText.includes('120'), '副标题不再重复拼票价');
const ticketInMeta = vm.metaItems.find((x) => x.key === 'ticket');
assert.equal(ticketInMeta.label, '票价');

// 5A+5B 停留时长未人工实证小字标注：durationBasis !== 'measured' 一律带 subText「（未核实）」，measured 不带
const durDefault = vm.metaItems.find((x) => x.key === 'estimatedDuration');
assert.equal(durDefault.text, '90 分钟');
assert.equal(durDefault.subText, '（未核实）', '缺省 durationBasis 属未实证，必须带小字（未核实）');
const durEstimate = buildPointProfileVM({ point: { ...sample, durationBasis: 'estimate' } }).metaItems.find((x) => x.key === 'estimatedDuration');
assert.equal(durEstimate.subText, '（未核实）', 'estimate 估算停留必须标（未核实）');
const durMeasured = buildPointProfileVM({ point: { ...sample, durationBasis: 'measured' } }).metaItems.find((x) => x.key === 'estimatedDuration');
assert.ok(!durMeasured.subText, 'measured 人工实证停留不标未核实');
const noDur = buildPointProfileVM({ point: { ...sample, estimatedDuration: null } }).metaItems.find((x) => x.key === 'estimatedDuration');
assert.equal(noDur, undefined, '无停留时长值不占位');

// ticket=unknown 时不出现票价项，openCalendar=unknown 显示未核实而非全天开放
const vmUnknown = buildPointProfileVM({ point: { ...sample, ticket: 'unknown', openCalendar: 'unknown' } });
assert.equal(vmUnknown.metaItems.filter((x) => x.key === 'ticket').length, 0, '票价 unknown 不占位');
const openMeta = vmUnknown.metaItems.find((x) => x.key === 'openCalendar');
assert.ok(openMeta.muted && openMeta.text.includes('未核实'), '开放时间 unknown 明确提示未核实');
assert.equal(formatOpenCalendarBrief('unknown'), '');
assert.equal(formatOpenCalendarBrief({ days: 'Tu,We,Th,Fr,Sa,Su', closed: ['Mo'], open: '10:00', close: '20:00' }), '周二至周日 10:00–20:00');

// 导航默认与坐标单次转换
const amapLinks = navLinks(sample);
const mainNavCn = navHref(sample, amapLinks);
assert.equal(mainNavCn.appKey, 'amap');
assert.ok(mainNavCn.label.includes('高德'), '国内默认高德');
const launchCn = mapAppLaunchFor(sample);
const [expGlat, expGlon] = wgs2gcj(sample.lat, sample.lon);
assert.equal(launchCn.packageName, 'com.autonavi.minimap');
assert.ok(launchCn.schemeUrl.includes(`dlat=${expGlat}`) && launchCn.schemeUrl.includes(`dlon=${expGlon}`), '高德拉起 URI 坐标等于 wgs2gcj 单次转换结果');

const ruPoint = { ...sample, city: '莫斯科', region: 'ru' };
assert.equal(navHref(ruPoint, navLinks(ruPoint)).appKey, 'yandex', '俄罗斯默认 Yandex');
assert.equal(mapAppLaunchFor(ruPoint).packageName, 'ru.yandex.yandexmaps');
const frPoint = { ...sample, city: '巴黎', country: '法国' };
assert.equal(navHref(frPoint, navLinks(frPoint)).appKey, 'google', '其它地区默认 Google');

const secLabels = secondaryNavLinks(sample).map((l) => l.label);
assert.ok(!secLabels.includes('高德导航'), '次级链接不与主导航按钮重复');

// 图片 URL 工厂：网页固定路径 vs 原生虚拟源；笔记插图为主域永久固定绝对 URL
assert.equal(photoImageUrl('abc', 'thumb', { localBundle: false }), '/api/v1/photos/abc/image?size=thumb');
assert.equal(photoImageUrl('abc', 'view', { localBundle: true }), '/api/v1/photos/abc/image?size=view');
assert.equal(photoMarkdownSnippet('abc'), '![照片](/api/v1/photos/abc/image?size=view)', '笔记插图存同源相对路径：网页同源 Cookie、本地包原生拦截 Bearer 拉流，不焊死域名');
assert.ok(!photoMarkdownSnippet('abc').includes('sig=') && !photoMarkdownSnippet('abc').includes('exp='), '插图 URL 不含过期签名参数');

console.log('✅ 详情卡 FieldSpec/ProfileVM/Section 预设与导航图片 URL 纯函数测试全部通过');
