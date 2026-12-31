#!/usr/bin/env node
// 统一地图图层与标记引擎纯函数质量门（supercluster 内核 + 图层注册表 + 统一筛选模型）
// 验证核心不变量：分区完备互斥（不漏点不重针）、代表锚点精确落在真实子点坐标上、D2 动线自动退出、
// 覆盖层随国家/视野过滤、关聚合走 Noop、参数清洗夹取、跨平移同级分簇确定与缓存复用性能。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_MARKER_PARAMS, sanitizeMarkerParams, sanitizeLayerPrefs, loadMarkerParams, saveMarkerParams, loadLayerPrefs, saveLayerPrefs,
} from '../src/domain/map/layer-registry.js';
import {
  ALL_CITY, countryOfPoint, countryOfCity, sanitizeMapFilter, reduceMapFilter, computeMapView, pickLensPersist,
} from '../src/domain/map/layer-filter.js';
import { createClusterEngine, CITY_SUMMARY_MAX_ZOOM } from '../src/domain/map/cluster-engine.js';
import { createProjector } from '../src/domain/map/projector.js';

const ok = (m) => console.log('✅ ' + m);

function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

// 1) 参数与图层偏好清洗 + 持久化往返
{
  const dirty = sanitizeMarkerParams({ enabled: 'yes', radius: -50, maxZoom: 99, minPoints: 0, anchorMode: 'bad', lowZoomMode: 'bad', clusterClickMode: 12, autoBasemapOnPan: false });
  assert.equal(dirty.enabled, true);
  assert.equal(dirty.radius, 10);
  assert.equal(dirty.maxZoom, 16);
  assert.equal(dirty.minPoints, 2);
  assert.equal(dirty.anchorMode, 'representative');
  assert.equal(dirty.autoBasemapOnPan, false);
  assert.equal(DEFAULT_MARKER_PARAMS.autoBasemapOnPan, true, 'D1 拍板默认打开自动切');

  const st = fakeStorage();
  saveMarkerParams(st, { ...DEFAULT_MARKER_PARAMS, radius: 52, anchorMode: 'centroid' });
  assert.equal(loadMarkerParams(st).radius, 52);
  assert.equal(loadMarkerParams(st).anchorMode, 'centroid');

  saveLayerPrefs(st, { places: false, overlays: false });
  const lp = loadLayerPrefs(st);
  assert.equal(lp.places, false);
  assert.equal(lp.overlays, false);
  assert.equal(lp.routes, true, '未设置图层走默认开');
  assert.equal(sanitizeLayerPrefs({ unknownLayer: false }).unknownLayer, undefined);
  ok('1) 参数夹取、图层白名单与存储往返正确');
}

// 2) 统一筛选 reducer：D2 动线自动退、城市咬合国家、单源国家判定
{
  let s = sanitizeMapFilter(null);
  s = reduceMapFilter(s, { type: 'open-route', routeId: 'r1' });
  assert.equal(s.mode, 'route');
  assert.equal(s.routeId, 'r1');

  const s2 = reduceMapFilter(s, { type: 'set-country', country: '中国' });
  assert.equal(s2.mode, 'explore', 'D2：切国家自动退出单条动线');
  assert.equal(s2.routeId, null);
  assert.equal(s2.country, '中国');
  assert.equal(s2.city, ALL_CITY);

  const s3 = reduceMapFilter(s, { type: 'set-city', city: '乌鲁木齐' });
  assert.equal(s3.mode, 'explore');
  assert.equal(s3.country, '中国', '具体城市反向咬合国家');

  const s4 = reduceMapFilter(s3, { type: 'set-city-pill', city: '全部' });
  assert.equal(s4.city, ALL_CITY);

  const s5 = reduceMapFilter(s4, { type: 'toggle-cat', id: 'food-dining' });
  assert.deepEqual(s5.catFilter, ['food-dining']);
  const s6 = reduceMapFilter(s5, { type: 'toggle-cat', id: 'food-dining' });
  assert.deepEqual(s6.catFilter, []);

  assert.equal(countryOfCity('摩尔曼斯克'), '俄罗斯');
  assert.equal(countryOfCity('雅罗斯拉夫尔'), '俄罗斯');
  assert.equal(countryOfCity('勒热夫'), '俄罗斯');
  assert.equal(countryOfPoint({ city: '阿拉木图', country: 'KZ' }), '哈萨克斯坦');
  assert.deepEqual(pickLensPersist(s2), { country: '中国', city: ALL_CITY, groups: [], done: 'all' });
  ok('2) D2 自动退动线、城市反向咬合、国家映射单源正确');
}

