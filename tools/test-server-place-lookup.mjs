#!/usr/bin/env node
// 服务端外部点位搜索代理（place-lookup）专项测试：Key 藏服务端、WGS/GCJ 互转、限流闸、熔断、周边合并、SSRF 白名单与零外呼拦截
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { parseMapLinkOrCoords, isAllowedMapLinkUrl, mapOsmTagsToCategory, mergePlaceCandidates } from '../src/domain/place/place-sources.js';
import { createRateSpacer } from '../server/modules/place-lookup.js';
import { gcj2wgs } from '../src/domain/geo/coords.js';

// 1) 纯解析与白名单
{
  const p1 = parseMapLinkOrCoords('55.75124, 37.61842');
  assert.deepEqual({ kind: p1.kind, lat: p1.lat, lon: p1.lon }, { kind: 'coords', lat: 55.75124, lon: 37.61842 });

  const amapPos = parseMapLinkOrCoords('https://uri.amap.com/marker?position=116.3974,39.9087&name=test');
  assert.equal(amapPos.kind, 'coords');
  assert.equal(amapPos.convertedFrom, 'gcj02');
  const [wLat, wLon] = gcj2wgs(39.9087, 116.3974);
  assert.ok(Math.abs(amapPos.lat - wLat) < 1e-5 && Math.abs(amapPos.lon - wLon) < 1e-5, '高德 position=lon,lat 按 GCJ 转 WGS');

  const g1 = parseMapLinkOrCoords('https://www.google.com/maps/place/Test/@55.7512,37.6184,19z');
  assert.equal(g1.lat, 55.7512);
  const g2 = parseMapLinkOrCoords('https://www.google.com/maps/place/data=!4m2!3m1!1s0x0:0x1!3d55.75!4d37.62');
  assert.equal(g2.lon, 37.62);

  assert.equal(isAllowedMapLinkUrl('http://127.0.0.1:8080/admin'), false);
  assert.equal(isAllowedMapLinkUrl('file:///etc/passwd'), false);
  assert.equal(isAllowedMapLinkUrl('https://amap.com.evil.com/x'), false, '后缀欺骗域名拦截');
  assert.equal(isAllowedMapLinkUrl('https://uri.amap.com/marker?position=116,39'), true);

  const c1 = mapOsmTagsToCategory({ amenity: 'cafe' });
  assert.equal(c1.categoryId, 'food.dining');
  assert.equal(c1.type, '餐饮');
  const merged = mergePlaceCandidates([
    [{ name: '甲咖啡馆', lat: 55.75, lon: 37.61, provider: '高德' }],
    [{ name: '甲咖啡馆', lat: 55.7501, lon: 37.6101, provider: 'OSM' }, { name: '另一家店', lat: 55.80, lon: 37.70, provider: 'OSM' }],
  ]);
  assert.equal(merged.length, 2, '多源结果按 60m + 同名去重');
}

// 2) 全局速率间隔器（mock 时钟与 sleep，零真实等待）
{
  const sleeps = [];
  let fakeNow = 0;
  const gate = createRateSpacer({ intervalMs: 1050, now: () => fakeNow, sleep: async (ms) => { sleeps.push(ms); fakeNow += ms; } });
  const r1 = await gate.acquire(1500);
  const r2 = await gate.acquire(1500);
  const r3 = await gate.acquire(1500);
  const r4 = await gate.acquire(500);
  assert.equal(r1.ok && r2.ok && r3.ok, true);
  assert.deepEqual(sleeps, [1050, 1050], '第 1 次立即执行，第 2/3 次各等 1.05s（醒来后槽位严格相隔 1.05s，全站 ≤1 req/s）');
  assert.equal(r4.ok, false, '排队预计等待超过 maxQueueWaitMs 直接软拒绝不无限积压');
}

