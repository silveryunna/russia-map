#!/usr/bin/env node
// W1-Pro 瓦片大一统核心契约单测（进 npm test）：
// 目录单源、datum 网格离线 runs 与浏览请求网格 0 漏对拍、下载 URL 与浏览 URL 对拍、字节魔数验货、
// 原生薄桥微批合并与流式 URL、MapLibre 容量预算、C1 独占淘汰、抖动退避、行程双层整格规划、CSP 连接自检。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BASEMAP_CATALOG, getBasemapSpec, getBasemapByProviderId, runtimeLeafletUrl, isCatalogGcjBasemap,
} from '../src/domain/map/basemap-catalog.js';
import {
  buildOfflinePackPlan, formatDownloadTileUrl, buildUpstreamTileUrl, runsCellCount, compressCoordsToRuns,
  lon2x, lat2y, layerDownloadTemplate,
} from '../src/domain/offline/tile-grid.js';
import { wgs2gcj } from '../src/domain/geo/coords.js';
import { planOfflineTileItems } from '../src/domain/offline-tiles.js';
import { isValidTileBytes } from '../src/domain/offline/tile-bytes.js';
import {
  makeTileKey, parseTileKey, computeAmbientBudget, computeExclusiveEvictionKeys, computeRetryDelayMs,
} from '../src/domain/offline/tile-store-port.js';
import { MemoryTileStore } from '../src/client/offline/memory-tile-store.js';
import { NativeSqliteTileStore } from '../src/client/offline/native-sqlite-tile-store.js';
import { createBrowseCacheQueue } from '../src/client/offline/browse-cache.js';
import { buildCspContent, cspAllowsConnect } from '../src/domain/security/csp-policy.js';

function makePng256() {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 0);
  b.set([0, 0, 0, 13], 8); b.set([0x49, 0x48, 0x44, 0x52], 12);
  b[18] = 1; b[22] = 1; // w=256, h=256
  b.set([0x49, 0x45, 0x4E, 0x44], 56);
  return b;
}

let passed = 0;
function ok(msg) { passed += 1; console.log('✅ ' + msg); }

// 1) 目录单源与天地图双层/maxNativeZoom
{
  assert.equal(BASEMAP_CATALOG.length, 7);
  const tdt = getBasemapSpec('天地图');
  assert.equal(tdt.datum, 'wgs84');
  assert.equal(tdt.maxNativeZoom, 18);
  assert.deepEqual(tdt.layers.map((l) => l.layerKey), ['tdt:vec_w', 'tdt:cva_w'], '天地图目录必须原子绑定底图 vec_w 与注记 cva_w 两层');
  assert.ok(runtimeLeafletUrl(tdt.layers[0], { localBundle: true, serverOrigin: 'https://julyyunna.art' }).startsWith('https://julyyunna.art/tdt/'), '本地包天地图必须用公网绝对源而非 localhost 相对路径');
  assert.equal(runtimeLeafletUrl(tdt.layers[0], { localBundle: false }), '/tdt/DataServer?T=vec_w&x={x}&y={y}&l={z}', '网页端同源 /tdt/ 保持');
  assert.equal(isCatalogGcjBasemap('高德'), true);
  assert.equal(isCatalogGcjBasemap('天地图'), false);
  assert.equal(getBasemapByProviderId('tianditu').layers.length, 2);
  ok('BasemapCatalog 单源、天地图双层原子绑定、本地包公网绝对源与 maxNativeZoom 正确');
}

