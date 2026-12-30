#!/usr/bin/env node
// 底图与波轮联动纯策略单测（进 npm test）
import assert from 'node:assert/strict';
import {
  CN_OPTIONS, WORLD_OPTIONS, DEFAULT_CN_BASEMAP, DEFAULT_WORLD_BASEMAP,
  isGcjBasemap, groupOfBasemap, isChineseOfficialBasemap, boundaryOverlayMode,
  basemapOptionsForRegion, attributionForBasemap, decideBasemapRegion,
} from '../src/domain/map/basemap-policy.js';

assert.equal(DEFAULT_CN_BASEMAP, '高德', '中国默认底图为高德');
assert.equal(DEFAULT_WORLD_BASEMAP, '当地原文 (OSM)');
assert.deepEqual(CN_OPTIONS.map((o) => o.key), ['高德', '腾讯', '天地图', 'OSM'], '中国展开栏保留高德/腾讯/天地图/OSM 四项');
assert.equal(WORLD_OPTIONS.length, 3);

assert.equal(isGcjBasemap('高德'), true);
assert.equal(isGcjBasemap('腾讯'), true);
assert.equal(isGcjBasemap('天地图'), false);
assert.equal(isGcjBasemap('OSM'), false);
assert.equal(isGcjBasemap('当地原文 (OSM)'), false);

assert.equal(groupOfBasemap('腾讯'), 'cn');
assert.equal(groupOfBasemap('OSM'), 'cn');
assert.equal(groupOfBasemap('English（推荐）'), 'world');
assert.equal(basemapOptionsForRegion('cn'), CN_OPTIONS);
assert.equal(basemapOptionsForRegion('world'), WORLD_OPTIONS);

// 国产底图零国界遮罩；境外源走矫正层
assert.equal(isChineseOfficialBasemap('高德'), true);
assert.equal(isChineseOfficialBasemap('天地图'), true);
assert.equal(boundaryOverlayMode('高德'), 'native');
assert.equal(boundaryOverlayMode('腾讯'), 'native');
assert.equal(boundaryOverlayMode('天地图'), 'native');
assert.equal(boundaryOverlayMode('OSM'), 'correction');
assert.equal(boundaryOverlayMode('当地原文 (OSM)'), 'correction');
assert.ok(attributionForBasemap('高德').includes('高德'));

const inChina = (lat, lon) => lon > 73 && lon < 135 && lat > 18 && lat < 53;
// 波轮具体国家锁定底图区域（即使中心拖到境外也不乱切）
assert.equal(decideBasemapRegion({ lensCountry: '中国', centerLat: 56, centerLon: 37, pointInChinaFn: inChina }), 'cn');
assert.equal(decideBasemapRegion({ lensCountry: '俄罗斯', centerLat: 39, centerLon: 116, pointInChinaFn: inChina }), 'world');
assert.equal(decideBasemapRegion({ lensCountry: '哈萨克斯坦', centerLat: 39, centerLon: 116, pointInChinaFn: inChina }), 'world');
// 波轮回全部：按地图中心是否在中国自动切
assert.equal(decideBasemapRegion({ lensCountry: '全部', centerLat: 39.9, centerLon: 116.4, pointInChinaFn: inChina }), 'cn');
assert.equal(decideBasemapRegion({ lensCountry: '全部', centerLat: 55.75, centerLon: 37.6, pointInChinaFn: inChina }), 'world');
assert.equal(decideBasemapRegion({ lensCountry: '中国', cnRegionEnabled: false }), 'world');

console.log('✅ 底图纯策略测试通过（中国默认高德/GCJ 判定/国产零遮罩/波轮国家锁定与全部自动规则）');
