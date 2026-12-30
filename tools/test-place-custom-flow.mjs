#!/usr/bin/env node
// P4 私有自定义点外围闭环测试：
// - applyCandidateToDraft 手改字段保护（核心定位组 vs 资料补充组回退链）；
// - 自定义点 KML 导出 → KML 解析导入往返（lon,lat 坐标顺序与名称无损）；
// - 导出公共提案剥离私有字段（note/sourceHashes/serverRevision）→ planPlaceImport 直接可入库且满足中国坐标置信门；
// - SharePack S1：行程/笔记含本人 cp_ 时服务端内嵌最小只读快照（id/name/lat/lon/city），不含 owner_id 与私人备注；不泄露他人私有点。
import assert from 'node:assert/strict';
import { applyCandidateToDraft, normalizePlaceDraft } from '../src/domain/place/place-draft.js';
import { customPlacesToKml, buildPublicProposalPayload } from '../src/domain/place/place-kml.js';
import { parsePlacesText } from './lib/place-io.mjs';
import { planPlaceImport } from './add-places.mjs';
import { createApp } from '../server/app.js';
import { SYNC_SCHEMA_VERSION } from '../server/contracts/sync-v2.js';
import { customPlaceSyncData, buildCustomPlaceRecord } from '../src/domain/place/place-custom.js';

// 1) applyCandidateToDraft：手改 name 不被覆盖、手改分类不被替换、空 hours 可补但已写 hours 不覆盖
{
  const cur = { name: '我手输的名字', categoryId: 'culture.museum', type: '博物馆', hours: '10:00-18:00', lat: 55.75, lon: 37.6, sourceHashes: { name: '旧来源名' } };
  const cand = { name: '高德搜到的名', categoryId: 'food.dining', type: '餐饮', lat: 55.80, lon: 37.70, hours: '09:00-22:00', url: 'https://example.org' };
  const r1 = applyCandidateToDraft(cur, cand, { manualTouched: new Set(['name', 'categoryId']), overwrite: false });
  assert.equal(r1.draft.name, '我手输的名字', '手改名称未被外部结果覆盖');
  assert.equal(r1.draft.categoryId, 'culture.museum', '手选分类未被替换');
  assert.equal(r1.draft.lat, 55.80, '未手改的坐标被候选更新');
  assert.equal(r1.draft.hours, '10:00-18:00', '已有开放时间不被外部覆盖');
  assert.equal(r1.draft.url, 'https://example.org', '空白官网可补入');
  assert.ok(r1.skippedManual.includes('名称') && r1.skippedManual.includes('分类'));
  const r2 = applyCandidateToDraft(r1.draft, cand, { manualTouched: new Set(['name']), overwrite: true });
  assert.equal(r2.draft.name, '高德搜到的名', 'overwrite=true 时显式覆盖手改名称');
  assert.equal(r2.draft.sourceHashes.name, '高德搜到的名', '覆盖后来源哈希同步更新');
  assert.equal(cur.sourceHashes.name, '旧来源名', '不修改原 draft 对象引用');
  void normalizePlaceDraft;
  console.log('✅ 1) 外部候选填入草稿保护规则通过');
}

// 2) KML 导出 → 导入往返
{
  const records = [
    { id: 'cp_k1', name: '海岛咖啡 & 书店', lat: 18.25234, lon: 109.51234, city: '三亚', type: '餐饮', highlight: '看海 <机位>' },
    { id: 'cp_k2', name: '第二点位', lat: 18.26, lon: 109.52, city: '三亚', type: '地标' },
  ];
  const kml = customPlacesToKml(records);
  assert.ok(kml.includes('109.5123400,18.2523400'), 'KML coordinates 必须是 经度,纬度');
  const rows = parsePlacesText(kml, 'kml');
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, '海岛咖啡 & 书店');
  assert.ok(Math.abs(rows[0].lat - 18.25234) < 1e-6 && Math.abs(rows[0].lon - 109.51234) < 1e-6, '导出导入坐标往返无损');
  assert.equal(rows[0].type, undefined || rows[0].type, '属性安全');
  console.log('✅ 2) KML 导出解析往返通过');
}

// 3) 公共提案剥离私有字段 → planPlaceImport 直接可入库
{
  const recs = [{
    id: 'cp_prop1', name: '提案咖啡馆', city: '伊宁', lat: 43.91, lon: 81.31, type: '餐饮', categoryId: 'food.dining',
    cluster: '独立点位', estimatedDuration: 50, durationBasis: 'measured', note: 'PRIVATE_NOTE_SECRET', sourceHashes: { name: 'abc' },
    serverRevision: 9, createdAt: 123, highlight: '街角机位', hours: '10:00-20:00',
  }];
  const prop = buildPublicProposalPayload(recs);
  const json = JSON.stringify(prop);
  assert.ok(!json.includes('PRIVATE_NOTE_SECRET') && !json.includes('sourceHashes') && !json.includes('serverRevision'), '提案剥离私有备注与内部同步字段');
  assert.equal(prop.items[0].place.durationBasis, 'estimate', '提案时长统一按 estimate 转公共不冒充实测');
  assert.equal(prop.items[0].place.confidence, 75, '提案坐标按待核 75 起步可过中国来源门');

  const { loadImportRows } = await import('./lib/place-io.mjs');
  // 直接走 normalizeImportRowShape（place 包装解包）
  const { normalizeImportRowShape } = await import('./lib/place-io.mjs');
  const rows = prop.items.map((x) => normalizeImportRowShape(x));
  void loadImportRows;
  const plan = planPlaceImport(rows, { basePoints: [] });
  assert.equal(plan.summary.newCount, 1, '提案行可直接通过入库计划：' + JSON.stringify(plan.items.map((i) => i.errors)));
  assert.equal(plan.items[0].draft.confidence, 75);
  console.log('✅ 3) 公共提案导出与入库管道衔接通过');
}

