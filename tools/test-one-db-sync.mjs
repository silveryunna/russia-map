#!/usr/bin/env node
// P1.2 客户端核心专项测试（Node 内存事务驱动 + 真实 Fastify SyncCore 服务端 app.inject）：
// - 跨库轨迹迁移零丢失（waypoints/多段完整保留）、迁移前原始快照、冲突保留主库较新行、复核失败事务整体回滚、幂等；
// - 业务写与 Outbox 同事务原子性（Outbox 写故障 → 业务表零残留、零提前 notify；正常后立即可读无需 bridge/drain）；
// - 游客零上云队列、guest→user 首次并入同事务入用户 Outbox（含 legs）；
// - Leg 经 SyncCore 跨设备同步闭环（D1 通行先验）；
// - Discard 真回滚（游标已越过后仍精确恢复服务端值且不再分歧）、离线 Discard 零破坏、保留服务端 force 覆盖；
// - 游标只在 applyRemoteChanges 成功后推进、不复用旧 v1 sync:cursor；
// - /sync/v2/entity 单实体快照鉴权隔离；全量单库备份（含轨迹/Outbox/localExtras）导出恢复与草稿键白名单。
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import {
  openTripStore, createMemoryDriver, META_TRACKS_MIGRATED, META_TRACKS_BACKUP,
} from '../src/client/storage/trip-store.js';
import { openLocalTrackStore } from '../src/client/storage/track-store.js';
import { collectSyncLocalExtras, applySyncLocalExtras } from '../src/client/storage/local-db.js';
import { planOutboxEnqueue, createOutboxQueue } from '../src/client/storage/outbox.js';
import { createSyncEngine, SYNC_CURSOR_META_KEY } from '../src/client/storage/sync-engine.js';
import { createSyncApi } from '../src/client/api/modules/sync.js';
import { importGuestIntoUserOnce } from '../src/client/storage/legacy-import.js';
import { createDay, createItem, createTrip, createVisit, createTransitLeg } from '../src/domain/trip/schema.js';

let seq = 0;
const uid = (p = 'x') => `${p}_${++seq}`;
const newDriver = () => { const d = createMemoryDriver(); d.lockName = `t1db-${seq++}`; return d; };
function makeTrip(id, title = '行程', extra = {}) {
  const day = createDay({ id: `d_${id}`, index: 1, date: '' });
  day.items.push(createItem({ id: `i_${id}`, dayId: day.id, refId: 'p001', order: 0 }));
  const t = createTrip({ id, title, dateMode: 'relative', days: [day], ...extra }, undefined, 1700000000000);
  t.days = [day];
  return t;
}

// 1) planOutboxEnqueue 纯函数与队列包装共用同一规则
{
  const e1 = { entity: 'leg', entityId: 'l1', op: 'upsert', data: { id: 'l1', mode: 'walk', at: 1, actualMinutes: 10 }, baseRevision: 0 };
  const p1 = planOutboxEnqueue([], e1, { now: 100, maxOrderSeq: 5 });
  assert.equal(p1.changed, true);
  assert.equal(p1.row.orderSeq, 6);
  const p2 = planOutboxEnqueue([p1.row], { ...e1, data: { ...e1.data, actualMinutes: 12 } }, { now: 110, maxOrderSeq: 6 });
  assert.equal(p2.row.id, p1.row.id);
  assert.equal(p2.row.mutationId, p1.row.mutationId, '未发出合并保留 mutationId');
  assert.equal(p2.changed, true);

  const sentRow = { ...p2.row, attempts: 1, status: 'retrying', nextAttemptAt: 999999 };
  const p3 = planOutboxEnqueue([sentRow], { ...e1, data: { ...e1.data, actualMinutes: 15 } }, { now: 120, maxOrderSeq: 6 });
  assert.notEqual(p3.row.mutationId, sentRow.mutationId, '已发出合并换新 mutationId');
  assert.equal(p3.row.attempts, 0);
  assert.equal(p3.row.status, 'pending');
  assert.equal(p3.row.nextAttemptAt, 0, '新内容立即可发不被旧退避拖延');

  const pNoop = planOutboxEnqueue([p3.row], { ...e1, data: { ...e1.data, actualMinutes: 15 } }, { now: 130, maxOrderSeq: 6 });
  assert.equal(pNoop.changed, false);
  console.log('✅ 1) Outbox 纯合并规则（同事务与手动队列共用）');
}