// 3) 真实点位数据：统一筛选、覆盖层中国过滤、集群不变量与代表锚点
const rawPoints = JSON.parse(readFileSync(new URL('../data/points.json', import.meta.url), 'utf8'));
const pointsArr = Array.isArray(rawPoints) ? rawPoints : rawPoints.points;
const overlays = JSON.parse(readFileSync(new URL('../data/overlays.json', import.meta.url), 'utf8'));
const routes = JSON.parse(readFileSync(new URL('../data/routes.json', import.meta.url), 'utf8'));
const realPoints = pointsArr.filter((p) => p && !p.pending);
const cnExpected = realPoints.filter((p) => countryOfPoint(p) === '中国').length; // 动态中国点数（随新增中国城市点自动变化，不写死）
const pointById = new Map(realPoints.map((p) => [p.id, p]));
const pointByName = new Map(realPoints.map((p) => [p.name, p]));
const byIdLookup = new Map(pointById);
const allData = { points: realPoints, pointById, pointByName, routes, overlays };
const proj = createProjector({ initialDatum: 'wgs84' });
const worldBoundsMap = { minLat: -85, maxLat: 85, minLon: -180, maxLon: 180 };

const engine = createClusterEngine();
const computeWith = (filterState, params = {}, boundsMap = worldBoundsMap, zoom = 3, layerEnabled = {}) => {
  const view = computeMapView(filterState, allData, {});
  const datum = params.datum || proj.getMapDatum();
  const res = engine.compute(view, {
    params,
    layerEnabled,
    project: (lat, lon) => proj.toMap(lat, lon),
    datum,
    zoom,
    boundsMap,
  });
  return { view, ...res };
};

// 3a) 覆盖层过滤：Lens 中国绝不含莫斯科水上巴士；全部 + 莫斯科视野包含；远离视野不含
{
  const cnFilter = reduceMapFilter(sanitizeMapFilter(null), { type: 'set-country', country: '中国' });
  const cnView = computeMapView(cnFilter, allData, {});
  assert.equal(cnView.placeItems.length, cnExpected);
  assert.equal(cnView.overlayFeatures.stops.length, 0, '中国筛选下不允许残留莫斯科码头小圆环');
  assert.equal(cnView.overlayFeatures.polylines.length, 0, '中国筛选下不允许残留莫斯科航线');

  const allFar = computeMapView(sanitizeMapFilter(null), { ...allData, viewportWgs: { minLat: -20, maxLat: -10, minLon: 100, maxLon: 120 } }, {});
  assert.equal(allFar.overlayFeatures.stops.length, 0, '全部范围但视野在南半球不画莫斯科码头');
  const allMoscow = computeMapView(sanitizeMapFilter(null), { ...allData, viewportWgs: { minLat: 55, maxLat: 56, minLon: 37, maxLon: 38 } }, {});
  assert.ok(allMoscow.overlayFeatures.stops.length > 0, '视野在莫斯科时码头正常显示');

  // 动线模式：未选 Lens 国家时按动线国家过滤覆盖层
  const ruRoute = routes.find((r) => (r.steps || []).length >= 5) || routes[0];
  const routeView = computeMapView(reduceMapFilter(sanitizeMapFilter(null), { type: 'open-route', routeId: ruRoute.id }), allData, {});
  assert.equal(routeView.mode, 'route');
  assert.equal(routeView.placeItems.length, 0);
  assert.equal(routeView.summary.scopeLabel.startsWith('动线 · '), true);
  assert.equal(routeView.summary.countLabel, routeView.routeFeatures.stops.length);
  ok('3a) 覆盖层国家/视野过滤与动线视图摘要同源一致');
}

// 3b) 真实点位分区完备互斥 + representative 锚点必为真实子点投影坐标（z2/z3/z4，含 GCJ datum）
for (const datum of ['wgs84', 'gcj02']) {
  proj.setMapDatum(datum);
  for (const [label, fState] of [['all', sanitizeMapFilter(null)], ['cn', reduceMapFilter(sanitizeMapFilter(null), { type: 'set-country', country: '中国' })]]) {
    for (const zoom of [2, 3, 4, 6]) {
      const { nodes } = computeWith(fState, {}, worldBoundsMap, zoom);
      const placeNodes = nodes.filter((n) => n.layerKey === 'places');
      const seenIds = new Set();
      let sumCount = 0;
      for (const n of placeNodes) {
        sumCount += n.count;
        for (const id of n.itemIds) {
          assert.ok(!seenIds.has(id), `${datum} ${label} z${zoom} 点位 ${id} 被重复分配`);
          seenIds.add(id);
        }
        if (n.type === 'cluster') {
          assert.equal(n.count, n.itemIds.length);
          assert.equal(n.key, 'cl:' + n.itemIds.slice().sort()[0]);
          const expectedIds = n.itemIds.map((id) => {
            const [y, x] = proj.toMap(pointById.get(id).lat, pointById.get(id).lon);
            return y.toFixed(6) + ',' + x.toFixed(6);
          });
          const got = n.lat.toFixed(6) + ',' + n.lon.toFixed(6);
          assert.ok(expectedIds.includes(got), `${datum} ${label} z${zoom} 簇 ${n.key} 锚点 (${got}) 不在真实子点坐标内`);
        } else {
          assert.equal(n.type, 'point');
        }
      }
      assert.equal(sumCount, label === 'cn' ? cnExpected : realPoints.length, `${datum} ${label} z${zoom} 上图成员总数与输入点数不一致`);
      assert.equal(seenIds.size, sumCount, '无遗漏无重复');
      const keys = nodes.map((n) => n.key);
      assert.equal(new Set(keys).size, keys.length, 'node.key 全局唯一');
    }
  }
}
proj.setMapDatum('wgs84');
ok('3b) WGS/GCJ 下 z2–z6 中国/全球聚合分区完备互斥、代表锚点全为真实子点坐标、key 唯一');

