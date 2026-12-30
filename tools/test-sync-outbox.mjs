#!/usr/bin/env node
// Phase 2 Outbox / 同步引擎 / 分区隔离 综合测试（内存驱动 + 真实 Fastify app.inject 服务端路由）
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { openTripStore, createMemoryDriver, dbNameForUser } from '../src/client/storage/trip-store.js';
import { createVisitRepository } from '../src/client/storage/visit-repository.js';
import { createDay, createItem, createTrip } from '../src/domain/trip/schema.js';
import { createOutboxQueue, pickNextBatch, nextBackoffMs } from '../src/client/storage/outbox.js';
import { createSyncEngine } from '../src/client/storage/sync-engine.js';
import { createSyncApi } from '../src/client/api/modules/sync.js';
import { createPostsApi } from '../src/client/api/modules/posts.js';
import { runLegacyImport, importGuestIntoUserOnce, LEGACY_PLANS_KEY, LEGACY_CHECKIN_KEY } from '../src/client/storage/legacy-import.js';
import { evictableTripIds, canGenerateNewTrip } from '../src/domain/trip/sync-rules.js';


let drvSeq = 0;
const isoDriver = () => {
  const d = createMemoryDriver();
  d.lockName = `iso-${++drvSeq}`;
  return d;
};

const makeTrip = (id, title = '测试行程') => {
  const d = createDay({ id: `d_${id}`, index: 1 });
  d.items.push(createItem({ id: `i_${id}`, dayId: d.id, refId: 'p001', order: 0 }));
  const t = createTrip({ id, title, dateMode: 'relative', days: [d] });
  t.days = [d];
  return t;
};

// 纯函数与队列层检查
{
  const items = [
    { id: '1', entityKey: 'visit:A', status: 'pending', orderSeq: 1, nextAttemptAt: 0 },
    { id: '2', entityKey: 'visit:A', status: 'pending', orderSeq: 2, nextAttemptAt: 0 },
    { id: '3', entityKey: 'visit:B', status: 'pending', orderSeq: 3, nextAttemptAt: 0 },
  ];
  assert.deepEqual(pickNextBatch(items, 100, 4).map((x) => x.id), ['1', '3'], '不同实体并行入选，同实体只取队首');

  const blockedA = [
    { id: '1', entityKey: 'visit:A', status: 'failed', orderSeq: 1, nextAttemptAt: 0 },
    { id: '2', entityKey: 'visit:A', status: 'pending', orderSeq: 2, nextAttemptAt: 0 },
    { id: '3', entityKey: 'visit:B', status: 'pending', orderSeq: 3, nextAttemptAt: 0 },
  ];
  assert.deepEqual(pickNextBatch(blockedA, 100, 4).map((x) => x.id), ['3'], '队首 failed 挂起同实体后续但异实体不被拖累');

  assert.equal(nextBackoffMs(1, 30_000), 30_000);
  assert.equal(nextBackoffMs(2, 30_000), 60_000);
  assert.equal(nextBackoffMs(20, 30_000), 2 * 60 * 60 * 1000, '退避上限 2 小时');
  console.log('✅ pickNextBatch 与退避纯函数规则正确');
}

// 分区库命名 + 纯规则（离线生成边界、缓存淘汰跳过 outbox 非空）
{
  assert.notEqual(dbNameForUser('uA'), dbNameForUser('uB'));
  assert.equal(dbNameForUser(''), 'travel-trips');
  assert.equal(canGenerateNewTrip({ online: false, loggedIn: true }).allowed, false);
  assert.equal(canGenerateNewTrip({ online: false, loggedIn: false }).allowed, true);
  assert.equal(canGenerateNewTrip({ online: true, loggedIn: true }).allowed, true);

  const old = { id: 'old1', endDate: '2026-11-01' }; // now = 2026-12-28 → 结束超 7 天
  const recent = { id: 'new1', endDate: '2026-12-25' };
  const nowMs = Date.parse('2026-12-28T12:00:00Z');
  const none = evictableTripIds({ trips: [old, recent], outboxItems: [], now: nowMs });
  assert.deepEqual(none, ['old1']);
  const withOb = evictableTripIds({ trips: [old], outboxItems: [{ entity: 'trip', entityId: 'old1', status: 'pending', entityKey: 'trip:old1' }], now: nowMs });
  assert.deepEqual(withOb, [], 'outbox 有未同步记录的旧行程绝不淘汰');
  console.log('✅ 分区命名 / 离线生成边界 / 淘汰跳过 outbox 规则正确');
}