// 2) 一库合并：track-store 薄适配直接读写主库 trackSessions
{
  const mainStore = await openTripStore({ driver: newDriver() });
  const ts = await openLocalTrackStore({ userId: 'u1', mainStore });
  const sess = { id: 'trk_1', title: '测试轨迹', startMs: 1000, createdAtMs: 1000, segments: [{ kind: 'track', points: [{ lat: 55, lon: 37, timeMs: 1000 }] }], waypoints: [{ lat: 55.1, lon: 37.1, name: '航点A' }] };
  await ts.put(sess, 'fp-1');
  const rows = await mainStore.listTrackRecords();
  assert.equal(rows.length, 1, 'openLocalTrackStore.put 直接写入主库 trackSessions 表');
  assert.equal(rows[0].session.waypoints[0].name, '航点A');
  assert.equal(await ts.findByFingerprint('fp-1').then(s => s.id), 'trk_1');
  await ts.deleteSession('trk_1');
  assert.equal((await ts.listSessions()).length, 0);
  console.log('✅ 2) 单库合并：轨迹适配层与主库共用同一表');
}

// 3) 跨库迁移：零丢失、迁移前快照、冲突保留主库较新行、复核失败整事务回滚、幂等
{
  const mkLegacy = (id, updatedAtMs, tag) => ({
    id, fingerprint: `fp_${id}`,
    session: {
      id, title: `轨迹-${tag}`, createdAtMs: updatedAtMs, updatedAtMs,
      segments: [{ kind: 'track', points: [{ lat: 55.75, lon: 37.62, ele: 120.5, timeMs: updatedAtMs }, { lat: 55.76, lon: 37.63, ele: 121, timeMs: updatedAtMs + 5000 }] }],
      waypoints: [{ lat: 55.751, lon: 37.621, name: `航点-${tag}`, desc: '保留细节' }],
    },
  });
  const store = await openTripStore({ driver: newDriver() });
  // 预置主库较新的同 id 记录
  const mainNewer = mkLegacy('trk_conflict', 5000, '主库较新').id ? { ...mkLegacy('trk_conflict', 5000, '主库较新'), session: mkLegacy('trk_conflict', 5000, '主库较新').session } : null;
  await store.putTrackRecord(mainNewer);

  const legacyRows = [mkLegacy('trk_a', 1000, 'A'), mkLegacy('trk_b', 2000, 'B'), mkLegacy('trk_conflict', 3000, '旧库较旧')];
  const r1 = await store.migrateTracksIntoMain(legacyRows, { nowMs: 10000 });
  assert.equal(r1.ran, true);
  assert.equal(r1.migratedCount, 2);
  assert.equal(r1.keptMainCount, 1);

  const snap = await store.getMeta(META_TRACKS_BACKUP);
  assert.ok(snap && snap.rows, '迁移前自动快照已写入 meta');
  assert.deepEqual(snap.rows, legacyRows, '迁移前快照原样保留全部旧库输入（含被主库覆盖的那条旧值也不丢）');

  assert.deepEqual((await store.getTrackRecord('trk_a')).session, legacyRows[0].session, '含 waypoints/海拔的 session 完整无损迁移');
  assert.deepEqual((await store.getTrackRecord('trk_b')).session, legacyRows[1].session);
  assert.equal((await store.getTrackRecord('trk_conflict')).session.title, '轨迹-主库较新', '主库较新记录不被旧库覆盖');
  assert.ok(await store.getMeta(META_TRACKS_MIGRATED));

  const r2 = await store.migrateTracksIntoMain(legacyRows);
  assert.equal(r2.alreadyMigrated, true, '迁移幂等不重复跑');

  // 复核失败回滚：塞入无 segments 的坏 session → 事务抛错 → 主库 trackSessions 与 meta 完全保持迁移前原样
  const storeBad = await openTripStore({ driver: newDriver() });
  await storeBad.putTrackRecord({ id: 'pre', fingerprint: 'p', session: { id: 'pre', segments: [] } });
  let threw = false;
  try { await storeBad.migrateTracksIntoMain([{ id: 'bad', fingerprint: 'b', session: { id: 'bad', title: '缺段' } }], { nowMs: 777 }); }
  catch { threw = true; }
  assert.equal(threw, true, '零丢失复核拦截坏轨迹抛错');
  assert.deepEqual(await storeBad.listTrackRecords(), [{ id: 'pre', fingerprint: 'p', session: { id: 'pre', segments: [] } }], '事务整体回滚无半成品轨迹');
  assert.equal(await storeBad.getMeta(META_TRACKS_MIGRATED), null, '失败不写迁移完成标记，可重试');
  assert.equal(await storeBad.getMeta(META_TRACKS_BACKUP), null, '失败事务内快照也一并回滚干净');
  console.log('✅ 3) 跨库迁移零丢失/迁移前快照/冲突保护/失败整事务回滚/幂等');
}