// 3c) 参数开关：关聚合 Noop、超 maxZoom Noop、minPoints、国家隔离、低缩放城市模式、图层开关
{
  const cnFilter = reduceMapFilter(sanitizeMapFilter(null), { type: 'set-country', country: '中国' });
  const off = computeWith(cnFilter, { enabled: false }, worldBoundsMap, 3);
  assert.equal(off.nodes.filter((n) => n.layerKey === 'places').length, cnExpected);
  assert.ok(off.nodes.every((n) => n.layerKey !== 'places' || n.type === 'point'));

  const hiZ = computeWith(cnFilter, { maxZoom: 12 }, worldBoundsMap, 12);
  assert.ok(hiZ.nodes.filter((n) => n.layerKey === 'places').every((n) => n.type === 'point'), 'zoom>=maxZoom 全单针');

  const iso = computeWith(sanitizeMapFilter(null), { groupIsolation: 'country' }, worldBoundsMap, 3);
  for (const n of iso.nodes.filter((x) => x.type === 'cluster')) {
    const countries = new Set(n.itemIds.map((id) => countryOfPoint(pointById.get(id))));
    assert.equal(countries.size, 1, 'groupIsolation=country 下簇绝不跨国家混合');
  }

  const cityMode = computeWith(cnFilter, { lowZoomMode: 'city' }, worldBoundsMap, CITY_SUMMARY_MAX_ZOOM - 1);
  const cityNodes = cityMode.nodes.filter((n) => n.layerKey === 'places');
  assert.ok(cityNodes.length >= 3 && cityNodes.every((n) => n.clusterKind === 'city'));
  for (const n of cityNodes) {
    const [ey, ex] = proj.toMap(n.point.lat, n.point.lon);
    assert.ok(Math.abs(ey - n.lat) < 1e-9 && Math.abs(ex - n.lon) < 1e-9, '城市汇总锚点也落在真实代表点位');
  }

  const noLayer = computeWith(cnFilter, {}, worldBoundsMap, 3, { places: false });
  assert.equal(noLayer.nodes.filter((n) => n.layerKey === 'places').length, 0, 'places 图层独立开关关闭后不产点位节点');
  ok('3c) 聚合总开关/截止级别/国家隔离/城市汇总/图层独立开关全部生效');
}

// 3d) 确定性与重复刷新零抖动、性能预算（索引缓存命中）
{
  proj.setMapDatum('wgs84');
  const cnFilter = reduceMapFilter(sanitizeMapFilter(null), { type: 'set-country', country: '中国' });
  const view = computeMapView(cnFilter, allData, {});
  const opts = { params: DEFAULT_MARKER_PARAMS, layerEnabled: {}, project: (la, lo) => proj.toMap(la, lo), datum: 'wgs84', zoom: 3, boundsMap: worldBoundsMap };
  const a = engine.compute(view, opts);
  const b = engine.compute(view, opts);
  assert.deepEqual(a, b, '相同输入重复计算结果必须深相等');

  const t0 = performance.now();
  for (let i = 0; i < 30; i++) {
    engine.compute(view, { ...opts, boundsMap: { minLat: 10 + i * 0.01, maxLat: 60, minLon: 60, maxLon: 140 } });
  }
  const avgMs = (performance.now() - t0) / 30;
  console.log(`   · 缓存命中下单次 compute 平均耗时 ${avgMs.toFixed(2)} ms`);
  assert.ok(avgMs < 30, `缓存命中 compute 平均耗时 ${avgMs.toFixed(2)}ms 应远低于 30ms 预算`);
  ok('3d) 确定性输出与平移查询性能预算通过');
}

console.log('\n统一地图图层与标记引擎纯函数测试全部通过');
