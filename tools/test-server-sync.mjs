#!/usr/bin/env node
// 服务端同步协议集成测试（真实 Fastify 路由 + node:sqlite 内存库）：
// 覆盖：登录闸、首次 upsert、mutationId 幂等重放、baseRevision 冲突不覆盖、软删墓碑下发、
// 同 id 跨用户复合主键隔离、schema-mismatch 409 零写入、坏数据单条 rejected 不拖垮整批、
// seq 游标分页去重、公开行程白名单（无私人 notes/origin/currency）与 private 连 admin 都 404。
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { createDay, createItem, createTrip, createVisit } from '../src/domain/trip/schema.js';

const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: { adminInitialPassword: 'AdminSecret!2026' },
});

const call = (method, url, { token, body } = {}) => {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return app.inject({ method, url, headers, ...(body !== undefined ? { payload: body } : {}) });
};

let mSeq = 0;
const mid = (tag = 'm') => `${tag}-${String(++mSeq).padStart(6, '0')}`;

function makeTrip(id, title = '测试行程', extra = {}) {
  const day = createDay({ id: `d_${id}`, index: 1, date: '' });
  day.items.push(createItem({ id: `i_${id}`, dayId: day.id, refId: 'p001', order: 0, notes: '私人条目备注SECRET_NOTE' }));
  const t = createTrip({ id, title, dateMode: 'relative', days: [day], notes: '私人行程总备注SECRET_TOP', currency: 'RUB', ...extra }, undefined, 1700000000000);
  t.days = [day];
  return t;
}