// 4) 同事务原子性：Outbox 写故障 → 业务写回滚且零 notify；正常后无需 bridge 立即可读
{
  let failOutbox = false;
  const base = newDriver();
  const faulty = {
    lockName: 'faulty-tx-lock',
    get: base.get, getAll: base.getAll, clear: base.clear,
    put: base.put, delete: base.delete,
    transact(stores, mode, fn) {
      return base.transact(stores, mode, (tx) => fn({
        ...tx,
        put(s, rec) {
          if (failOutbox && s === 'outbox') return Promise.reject(new Error('模拟磁盘配额满 Outbox 写失败'));
          return tx.put(s, rec);
        },
      }));
    },
  };
  const store = await openTripStore({ driver: faulty, syncOutbox: true });
  const notices = [];
  store.subscribe((c) => notices.push(c));

  await store.saveVisit(createVisit({ id: 'v_seed', placeId: 'p001' })); // failOutbox=false 先种一条
  assert.equal((await store.listOutbox()).length, 1, '正常写无需 bridge 立即在 Outbox 可见');
  assert.equal(notices.length, 1);
  await store.putOutboxRecord({ ...(await store.listOutbox())[0], status: 'inflight' }); // 占位不占新写入计数
  notices.length = 0;
  failOutbox = true;

  await assert.rejects(store.saveTrip(makeTrip('t_atomic_1', '原子测试')), /Outbox 写失败/);
  await assert.rejects(store.saveVisit(createVisit({ id: 'v_atomic', placeId: 'p002' })), /Outbox 写失败/);
  await assert.rejects(store.saveLeg(createTransitLeg({ id: 'l_atomic', mode: 'walk', at: 1 })), /Outbox 写失败/);
  await assert.rejects(store.applyExecution({ trip: makeTrip('t_exec_atomic', '执行原子'), leg: createTransitLeg({ id: 'l_exec_atomic', mode: 'taxi', at: 2 }) }), /Outbox 写失败/);
  failOutbox = false;
  await store.saveTrip(makeTrip('t_to_del', '待删行程')); // 正常预建，稍后测删除整体回滚
  notices.length = 0;
  failOutbox = true;
  await assert.rejects(store.deleteTrip('t_to_del'), /Outbox 写失败/);
  await assert.rejects(store.softDeleteVisitsByPlace('p001'), /Outbox 写失败/);

  assert.equal(await store.getTrip('t_atomic_1'), undefined, 'saveTrip 在 Outbox 失败时整体回滚未残留行程');
  assert.equal((await store.listVisits({ placeId: 'p002' })).length, 0, 'saveVisit 整体回滚');
  assert.equal((await store.listLegs()).some((l) => l.id === 'l_atomic'), false, 'saveLeg 整体回滚');
  assert.equal((await store.listTrips()).some((t) => t.id === 't_exec_atomic'), false, 'applyExecution 的 trip+leg 一并回滚');
  assert.ok(await store.getTrip('t_to_del'), 'deleteTrip 在 Outbox 失败时连软删墓碑也回滚不丢行程');
  assert.equal((await store.listVisits({ placeId: 'p001' })).length, 1, 'softDeleteVisitsByPlace 整体回滚未标记删除');
  assert.equal(notices.length, 0, '回滚的事务一次 notify 都不得发出：' + JSON.stringify(notices));

  failOutbox = false;
  const r = await store.saveTrip(makeTrip('t_ok_after', '恢复后写入'));
  assert.equal(r.ok, true);
  assert.ok((await store.listOutbox()).some((i) => i.entityId === 't_ok_after'), '恢复后立即可见且已入队');
  assert.ok(notices.some((n) => n.area === 'trips'), '提交成功后才发通知');
  console.log('✅ 4) 业务写与 Outbox 同事务回滚、零提前通知、正常后立即可见');
}

