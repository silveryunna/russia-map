#!/usr/bin/env node
// 离线瓦片网格纯模型回归：XYZ/TMS 坐标换算、北在上 y 序、多图层计数、上限保护与上游 URL 构造
import assert from 'node:assert/strict';
import {
  lon2x, lat2y, xyzToTmsY, tileRangeForZoom, estimateTilesForRange,
  layerKeysForProvider, buildUpstreamTileUrl, suggestOfflineZoomRange, MAX_TILES_PER_PACK,
} from '../src/domain/offline/tile-grid.js';

assert.equal(lon2x(-180, 2), 0);
assert.equal(lon2x(0, 2), 2);
assert.equal(lon2x(180, 2), 3); // 夹在最大 2^z-1
assert.equal(lat2y(85.05112878, 1), 0);
assert.equal(lat2y(0, 1), 1);
assert.equal(lat2y(-85.05112878, 1), 1);

for (const [z, y] of [[0, 0], [5, 12], [18, 123456]]) {
  assert.equal(xyzToTmsY(xyzToTmsY(y, z), z), y, `z=${z} TMS 转换可逆`);
}

// 俄罗斯北部（高纬度）y 必须小于南部（低纬度）y
const north = lat2y(60, 10), south = lat2y(50, 10);
assert.ok(north < south, '北纬纬度更高则 XYZ y 更小（北在上）');
const r = tileRangeForZoom({ minLon: 36, maxLon: 38, minLat: 55, maxLat: 56 }, 10);
assert.ok(r.xMin <= r.xMax && r.yMin < r.yMax && r.cells === r.countX * r.countY);

// 单图层层级与多图层天地图张数翻倍
const amap = estimateTilesForRange({ minLon: 36, minLat: 55, maxLon: 38, maxLat: 56, minZ: 10, maxZ: 11 }, 'amap');
assert.equal(amap.totalTiles, amap.cells, '高德单层 totalTiles 等于 cells');
const tdt = estimateTilesForRange({ minLon: 36, minLat: 55, maxLon: 38, maxLat: 56, minZ: 10, maxZ: 11 }, 'tianditu');
assert.equal(tdt.totalTiles, amap.cells * 2, '天地图底图+注记两张/格');
assert.deepEqual(layerKeysForProvider('tianditu'), ['tdt:vec_w', 'tdt:cva_w']);

// 全球 z18 超限拒绝
const huge = estimateTilesForRange({ minLon: -180, minLat: -85, maxLon: 180, maxLat: 85, minZ: 1, maxZ: 18 }, 'amap');
assert.ok(huge.totalTiles > MAX_TILES_PER_PACK && huge.error, '超大范围超上限给出明确错误提示');

// 非法级别范围报错
assert.ok(estimateTilesForRange({ minLon: 0, minLat: 0, maxLon: 1, maxLat: 1, minZ: 12, maxZ: 10 }, 'amap').error);

// URL 构造坐标系核对
const tmsUrl = buildUpstreamTileUrl('tencent', 2, 1, 2, 0);
assert.ok(tmsUrl.includes('y=1') && tmsUrl.includes('x=1') && tmsUrl.includes('z=2'), `腾讯 TMS y 转换正确（XYZ y=2 在 z=2 对应 TMS y=1）：${tmsUrl}`);
assert.ok(buildUpstreamTileUrl('amap', 12, 3000, 1200, 3).includes('webrd04') && buildUpstreamTileUrl('amap', 12, 3000, 1200, 3).includes('y=1200'));
assert.deepEqual(layerKeysForProvider('amap'), ['amap:s7'], '高德离线 layerKey 必须带样式版本 amap:s7，绝不与旧 style=8 混桶');
assert.ok(buildUpstreamTileUrl('amap:s7', 12, 3000, 1200, 1).includes('style=7'), 'amap:s7 桶上游 URL 必须是 style=7');
assert.ok(buildUpstreamTileUrl('tdt:cva_w', 5, 26, 12, 0).includes('T=cva_w') && buildUpstreamTileUrl('tdt:cva_w', 5, 26, 12, 0).includes('l=5'));
assert.ok(buildUpstreamTileUrl('esri-street', 3, 4, 2, 0).includes('/tile/3/2/4'), 'Esri URL 为 /tile/{z}/{y}/{x} 顺序');
assert.throws(() => buildUpstreamTileUrl('bad-provider', 1, 0, 0), /未知离线瓦片图层/);

console.log('✅ 离线瓦片网格与 URL 坐标纯模型测试全部通过');

const bigSug = suggestOfflineZoomRange({ minLon: -20, minLat: 35, maxLon: 60, maxLat: 72 }, 'tianditu', 6000);
const bigEst = estimateTilesForRange({ minLon: -20, minLat: 35, maxLon: 60, maxLat: 72, ...bigSug }, 'tianditu');
assert.ok(bigSug.maxZ >= bigSug.minZ && bigEst.totalTiles > 0 && bigEst.totalTiles <= MAX_TILES_PER_PACK, '大范围智能推荐级别区间开箱不超上限');
const smallSug = suggestOfflineZoomRange({ minLon: 116.35, minLat: 39.88, maxLon: 116.42, maxLat: 39.92 }, 'amap', 6000);
assert.ok(smallSug.maxZ >= 12, '小范围可推荐较细街区级别');
console.log('✅ 离线包智能级别推荐测试通过', JSON.stringify({ bigSug, smallSug }));