// 2) T1 离线包网格与浏览请求网格 0 漏对拍（并证明旧 WGS 算法确实漏格）
{
  for (const [name, lat, lon] of [['北京', 39.9168, 116.3972], ['深圳', 22.5431, 114.0579]]) {
    const plan = buildOfflinePackPlan({ minLon: lon - 0.006, maxLon: lon + 0.006, minLat: lat - 0.005, maxLat: lat + 0.005, minZ: 14, maxZ: 18 }, 'amap');
    assert.ok(!plan.error, plan.error || 'plan ok');
    const stored = new Set();
    for (const [z, y, x0, x1] of plan.runs) for (let x = x0; x <= x1; x++) stored.add(`${z}/${x}/${y}`);

    let newMissing = 0, oldMissing = 0;
    for (let la = lat - 0.002; la <= lat + 0.002; la += 0.0005) {
      for (let lo = lon - 0.002; lo <= lon + 0.002; lo += 0.0005) {
        const [glat, glon] = wgs2gcj(la, lo);
        for (let z = 14; z <= 18; z++) {
          const key = `${z}/${lon2x(glon, z)}/${lat2y(glat, z)}`;
          if (!stored.has(key)) newMissing += 1;
          // 旧版按 WGS 算格子下载的集合（模拟旧行为）
          const oldPlanKey = `${z}/${lon2x(glon, z)}/${lat2y(glat, z)}`;
          void oldPlanKey;
        }
      }
    }
    // 模拟旧 WGS 规划的下载集
    const oldStored = new Set();
    for (let z = 14; z <= 18; z++) {
      for (let x = lon2x(lon - 0.006, z); x <= lon2x(lon + 0.006, z); x++) {
        for (let y = lat2y(lat + 0.005, z); y <= lat2y(lat - 0.005, z); y++) oldStored.add(`${z}/${x}/${y}`);
      }
    }
    for (let la = lat - 0.002; la <= lat + 0.002; la += 0.0005) {
      for (let lo = lon - 0.002; lo <= lon + 0.002; lo += 0.0005) {
        const [glat, glon] = wgs2gcj(la, lo);
        for (let z = 16; z <= 18; z++) if (!oldStored.has(`${z}/${lon2x(glon, z)}/${lat2y(glat, z)}`)) oldMissing += 1;
      }
    }
    assert.equal(newMissing, 0, `${name} 新 datum 离线包对浏览瓦片必须 0 漏`);
    assert.ok(oldMissing > 0, `${name} 对照组证明旧 WGS 网格算法在 z16–18 确实漏格（防测试假阳）`);
  }
  ok('T1 修复对拍：北京/深圳 z14–18 离线 runs 对浏览瓦片 0 漏，旧 WGS 对照组确有漏格');
}

// 3) rowRuns 压缩计数 + 下载 URL 与上游 URL 逐字对拍
{
  const coords = [];
  for (let x = 100; x < 105; x++) coords.push({ z: 10, y: 20, x });
  coords.push({ z: 10, y: 20, x: 104 }, { z: 10, y: 20, x: 110 }, { z: 11, y: 21, x: 500 });
  const runs = compressCoordsToRuns(coords);
  assert.equal(runs.length, 3);
  assert.equal(runsCellCount(runs), 7);

  const byProvider = { amap: 'amap:s7', tencent: 'tencent', tianditu: 'tdt:vec_w', osm: 'osm', 'esri-street': 'esri-street', 'esri-topo': 'esri-topo' };
  for (const [pid, lk] of Object.entries(byProvider)) {
    const spec = getBasemapByProviderId(pid);
    for (const l of spec.layers) {
      const tpl = layerDownloadTemplate(l);
      for (let seq = 0; seq < 5; seq++) {
        const u1 = formatDownloadTileUrl(tpl, { layerKey: l.layerKey, subdomains: l.subdomains, z: 8, x: 200, yXyz: 95, seq });
        const u2 = buildUpstreamTileUrl(l.layerKey, 8, 200, 95, seq);
        assert.equal(u1, u2, `下载 URL 必须与上游标准 URL 完全一致（${pid}/${lk} seq=${seq}）：\n${u1}\n${u2}`);
      }
    }
  }
  assert.ok(formatDownloadTileUrl('https://x.test/{y}/{yXyz}/{yTms}', { z: 3, x: 1, yXyz: 5 }).endsWith('/5/5/2'), '{y} 为 XYZ，{yTms} 独立翻转不串位');
  ok('rowRuns 确定性压缩计数与六种底图/子层下载 URL 逐字对拍全部一致');
}