// 5) 游客零上云队列 + 首次并入账号同事务入用户 Outbox
{
  const guestStore = await openTripStore({ driver: newDriver(), syncOutbox: false });
  await guestStore.saveTrip(makeTrip('t_guest1', '游客行程'));
  await guestStore.saveVisit(createVisit({ id: 'vg_1', placeId: 'p003' }));
  await guestStore.saveLeg(createTransitLeg({ id: 'lg_1', tripId: 't_guest1', mode: 'walk', at: 10 }));
  assert.equal((await guestStore.listOutbox()).length, 0, '游客库业务写入绝不入上云 Outbox');

  const userStore = await openTripStore({ driver: newDriver(), syncOutbox: true });
  const r = await importGuestIntoUserOnce({ userStore, openGuestStore: async () => guestStore });
  assert.equal(r.imported, true);
  const uob = await userStore.listOutbox();
  assert.ok(uob.some((i) => i.entity === 'trip' && i.entityId === 't_guest1'), '并入用户的行程同事务进用户 Outbox');
  assert.ok(uob.some((i) => i.entity === 'visit' && i.entityId === 'vg_1'));
  assert.ok(uob.some((i) => i.entity === 'leg' && i.entityId === 'lg_1'), '游客 leg 也并入并入队同步');
  console.log('✅ 5) 游客零上云队列 / 并入账号同事务入队（含 leg）');
}

// ── 真实 Fastify 服务端集成 ──
const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026' } });
function injectFetch(token) {
  return async (url, init = {}) => {
    const u = new URL(url, 'http://local.test');
    const r = await app.inject({
      method: init.method || 'GET', url: u.pathname + u.search,
      headers: { ...(init.headers || {}), authorization: `Bearer ${token}` },
      ...(init.body !== undefined ? { payload: init.body } : {}),
    });
    return { ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, json: async () => r.json() };
  };
}
async function mkUser(name, pw) {
  const adminTok = (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  await app.inject({ method: 'POST', url: '/api/v1/users', headers: { authorization: `Bearer ${adminTok}` }, payload: { username: name, password: pw } });
  const j = (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: name, password: pw } })).json();
  return { token: j.token, userId: j.user.id, fetchImpl: injectFetch(j.token) };
}

