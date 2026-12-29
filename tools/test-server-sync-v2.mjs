#!/usr/bin/env node
// SyncCore v2 专项测试：
// - 真实 Fastify 路由（/api/v1/sync/v2/push|pull|entity 唯一正式路径，旧 URL 别名已 404；同一 sync_ops 流水，change_seq 零写入）；
// - Trip / Visit / Leg 三类 EntityAdapter（Leg 补 D1 通行先验跨设备同步）：upsert/幂等/conflict/墓碑/跨用户隔离；
// - entity_type 应用层注册表校验（未注册单条 rejected 不拖垮整批；SQL 层无 entity_type CHECK 枚举）；
// - 内容未变快路径（同内容新 mutationId 不空转 revision、不写 sync_ops）；
// - 注入自定义 fieldMerge EntityAdapter + singleton 校验（证明 validate / baseRevision 或 fieldMerge 通用内核可扩展）。
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db/client.js';
import { createSyncCore } from '../server/sync/core.js';
import { createDay, createItem, createTrip, createVisit, createTransitLeg } from '../src/domain/trip/schema.js';
import { SYNC_SCHEMA_VERSION } from '../src/domain/contracts/sync-v2.js';

let mSeq = 0;
const mid = (tag = 'm') => `${tag}-${String(++mSeq).padStart(6, '0')}`;

function makeTrip(id, title = '同步行程', extra = {}) {
  const day = createDay({ id: `d_${id}`, index: 1, date: '' });
  day.items.push(createItem({ id: `i_${id}`, dayId: day.id, refId: 'p001', order: 0 }));
  const t = createTrip({ id, title, dateMode: 'relative', days: [day], ...extra }, undefined, 1700000000000);
  t.days = [day];
  return t;
}