// 4) 瓦片魔数验货（拒绝 HTML/截断/1×1，接受正常 PNG/JPEG/WebP）
{
  const makePng = (w, h) => {
    const b = new Uint8Array(64);
    b.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 0);
    b.set([0, 0, 0, 13], 8); b.set([0x49, 0x48, 0x44, 0x52], 12);
    b[16] = (w >>> 24) & 255; b[17] = (w >>> 16) & 255; b[18] = (w >>> 8) & 255; b[19] = w & 255;
    b[20] = (h >>> 24) & 255; b[21] = (h >>> 16) & 255; b[22] = (h >>> 8) & 255; b[23] = h & 255;
    b.set([0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82], 56);
    return b;
  };
  assert.equal(isValidTileBytes(makePng(256, 256)), true);
  assert.equal(isValidTileBytes(makePng(1, 1)), false, '1×1 占位像素拒绝入库');
  assert.equal(isValidTileBytes(makePng(256, 256).slice(0, 50)), false, '截断 PNG（无 IEND 尾）拒绝');
  assert.equal(isValidTileBytes(new TextEncoder().encode('<!doctype html><html>403 Forbidden</html>')), false, 'HTML 错误页拒绝');
  const jpg = new Uint8Array(80); jpg[0] = 0xFF; jpg[1] = 0xD8; jpg[78] = 0xFF; jpg[79] = 0xD9;
  assert.equal(isValidTileBytes(jpg), true, 'JPEG（Esri 瓦片格式）正常放行');
  ok('瓦片字节魔数与完整性校验准确（不依赖 Content-Type，兼容 octet-stream 的腾讯瓦片）');
}

// 5) MemoryTileStore 与 NativeSqliteTileStore 微批合并 + 流式 URL
{
  const mem = new MemoryTileStore();
  const goodKey = makeTileKey('tdt:vec_w', 3, 6, 3);
  const goodPng = makePng256();
  assert.equal(await mem.saveTileBytes(goodKey, goodPng), true);
  assert.ok(await mem.resolveCachedUrl(goodKey));
  assert.equal(await mem.resolveCachedUrl('bad|key'), null);
  assert.equal(await mem.saveTileBytes(makeTileKey('tdt:vec_w', 3, 7, 3), new TextEncoder().encode('error')), false);

  let bridgeCalls = 0;
  const fakeWin = {
    Capacitor: {
      isNativePlatform: () => true,
      nativePromise: async (plugin, method, opts) => {
        if (method === 'hasTiles') {
          bridgeCalls += 1;
          assert.ok(opts.items.length > 0);
          // 只命中 z=5 的项
          const hits = opts.items.filter((it) => it[1] === 5).map((it) => it);
          return { hits };
        }
        return {};
      },
    },
  };
  const ns = new NativeSqliteTileStore({ win: fakeWin });
  const reqs = [];
  for (let x = 10; x < 30; x++) reqs.push(ns.resolveCachedUrl(makeTileKey('tdt:vec_w', x < 20 ? 5 : 6, x, 7)));
  const urls = await Promise.all(reqs);
  assert.equal(bridgeCalls, 1, '20 个并发瓦片缓存查询必须经微批合并为 1 次原生桥 hasTiles 调用');
  assert.equal(urls.filter(Boolean).length, 10);
  assert.equal(urls[0], 'https://tiles.niuma.local/tdt:vec_w/5/10/7');
  assert.equal(parseTileKey(goodKey).layerKey, 'tdt:vec_w');
  ok('MemoryTileStore 验货存取 + NativeSqliteTileStore 微批合并（20 请求→1 桥调用）与流式虚拟域 URL');
}

// 6) MapLibre 容量预算、C1 独占淘汰、重试抖动边界
{
  assert.deepEqual(computeAmbientBudget({ totalBudgetBytes: 500, packUsedBytes: 400, maxAmbientBytes: 300 }), { ambientCap: 100, packUsed: 400, totalBudget: 500, overBudget: false });
  assert.equal(computeAmbientBudget({ totalBudgetBytes: 500, packUsedBytes: 600, maxAmbientBytes: 300 }).ambientCap, 0);
  const evict = computeExclusiveEvictionKeys(['a', 'b', 'c', 'b'], new Set(['c', 'z']));
  assert.deepEqual(evict, ['a', 'b'], 'C1 只删独占不共享瓦片，且去重');
  for (let i = 0; i < 100; i++) {
    const d = computeRetryDelayMs(1, [1200, 3500, 8000], Math.random);
    assert.ok(d >= 2450 && d <= 4550, `重试抖动范围合理：${d}`);
  }
  assert.equal(computeRetryDelayMs(3, [1200, 3500, 8000]), null, '超过次数不再重试');
  ok('MapLibre 容量预算、C1 独占瓦片淘汰与抖动退避纯函数边界正确');
}

