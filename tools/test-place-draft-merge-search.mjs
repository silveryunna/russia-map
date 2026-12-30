#!/usr/bin/env node
// PlaceDraft 归一与来源归属、统一校验、软去重与非破坏刷新、统一搜索、聚合坐标缓存更新专项测试（进 npm test）
import assert from 'node:assert/strict';
import { normalizePlaceDraft, partitionDraftForSources, parseCoordinatePairText } from '../src/domain/place/place-draft.js';
import { validatePlaceDraft } from '../src/domain/place/place-validator.js';
import { findDuplicateCandidates, mergePairKey, planNonDestructiveMerge, stableValueHash, haversineMeters } from '../src/domain/place/place-merge.js';
import { searchPlaces } from '../src/domain/place/search-places.js';
import { createPlaceDirectory } from '../src/shared/place-directory.js';
import { gcj2wgs } from '../src/domain/geo/coords.js';
import { createClusterEngine } from '../src/domain/map/cluster-engine.js';

// 1) PlaceDraft 极简输入归一（咖啡馆 → 餐饮/food.dining、默认未核实时长、国家/板块）
const min1 = normalizePlaceDraft({ name: ' 六星街咖啡馆 ', city: '伊宁', lat: 43.92, lon: 81.32, type: '咖啡馆' });
assert.equal(min1.draft.name, '六星街咖啡馆');
assert.equal(min1.draft.type, '餐饮');
assert.equal(min1.draft.categoryId, 'food.dining');
assert.equal(min1.draft.country, '中国');
assert.equal(min1.draft.region, 'cn');
assert.equal(min1.draft.durationBasis, 'estimate');
assert.ok(Number.isInteger(min1.draft.estimatedDuration) && min1.draft.estimatedDuration > 0);
assert.equal(min1.draft.cluster, '独立点位');

// 只给合法 categoryId 没给 type 时从分类反推受控 type
const min2 = normalizePlaceDraft({ name: '某博物馆', city: '莫斯科', lat: 55.75, lon: 37.61, categoryId: 'culture.museum' });
assert.equal(min2.draft.type, '博物馆');
assert.equal(min2.draft.categoryId, 'culture.museum');

// GCJ-02 自动转 WGS84（只转一次）
const gLat = 39.908, gLon = 116.397;
const [wLat, wLon] = gcj2wgs(gLat, gLon);
const gcjDraft = normalizePlaceDraft({ name: '测试', city: '北京', lat: gLat, lon: gLon, datum: 'gcj02' });
assert.ok(Math.abs(gcjDraft.draft.lat - wLat) < 1e-5 && Math.abs(gcjDraft.draft.lon - wLon) < 1e-5);
assert.equal(gcjDraft.draft.coordsConvertedFrom, 'gcj02');

// 坐标对字符串解析
assert.deepEqual(parseCoordinatePairText('55.75124, 37.61842'), { lat: 55.75124, lon: 37.61842 });

// 显式人工实测时长保留 measured
const measured = normalizePlaceDraft({ name: '实测点', city: '莫斯科', lat: 55.75, lon: 37.6, estimatedDuration: 50, durationBasis: 'measured' });
assert.equal(measured.draft.durationBasis, 'measured');

// 2) 账本归属划分：账本已管理 duration 才剥离 base estimatedDuration 并写 ledgerValues.duration
const baseKeep = partitionDraftForSources({ estimatedDuration: 60, name: 'A' }, { pointId: 'p900', existingFactKeys: new Set() });
assert.equal(baseKeep.baseFields.estimatedDuration, 60);
assert.deepEqual(baseKeep.ledgerValues, {});
const baseLedger = partitionDraftForSources({ estimatedDuration: 75, name_local: 'Тест' }, { pointId: 'p900', existingFactKeys: new Set(['p900|duration']) });
assert.equal(baseLedger.baseFields.estimatedDuration, undefined);
assert.equal(baseLedger.ledgerValues.duration, 75);

// 3) 统一校验：同名不硬错、p1000 合法；坏坐标/坏分类报错
const vOk = validatePlaceDraft({ id: 'p1000', name: '人民公园', city: '北京', lat: 39.9, lon: 116.4, categoryId: 'nature.park', type: '公园自然' });
assert.equal(vOk.ok, true, 'p1000 与合法分类通过');
const vDupName = validatePlaceDraft({ name: '红场', city: '莫斯科', lat: 55.75, lon: 37.6 }, { existingPoints: [{ id: 'p001', name: '红场' }] });
assert.equal(vDupName.ok, true, 'name 全局不再硬禁重，同名允许进入软确认流程');
const vBad = validatePlaceDraft({ name: '', city: '', lat: 200, lon: 10, categoryId: 'not.a.cat', url: 'javascript:1' });
assert.equal(vBad.ok, false);
assert.ok(vBad.errors.some((e) => e.field === 'name') && vBad.errors.some((e) => e.field === 'lat') && vBad.errors.some((e) => e.field === 'url'));

// 4) 去重：externalRefs 优先（改名且距离远也算重复）、忽略配对持久化键、软确认候选
const existing = [
  { id: 'p100', name: '老名字', city: '伊宁', lat: 43.0, lon: 81.0, externalRefs: { amap: 'B0FF123' } },
  { id: 'p101', name: '同名咖啡馆', city: '伊宁', lat: 43.92, lon: 81.32 },
];
const byExt = findDuplicateCandidates({ name: '全新名字', lat: 50.0, lon: 30.0, externalRefs: { amap: 'B0FF123' } }, existing);
assert.equal(byExt.length, 1);
assert.equal(byExt[0].reason, 'external_id');
const near = findDuplicateCandidates({ name: '同名咖啡馆', city: '伊宁', lat: 43.9201, lon: 81.3201 }, existing);
assert.ok(near.some((d) => d.point.id === 'p101' && d.reason === 'name_nearby'));
const ignoreKey = mergePairKey('p101', '新名');
const afterIgnore = findDuplicateCandidates({ id: '新名', name: '同名咖啡馆', city: '伊宁', lat: 43.9201, lon: 81.3201 }, existing, { ignoredPairs: new Set([ignoreKey]) });
assert.equal(afterIgnore.length, 0, '忽略配对后不再反复提示同一对点');