// Outbox 队列合并与 mutationId 规则
{
  const store = await openTripStore({ driver: isoDriver() });
  let t = 1000;
  const q = createOutboxQueue(store, { now: () => t });
  const a = await q.enqueue({ entity: 'visit', entityId: 'v1', op: 'upsert', data: { id: 'v1', placeId: 'p1', note: '第1版' }, baseRevision: 0 });
  t += 10;
  const b = await q.enqueue({ entity: 'visit', entityId: 'v1', op: 'upsert', data: { id: 'v1', placeId: 'p1', note: '第2版' }, baseRevision: 0 });
  assert.equal(a.id, b.id);
  assert.equal(b.mutationId, a.mutationId, '未发出过的合并保留 mutationId（幂等键数量不膨胀）');
  assert.equal((await q.list()).length, 1);

  // 模拟已发送失败过 1 次（attempts=1）后再合并新内容 → 必须换新 mutationId
  await q.patch(b.id, { attempts: 1, status: 'retrying', nextAttemptAt: 0 });
  const c = await q.enqueue({ entity: 'visit', entityId: 'v1', op: 'upsert', data: { id: 'v1', placeId: 'p1', note: '第3版' }, baseRevision: 0 });
  assert.notEqual(c.mutationId, a.mutationId, '已发送过的项合并新快照必须换新 mutationId 防服务端回放旧结果');
  assert.equal(c.data.note, '第3版');
  assert.equal(c.attempts, 0);
  console.log('✅ Outbox 合并与 mutationId 安全规则正确');
}

// 本地 store 物理删除红线检查（replaceVisitsForPlace 缩减次数与 deleteTrip 都只做软删）
{
  const store = await openTripStore({ driver: isoDriver() });
  const repo = await createVisitRepository({ store, storage: null, skipLegacyImport: true });
  await repo.toggle('p1');
  await repo.update('p1', { n: 3, note: '三次' });
  await repo.update('p1', { n: 1, note: '只剩一次' });
  const active = await store.listVisits({ placeId: 'p1' });
  const archived = await store.listVisits({ placeId: 'p1', includeDeleted: true });
  assert.equal(active.length, 1);
  assert.equal(archived.length, 3, '缩减次数不物理删除历史 Visit，多余次数转为软删留档');
  assert.equal(archived.filter((v) => v.deletedAt).length, 2);

  await store.saveTrip(makeTrip('t_soft', '软删测试'));
  await store.deleteTrip('t_soft');
  assert.equal(await store.getTrip('t_soft'), undefined);
  const allT = await store.listTrips({ includeDeleted: true });
  assert.equal(allT.length, 1);
  assert.ok(Number.isFinite(allT[0].deletedAt), 'deleteTrip 写入 deletedAt 墓碑而非抹除行');
  console.log('✅ Visit/Trip 本地零物理删除（全部软删墓碑）');
}

