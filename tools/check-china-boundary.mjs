#!/usr/bin/env node
// 国界合规离线质量门（纯 Node 零第三方依赖，进 npm test 与 check-data）：
// 1) data/china-boundary.json（主权判定多边形，pointInChina 使用）：45 项正反向主权点位断言（台湾/钓鱼岛/藏南/阿克赛钦/十段线海域在内，邻国陆地/外海在外）；
// 2) data/china-land-mask.json（OSM 陆地矫正底色用纯陆地多边形）：关键陆地在内，但开阔海域与邻国陆地必须在外（防止海域被涂成陆地色块回潮）；
// 3) data/china-border-lines.json：十段线 10 段原始 LineString 齐全，坐标范围合法且非空。
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function pointInRing(ring, x, y) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInPolygon(poly, x, y) {
  if (!poly || !poly.length) return false;
  if (!pointInRing(poly[0], x, y)) return false;
  for (let k = 1; k < poly.length; k++) if (pointInRing(poly[k], x, y)) return false;
  return true;
}

function pointInGeoJson(doc, x, y) {
  for (const f of doc.features || []) {
    const g = f.geometry || {};
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const p of polys) if (pointInPolygon(p, x, y)) return true;
  }
  return false;
}

export function checkChinaBoundary(dataDir = resolve(ROOT, 'data')) {
  const pSov = resolve(dataDir, 'china-boundary.json');
  const pLand = resolve(dataDir, 'china-land-mask.json');
  const pLines = resolve(dataDir, 'china-border-lines.json');
  for (const f of [pSov, pLand, pLines]) assert.ok(existsSync(f), `缺少国界数据文件：${f}`);

  const sov = JSON.parse(readFileSync(pSov, 'utf8'));
  const land = JSON.parse(readFileSync(pLand, 'utf8'));
  const lines = JSON.parse(readFileSync(pLines, 'utf8'));

  const checks = [
    ['钓鱼岛', 123.47, 25.74, true], ['台湾', 121.0, 23.8, true], ['藏南达旺', 91.98, 27.48, true],
    ['阿克赛钦', 79.5, 35.3, true], ['海南', 109.7, 19.2, true],
    ['渤海', 120.8, 39.0, true], ['黄海', 122.5, 36.5, true], ['东海', 125.5, 30.5, true],
    ['南海中心', 113.0, 15.0, true], ['永兴岛', 112.34, 16.83, true], ['黄岩岛', 117.75, 15.25, true],
    ['曾母暗沙', 112.3, 3.95, true], ['太平岛', 114.36, 10.38, true],
    ['长江口', 122.4, 31.5, true], ['杭州湾', 121.2, 30.55, true], ['平潭', 119.8, 25.5, true],
    ['花莲外', 121.9, 24.0, true], ['台东近海', 121.95, 23.2, true], ['台湾东北', 122.1, 24.8, true],
    ['苏北浅滩', 119.7, 35.5, true], ['渤海湾', 118.6, 37.8, true], ['莱州湾', 119.3, 37.2, true],
    ['青岛外海', 120.8, 35.8, true], ['大连外海', 121.5, 38.8, true],
    ['巴士海峡', 121.5, 21.3, true], ['北部湾', 108.5, 20.5, true],
    ['天津外海', 117.7, 39.0, true], ['胶州湾', 120.25, 36.1, true],
    ['辽东湾', 121.0, 40.4, true], ['湄洲湾', 118.95, 24.95, true],
    ['锦州外海', 121.3, 40.75, true], ['盘锦外海', 121.9, 40.7, true],
    ['营口外海', 122.1, 40.5, true], ['辽东湾北', 121.5, 41.0, true],
    ['葫芦岛外海', 120.9, 40.35, true], ['绥中外海', 120.3, 40.15, true],
    ['新义州(朝)', 124.4, 40.1, false], ['平壤(朝)', 125.75, 39.03, false],
    ['日本海', 129.5, 39.0, false], ['对马海峡东口', 132.5, 34.5, false],
    ['菲律宾海', 126.0, 21.0, false], ['泰国湾', 101.5, 8.0, false], ['西太平洋', 128.0, 24.0, false],
    ['乌兰巴托(蒙)', 106.9, 47.9, false], ['河内(越)', 105.8, 21.0, false],
  ];
  for (const [name, x, y, expect] of checks) {
    assert.equal(pointInGeoJson(sov, x, y), expect, `主权多边形判定失败：${name} (${x},${y})`);
  }

  const landChecks = [
    ['台湾本岛', 121.0, 23.8, true], ['海南岛', 109.7, 19.2, true],
    ['藏南陆地', 93.5, 28.5, true], ['阿克赛钦陆地', 79.5, 35.3, true],
    ['钓鱼岛陆地', 123.47, 25.74, true],
    ['南海中心海域', 113.0, 15.0, false], ['渤海海域中心', 120.8, 39.0, false],
    ['东海开阔海域', 125.5, 30.5, false], ['日本海', 129.5, 39.0, false],
    ['平壤陆地(朝)', 125.75, 39.03, false], ['乌兰巴托(蒙)', 106.9, 47.9, false],
  ];
  for (const [name, x, y, expect] of landChecks) {
    assert.equal(pointInGeoJson(land, x, y), expect, `纯陆地遮罩面判定失败：${name}（陆地遮罩绝不盖海域/邻国）`);
  }

  assert.ok(Array.isArray(lines.features) && lines.features.length >= 11, '国界/十段线线层要素数量异常');
  const dashSegs = lines.features.filter((f) => f.properties?.kind === 'dash');
  assert.equal(dashSegs.length, 10, `南海十段线必须恰好 10 段原始线段，实际 ${dashSegs.length}`);
  for (const f of lines.features) {
    assert.equal(f.geometry?.type, 'LineString', '国界线条目必须为 LineString');
    const coords = f.geometry.coordinates || [];
    assert.ok(coords.length >= 2, '线段坐标点数不足');
    for (const [x, y] of coords) {
      assert.ok(Number.isFinite(x) && Number.isFinite(y) && x >= -180 && x <= 180 && y >= -90 && y <= 90, `非法坐标 ${x},${y}`);
    }
  }
  return { sovereignChecks: checks.length, landChecks: landChecks.length, dashSegments: dashSegs.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = checkChinaBoundary(process.argv[2] ? resolve(process.argv[2]) : undefined);
  console.log(`✅ 国界合规校验通过：主权点位 ${r.sovereignChecks} 项全对、纯陆地遮罩（不盖海域）${r.landChecks} 项全对、南海十段线 ${r.dashSegments} 段齐全`);
}