// 5) 非破坏来源刷新：空值绝不清空；空字段默认填；人工手改字段不自动覆盖
const cur = { name: '手改名字', phone: '', website: 'https://mine.example' };
const inc = { name: '来源名字', phone: '123456', website: '', description: '新描述' };
const mergePlan = planNonDestructiveMerge({
  current: cur, incoming: inc, fields: ['name', 'phone', 'website', 'description'], protectedFields: ['name'], sourceHashes: {},
});
assert.equal(mergePlan.patch.phone, '123456', '空字段自动填入');
assert.equal(mergePlan.patch.name, undefined, '受保护的手改名称不自动覆盖');
assert.equal('website' in mergePlan.patch, false, '来源空 website 绝不清空已写官网');
assert.ok(!('description' in mergePlan.patch) || mergePlan.patch.description === '新描述', '来源新字段可提示填入');
const manualHash = stableValueHash('原始来源值');
const manualPlan = planNonDestructiveMerge({
  current: { fieldA: '用户改过的值' }, incoming: { fieldA: '来源新值' }, fields: ['fieldA'], sourceHashes: { fieldA: manualHash },
});
assert.equal(manualPlan.decisions[0].reason, 'manual_override', '当前值哈希与来源写入哈希不符判定为人工改过');

// 6) 统一搜索：name_local / aliases / 分类 terms 全可搜；多词 AND
const searchPts = [
  { id: 'p1', name: '克里姆林宫', name_local: 'Московский Кремль', name_en: 'Moscow Kremlin', city: '莫斯科', type: '宫殿庄园', categoryId: 'culture.palace', aliases: ['克里宫'], tags: [], highlight: '核心地标' },
  { id: 'p2', name: '五 cafe', city: '伊宁', type: '餐饮', categoryId: 'food.dining', tags: ['咖啡'], highlight: '手冲' },
];
assert.equal(searchPlaces(searchPts, 'Московский Кремль')[0]?.id, 'p1', '按俄文当地名原文 100% 可搜');
assert.equal(searchPlaces(searchPts, '克里宫')[0]?.id, 'p1', '别名可搜');
assert.equal(searchPlaces(searchPts, '咖啡')[0]?.id, 'p2', '中文关键词命中餐饮');
assert.equal(searchPlaces(searchPts, '莫斯科 宫殿').length, 1, '多词 AND 命中');
assert.equal(searchPlaces(searchPts, '不存在词xyz').length, 0);

// 7) PlaceDirectory 门面：query 文本统一搜索 + normalizeDraft/validateDraft 门面 + subscribe/refresh
const dir = createPlaceDirectory({
  source: { loadPoints: async () => searchPts, loadMeta: async () => ({}), loadCategoryOverrides: async () => ({}) },
  customPlacesProvider: async () => [{ id: 'cp_abc123', name: '私藏小馆', city: '伊宁', name_local: 'Секретное кафе', type: '餐饮', categoryId: 'food.dining' }],
});
assert.equal((await dir.query({ text: 'Московский Кремль' })).length, 1);
assert.equal((await dir.query({ text: 'Секретное кафе' })).length, 1, '自定义私有点的当地名也能搜到');
let notified = 0;
const off = dir.subscribe(() => { notified++; });
dir.refresh({ reason: 'unit-test' });
assert.equal(notified, 1, '目录 refresh 广播订阅者');
off();
dir.refresh({ reason: 'after-unsub' });
assert.equal(notified, 1, '退订后不再通知');
assert.equal(dir.validateDraft(min1.draft).ok, true);

// 8) 聚合引擎 projCache：原地修改同一 point 对象 lat/lon 后投影坐标更新
const engine = createClusterEngine();
const ptObj = { id: 'p_move', name: '移动点', lat: 55.75, lon: 37.61, city: '莫斯科', cluster: 'g' };
const params = { enabled: false, radius: 35, maxZoom: 12, minPoints: 2, anchorMode: 'representative', groupIsolation: 'none', lowZoomMode: 'clusters', clusterClickMode: 'auto' };
const project = (lat, lon) => [lat, lon]; // 恒等投影，便于断言数值
const viewOf = () => ({ placeItems: [{ id: ptObj.id, lat: ptObj.lat, lon: ptObj.lon, p: ptObj, city: ptObj.city }] });
const cOpts = { params, layerEnabled: { places: true }, zoom: 14, boundsMap: { minLat: 50, maxLat: 60, minLon: 30, maxLon: 40 }, datum: 'wgs84', project };
const first = engine.compute(viewOf(), cOpts);
ptObj.lat = 56.5;
const second = engine.compute(viewOf(), cOpts);
const node1 = first.nodes.find((n) => n.type === 'point');
const node2 = second.nodes.find((n) => n.type === 'point');
assert.ok(node1 && node2 && Math.abs(node2.lat - 56.5) < 1e-6 && Math.abs(node1.lat - 55.75) < 1e-6, '同一对象引用改 lat 后图针坐标立即更新');

console.log('✅ PlaceDraft / 去重合并 / 统一搜索 / 目录门面 / projCache 坐标变更测试全部通过');