try {
  // 6) Leg 跨设备同步闭环 + 单实体快照接口鉴权
  {
    const u = await mkUser('leguser', 'LegPass!1234');
    const s1 = await openTripStore({ driver: newDriver(), syncOutbox: true });
    const s2 = await openTripStore({ driver: newDriver(), syncOutbox: true });
    const api1 = createSyncApi({ fetchImpl: u.fetchImpl });
    const api2 = createSyncApi({ fetchImpl: u.fetchImpl });
    const e1 = createSyncEngine({ store: s1, userId: u.userId, api: api1, autoFlush: false });
    const e2 = createSyncEngine({ store: s2, userId: u.userId, api: api2, autoFlush: false });

    await s1.saveLeg(createTransitLeg({ id: 'leg_sync_1', tripId: 't1', dayId: 'd1', mode: 'walk', plannedMinutes: 10, actualMinutes: 13, fromPlaceId: 'p1', toPlaceId: 'p2', at: 1700000001000 }));
    await e1.syncNow();
    assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM transit_legs').get().c, 1, 'Leg 经 /sync/v2/push 落服务端 transit_legs');

    await e2.syncNow();
    const legs2 = await s2.listLegs();
    assert.equal(legs2.length, 1, '设备 2 拉取到 Leg（D1 通行先验跨设备）');
    assert.equal(legs2[0].actualMinutes, 13);

    await s2.saveLeg({ ...legs2[0], actualMinutes: 15 });
    await e2.syncNow();
    await e1.syncNow();
    assert.equal((await s1.listLegs())[0].actualMinutes, 15, 'Leg 修改跨设备回流');

    // /sync/v2/entity 单实体快照：本人 200、未登录 401、他人 404
    const snapRes = await app.inject({ method: 'GET', url: '/api/v1/sync/v2/entity?entity=leg&id=leg_sync_1', headers: { authorization: `Bearer ${u.token}` } });
    assert.equal(snapRes.statusCode, 200);
    assert.equal(snapRes.json().data.actualMinutes, 15);
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/sync/v2/entity?entity=leg&id=leg_sync_1' })).statusCode, 401);
    const uOther = await mkUser('legother', 'OtherPass!123');
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/sync/v2/entity?entity=leg&id=leg_sync_1', headers: { authorization: `Bearer ${uOther.token}` } })).statusCode, 404);

    // 软删墓碑 pull 后默认列表过滤、含墓碑列表留档（读 s1 当前库最新行避免测试局部旧引用干扰）
    const lFresh1 = (await s1.listLegs())[0];
    await s1.saveLeg({ ...lFresh1, deletedAt: Date.now(), actualMinutes: 15 });
    await e1.syncNow();
    await e2.syncNow();
    assert.equal((await s2.listLegs()).length, 0, '远端 leg 软删后活跃列表移除');
    assert.equal((await s2.listLegs({ includeDeleted: true })).length, 1, '本地保留软删历史');
    await e1.stop(); await e2.stop();
    console.log('✅ 6) Leg 跨设备同步闭环与单实体快照鉴权隔离');
  }

  // 7) Discard 真回滚（游标已越过服务端新变更也不永久分歧）+ 离线 Discard 零破坏 + 保留服务端 force 覆盖
  {
    const u = await mkUser('discarduser', 'DiscPass!1234');
    let online = true;
    const s1 = await openTripStore({ driver: newDriver(), syncOutbox: true });
    const s2 = await openTripStore({ driver: newDriver(), syncOutbox: true });
    const e1 = createSyncEngine({ store: s1, userId: u.userId, api: createSyncApi({ fetchImpl: u.fetchImpl }), onlineFn: () => online, autoFlush: false });
    const e2 = createSyncEngine({ store: s2, userId: u.userId, api: createSyncApi({ fetchImpl: u.fetchImpl }), onlineFn: () => true, autoFlush: false });

    await s1.saveTrip(makeTrip('t_disc', '初始版'));
    await e1.syncNow(); await e2.syncNow();

    // 设备 1 离线改标题（同事务入 Outbox，未推）
    online = false;
    await s1.saveTrip({ ...(await s1.getTrip('t_disc')), title: 'D1未上传修改' });
    online = true;

    // 设备 2 改标题推上服务端（rev2）
    await s2.saveTrip({ ...(await s2.getTrip('t_disc')), title: 'D2服务端新版' });
    await e2.syncNow();

    // 设备 1 syncNow：pull 因本地 Outbox 未决跳过该实体，但游标已越过服务端 rev2 流水
    await e1.syncNow();
    assert.equal((await s1.getTrip('t_disc')).title, 'D1未上传修改', '未上传本地修改不被 pull 回声覆盖');
    assert.equal(e1.getStatus().conflictCount, 1);
    const curBeforeDiscard = await s1.getMeta(SYNC_CURSOR_META_KEY);
    const serverSeqNow = Number(app.niuma.db.prepare('SELECT COALESCE(MAX(seq),0) AS m FROM sync_ops').get().m);
    assert.ok(Number(curBeforeDiscard) >= serverSeqNow - 0 || Number(curBeforeDiscard) > 0, '游标已推进越过该实体最新流水');
    assert.ok(Number(curBeforeDiscard) >= serverSeqNow, '游标确实已越过服务端 rev2（若 Discard 只删队列必然永久分歧）');

    const obItem = (await s1.listOutbox()).find((i) => i.status === 'conflict');
    // 先测离线 Discard：不删队列不改本地
    online = false;
    const rOff = await e1.discardItem(obItem.id);
    assert.equal(rOff.ok, false);
    assert.equal(rOff.offline, true);
    assert.equal((await s1.getTrip('t_disc')).title, 'D1未上传修改', '离线 Discard 不改本地');
    assert.ok((await s1.listOutbox()).some((i) => i.id === obItem.id), '离线 Discard 不删队列');

    // 联网 Discard：精确拉服务端当前快照 force 覆盖本地
    online = true;
    const rDisc = await e1.discardItem(obItem.id);
    assert.equal(rDisc.ok, true, JSON.stringify(rDisc));
    assert.equal((await s1.getTrip('t_disc')).title, 'D2服务端新版', 'Discard 真回滚恢复服务端最新版本');
    assert.equal((await s1.listOutbox()).length, 0, 'Discard 后队列清空');
    await e1.syncNow();
    assert.equal((await s1.getTrip('t_disc')).title, 'D2服务端新版', '游标已越过后继续同步依然保持服务端版本（无永久分歧）');

    // 「保留服务端」force 覆盖本地虚高 serverRevision
    await s1.saveTrip({ ...(await s1.getTrip('t_disc')), title: '本地冲突修改' }); // 同事务入 outbox pending
    await s1.setServerRevision('trip', 't_disc', 999); // 模拟本地 serverRevision 异常虚高
    const ob2 = (await s1.listOutbox())[0];
    await s1.putOutboxRecord({ ...ob2, status: 'conflict', serverRevision: 3, serverData: { title: '旧缓存serverData', serverRevision: 3 } });
    const rSrv = await e1.resolveConflict(ob2.id, 'server');
    assert.equal(rSrv.ok, true);
    const afterSrv = await s1.getTrip('t_disc');
    assert.equal(afterSrv.title, 'D2服务端新版', '保留服务端 force 覆盖本地虚高 serverRevision 阻挡（不采用过期缓存 serverData）');
    assert.equal(afterSrv.serverRevision, 2, 'serverRevision 重置为服务端真实值');
    await e1.stop(); await e2.stop();
    console.log('✅ 7) Discard 真回滚/离线零破坏/游标越过不分歧/保留服务端 force 覆盖');
  }

  // 8) 游标只在本地落库成功后推进 + 不复用旧 v1 sync:cursor
  {
    const u = await mkUser('cursoruser', 'CurPass!12345');
    const s = await openTripStore({ driver: newDriver(), syncOutbox: true });
    await s.saveTrip(makeTrip('t_cur', '游标测试'));
    const ePush = createSyncEngine({ store: s, userId: u.userId, api: createSyncApi({ fetchImpl: u.fetchImpl }), autoFlush: false });
    await ePush.syncNow();

    await s.setMeta('sync:cursor', 999999); // 旧 change_seq 游标污染测试
    const sFresh = await openTripStore({ driver: newDriver(), syncOutbox: true });
    await sFresh.setMeta('sync:cursor', 999999);
    let failApply = true;
    const baseApply = sFresh.applyRemoteChanges.bind(sFresh);
    sFresh.applyRemoteChanges = async (chs, opt) => { if (failApply) throw new Error('模拟本地 IDB 落库失败'); return baseApply(chs, opt); };
    const eFresh = createSyncEngine({ store: sFresh, userId: u.userId, api: createSyncApi({ fetchImpl: u.fetchImpl }), autoFlush: false });
    await assert.rejects(eFresh.pull(), /模拟本地 IDB 落库失败/);
    assert.equal(await sFresh.getMeta(SYNC_CURSOR_META_KEY), null, '落库失败时游标绝不推进（下次重拉幂等）');
    failApply = false;
    await eFresh.pull();
    assert.ok(Number(await sFresh.getMeta(SYNC_CURSOR_META_KEY)) > 0, '落库成功后游标正常推进');
    assert.equal((await sFresh.getTrip('t_cur')).title, '游标测试', '旧 v1 游标 999999 不影响 v2 从 0 拉齐数据');
    await ePush.stop(); await eFresh.stop();
    console.log('✅ 8) 游标推进原子顺序与旧 v1 游标隔离');
  }
} finally {
  await app.close();
}