// ── 一、真实路由集成测试 ─────────────────────────────────────────────
{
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
      return (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json().token;
    };
    const tokA = await mk('v2usera', 'V2UseraPass!1');
    const tokB = await mk('v2userb', 'V2UserbPass!1');
    const uidA = (await call('GET', '/api/v1/auth/me', { token: tokA })).json().user.id;

    // 1) 登录闸与 schema-mismatch 闸（v2 路径）
    assert.equal((await call('POST', '/api/v1/sync/v2/push', { body: { clientSchemaVersion: 1, mutations: [] } })).statusCode, 401);
    assert.equal((await call('GET', '/api/v1/sync/v2/pull')).statusCode, 401);
    const sm = await call('POST', '/api/v1/sync/v2/push', {
      token: tokA,
      body: { clientSchemaVersion: SYNC_SCHEMA_VERSION + 50, mutations: [{ mutationId: mid('sm'), entity: 'leg', id: 'l_sm', op: 'upsert', data: { id: 'l_sm' } }] },
    });
    assert.equal(sm.statusCode, 409);
    assert.equal(sm.json().code, 'schema-mismatch');
    assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM transit_legs').get().c, 0, 'schema-mismatch 整批零写入');

    // 2) Leg 同步闭环（D1 通行先验跨设备）：upsert → 幂等回放 → 内容未变快路径 → 冲突 → 更新 → 软删墓碑
    const leg1 = createTransitLeg({ id: 'leg_d1_1', tripId: 't_x', dayId: 'd_1', mode: 'walk', plannedMinutes: 10, actualMinutes: 14, fromPlaceId: 'p001', toPlaceId: 'p002', at: 1700000000100 });
    const mLeg = { mutationId: mid('leg'), entity: 'leg', id: leg1.id, op: 'upsert', baseRevision: 0, data: leg1 };
    const p1 = await call('POST', '/api/v1/sync/v2/push', { token: tokA, body: { clientSchemaVersion: 1, mutations: [mLeg] } });
    assert.equal(p1.statusCode, 200);
    assert.equal(p1.json().results[0].status, 'applied');
    assert.equal(p1.json().results[0].revision, 1);

    const opsAfter1 = app.niuma.db.prepare('SELECT COUNT(*) AS c FROM sync_ops WHERE user_id = ?').get(uidA).c;
    assert.ok(opsAfter1 >= 1);

    // mutationId 幂等回放
    const replay = await call('POST', '/api/v1/sync/v2/push', { token: tokA, body: { clientSchemaVersion: 1, mutations: [mLeg] } });
    assert.equal(replay.json().results[0].revision, 1);
    assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM sync_ops WHERE user_id = ?').get(uidA).c, opsAfter1);

    // 内容未变快路径（新 mutationId 同内容）：不 bump revision、不插新流水
    const sameContent = await call('POST', '/api/v1/sync/v2/push', {
      token: tokA,
      body: { clientSchemaVersion: 1, mutations: [{ ...mLeg, mutationId: mid('same'), baseRevision: 1 }] },
    });
    assert.equal(sameContent.json().results[0].status, 'applied');
    assert.equal(sameContent.json().results[0].revision, 1, '相同内容不得空转 revision');
    assert.equal(sameContent.json().results[0].unchanged, true);
    assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM sync_ops WHERE user_id = ?').get(uidA).c, opsAfter1, '相同内容不写新流水');

    // 冲突返回最新 serverData
    const stale = await call('POST', '/api/v1/sync/v2/push', {
      token: tokA,
      body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('cf'), entity: 'leg', id: leg1.id, op: 'upsert', baseRevision: 0, data: { ...leg1, actualMinutes: 99 } }] },
    });
    assert.equal(stale.json().results[0].status, 'conflict');
    assert.equal(stale.json().results[0].serverData.actualMinutes, 14);

    // 更新并拉取（v2 pull 返回 leg 且保留 fromPlaceId/actualMinutes）
    await call('POST', '/api/v1/sync/v2/push', {
      token: tokA,
      body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('up2'), entity: 'leg', id: leg1.id, op: 'upsert', baseRevision: 1, data: { ...leg1, actualMinutes: 16 } }] },
    });
    const pullLeg = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=500', { token: tokA });
    const legChange = pullLeg.json().changes.find((c) => c.entity === 'leg' && c.id === leg1.id);
    assert.ok(legChange, 'pull 下发 leg 变更');
    assert.equal(legChange.data.actualMinutes, 16);
    assert.equal(legChange.data.fromPlaceId, 'p001');
    assert.equal(legChange.deletedAt, null);

    // 3) 路由单轨验证：P1.3 起旧 v1 URL（/api/v1/sync/push|pull）已彻底下线 404，唯一正式路径为 /sync/v2/*；change_seq 零写入
    assert.equal((await call('POST', '/api/v1/sync/push', {
      token: tokA,
      body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('oldurl'), entity: 'trip', id: 't_via_old_url', op: 'upsert', baseRevision: 0, data: makeTrip('t_via_old_url', '旧URL写入') }] },
    })).statusCode, 404, '旧 v1 /sync/push 别名已删除返回 404');
    assert.equal((await call('GET', '/api/v1/sync/pull', { token: tokA })).statusCode, 404, '旧 v1 /sync/pull 别名已删除返回 404');
    const v2TripPush = await call('POST', '/api/v1/sync/v2/push', {
      token: tokA,
      body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('v2url'), entity: 'trip', id: 't_via_v2_url', op: 'upsert', baseRevision: 0, data: makeTrip('t_via_v2_url', '经v2URL写入') }] },
    });
    assert.equal(v2TripPush.json().results[0].status, 'applied');
    const viaV2Pull = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=500', { token: tokA });
    assert.ok(viaV2Pull.json().changes.some((c) => c.entity === 'trip' && c.id === 't_via_v2_url'));
    assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM change_seq').get().c, 0, '旧 change_seq 表彻底停止写入');

    // 4) entity_type 应用层注册表校验：未注册类型单条 rejected，同批其它合法实体正常 applied
    const mix = await call('POST', '/api/v1/sync/v2/push', {
      token: tokA,
      body: {
        clientSchemaVersion: 1,
        mutations: [
          { mutationId: mid('unk'), entity: 'unknown_entity_type', id: 'u1', op: 'upsert', baseRevision: 0, data: { id: 'u1' } },
          { mutationId: mid('badid'), entity: 'leg', id: 'leg_bad_data', op: 'upsert', baseRevision: 0, data: { id: 'different_id', mode: 'walk', at: 1 } },
          { mutationId: mid('okv'), entity: 'visit', id: 'v_ok_1', op: 'upsert', baseRevision: 0, data: createVisit({ id: 'v_ok_1', placeId: 'p001' }) },
        ],
      },
    });
    assert.deepEqual(mix.json().results.map((r) => r.status), ['rejected', 'rejected', 'applied']);
    assert.match(mix.json().results[0].error, /未注册的实体类型/);

    // SQL 层验证 sync_ops.entity_type 无 CHECK 枚举限制（未来新实体无需改表迁移）
    app.niuma.db.prepare("INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms) VALUES (?, 'future_plugin_type', 'x1', 'upsert', 1, ?)").run(uidA, Date.now());
    // 未注册的流水类型在 pull 时被安全跳过但游标照常推进
    const pullSkip = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=500', { token: tokA });
    assert.ok(!pullSkip.json().changes.some((c) => c.entity === 'future_plugin_type'));
    assert.ok(pullSkip.json().nextCursor > 0);

    // 5) 跨用户 leg 隔离：A/B 同 id leg 互不覆盖、pull 互不串
    const legB = { ...leg1, actualMinutes: 77 };
    await call('POST', '/api/v1/sync/v2/push', { token: tokB, body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('bleg'), entity: 'leg', id: leg1.id, op: 'upsert', baseRevision: 0, data: legB }] } });
    const pullB = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=500', { token: tokB });
    assert.ok(pullB.json().changes.every((c) => c.entity !== 'trip' || c.id !== 't_via_old_url'), 'B 的 pull 绝不含 A 的行程');
    assert.equal(pullB.json().changes.find((c) => c.entity === 'leg' && c.id === leg1.id).data.actualMinutes, 77);

    // 软删墓碑 pull 下发 deletedAt 与 op='delete'
    const del = await call('POST', '/api/v1/sync/v2/push', {
      token: tokB,
      body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('bdel'), entity: 'leg', id: leg1.id, op: 'delete', baseRevision: 1 }] },
    });
    assert.equal(del.json().results[0].status, 'applied');
    const pullBDel = await call('GET', `/api/v1/sync/v2/pull?cursor=${pullB.json().nextCursor}&limit=100`, { token: tokB });
    const tomb = pullBDel.json().changes.find((c) => c.entity === 'leg' && c.id === leg1.id);
    assert.ok(tomb && tomb.deletedAt > 0 && tomb.op === 'delete', 'pull 下发 leg 软删墓碑');

    // 5b) 单实体快照接口 GET /sync/v2/entity：鉴权、跨用户隔离（同 id 各读各的、B 独占 id 对 A 404）、已软删快照带 deletedAt、不存在 404
    assert.equal((await call('GET', '/api/v1/sync/v2/entity?entity=leg&id=' + leg1.id)).statusCode, 401);
    const snapA = (await call('GET', '/api/v1/sync/v2/entity?entity=leg&id=' + leg1.id, { token: tokA })).json();
    assert.equal(snapA.data.actualMinutes, 16, '同 id 下 A 快照读到的是 A 自己的未删版本，不受 B 软删影响');
    assert.equal((await call('GET', '/api/v1/sync/v2/entity?entity=leg&id=' + leg1.id, { token: tokB })).statusCode, 200);
    const snapB = (await call('GET', '/api/v1/sync/v2/entity?entity=leg&id=' + leg1.id, { token: tokB })).json();
    assert.ok(snapB.deletedAt > 0 && snapB.revision >= 2, 'B 已软删实体快照返回 deletedAt 墓碑信息');
    await call('POST', '/api/v1/sync/v2/push', {
      token: tokB,
      body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid('bonly'), entity: 'leg', id: 'leg_only_b_999', op: 'upsert', baseRevision: 0, data: { ...leg1, id: 'leg_only_b_999' } }] },
    });
    assert.equal((await call('GET', '/api/v1/sync/v2/entity?entity=leg&id=leg_only_b_999', { token: tokA })).statusCode, 404, 'B 独占 leg 对 A 快照 404（不泄露存在性）');
    assert.equal((await call('GET', '/api/v1/sync/v2/entity?entity=trip&id=no_such_trip_xyz', { token: tokB })).statusCode, 404);
    assert.equal((await call('GET', '/api/v1/sync/v2/entity?entity=unregistered_thing&id=x', { token: tokB })).statusCode, 404);

    // 分页游标推进单调且无遗漏：limit=1 逐页拉完全部流水，最终 nextCursor == MAX(sync_ops.seq)
    const uidB = (await call('GET', '/api/v1/auth/me', { token: tokB })).json().user.id;
    let cur = 0;
    for (let i = 0; i < 100; i++) {
      const r = (await call('GET', `/api/v1/sync/v2/pull?cursor=${cur}&limit=1`, { token: tokB })).json();
      if (!r.hasMore) { cur = r.nextCursor; break; }
      assert.ok(r.nextCursor > cur, '分页 nextCursor 严格单调前进');
      cur = r.nextCursor;
    }
    const maxSeqB = Number(app.niuma.db.prepare('SELECT COALESCE(MAX(seq),0) AS m FROM sync_ops WHERE user_id = ?').get(uidB).m);
    assert.equal(cur, maxSeqB, 'limit=1 翻页到底后游标恰好抵达该用户最大 seq，无跳跃丢页');
  } finally {
    await app.close();
  }
}