// 3) 真实 Fastify 路由 + mock fetch（零真实外网）
{
  const SECRET_KEY = 'SECRET_AMAP_WEB_KEY_999';
  const calls = [];
  const mockFetch = async (url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, opts });
    // Amap 关键字搜索：按关键词区分三种行为（充足结果 / 少结果 / 持续失败）
    if (u.includes('/v5/place/text')) {
      const kw = decodeURIComponent(u.split('keywords=')[1] || '').split('&')[0];
      if (kw.includes('故障')) return { ok: false, status: 500, json: async () => ({}) };
      if (kw.includes('充足')) {
        return {
          ok: true, status: 200,
          json: async () => ({ status: '1', pois: [1, 2, 3].map((n) => ({ id: `B0AMAP${n}`, name: `充足商户${n}`, location: `81.320${n},43.910${n}`, type: '餐饮服务;中餐厅' })) }),
        };
      }
      return {
        ok: true, status: 200,
        json: async () => ({ status: '1', pois: [{ id: 'B0POI1', name: '六星街商户', location: '81.32,43.91', type: '餐饮服务;特色餐饮' }] }),
      };
    }
    if (u.includes('nominatim') && u.includes('/search')) {
      return {
        ok: true, status: 200,
        json: async () => ([
          {
            place_id: 1, osm_type: 'node', osm_id: 555, lat: '55.751', lon: '37.619', name: 'Московский тест', localname: 'Московский тест',
            display_name: 'Московский тест, Москва',
            namedetails: { 'name:zh': '莫斯科测试点', 'name:en': 'Moscow Test' },
            address: { country_code: 'ru', city: 'Moscow' },
            extratags: { amenity: 'cafe', opening_hours: '10:00-22:00', wikidata: 'Q123' },
          },
        ]),
      };
    }
    if (u.includes('overpass')) {
      return {
        ok: true, status: 200,
        json: async () => ({
          elements: [
            { type: 'way', id: 22, center: { lat: 55.7515, lon: 37.611 }, tags: { name: '远处公园', leisure: 'park' } },
            { type: 'node', id: 11, lat: 55.75, lon: 37.61, tags: { name: '近处咖啡', amenity: 'cafe' } },
          ],
        }),
      };
    }
    if (u.includes('maps.app.goo.gl/ssrf') || u.includes('maps.app.goo.gl/internal')) {
      return { ok: false, status: 302, headers: { get: () => 'http://169.254.169.254/latest/meta-data' }, text: async () => '' };
    }
    if (u.includes('maps.app.goo.gl/good')) {
      return { ok: false, status: 302, headers: { get: () => 'https://www.google.com/maps/@55.7522,37.6156,19z' }, text: async () => '' };
    }
    throw new Error('unexpected url in mock: ' + u);
  };

  const app = createApp({
    dbPath: ':memory:',
    env: { NODE_ENV: 'test' },
    configOverrides: { adminInitialPassword: 'AdminSecret!2026', amapWebServiceKey: SECRET_KEY },
    fetchImpl: mockFetch,
    sleepImpl: async () => {}, // 测试中免真实 1s 等待，限流逻辑已在第 2 节独立验证
  });
  const call = (method, url, { token, body } = {}) => app.inject({
    method, url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { payload: body } : {}),
  });

  try {
    // 匿名禁调外部代理
    assert.equal((await call('GET', '/api/v1/place-lookup/search?q=test')).statusCode, 401);
    assert.equal((await call('POST', '/api/v1/place-lookup/resolve-link', { body: { url: 'https://maps.app.goo.gl/good' } })).statusCode, 401);

    const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'lookupu', password: 'LookupPass!1' } });
    const tok = (await call('POST', '/api/v1/auth/login', { body: { username: 'lookupu', password: 'LookupPass!1' } })).json().token;

    // 高德充足结果：不调 OSM、Key 不外泄、坐标转 WGS84
    const rAmap = await call('GET', '/api/v1/place-lookup/search?q=' + encodeURIComponent('充足商户') + '&city=' + encodeURIComponent('伊宁') + '&inChina=1', { token: tok });
    assert.equal(rAmap.statusCode, 200);
    const jAmap = rAmap.json();
    assert.equal(jAmap.candidates.length, 3);
    assert.ok(!JSON.stringify(jAmap).includes(SECRET_KEY), '返回给客户端的数据绝不包含高德 Key');
    assert.ok(calls.some((c) => c.url.includes('/v5/place/text') && c.url.includes('key=' + SECRET_KEY)), '服务端向上游请求附带 Key');
    assert.equal(jAmap.sources.osm?.skipped, 'amap-sufficient', '高德结果充足时跳过 OSM 节省公共配额');
    const expAmap = gcj2wgs(43.9101, 81.3201);
    assert.ok(Math.abs(jAmap.candidates[0].lat - expAmap[0]) < 1e-4 && Math.abs(jAmap.candidates[0].lon - expAmap[1]) < 1e-4, '返回坐标已是 WGS84');

    // 高德只有 1 条时调 OSM 合并（mock 关键词「混合」落默认 Amap 1 条分支 + OSM 莫斯科测试点 → 不同名字距离远不合并）
    const rMix = await call('GET', '/api/v1/place-lookup/search?q=' + encodeURIComponent('混合') + '&inChina=1', { token: tok });
    assert.ok(rMix.json().candidates.length >= 2, '高德不足时合并 OSM 候选');

    // 熔断：连续 4 次 Amap 故障后第 5 次不再打上游
    let amapFailCallsBefore = calls.filter((c) => c.url.includes('/v5/place/text')).length;
    for (let i = 0; i < 4; i++) {
      await call('GET', `/api/v1/place-lookup/search?q=${encodeURIComponent('故障' + i)}&prefer=amap`, { token: tok });
    }
    const afterFour = calls.filter((c) => c.url.includes('/v5/place/text')).length;
    assert.equal(afterFour - amapFailCallsBefore, 4, '4 次故障均打上游');
    const fifth = await call('GET', `/api/v1/place-lookup/search?q=${encodeURIComponent('故障5')}&prefer=amap`, { token: tok });
    assert.equal(calls.filter((c) => c.url.includes('/v5/place/text')).length, afterFour, '熔断开启期间不再打上游');
    assert.equal(fifth.statusCode, 200, '熔断软降级 HTTP 200 不炸页面');

    // Overpass 周边吸附：way 用 center 坐标、按距离近远排序、分类映射
    const nb = (await call('GET', '/api/v1/place-lookup/nearby?lat=55.75&lon=37.61&inChina=0', { token: tok })).json();
    assert.equal(nb.candidates.length, 2);
    assert.equal(nb.candidates[0].name, '近处咖啡');
    assert.equal(nb.candidates[0].categoryId, 'food.dining');
    assert.equal(nb.candidates[1].name, '远处公园');
    assert.equal(nb.candidates[1].categoryId, 'nature.park');

    // SSRF：直连内网 IP 零外呼；短链跳内网 metadata 拦截且绝不跟随到 169.254.169.254；正常短链跳 Google 坐标一次请求即解
    const beforeSsrf = calls.length;
    const ssrf1 = (await call('POST', '/api/v1/place-lookup/resolve-link', { token: tok, body: { url: 'http://127.0.0.1:8787/api/v1/health' } })).json();
    assert.equal(ssrf1.kind, 'unsupported');
    assert.equal(calls.length, beforeSsrf, '非白名单内网地址零出站请求');

    const ssrf2 = (await call('POST', '/api/v1/place-lookup/resolve-link', { token: tok, body: { url: 'https://maps.app.goo.gl/internal' } })).json();
    assert.notEqual(ssrf2.kind, 'coords');
    assert.equal(calls.some((c) => c.url.includes('169.254.169.254')), false, '云元数据地址绝不被请求');

    const beforeGood = calls.length;
    const good = (await call('POST', '/api/v1/place-lookup/resolve-link', { token: tok, body: { url: 'https://maps.app.goo.gl/good' } })).json();
    assert.equal(good.kind, 'coords');
    assert.equal(good.candidate.lat, 55.7522);
    assert.equal(calls.length, beforeGood + 1, '首跳 Location 含坐标时直接返回，不多发无效请求');

    const directAmap = (await call('POST', '/api/v1/place-lookup/resolve-link', { token: tok, body: { url: 'https://uri.amap.com/marker?position=116.3974,39.9087' } })).json();
    assert.equal(directAmap.kind, 'coords');
    assert.equal(directAmap.candidate.convertedFrom, 'gcj02');

    console.log('✅ place-lookup 真实路由：鉴权/Key 隐藏/WGS 转换/OSM 合并/熔断/周边 Overpass/SSRF 拦截 全部通过');
  } finally {
    await app.close();
  }
}