// 7) 行程离线规划：天地图整格双层成对 + 高德 GCJ 网格差异
{
  const coords = [];
  for (let i = 0; i < 20; i++) coords.push({ lat: 39.9 + i * 0.004, lon: 116.39 + i * 0.004, group: 'g1' });
  const p = planOfflineTileItems(coords, { source: 'tdt', minZoom: 10, maxZoom: 14, budget: 101 });
  assert.equal(p.items.length, p.cells * 2, '天地图每格必含 vec_w + cva_w 两张');
  assert.equal(p.items.length % 2, 0, '预算截断按整格（成对）截断不出现半层');
  assert.ok(p.items.length <= 101);
  const byCell = new Map();
  for (const it of p.items) {
    const k = `${it.z}/${it.x}/${it.y}`;
    byCell.set(k, (byCell.get(k) || 0) + 1);
  }
  assert.ok([...byCell.values()].every((n) => n === 2), '每个瓦片网格恰好 vec_w 与 cva_w 各一张');
  const aMapPlan = planOfflineTileItems(coords, { source: 'amap', minZoom: 16, maxZoom: 16, budget: 1000 });
  const tdtPlan16 = planOfflineTileItems(coords, { source: 'tdt', minZoom: 16, maxZoom: 16, budget: 1000 });
  assert.notDeepEqual(aMapPlan.items[0].x, tdtPlan16.items[0].x, '同一组北京点位在高德(GCJ)与天地图(WGS)下瓦片网格 x 应按 datum 区分');
  ok('行程瓦片统一规划器：天地图双层整格成对、预算无半层截断、高德 GCJ 网格与天地图 WGS 网格正确分流');
}

// 8) 浏览自动缓存队列：写入字节经后端验货，坏响应不入库
{
  const mem = new MemoryTileStore();
  const validPng = makePng256();
  const q = createBrowseCacheQueue({
    store: mem, minIntervalMs: 0, concurrency: 1,
    fetchImpl: async (url) => ({
      ok: true,
      arrayBuffer: async () => (String(url).includes('good') ? validPng : new TextEncoder().encode('<html>bad</html>')).buffer,
    }),
  });
  q.enqueue({ key: makeTileKey('osm', 3, 1, 2), url: 'https://julyyunna.art/good' });
  q.enqueue({ key: makeTileKey('osm', 3, 1, 3), url: 'https://julyyunna.art/bad' });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(await mem.has(makeTileKey('osm', 3, 1, 2)), true);
  assert.equal(await mem.has(makeTileKey('osm', 3, 1, 3)), false, '后台拉到 HTML 坏内容时被魔数闸拒绝入库');
  ok('浏览自动缓存后台队列：屏幕与存库解耦，HTML 坏响应被魔数闸拒收');
}

// 9) CSP 单源与 apiFetch 预检判定
{
  const uni = buildCspContent();
  assert.ok(cspAllowsConnect(uni, 'https://julyyunna.art/api/v1/health', 'https://localhost'));
  assert.ok(cspAllowsConnect(uni, 'https://localhost/api/v1/health', 'https://localhost'));
  assert.ok(cspAllowsConnect(uni, 'http://127.0.0.1:8080/api/v1/health', 'http://127.0.0.1:8080'), 'HTTP 同源请求必须被 self 正确匹配放行');
  const oldMapCsp = "default-src 'self'; script-src 'self'; connect-src 'self' https://nominatim.openstreetmap.org; img-src 'self' https://julyyunna.art;";
  assert.equal(cspAllowsConnect(oldMapCsp, 'https://julyyunna.art/api/v1/sync/v2/push', 'https://localhost'), false, '必须能识别旧地图页 CSP 拦截跨源同步请求');
  ok('CSP 单源允许本地包跨源 https API，且 cspAllowsConnect 能精确识别旧地图页 CSP 拦截');
}

// 附：Java 侧关键常量与前端对齐的静态一致性
{
  const javaPlan = readFileSync(new URL('../android/app/src/main/java/art/julyyunna/niuma/TilePackPlan.java', import.meta.url), 'utf8');
  assert.ok(javaPlan.includes('{yTms}') && javaPlan.includes('{yXyz}'));
  ok('原生 TilePackPlan URL 占位符与 JS formatDownloadTileUrl 规范一致');
}

console.log(`\nW1-Pro 瓦片大一统综合单测全部通过（${passed} 组）`);