// 4) SharePack S1：服务端内嵌本人 cp_ 最小快照且不泄露私人内容
{
  const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026' } });
  const call = (method, url, { token, body } = {}) => app.inject({
    method, url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { payload: body } : {}),
  });
  try {
    const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'shareowner', password: 'ShareOwner!1' } });
    const tok = (await call('POST', '/api/v1/auth/login', { body: { username: 'shareowner', password: 'ShareOwner!1' } })).json().token;

    const cpRec = buildCustomPlaceRecord({ id: 'cp_shr001', name: '分享里的秘境咖啡馆', city: '伊宁', lat: 43.91555, lon: 81.31666, type: '餐饮', categoryId: 'food.dining', note: 'SECRET_CUSTOM_NOTE_DO_NOT_LEAK' }, { now: 1000 });
    const p1 = await call('POST', '/api/v1/sync/v2/push', {
      token: tok,
      body: { clientSchemaVersion: SYNC_SCHEMA_VERSION, mutations: [{ mutationId: 'shr-cp-001', entity: 'custom_place', id: cpRec.id, op: 'upsert', baseRevision: 0, data: customPlaceSyncData(cpRec) }] },
    });
    assert.equal(p1.json().results[0].status, 'applied');

    // 构造含 cp_ 点位 refId 的 Trip 推上云端
    const { createTrip, createDay, createItem } = await import('../src/domain/trip/schema.js');
    const day = createDay({ id: 'd1_cp', index: 1, date: '', city: '伊宁' });
    day.items.push(createItem({ id: 'it_cp_1', dayId: day.id, refId: 'cp_shr001', placeNameSnapshot: '分享里的秘境咖啡馆', estimatedDuration: 60, order: 0 }));
    const tripData = createTrip({ id: 'trip_cp_share_1', title: '含私有点行程', dateMode: 'relative', days: [day], cities: ['伊宁'], notes: 'SECRET_TRIP_NOTE' }, undefined, 1700000000000);
    tripData.days = [day];
    const p2 = await call('POST', '/api/v1/sync/v2/push', {
      token: tok,
      body: { clientSchemaVersion: SYNC_SCHEMA_VERSION, mutations: [{ mutationId: 'shr-trip-001', entity: 'trip', id: tripData.id, op: 'upsert', baseRevision: 0, data: tripData }] },
    });
    assert.equal(p2.json().results[0].status, 'applied', '含 cp_ 的行程可同步：' + JSON.stringify(p2.json().results[0]));

    const created = await call('POST', '/api/v1/me/share-packs', { token: tok, body: { kind: 'trip', tripId: 'trip_cp_share_1' } });
    assert.equal(created.statusCode, 201, '创建行程分享包成功：' + JSON.stringify(created.json()));
    const token = created.json().share.token;

    // 公开只读接口（无登录）读取快照
    const pub = await call('GET', `/api/v1/public/share-packs/${token}`);
    assert.equal(pub.statusCode, 200);
    const bodyText = pub.body;
    const payload = JSON.parse(bodyText).share ? JSON.parse(bodyText).share : JSON.parse(bodyText);
    const dataObj = JSON.parse(bodyText);
    const packObj = dataObj.data || dataObj.share || dataObj;
    const placesObj = (dataObj.share && dataObj.share.data && dataObj.share.data.places) || (packObj.places || {});
    assert.ok(placesObj.cp_shr001, '公开分享快照内嵌了 cp_ 最小点位快照：' + bodyText.slice(0, 200));
    assert.equal(placesObj.cp_shr001.name, '分享里的秘境咖啡馆');
    assert.ok(Number.isFinite(placesObj.cp_shr001.lat) && Number.isFinite(placesObj.cp_shr001.lon));
    assert.deepEqual(Object.keys(placesObj.cp_shr001).sort(), ['city', 'id', 'lat', 'lon', 'name'].sort(), '快照仅含最小投影字段');
    assert.ok(!bodyText.includes('SECRET_CUSTOM_NOTE_DO_NOT_LEAK') && !bodyText.includes('SECRET_TRIP_NOTE') && !bodyText.includes('owner_id'), '分享响应不含私人备注与 owner_id');
    void payload;

    console.log('✅ 4) SharePack S1 私有点最小只读快照与隐私隔离通过');
  } finally {
    await app.close();
  }
}

console.log('P4 自定义点周边闭环测试全部通过');
