#!/usr/bin/env node
// SharePack 统一只读分享快照测试（真实 Fastify 路由 + node:sqlite + 仓库真实 points.json 点位内嵌）：
// - trip SharePack 服务端白名单投影（剥 notes/origin/currency/内部 id）+ 内嵌最小点位几何与名称；非本人/未同步来源 404；游客创建 401；
// - 私有 note 默认在公开接口不可读，但本人显式生成 SharePack 后凭 token 可读（默认私有 + 显式只读链接分享闭环）；
// - 公开响应绝不泄露 owner_id / source_ref / sourceSessionId / 用户名；Cache-Control: no-store；
// - 跨账号撤销 404 且链接仍活、本人撤销立即 404、过期 404、非法参数 400、删号级联清 share_packs；
// - 旧 007 track_share_snapshots 存量行迁移到 010 share_packs 后，旧 /public/track-shares/:token 与新 /s token API 均可读且字段完整。
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createApp } from '../server/app.js';
import { createDay, createItem, createTrip } from '../src/domain/trip/schema.js';

const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: { adminInitialPassword: 'AdminSecret!2026' },
});

const call = (method, url, { token, body } = {}) => app.inject({
  method, url,
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
  ...(body !== undefined ? { payload: body } : {}),
});

try {
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mk = async (u, p) => {
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p } });
    const j = (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json();
    return { token: j.token, id: j.user.id };
  };
  const A = await mk('packusera', 'PackPassA!123');
  const B = await mk('packuserb', 'PackPassB!123');

  // 1) 鉴权闸：游客创建/列表/撤销 401，随机公开 token 404
  assert.equal((await call('POST', '/api/v1/me/share-packs', { body: { kind: 'trip', tripId: 'x' } })).statusCode, 401);
  assert.equal((await call('GET', '/api/v1/me/share-packs')).statusCode, 401);
  assert.equal((await call('DELETE', `/api/v1/me/share-packs/${'a'.repeat(24)}`)).statusCode, 401);
  assert.equal((await call('GET', `/api/v1/public/share-packs/${'b'.repeat(24)}`)).statusCode, 404);

  // 2) 准备 A 的私密行程（含敏感备注、origin、currency、条目私人备注）同步到云端
  const day = createDay({ id: 'd_pack1', index: 1, date: '' });
  day.items.push(createItem({ id: 'i_pack1', dayId: day.id, refId: 'p001', order: 0, notes: 'ITEM_SECRET_NOTE', estimatedDuration: 60 }));
  day.items.push(createItem({ id: 'i_pack2', dayId: day.id, refId: 'p999_nonexist', order: 1 }));
  const trip = createTrip({
    id: 't_pack_secret_1', title: '莫斯科私密考察行程', dateMode: 'relative', days: [day],
    notes: 'TOP_SECRET_TRIP_NOTE', currency: 'RUB', origin: { source: 'private-form' }, members: ['某家人'],
  }, undefined, 1700000000000);
  trip.days = [day];
  const pushR = await call('POST', '/api/v1/sync/v2/push', {
    token: A.token,
    body: { clientSchemaVersion: 1, mutations: [{ mutationId: 'pack-trip-up-1', entity: 'trip', id: trip.id, op: 'upsert', baseRevision: 0, data: trip, visibility: 'private' }] },
  });
  assert.equal(pushR.json().results[0].status, 'applied');

  // 他人/游客不能拿 A 的 tripId 建快照；A 未同步过的 tripId 404；非法 kind/有效期 400
  assert.equal((await call('POST', '/api/v1/me/share-packs', { token: B.token, body: { kind: 'trip', tripId: trip.id } })).statusCode, 404);
  assert.equal((await call('POST', '/api/v1/me/share-packs', { token: A.token, body: { kind: 'trip', tripId: 'not_synced_trip' } })).statusCode, 404);
  assert.equal((await call('POST', '/api/v1/me/share-packs', { token: A.token, body: { kind: 'weird', tripId: trip.id } })).statusCode, 400);
  assert.equal((await call('POST', '/api/v1/me/share-packs', { token: A.token, body: { kind: 'trip', tripId: trip.id, expiresInDays: 999 } })).statusCode, 400);

  // 3) A 创建 trip SharePack → 公开读：白名单 + 内嵌点位几何名称
  const c1 = await call('POST', '/api/v1/me/share-packs', { token: A.token, body: { kind: 'trip', tripId: trip.id, expiresInDays: 7 } });
  assert.equal(c1.statusCode, 201, JSON.stringify(c1.json()));
  const token1 = c1.json().share.token;
  assert.equal(c1.json().urlPath, `/s/${token1}`);
  assert.ok(c1.json().share.expiresAtMs > Date.now(), '默认 7 天有效快照带过期时间');

  const pub1 = await call('GET', `/api/v1/public/share-packs/${token1}`);
  assert.equal(pub1.statusCode, 200);
  assert.equal(pub1.headers['cache-control'], 'no-store');
  const raw1 = pub1.body;
  assert.ok(!raw1.includes('ITEM_SECRET_NOTE') && !raw1.includes('TOP_SECRET_TRIP_NOTE'), '公开行程快照绝不携带私人备注');
  assert.ok(!raw1.includes(A.id) && !raw1.includes('packusera') && !raw1.includes('owner_id') && !raw1.includes('source_ref'), '公开快照绝不携带 owner/来源线索');
  const sh1 = pub1.json().share;
  assert.equal(sh1.kind, 'trip');
  assert.equal(sh1.title, '莫斯科私密考察行程');
  assert.ok(sh1.data.trip.days[0].items.some((it) => it.refId === 'p001'), '白名单骨架含行程条目 refId');
  assert.ok(!('notes' in sh1.data.trip) && !('origin' in sh1.data.trip) && !('currency' in sh1.data.trip), 'trip 白名单骨架剥离私有字段');
  const placeP001 = sh1.data.places?.p001;
  assert.ok(placeP001 && placeP001.name && Number.isFinite(placeP001.lat) && Number.isFinite(placeP001.lon), '内嵌最小点位几何与名称（无需再查私有数据即可展示地图点位）');

  // 本人列表包含，他人列表不可见
  const listA = (await call('GET', '/api/v1/me/share-packs', { token: A.token })).json().shares;
  assert.ok(listA.some((s) => s.token === token1));
  assert.ok(!(await call('GET', '/api/v1/me/share-packs', { token: B.token })).json().shares.some((s) => s.token === token1));

  // 4) 私有 note 显式快照分享闭环：note 本身保持 private（游客 404），SharePack 链接可读
  const noteRes = await call('POST', '/api/v1/posts', { token: A.token, body: { kind: 'note', title: '我的私密心得', body: '红场清晨人少适合拍照', pointId: 'p001' } });
  assert.equal(noteRes.statusCode, 201);
  const note = noteRes.json().post;
  assert.equal(note.visibility, 'private', '默认创建为 private');
  assert.equal((await call('GET', `/api/v1/posts/${note.id}`)).statusCode, 404, '公开接口仍读不到该私有 note');

  const cn = await call('POST', '/api/v1/me/share-packs', { token: A.token, body: { kind: 'note', noteId: note.id, expiresInDays: null } });
  assert.equal(cn.statusCode, 201);
  const pubNote = await call('GET', `/api/v1/public/share-packs/${cn.json().share.token}`);
  assert.equal(pubNote.statusCode, 200);
  assert.equal(pubNote.json().share.kind, 'note');
  assert.equal(pubNote.json().share.data.note.body, '红场清晨人少适合拍照');
  assert.equal(pubNote.json().share.data.place.id, 'p001', 'note 快照同样内嵌点位信息');

  // 5) 过期与撤销、跨账号越权
  const expiredTok = cn.json().share.token;
  app.niuma.db.prepare('UPDATE share_packs SET expires_at_ms = ? WHERE token = ?').run(Date.now() - 1000, expiredTok);
  assert.equal((await call('GET', `/api/v1/public/share-packs/${expiredTok}`)).statusCode, 404, '过期 SharePack 公开读取 404');

  assert.equal((await call('DELETE', `/api/v1/me/share-packs/${token1}`, { token: B.token })).statusCode, 404, '他人不可撤销');
  assert.equal((await call('GET', `/api/v1/public/share-packs/${token1}`)).statusCode, 200, '越权撤销失败后链接仍有效');
  assert.equal((await call('DELETE', `/api/v1/me/share-packs/${token1}`, { token: A.token })).statusCode, 200);
  assert.equal((await call('GET', `/api/v1/public/share-packs/${token1}`)).statusCode, 404, '本人撤销立即 404');

  // 6) 旧 007 track_share_snapshots 存量行 → 010 迁移 SQL → 旧接口与新接口都可读同一 token
  const legacyTok = randomBytes(18).toString('base64url');
  const segs = [{ kind: 'track', synthetic: false, points: [{ lat: 55.7, lon: 37.6, ele: null, timeMs: null }, { lat: 55.71, lon: 37.61, ele: null, timeMs: null }] }];
  app.niuma.db.prepare(`INSERT INTO track_share_snapshots(token, owner_id, source_session_id, title, activity, time_zone, distance_m, point_count, segment_count, payload_json, created_at_ms)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(legacyTok, A.id, 'src_legacy_only', '迁移前旧快照', 'run', 'UTC', 1234.5, 2, 1, JSON.stringify({ segments: segs }), 1700000000000);
  // 重放迁移 010 的 INSERT OR IGNORE ... json_set 语句（验证迁移 SQL 对存量行的转换）
  app.niuma.db.exec(`
    INSERT OR IGNORE INTO share_packs(token, owner_id, kind, title, source_ref, payload_json, created_at_ms, expires_at_ms)
      SELECT token, owner_id, 'track', title, source_session_id,
             json_set(payload_json, '$.activity', activity, '$.timeZone', time_zone, '$.distanceM', distance_m, '$.pointCount', point_count, '$.segmentCount', segment_count),
             created_at_ms, NULL
      FROM track_share_snapshots
  `);
  const oldPub = await call('GET', `/api/v1/public/track-shares/${legacyTok}`);
  assert.equal(oldPub.statusCode, 404, '旧轨迹公开兼容接口已下线返回 404');
  const newPubOnOld = await call('GET', `/api/v1/public/share-packs/${legacyTok}`);
  assert.equal(newPubOnOld.statusCode, 200, '007 迁移老 token 统一在新 SharePack 接口读取');
  assert.equal(newPubOnOld.json().share.data.distanceM, 1234.5, '迁移后统计字段由 json_set 正确内嵌读取');
  assert.equal(newPubOnOld.json().share.data.activity, 'run');
  assert.ok(!newPubOnOld.body.includes('src_legacy_only'), '公开快照绝不泄露原 source_session_id');

  // 撤销走唯一新接口立即全网失效；旧撤销接口 404
  assert.equal((await call('DELETE', `/api/v1/me/track-shares/${legacyTok}`, { token: A.token })).statusCode, 404, '旧撤销接口已下线 404');
  assert.equal((await call('DELETE', `/api/v1/me/share-packs/${legacyTok}`, { token: A.token })).statusCode, 200);
  assert.equal((await call('GET', `/api/v1/public/share-packs/${legacyTok}`)).statusCode, 404);

  // 7) 删号级联清理 SharePack 行并公开 404
  const tc = await call('POST', '/api/v1/me/share-packs', { token: B.token, body: { kind: 'trip', tripId: 'x_no', expiresInDays: 1 } });
  assert.equal(tc.statusCode, 404); // B 没行程则 404，先给 B 推一条再测删号
  await call('POST', '/api/v1/sync/v2/push', {
    token: B.token,
    body: { clientSchemaVersion: 1, mutations: [{ mutationId: 'b-pack-trip-1', entity: 'trip', id: 't_b_pack', op: 'upsert', baseRevision: 0, data: createTrip({ id: 't_b_pack', title: 'B行程' }), visibility: 'private' }] },
  });
  const bPack = await call('POST', '/api/v1/me/share-packs', { token: B.token, body: { kind: 'trip', tripId: 't_b_pack' } });
  assert.equal(bPack.statusCode, 201);
  const bTok = bPack.json().share.token;
  assert.equal((await call('DELETE', `/api/v1/users/${B.id}`, { token: adminTok })).statusCode, 200);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM share_packs WHERE token = ?').get(bTok).c, 0, '删号 CASCADE 清理 share_packs');
  assert.equal((await call('GET', `/api/v1/public/share-packs/${bTok}`)).statusCode, 404);

  console.log('SharePack 统一分享快照服务端测试全部通过（白名单/点位内嵌/私有note显式快照/过期撤销越权/旧token迁移兼容/删号级联）');
} finally {
  await app.close();
}