// legacy-import 单向隔离与 guest→user 导入测试
{
  const map = new Map();
  const st = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
  const guestStore = await openTripStore({ driver: createMemoryDriver() });
  await guestStore.saveTrip(makeTrip('t_guest', '游客本地行程'));
  const gRepo = await createVisitRepository({ store: guestStore, storage: st });
  await gRepo.toggle('p001');

  const userStore = await openTripStore({ driver: createMemoryDriver() });
  await userStore.saveTrip({ ...makeTrip('t_u_only', '用户A私有行程'), notes: 'A私有秘密' });
  const r1 = await importGuestIntoUserOnce({ userStore, openGuestStore: async () => guestStore });
  assert(r1.imported && r1.trips === 1 && r1.visits === 1, '游客数据首次并入用户分区');
  const r2 = await importGuestIntoUserOnce({ userStore, openGuestStore: async () => guestStore });
  assert.equal(r2.imported, false, '游客导入只跑一次');

  // 用户 B 全新分区库看不到 A 的私有行程，也看不到 A 已导入的用户数据
  const userBStore = await openTripStore({ driver: createMemoryDriver() });
  assert.equal((await userBStore.listTrips()).length, 0);
  // 单向性：用户私有行程绝不回流到游客库
  assert(!(await guestStore.listTrips()).some((t) => t.id === 't_u_only'), '用户私有行程绝不写回游客库（单向隔离）');
  console.log('✅ userId 分区物理隔离与 guest→user 单向一次性迁移正确');
}

// ===== 真实服务端集成：两个设备同一账号收敛、离线队列、幂等、8 次退避、冲突、墓碑 =====
const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: { adminInitialPassword: 'AdminSecret!2026' },
});

function injectFetch(token, opts = {}) {
  return async (url, init = {}) => {
    if (opts.beforeInject) {
      const handled = await opts.beforeInject(url, init);
      if (handled) return handled;
    }
    const u = new URL(url, 'http://local.test');
    const headers = { ...(init.headers || {}) };
    if (token) headers.authorization = `Bearer ${token}`;
    const r = await app.inject({
      method: init.method || 'GET',
      url: u.pathname + u.search,
      headers,
      ...(init.body !== undefined ? { payload: init.body } : {}),
    });
    return { ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, json: async () => r.json() };
  };
}

async function makeUserAppDeps(username, password) {
  await app.inject({ method: 'POST', url: '/api/v1/users', headers: { authorization: `Bearer ${(await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: 'AdminSecret!2026' } })).json().token}` }, payload: { username, password } });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password } });
  const j = login.json();
  return { token: j.token, userId: j.user.id, fetchImpl: injectFetch(j.token) };
}