// ── 二、EntityAdapter fieldMerge 与 singleton 通用能力（注入测试 adapter，不污染生产注册表）──
{
  const { db, tx, close } = openDb(':memory:');
  db.exec(`
    CREATE TABLE test_doc (
      owner_id TEXT NOT NULL,
      id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      revision INTEGER NOT NULL,
      deleted_at INTEGER,
      created_at_ms INTEGER NOT NULL,
      updated_at_ms INTEGER NOT NULL,
      PRIMARY KEY (owner_id, id)
    )
  `);
  const fieldMergeAdapter = {
    entityType: 'test_doc',
    table: 'test_doc',
    maxBytes: 10000,
    singleton: true,
    singletonId: 'self',
    columnNames: [],
    validate(data, id) {
      if (!data || typeof data !== 'object' || data.id !== id) return 'bad';
      return '';
    },
    mergeData(existingDto, incoming) {
      // 按 key 并集合并（incoming 优先，模拟无冲突字段级合并）
      const base = existingDto ? { ...existingDto } : {};
      delete base.serverRevision;
      return { ...base, ...incoming, id: 'self' };
    },
    cleanData(data) {
      const c = { ...data };
      delete c.serverRevision;
      return c;
    },
    columnValues() { return []; },
    toDto(row) {
      const o = JSON.parse(row.data_json);
      return { ...o, serverRevision: row.revision };
    },
  };

  const core = createSyncCore({ db, tx, adapters: [fieldMergeAdapter], now: () => 1700000100000 });
  const u = 'owner1';
  db.prepare("INSERT INTO users(id, username, pass_hash, display, role, disabled, created_at, updated_at) VALUES (?, 'fm_owner', 'x', 'FM', 'member', 0, 'now', 'now')").run(u);
  // 非 singleton id 被拒
  const badId = core.push(u, { clientSchemaVersion: 1, mutations: [{ mutationId: 'mut-000001', entity: 'test_doc', id: 'not-self', op: 'upsert', baseRevision: 0, data: { id: 'not-self', a: 1 } }] });
  assert.equal(badId.results[0].status, 'rejected');

  // 两台设备并发 push 不同字段（baseRevision 不一致也不冲突，fieldMerge 自动合并）
  const r1 = core.push(u, { clientSchemaVersion: 1, mutations: [{ mutationId: 'mut-000002', entity: 'test_doc', id: 'self', op: 'upsert', baseRevision: 0, data: { id: 'self', theme: 'dark' } }] });
  assert.equal(r1.results[0].status, 'applied');
  const r2 = core.push(u, { clientSchemaVersion: 1, mutations: [{ mutationId: 'mut-000003', entity: 'test_doc', id: 'self', op: 'upsert', baseRevision: 99, data: { id: 'self', accent: 'yellow' } }] });
  assert.equal(r2.results[0].status, 'applied', 'fieldMerge 实体不因 baseRevision 过期报冲突');
  const pulled = core.pull(u, { cursor: 0 });
  assert.equal(pulled.changes.length, 1);
  assert.equal(pulled.changes[0].data.theme, 'dark');
  assert.equal(pulled.changes[0].data.accent, 'yellow');

  // 收敛后的重复合并走未变快路径，不空转 revision
  const r3 = core.push(u, { clientSchemaVersion: 1, mutations: [{ mutationId: 'mut-000004', entity: 'test_doc', id: 'self', op: 'upsert', baseRevision: 0, data: { id: 'self', theme: 'dark', accent: 'yellow' } }] });
  assert.equal(r3.results[0].revision, r2.results[0].revision);
  assert.equal(r3.results[0].unchanged, true);
  close();
}