// 9) 全量单库快照备份与恢复（含轨迹、Outbox、localExtras 与草稿键白名单隔离）
{
  const fakeLs = new Map();
  const storage = { get length() { return fakeLs.size; }, key: (i) => [...fakeLs.keys()][i] ?? null, getItem: (k) => fakeLs.get(k) ?? null, setItem: (k, v) => fakeLs.set(k, String(v)), removeItem: (k) => fakeLs.delete(k) };
  fakeLs.set('map.preferences.v1', '{"appearance":{"dialFinish":"silver"}}');
  fakeLs.set('travel-taxonomy-drafts-v1:u-uA', '{"p1":{"categoryId":"c1"}}');
  fakeLs.set('travel-taxonomy-drafts-v1:u-uB', '{"p2":{"categoryId":"c2"}}'); // 他人草稿绝不应混入 A 的备份
  fakeLs.set('travel-privacy-zones-v1:u-uA', '[{"lat":55}]');

  const extrasA = collectSyncLocalExtras('uA', storage);
  assert.ok(!('travel-taxonomy-drafts-v1:u-uA' in extrasA), '刀 1 起个人分类入主库表不再收进 localExtras');
  assert.ok(extrasA['travel-privacy-zones-v1:u-uA'] && !('travel-privacy-zones-v1:u-uB' in extrasA), '隐私区仍按身份隔离收集');

  const s1 = await openTripStore({
    driver: newDriver(), syncOutbox: true,
    extrasCollector: () => extrasA,
    applyExtras: (ex) => applySyncLocalExtras(ex, 'uB_target', storage),
  });
  await s1.saveTrip(makeTrip('t_bak', '备份行程'));
  await s1.savePersonalTaxonomy('p_real', { categoryId: 'food.dining', facets: [] });
  await s1.putTrackRecord({ id: 'trk_bak', fingerprint: 'fpb', session: { id: 'trk_bak', segments: [{ kind: 'track', points: [{ lat: 1, lon: 2 }] }] } });
  // 手工放一条未传 outbox 自定义队列项
  const q = createOutboxQueue(s1);
  await q.enqueue({ entity: 'moment', entityId: '11111111-1111-4111-8111-111111111111', op: 'upsert', data: { id: '11111111-1111-4111-8111-111111111111', body: '未传短评' } });

  const backup = await s1.exportAll();
  assert.equal(backup.trackSessions.length, 1);
  assert.ok(backup.outbox.length >= 2, '导出包含未传 Outbox 队列');
  assert.ok(backup.localExtras && Array.isArray(backup.personalTaxonomy) && backup.personalTaxonomy.some((r) => r.id === 'p_real'), '导出包含主库个人分类表与本地偏好');

  let appliedExtras = null;
  const s2 = await openTripStore({
    driver: newDriver(), syncOutbox: true,
    applyExtras: (ex) => { appliedExtras = ex; applySyncLocalExtras(ex, 'uA', storage); },
  });
  // 篡改目标身份键模拟跨身份过滤验证：换成 uA 恢复前 storage 里的 uA 草稿删除后恢复
  storage.removeItem('travel-taxonomy-drafts-v1:u-uA');
  const imp = await s2.importAll(backup, { mode: 'replace' });
  assert.equal(imp.ok, true, JSON.stringify(imp.error));
  assert.equal((await s2.listTrackRecords()).length, 1, '恢复备份含轨迹');
  assert.ok((await s2.listOutbox()).some((i) => i.entity === 'moment'), '恢复备份含未传 moment 队列');
  assert.ok(appliedExtras, 'applyExtras 回调被调用');
  assert.equal((await s2.listPersonalTaxonomyDrafts())['p_real']?.categoryId, 'food.dining', '恢复备份主库个人分类表数据到位');
  assert.equal(storage.getItem('travel-taxonomy-drafts-v1:u-uA'), null, '个人分类不再写回 localStorage 旧草稿键');
  // 兼容旧备份：localExtras 里残留的 travel-taxonomy-drafts-v1 键在 importAll 内直接抽入主库 personalTaxonomy 表
  const s3 = await openTripStore({ driver: newDriver(), syncOutbox: true });
  const legacyBackup = { ...backup, trips: [], visits: [], personalTaxonomy: [], localExtras: { 'travel-taxonomy-drafts-v1:u-uA': JSON.stringify({ drafts: { p_from_old_bak: { categoryId: 'food.dining', facets: [] } } }) } };
  const impLegacy = await s3.importAll(legacyBackup, { mode: 'merge' });
  assert.equal(impLegacy.ok, true);
  assert.equal((await s3.listPersonalTaxonomyDrafts()).p_from_old_bak?.categoryId, 'food.dining', '旧备份 localExtras 草稿键直接迁入新表');
  assert.equal(storage.getItem('travel-taxonomy-drafts-v1:u-uA'), null, '旧备份草稿恢复同样不回写 localStorage');
  // 恶意键白名单过滤
  applySyncLocalExtras({ 'evil-injected-key': 'x', [Symbol('k')]: 'y' }, 'uA', storage);
  assert.equal(storage.getItem('evil-injected-key'), null, '非白名单键名拒绝恢复');
  console.log('✅ 9) 全量单库备份恢复与草稿键白名单/身份隔离');
}

console.log('\nP1.2 客户端一库/同事务 Outbox/统一调度/Leg/Discard/游标/单库备份 专项测试全部通过');