try {
  // A) 双设备收敛 + 断网入队 + 评分 + 跨设备软删墓碑
  {
    const u = await makeUserAppDeps('devuser', 'DevUserPass!123');
    let online = true;
    const store1 = await openTripStore({ driver: isoDriver(), syncOutbox: true });
    const engine1 = createSyncEngine({
      store: store1, userId: u.userId,
      api: createSyncApi({ fetchImpl: u.fetchImpl }), postsApi: createPostsApi({ fetchImpl: u.fetchImpl }),
      onlineFn: () => online, autoFlush: false, debounceMs: 0,
    });
    const repo1 = await createVisitRepository({ store: store1, storage: null, skipLegacyImport: true });

    online = false; // 断网！
    await repo1.toggle('p001');
    await repo1.toggle('p002');
    await repo1.update('p001', { note: '离线写的短评感想', rating: { 出片: 5, 拥挤度: 3 } });
    await store1.saveTrip(makeTrip('t_offline_dev1', '离线时编辑的行程'));
    // P1.2 起无 bridge：业务写完成即已同事务入 Outbox，直接读 outbox 表即可见

    assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM visits').get().c, 0, '断网时服务端零写入');
    const obOffline = await store1.listOutbox();
    assert(obOffline.length >= 3, '离线操作已同事务写入本地 Outbox');

    online = true;
    await engine1.syncNow();
    assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM visits').get().c, 2, '联网后 2 个点位 Visit 入库');
    assert.equal(engine1.getStatus().pendingCount, 0, '同步后队列清空');

    // 设备 2 拉取后一致
    const store2 = await openTripStore({ driver: isoDriver(), syncOutbox: true });
    const engine2 = createSyncEngine({
      store: store2, userId: u.userId,
      api: createSyncApi({ fetchImpl: u.fetchImpl }), postsApi: createPostsApi({ fetchImpl: u.fetchImpl }),
      autoFlush: false,
    });
    await engine2.syncNow();
    assert.equal((await store2.listVisits()).length, 2, '设备 2 拉到设备 1 的打卡');
    assert.equal((await store2.listTrips()).length, 1, '设备 2 拉到设备 1 的行程');
    const p001Visits2 = await store2.listVisits({ placeId: 'p001' });
    assert(p001Visits2.some((v) => v.note === '离线写的短评感想'), '设备 2 拉到感想 note');
    assert(p001Visits2.every((v) => v.rating === undefined), 'P2.1 起 Visit 不再携带 rating 字段');
    const pr2 = await store2.getPlaceRating('p001');
    assert(pr2 && pr2.dims && pr2.dims['出片'] === 5, '设备 2 经统一 Outbox/SyncCore 拉到独立 place_rating 维度评分');

    // 设备 2 取消打卡 p002（软删）→ 设备 1 pull 收到墓碑但本地记录仍留档
    const vP2_2 = (await store2.listVisits({ placeId: 'p002' }))[0];
    await store2.softDeleteVisitsByPlace('p002', Date.now());
    await engine2.syncNow();
    assert(vP2_2, 'p002 存在');
    await engine1.syncNow();
    assert.equal((await store1.listVisits({ placeId: 'p002' })).length, 0, '设备 1 收到墓碑后活跃打卡移除 p002');
    const stillOnDisk = await store1.listVisits({ placeId: 'p002', includeDeleted: true });
    assert.equal(stillOnDisk.length, 1);
    assert.ok(Number.isFinite(stillOnDisk[0].deletedAt), '设备 1 本地仍保留软删历史记录未硬删');
    await engine1.stop();
    await engine2.stop();
    console.log('✅ 集成A：双设备收敛 / 断网 Outbox 合并 / 评分同步 / 跨设备软删墓碑与本地留档');
  }

  // B) 断网 3 条打卡/短评（moment）联网按序上传 + 主键幂等防重复帖
  {
    const u = await makeUserAppDeps('momentuser', 'MomentPass!123');
    const store = await openTripStore({ driver: isoDriver() });
    let online = false;
    const engine = createSyncEngine({
      store, userId: u.userId,
      api: createSyncApi({ fetchImpl: u.fetchImpl }), postsApi: createPostsApi({ fetchImpl: u.fetchImpl }),
      onlineFn: () => online, autoFlush: false,
    });
    await engine.enqueueOfflineMoment({ pointId: 'p001', body: '离线短评一号', visibility: 'public' });
    await engine.enqueueOfflineMoment({ pointId: 'p001', body: '离线短评二号', visibility: 'private' });
    await engine.enqueueOfflineMoment({ pointId: 'p002', body: '离线短评三号', visibility: 'public', rating: 4.5 });

    assert.equal(app.niuma.db.prepare("SELECT COUNT(*) AS c FROM posts WHERE kind='moment'").get().c, 0);
    online = true;
    await engine.syncNow();
    assert.equal(app.niuma.db.prepare("SELECT COUNT(*) AS c FROM posts WHERE kind='moment'").get().c, 3, '3 条离线短评全部上传');
    const pub = await app.inject({ method: 'GET', url: '/api/v1/public/moments?pointId=p001' });
    assert.equal(pub.json().moments.length, 1, '公开聚合只含公开短评，不含 private 短评');
    assert.equal(pub.json().moments[0].body, '离线短评一号');

    // 重发同一条（Outbox 断网重试语义：客户端 UUID 不变）→ 服务端不产生重复帖
    const m0 = await store.listOutbox();
    assert.equal(m0.length, 0);
    // 直接验证服务端主键幂等
    const fixedUuid = '11111111-1111-4111-8111-111111111111';
    const r1 = await app.inject({ method: 'POST', url: '/api/v1/posts', headers: { authorization: `Bearer ${u.token}`, 'content-type': 'application/json' }, payload: { id: fixedUuid, kind: 'moment', body: '幂等帖' } });
    const r2 = await app.inject({ method: 'POST', url: '/api/v1/posts', headers: { authorization: `Bearer ${u.token}`, 'content-type': 'application/json' }, payload: { id: fixedUuid, kind: 'moment', body: '幂等帖' } });
    assert.equal(r1.statusCode, 201);
    assert.equal(r2.statusCode, 200);
    assert.equal(r2.json().duplicate, true);
    assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM posts WHERE id=?').get(fixedUuid).c, 1, '客户端 UUID 重发只落一条帖子');
    await engine.stop();
    console.log('✅ 集成B：离线短评 Outbox 上传 + 客户端 UUID 主键幂等');
  }

  // C) 连续 8 次失败转 failed、不再自动重试、Discard 与 Retry
  {
    let nowVal = 1_000_000;
    let pushCalls = 0;
    const store = await openTripStore({ driver: isoDriver() });
    const failingApi = {
      pullChanges: async () => ({ changes: [], nextCursor: 0, hasMore: false }),
      pushMutations: async () => { pushCalls++; throw Object.assign(new Error('模拟网关 503'), { status: 503 }); },
      // Discard 时拉服务端权威快照：模拟该实体服务端不存在（404 → 本地按不存在落墓碑清理）
      getEntitySnapshot: async () => { throw Object.assign(new Error('实体不存在'), { status: 404 }); },
    };
    const engine = createSyncEngine({
      store, userId: 'u-retry', api: failingApi, postsApi: {},
      now: () => nowVal, onlineFn: () => true, autoFlush: false,
      backoffBaseMs: 1000, maxAttempts: 8, debounceMs: 0,
    });
    await engine.outbox.enqueue({ entity: 'trip', entityId: 't1', op: 'upsert', data: { id: 't1', title: 'x' }, baseRevision: 0 });
    await engine.outbox.enqueue({ entity: 'visit', entityId: 'v1', op: 'upsert', data: { id: 'v1', placeId: 'p1' }, baseRevision: 0 });

    for (let attempt = 1; attempt <= 7; attempt++) {
      await engine.flush();
      const st = engine.getStatus();
      assert.equal(st.failedCount, 0, `第 ${attempt} 次失败还不应转 failed`);
      assert(st.counts.retrying === 2, `第 ${attempt} 次失败进入退避 retrying`);
      nowVal += 10_000_000; // 推进虚拟时钟超过退避时间
    }
    assert.equal(pushCalls, 7);
    await engine.flush(); // 第 8 次失败
    assert.equal(pushCalls, 8);
    assert.equal(engine.getStatus().failedCount, 2, '第 8 次失败两项都转 failed');
    assert.equal(engine.getStatus().counts.retrying, 0);

    await engine.flush(); // 第 9 次：failed 不应自动重发
    assert.equal(pushCalls, 8, 'failed 状态不再自动重试请求');

    const failedItems = (await store.listOutbox()).filter((i) => i.status === 'failed');
    assert.equal(failedItems.length, 2);
    const discardTarget = failedItems.find((i) => i.entity === 'visit');
    await engine.discardItem(discardTarget.id);
    assert.equal(engine.getStatus().failedCount, 1, 'Discard 移除指定失败项');

    // 服务端恢复后 Retry 成功
    let retriedBody = null;
    engine;
    // 用新 engine 读同一 store（模拟刷新后点 Retry）
    const okApi = {
      pullChanges: async () => ({ changes: [], nextCursor: 0, hasMore: false }),
      pushMutations: async (muts) => { retriedBody = muts; return { results: muts.map((m) => ({ mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'applied', revision: 1 })), cursor: 0, serverTimeMs: nowVal, serverSchemaVersion: 1 }; },
    };
    const engineRetry = createSyncEngine({ store, userId: 'u-retry', api: okApi, postsApi: {}, now: () => nowVal, onlineFn: () => true, autoFlush: false });
    const remainingFailed = (await store.listOutbox()).find((i) => i.status === 'failed');
    await engineRetry.retryItem(remainingFailed.id);
    assert(retriedBody && retriedBody.length === 1 && retriedBody[0].id === 't1', 'Retry 把保留的失败项重新上传成功');
    assert.equal((await store.listOutbox()).length, 0);
    console.log('✅ 集成C：8 次指数退避转 failed / 不再自动重试 / Discard / Retry');
  }

  // D) 冲突「保留我的 / 保留服务端」与 pull 跳过未同步本地修改 + 超时已落库幂等重放
  {
    const u = await makeUserAppDeps('confuser', 'ConfPass!12345');
    const s1 = await openTripStore({ driver: isoDriver() });
    const s2 = await openTripStore({ driver: isoDriver() });
    const e1 = createSyncEngine({ store: s1, userId: u.userId, api: createSyncApi({ fetchImpl: u.fetchImpl }), autoFlush: false });
    const e2 = createSyncEngine({ store: s2, userId: u.userId, api: createSyncApi({ fetchImpl: u.fetchImpl }), autoFlush: false });

    // 初始同步同一 trip（rev1）
    const t0 = makeTrip('t_conf', '初始标题');
    await s1.saveTrip(t0);
    await e1.outbox.enqueue({ entity: 'trip', entityId: 't_conf', op: 'upsert', data: await s1.getTrip('t_conf'), baseRevision: 0 });
    await e1.syncNow();

    // 两边 pull 对齐 serverRevision=1
    await e2.syncNow();
    const cleanLocal1 = await s1.getTrip('t_conf');
    await s1.applyRemoteChanges([{ entity: 'trip', id: 't_conf', data: cleanLocal1, serverRevision: 1 }]);

    // 设备 1 离线改标题（入 outbox 未推）
    const localEdit = { ...(await s1.getTrip('t_conf')), title: 'D1我的标题' };
    await s1.saveTrip(localEdit);
    await e1.outbox.enqueue({ entity: 'trip', entityId: 't_conf', op: 'upsert', data: await s1.getTrip('t_conf'), baseRevision: 1 });

    // 设备 2 先改标题推上去（server rev 2）
    const t2 = await s2.getTrip('t_conf');
    t2.title = 'D2服务端标题';
    await e2.outbox.enqueue({ entity: 'trip', entityId: 't_conf', op: 'upsert', data: t2, baseRevision: 1 });
    await e2.syncNow();

    // 设备 1 syncNow：pull 不应覆盖本地未同步的标题，push 应收到 conflict
    await e1.syncNow();
    assert.equal((await s1.getTrip('t_conf')).title, 'D1我的标题', 'pull 不覆盖 Outbox 未决的本地修改');
    assert.equal(e1.getStatus().conflictCount, 1, 'baseRevision 落后进入冲突');
    const confItem = (await s1.listOutbox()).find((i) => i.status === 'conflict');

    // 保留我的 → 以服务端最新 baseRevision 重推成功
    const rMine = await e1.resolveConflict(confItem.id, 'mine');
    assert.equal(rMine.ok, true);
    assert.equal(e1.getStatus().conflictCount, 0);
    const pullNow = await app.inject({ method: 'GET', url: '/api/v1/sync/v2/pull?cursor=0&limit=500', headers: { authorization: `Bearer ${u.token}` } });
    const tServerRow = pullNow.json().changes.find((c) => c.entity === 'trip' && c.id === 't_conf');
    assert.equal(tServerRow && tServerRow.data && tServerRow.data.title, 'D1我的标题', '保留我的生效到服务端（经统一同步流水可拉到）');

    // 再制造一次冲突测「保留服务端」：设备 2 先拉齐再改标题推上去
    await e2.syncNow();
    const t2b = await s2.getTrip('t_conf');
    t2b.title = 'D2第二次修改';
    await e2.outbox.enqueue({ entity: 'trip', entityId: 't_conf', op: 'upsert', data: t2b, baseRevision: t2b.serverRevision });
    await e2.syncNow();

    const cur1 = await s1.getTrip('t_conf');
    await e1.outbox.enqueue({ entity: 'trip', entityId: 't_conf', op: 'upsert', data: { ...cur1, title: 'D1第二次修改' }, baseRevision: cur1.serverRevision });
    await e1.syncNow();
    assert.equal(e1.getStatus().conflictCount, 1);
    const conf2 = (await s1.listOutbox()).find((i) => i.status === 'conflict');
    await e1.resolveConflict(conf2.id, 'server');
    assert.equal(e1.getStatus().conflictCount, 0);
    assert.equal((await s1.getTrip('t_conf')).title, 'D2第二次修改', '保留服务端后本地恢复服务端权威标题');

    // 超时但服务端已提交 → 原 mutationId 重试不双写 revision
    const u2 = await makeUserAppDeps('idemuser', 'IdemPass!12345');
    const sIdem = await openTripStore({ driver: isoDriver() });
    let calls = 0;
    const realSyncApi = createSyncApi({ fetchImpl: u2.fetchImpl });
    const flakyApi = {
      pullChanges: (c, l) => realSyncApi.pullChanges(c, l),
      pushMutations: async (muts, ver) => {
        calls++;
        const realRes = await realSyncApi.pushMutations(muts, ver); // 服务端已经真实提交！
        if (calls === 1) throw Object.assign(new Error('response lost on flaky network'), { status: 0 }); // 模拟回程丢包
        return realRes;
      },
    };
    const eIdem = createSyncEngine({ store: sIdem, userId: u2.userId, api: flakyApi, now: () => Date.now(), autoFlush: false });
    await eIdem.outbox.enqueue({ entity: 'trip', entityId: 't_idem', op: 'upsert', data: makeTrip('t_idem', '幂等防双写'), baseRevision: 0 });
    await eIdem.flush(); // 第 1 次：服务端已写 rev=1，但客户端收到网络错误 → retrying
    assert.equal(sIdem && (await sIdem.listOutbox()).length, 1);
    const obRow = (await sIdem.listOutbox())[0];
    assert.equal(obRow.attempts, 1);
    await sIdem.putOutboxRecord({ ...obRow, nextAttemptAt: 0 }); // 让退避立即到期模拟重试
    await eIdem.flush(); // 第 2 次：带同 mutationId 重发 → 服务端幂等表回放
    assert.equal((await sIdem.listOutbox()).length, 0, '重试成功后队列清空');
    const rowServer = app.niuma.db.prepare('SELECT revision FROM trips WHERE id=?').get('t_idem');
    assert.equal(rowServer.revision, 1, '服务端只写了一次（revision 仍为 1，未因网络重试双写）');
    assert.equal(calls, 2);
    await e1.stop();
    await e2.stop();
    await eIdem.stop();
    console.log('✅ 集成D：双向冲突解决 / pull 回声保护 / 超时已提交场景的 mutationId 幂等防双写');
  }

  // E) schema-mismatch 转 blocked 不硬写
  {
    const store = await openTripStore({ driver: isoDriver() });
    let n = 0;
    const api = {
      pullChanges: async () => ({ changes: [], nextCursor: 0, hasMore: false }),
      pushMutations: async () => { n++; throw Object.assign(new Error('客户端版本过新'), { status: 409, code: 'schema-mismatch' }); },
    };
    const engine = createSyncEngine({ store, userId: 'u-sch', api, autoFlush: false, onlineFn: () => true });
    await engine.outbox.enqueue({ entity: 'visit', entityId: 'v1', op: 'upsert', data: { id: 'v1', placeId: 'p1' }, baseRevision: 0 });
    await engine.flush();
    assert.equal(engine.getStatus().schemaBlocked, true);
    assert.equal(engine.getStatus().counts.blocked, 1);
    await engine.flush();
    assert.equal(n, 1, 'schemaBlocked 后不再继续推送打服务端');
  }
  console.log('✅ 集成E：clientSchemaVersion 不兼容转 blocked 保护');
} finally {
  await app.close();
}