// ── 六、012 迁移：历史存量 trip/visit/leg 补齐进 sync_ops 且幂等、占位行流水清理 ──
{
  const app = createApp({
    dbPath: ':memory:',
    env: { NODE_ENV: 'test' },
    configOverrides: { adminInitialPassword: 'AdminSecret!2026' },
  });
  try {
    const db = app.niuma.db;
    const uid = 'legacy_owner_012';
    db.prepare("INSERT INTO users(id, username, pass_hash, display, role, disabled, created_at, updated_at) VALUES (?, 'legacy012', 'x', 'L', 'member', 0, 'now', 'now')").run(uid);
    // 模拟 P1.1 之前只写业务表/change_seq 而未写 sync_ops 的历史存量行
    db.prepare('INSERT INTO trips(id, owner_id, revision, deleted_at, visibility, data_json, created_at_ms, updated_at_ms) VALUES (?, ?, 3, NULL, ?, ?, 1000, 2000)').run('t_legacy_1', uid, 'private', JSON.stringify({ id: 't_legacy_1', title: '历史行程' }));
    db.prepare('INSERT INTO visits(id, owner_id, revision, deleted_at, data_json, created_at_ms, updated_at_ms) VALUES (?, ?, 2, NULL, ?, 1000, 2100)').run('v_legacy_1', uid, JSON.stringify({ id: 'v_legacy_1', placeId: 'p001' }));
    // 已同步过的实体已有流水，012 不得重复播种
    db.prepare("INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms) VALUES (?, 'visit', 'v_legacy_1', 'upsert', 2, 2100)").run(uid);
    db.prepare("INSERT INTO track_sessions(owner_id, id, title, activity, source, revision, created_at_ms, updated_at_ms) VALUES (?, 'sess_ph_012', '轨迹', 'unknown', 'gpx', 0, 2000, 0)").run(uid);
    db.prepare("INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms) VALUES (?, 'track_meta', 'sess_ph_012', 'upsert', 1, 2000)").run(uid);

    const fs = await import('node:fs');
    const sql = fs.readFileSync(new URL('../server/db/migrations/012_backfill_sync_ops.sql', import.meta.url), 'utf8');
    db.exec(sql);
    db.exec(sql); // 重复执行验证幂等

    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type = 'trip' AND entity_id = 't_legacy_1'").get().c, 1, 'trip 存量补齐恰好一条流水');
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type = 'visit' AND entity_id = 'v_legacy_1'").get().c, 1, 'visit 已有流水时不重复播种');
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_id = 'sess_ph_012'").get().c, 0, 'revision=0 内部占位行流水已清理');

    const { createDefaultSyncAdapters } = await import('../server/sync/adapters.js');
    const txFn = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
    const core = createSyncCore({ db, tx: txFn, adapters: createDefaultSyncAdapters(db) });
    const pullRes = core.pull(uid, { cursor: 0, limit: 50 });
    const ids = pullRes.changes.map((c) => c.entity + ':' + c.id).sort();
    assert.ok(ids.includes('trip:t_legacy_1') && ids.includes('visit:v_legacy_1'), '新设备游标=0 pull 能拉到历史存量 trip/visit: ' + ids.join(','));
    assert.ok(!ids.some((x) => x.includes('sess_ph_012')), '占位行绝不被 pull 下发');
  } finally {
    await app.close();
  }
}

console.log('SyncCore v2 集成测试通过（Leg 同步/单流水别名/应用层白名单/SQL无枚举CHECK/未变快路径/fieldMerge/singleton/游标分页/012存量播种幂等）');