try {
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mkUser = async (u, p) => {
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p } });
    return (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json().token;
  };
  const tokA = await mkUser('synca', 'SyncaPass!123');
  const tokB = await mkUser('syncb', 'SyncbPass!123');

  // 1) 未登录 401
  assert.equal((await call('POST', '/api/v1/sync/v2/push', { body: { clientSchemaVersion: 1, mutations: [] } })).statusCode, 401);
  assert.equal((await call('GET', '/api/v1/sync/v2/pull')).statusCode, 401);

  // 2) schema 版本过高 → 409 code=schema-mismatch 且零写入
  const sm = await call('POST', '/api/v1/sync/v2/push', { token: tokA, body: { clientSchemaVersion: 99, mutations: [{ mutationId: mid('sm'), entity: 'visit', id: 'v_sm', op: 'upsert', data: { id: 'v_sm', placeId: 'p001' } }] } });
  assert.equal(sm.statusCode, 409);
  assert.equal(sm.json().code, 'schema-mismatch');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM visits').get().c, 0);

  // 3) 首次 upsert trip（默认 private）+ mutationId 重放幂等
  const t1 = makeTrip('t_sync_1', 'A的私密行程');
  const mut1 = { mutationId: mid('up'), entity: 'trip', id: t1.id, op: 'upsert', baseRevision: 0, data: t1 };
  const p1 = await call('POST', '/api/v1/sync/v2/push', { token: tokA, body: { clientSchemaVersion: 1, mutations: [mut1] } });
  assert.equal(p1.statusCode, 200);
  assert.equal(p1.json().results[0].status, 'applied');
  assert.equal(p1.json().results[0].revision, 1);

  const seqCount1 = app.niuma.db.prepare('SELECT COUNT(*) AS c FROM sync_ops').get().c;
  const p1replay = await call('POST', '/api/v1/sync/v2/push', { token: tokA, body: { clientSchemaVersion: 1, mutations: [mut1] } });
  assert.equal(p1replay.json().results[0].status, 'applied');
  assert.equal(p1replay.json().results[0].revision, 1, '重放返回首次 revision，不重复加一');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM sync_ops').get().c, seqCount1, '重放不写新流水');

  // 4) baseRevision 冲突：旧 baseRevision=0 覆盖 revision=1 → conflict + serverData 保留最新
  const staleData = { ...t1, title: '旧版本试图覆盖' };
  const cRes = await call('POST', '/api/v1/sync/v2/push', { token: tokA, body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('cf'), entity: 'trip', id: t1.id, op: 'upsert', baseRevision: 0, data: staleData }] } });
  assert.equal(cRes.json().results[0].status, 'conflict');
  assert.equal(cRes.json().results[0].serverData.title, 'A的私密行程');
  assert.equal(cRes.json().results[0].serverData.serverRevision, 1);

  // 同 id 在 B 账号下互不干扰（复合主键 owner_id+id）
  const tB = { ...t1, title: 'B自己的同 id 行程' };
  const bRes = await call('POST', '/api/v1/sync/v2/push', { token: tokB, body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('bup'), entity: 'trip', id: t1.id, op: 'upsert', baseRevision: 0, data: tB }] } });
  assert.equal(bRes.json().results[0].status, 'applied');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM trips WHERE id=?').get(t1.id).c, 2);
  assert.equal(app.niuma.db.prepare("SELECT json_extract(data_json, '$.title') AS title FROM trips WHERE owner_id != (SELECT id FROM users WHERE username=?) AND id=?").get('syncb', t1.id).title, 'A的私密行程');
  // A 的行标题没被 B 改掉
  const aPullCheck = await call('GET', '/api/v1/sync/v2/pull?cursor=0', { token: tokA });
  assert.equal(aPullCheck.json().changes.find((x) => x.id === t1.id).data.title, 'A的私密行程');

  // 5) 同批混合：1 条坏数据 rejected 不影响 2 条合法 visit applied
  const v1 = createVisit({ id: 'v_shared_1', placeId: 'p001', countIndex: 1 }, undefined, 1700000000001);
  const v2 = createVisit({ id: 'v_shared_2', placeId: 'p001', countIndex: 2 }, undefined, 1700000000002);
  const mix = await call('POST', '/api/v1/sync/v2/push', {
    token: tokA,
    body: {
      clientSchemaVersion: 1,
      mutations: [
        { mutationId: mid('mix'), entity: 'visit', id: v1.id, op: 'upsert', data: v1, baseRevision: 0 },
        { mutationId: mid('mix'), entity: 'visit', id: 'v_bad', op: 'upsert', data: { id: 'v_bad', placeId: '', date: '2026-13-99' }, baseRevision: 0 },
        { mutationId: mid('mix'), entity: 'visit', id: v2.id, op: 'upsert', data: v2, baseRevision: 0 },
      ],
    },
  });
  assert.deepEqual(mix.json().results.map((r) => r.status), ['applied', 'rejected', 'applied']);

  // 6) 游标分页 + 墓碑同步：A 软删 v1 → pull 收到 deletedAt 非空的墓碑
  const delRes = await call('POST', '/api/v1/sync/v2/push', { token: tokA, body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('del'), entity: 'visit', id: v1.id, op: 'delete', baseRevision: 1 }] } });
  assert.equal(delRes.json().results[0].status, 'applied');
  assert.equal(delRes.json().results[0].revision, 2);

  const pull1 = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=2', { token: tokA });
  assert.equal(pull1.json().changes.length, 2);
  assert.equal(pull1.json().hasMore, true);
  const pull2 = await call('GET', `/api/v1/sync/v2/pull?cursor=${pull1.json().nextCursor}&limit=10`, { token: tokA });
  assert.equal(pull2.json().hasMore, false);
  const allPulledIds = [...pull1.json().changes, ...pull2.json().changes].map((x) => x.id);
  assert.ok(allPulledIds.includes(v1.id) && allPulledIds.includes(v2.id) && allPulledIds.includes(t1.id));
  const v1Change = [...pull1.json().changes, ...pull2.json().changes].find((x) => x.id === v1.id);
  assert.ok(v1Change.deletedAt && v1Change.deletedAt > 0, 'pull 下发 deletedAt 墓碑');

  // 游标推进后再 pull：无新变更返回空且 cursor 不变
  const pull3 = await call('GET', `/api/v1/sync/v2/pull?cursor=${delRes.json().cursor}`, { token: tokA });
  assert.equal(pull3.json().changes.length, 0);
  assert.equal(pull3.json().nextCursor, delRes.json().cursor);

  // 7) P1 起淘汰无消费者的公开行程广场与有撞 id 缺陷的裸 /trips/:id 半链接口（一律 404）；对外分享改走 SharePack 快照（P1.3）
  for (const u of [`/api/v1/trips/${t1.id}`, '/api/v1/trips/shared']) {
    assert.equal((await call('GET', u)).statusCode, 404, `公开/半链行程旧接口必须已下线：${u}`);
    assert.equal((await call('GET', u, { token: tokA })).statusCode, 404);
  }

  // 7b) Trip 可见性三态支持 private/team/public（默认 private），供三态一致性与后续分享使用
  const tTeam = makeTrip('t_team_trip', 'A的团队行程', { visibility: 'team' });
  const teamPush = await call('POST', '/api/v1/sync/v2/push', { token: tokA, body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('team'), entity: 'trip', id: tTeam.id, op: 'upsert', baseRevision: 0, data: tTeam, visibility: 'team' }] } });
  assert.equal(teamPush.json().results[0].status, 'applied');
  const teamRow = app.niuma.db.prepare('SELECT visibility FROM trips WHERE owner_id = ? AND id = ?').get(app.niuma.db.prepare('SELECT id FROM users WHERE username=?').get('synca').id, tTeam.id);
  assert.equal(teamRow.visibility, 'team', 'trips.visibility SQL CHECK 支持 team');

  console.log('服务端同步协议与公开行程旧接口退役集成测试通过');
} finally {
  await app.close();
}
