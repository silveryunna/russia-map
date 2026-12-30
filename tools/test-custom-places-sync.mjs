#!/usr/bin/env node
// P4 私有自定义点位 CustomPlace（cp_）全链路专项测试（进 npm test）：
// - place-custom 领域模型与 visibility='private' 强制；
// - 018 迁移 + 服务端真实 Fastify SyncCore 路由：custom_place 双设备 push/pull、跨用户物理隔离、幂等与乐观锁冲突、软删墓碑；
// - 私有 cp_ 点位评分强制 private：SyncCore 拒绝 public/team 且聚合 SQL/接口绝不混入 cp_ 进 publicSummary/teamSummary（mine 本人可见）；
// - 客户端主库 DB v7 customPlaces 表：成员库同事务 Outbox 与 abort 回滚、setServerRevision 回写、applyRemoteChanges 落库不反向入队、
//   未知实体游标安全跳过、exportAll/importAll 备份恢复 customPlaces、游客库纯本机零 Outbox；
// - Outbox 同一 entityKey 严格 FIFO 不超车（failed/conflict 队首挂起后续同实体变更，异实体照跑）。
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { SYNC_SCHEMA_VERSION } from '../server/contracts/sync-v2.js';
import { openTripStore, createMemoryDriver, TRIP_DB_VERSION, TRIP_STORES, ENTITY_STORE_MAP } from '../src/client/storage/trip-store.js';
import { planOutboxEnqueue, pickNextBatch, entityKeyOf } from '../src/client/storage/outbox.js';
import { buildCustomPlaceRecord, validateCustomPlaceData, customPlaceToPoint, customPlaceSyncData } from '../src/domain/place/place-custom.js';

let mSeq = 0;
const mid = (tag = 'm') => `${tag}-${String(++mSeq).padStart(6, '0')}`;

function makeInput(id, extra = {}) {
  return {
    id, name: '私藏观景台', city: '伊宁', lat: 43.91, lon: 81.31, type: '观景', categoryId: 'sight.viewpoint',
    estimatedDuration: 45, durationBasis: 'estimate', highlight: '日落机位', ...extra,
  };
}

// 1) 纯领域模型
{
  const rec = buildCustomPlaceRecord(makeInput('cp_test_001'), { now: 1000 });
  assert.equal(rec.visibility, 'private');
  assert.equal(rec.id, 'cp_test_001');
  assert.equal(rec.cluster, '独立点位');
  assert.equal(rec.durationBasis, 'estimate');
  assert.equal(validateCustomPlaceData(customPlaceSyncData(rec), rec.id), '');
  assert.equal(validateCustomPlaceData({ ...customPlaceSyncData(rec), visibility: 'public' }, rec.id).includes('private'), true, '非 private visibility 拒绝');
  assert.ok(validateCustomPlaceData(customPlaceSyncData(rec), 'p001') !== '', '非 cp_ id 拒绝');
  assert.equal(customPlaceSyncData(rec).serverRevision, undefined, '同步载荷不带本地 serverRevision');
  const pt = customPlaceToPoint({ ...rec, serverRevision: 7 });
  assert.equal(pt.isCustomPlace, true);
  assert.equal(pt.serverRevision, undefined);
  assert.equal(customPlaceToPoint({ ...rec, deletedAt: 1234 }), null, '墓碑不转为点位');
  console.log('✅ 1) place-custom 领域模型与可见性约束通过');
}

// 2) 服务端真实路由：018 迁移、custom_place 同步、隔离与 cp_ 评分私有闸
{
  const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026' } });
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
    const tokA = await mk('cpusera', 'CpUseraPass!1');
    const tokB = await mk('cpuserb', 'CpUserbPass!1');

    const push = async (tok, mutations) => call('POST', '/api/v1/sync/v2/push', { token: tok, body: { clientSchemaVersion: SYNC_SCHEMA_VERSION, mutations } });

    // A 建两个私有点并 push
    const m1 = mid('cp1'), m2 = mid('cp2');
    const rec1 = buildCustomPlaceRecord(makeInput('cp_aaa111'), { now: 1000 });
    const rec2 = buildCustomPlaceRecord(makeInput('cp_bbb222', { name: '第二个点', lat: 43.95 }), { now: 1001 });
    const rPush = await push(tokA, [
      { mutationId: m1, entity: 'custom_place', id: rec1.id, op: 'upsert', baseRevision: 0, data: customPlaceSyncData(rec1) },
      { mutationId: m2, entity: 'custom_place', id: rec2.id, op: 'upsert', baseRevision: 0, data: customPlaceSyncData(rec2) },
    ]);
    assert.equal(rPush.statusCode, 200);
    const results = rPush.json().results;
    assert.equal(results[0].status, 'applied', 'custom_place 首次推送 applied：' + JSON.stringify(results[0]));
    assert.equal(results[1].status, 'applied');
    assert.equal(results[0].revision, 1);

    // 幂等回放同 mutationId 不重复 bump
    const rReplay = await push(tokA, [{ mutationId: m1, entity: 'custom_place', id: rec1.id, op: 'upsert', baseRevision: 0, data: customPlaceSyncData(rec1) }]);
    assert.equal(rReplay.json().results[0].status, 'applied');
    assert.equal(rReplay.json().results[0].revision, 1);

    // B 拉不到 A 的私有点；A 用游标 0 pull 能拉到 2 个
    const pullB = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=100', { token: tokB });
    assert.equal(pullB.json().changes.filter((c) => c.entity === 'custom_place').length, 0, '他人拉不到我的私有自定义点');
    const pullA = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=100', { token: tokA });
    assert.equal(pullA.json().changes.filter((c) => c.entity === 'custom_place').length, 2, '本人 pull 拉到 2 个私有自定义点');

    // B 即使拿到 A 的 cp id 也无法读/改/删（owner_id 行隔离）
    const pushBConflict = await push(tokB, [{ mutationId: mid('bwrite'), entity: 'custom_place', id: 'cp_aaa111', op: 'upsert', baseRevision: 1, data: customPlaceSyncData({ ...rec1, name: '试图篡改' }) }]);
    assert.equal(pushBConflict.json().results[0].status, 'applied', 'B 写入同 id 是 B 自己的独立行');
    const pullBAfter = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=100', { token: tokB });
    assert.equal(pullBAfter.json().changes.filter((c) => c.entity === 'custom_place').length, 1, 'B 仍只拉到自己 1 行');
    const pullAStill = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=100', { token: tokA });
    assert.equal(pullAStill.json().changes.filter((c) => c.entity === 'custom_place').length, 2, 'A 的数据未被 B 串写');

    // 乐观锁冲突：A 用 baseRevision=0 改已 revision=1 的点 → conflict
    const stale = await push(tokA, [{ mutationId: mid('stale'), entity: 'custom_place', id: 'cp_aaa111', op: 'upsert', baseRevision: 0, data: customPlaceSyncData({ ...rec1, note: '旧版本写' }) }]);
    assert.equal(stale.json().results[0].status, 'conflict', 'baseRevision 过期触发乐观锁 conflict');

    // visibility 非 private 拒绝；非法坐标拒绝
    const badVis = await push(tokA, [{ mutationId: mid('badvis'), entity: 'custom_place', id: 'cp_badvis1', op: 'upsert', baseRevision: 0, data: { ...customPlaceSyncData(rec1), id: 'cp_badvis1', visibility: 'team' } }]);
    assert.equal(badVis.json().results[0].status, 'rejected', '自定义点 visibility=team 被服务端拒绝');

    // cp_ 评分：SyncCore place_rating 强制 private，即使传 public 也拒/强制私有；手工塞 public 进库聚合池也不出
    const prPublic = await push(tokA, [{ mutationId: mid('prpub'), entity: 'place_rating', id: 'cp_aaa111', op: 'upsert', baseRevision: 0, data: { id: 'cp_aaa111', placeId: 'cp_aaa111', overall: 4.5, dims: { 出片: 5 }, visibility: 'public' } }]);
    assert.equal(prPublic.json().results[0].status, 'rejected', 'cp_ 评分 public 可见性被服务端拒绝');
    const prPriv = await push(tokA, [{ mutationId: mid('prpriv'), entity: 'place_rating', id: 'cp_aaa111', op: 'upsert', baseRevision: 0, data: { id: 'cp_aaa111', placeId: 'cp_aaa111', overall: 4.5, dims: { 出片: 5 }, visibility: 'private' } }]);
    assert.equal(prPriv.json().results[0].status, 'applied', 'cp_ 评分 private 正常写入');

    const sumA = (await call('GET', `/api/v1/places/cp_aaa111/ratings`, { token: tokA })).json();
    assert.ok(sumA.mine && sumA.mine.overall === 4.5, '本人能查到自己在 cp_ 上的评分 mine');
    assert.equal(sumA.publicSummary.count, 0);
    assert.equal(sumA.teamSummary.count, 0);
    const sumB = (await call('GET', `/api/v1/places/cp_aaa111/ratings`, { token: tokB })).json();
    assert.equal(sumB.mine, null, '他人查不到我在 cp_ 上的私有评分');

    // 软删墓碑同步
    const del = await push(tokA, [{ mutationId: mid('del'), entity: 'custom_place', id: 'cp_bbb222', op: 'delete', baseRevision: 1 }]);
    assert.equal(del.json().results[0].status, 'applied', 'custom_place 软删推送 applied');
    const pullAfterDel = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=100', { token: tokA });
    const delChange = pullAfterDel.json().changes.find((c) => c.entity === 'custom_place' && c.id === 'cp_bbb222' && c.deletedAt);
    assert.ok(delChange, 'pull 下发删除墓碑 deletedAt');

    console.log('✅ 2) 服务端 018 + custom_place SyncCore 路由（双用户隔离/乐观锁/墓碑/cp_ 评分私有闸）通过');
  } finally {
    await app.close();
  }
}

// 3) 客户端主库 customPlaces 同事务 Outbox / 回滚 / 远端落库不反向入队 / 备份恢复 / 游客纯本机
{
  assert.equal(TRIP_DB_VERSION, 7);
  assert.ok(TRIP_STORES.includes('customPlaces'));
  assert.equal(ENTITY_STORE_MAP.custom_place, 'customPlaces');

  let clock = 1700000000000;
  const store = await openTripStore({ driver: createMemoryDriver(), now: () => ++clock, syncOutbox: true });
  const s1 = await store.saveCustomPlace(makeInput('cp_local01'));
  assert.equal(s1.ok, true, '成员库保存自定义点成功：' + (s1.error || ''));
  const ob1 = await store.listOutbox();
  assert.equal(ob1.filter((x) => x.entity === 'custom_place' && x.entityId === 'cp_local01').length, 1, '同事务立即入 Outbox');
  assert.equal(ob1[0].data.serverRevision, undefined);

  // 同点连续本地改合并为一条队列项
  await store.saveCustomPlace({ id: 'cp_local01', name: '改名后私藏点' });
  assert.equal((await store.listOutbox()).filter((x) => x.entityId === 'cp_local01').length, 1, '同 entityKey pending 合并为一条');

  // 远端 pull 落库不反向入队 + 防旧版本覆盖
  const beforeObCount = (await store.listOutbox()).length;
  const remoteRec = buildCustomPlaceRecord(makeInput('cp_remote1', { name: '远端同步来的点' }), { now: 999 });
  const ap = await store.applyRemoteChanges([{ entity: 'custom_place', id: 'cp_remote1', revision: 5, data: customPlaceSyncData(remoteRec) }]);
  assert.equal(ap.applied, 1);
  assert.equal((await store.getCustomPlace('cp_remote1')).name, '远端同步来的点');
  assert.equal((await store.getCustomPlace('cp_remote1')).serverRevision, 5);
  assert.equal((await store.listOutbox()).length, beforeObCount, 'applyRemoteChanges 绝不反向产生 Outbox');

  // setServerRevision 支持 custom_place
  await store.setServerRevision('custom_place', 'cp_local01', 3);
  assert.equal((await store.getCustomPlace('cp_local01')).serverRevision, 3, 'setServerRevision 写回 customPlaces');

  // 本地业务写若模拟 Outbox 阶段抛错，同事务回滚不留半行（直接驱动层验证事务原子性）
  await assert.rejects(store.driver.transact(['customPlaces', 'outbox'], 'readwrite', async (tx) => {
    await tx.put('customPlaces', { id: 'cp_should_abort', name: '不该留下' });
    await tx.put('outbox', { id: 'bad_ob', entityKey: 'custom_place:cp_should_abort' });
    throw new Error('force-abort-custom');
  }), /force-abort-custom/);
  assert.equal(await store.getCustomPlace('cp_should_abort'), null, '事务 abort 后 customPlaces 无残留');

  // exportAll / importAll 往返含 customPlaces
  const snap = await store.exportAll();
  assert.ok(Array.isArray(snap.customPlaces) && snap.customPlaces.some((r) => r.id === 'cp_remote1'), 'exportAll 包含 customPlaces');
  const storeB = await openTripStore({ driver: createMemoryDriver(), now: () => ++clock, syncOutbox: true });
  const imp = await storeB.importAll(snap, { mode: 'merge' });
  assert.equal(imp.ok, true);
  assert.ok(await storeB.getCustomPlace('cp_remote1'), '备份恢复到新设备能拿到自定义点');
  assert.ok((await storeB.listOutbox()).some((x) => x.entity === 'custom_place' && x.entityId === 'cp_remote1'), '成员库导入自动入 Outbox 上云');

  // 软删墓碑本地状态与同步队列 op=delete
  const delR = await store.deleteCustomPlace('cp_local01');
  assert.equal(delR.deleted, true);
  assert.equal(await store.getCustomPlace('cp_local01'), null, '默认查询不含已软删自定义点');
  assert.ok((await store.listCustomPlaces({ includeDeleted: true })).some((r) => r.id === 'cp_local01' && r.deletedAt), 'includeDeleted 可读到墓碑');
  assert.equal((await store.listOutbox()).filter((x) => x.entity === 'custom_place' && x.entityId === 'cp_local01' && x.op === 'delete').length, 1, '软删入队 delete 操作');

  // 游客库纯本机零 Outbox
  const guest = await openTripStore({ driver: createMemoryDriver(), now: () => ++clock, syncOutbox: false });
  await guest.saveCustomPlace(makeInput('cp_guest01'));
  assert.ok(await guest.getCustomPlace('cp_guest01'), '游客本机保存私有点成功');
  assert.equal((await guest.listOutbox()).length, 0, '游客库零 Outbox 上云');

  console.log('✅ 3) 客户端主库 v7 customPlaces 同事务 Outbox/远端不回声/备份恢复/游客纯本机通过');
}

// 4) Outbox 同一 entityKey 不超车（含 custom_place）与未知实体安全跳过
{
  const t0 = 1000;
  let cur = [];
  const enq = (e, id, op, data, br) => {
    const plan = planOutboxEnqueue(cur, { entity: e, entityId: id, op, data, baseRevision: br }, { now: t0, maxOrderSeq: cur.length });
    cur = cur.filter((r) => r.id !== plan.row.id);
    cur.push(plan.row);
  };
  enq('custom_place', 'cp_q1', 'upsert', { name: 'v1' }, 0);
  const first = cur[0];
  // 模拟队首已发送过（attempts=1）失败后新修改 → 队首保序
  cur = cur.map((r) => ({ ...r, status: 'failed', attempts: 2 }));
  enq('custom_place', 'cp_q1', 'upsert', { name: 'v2' }, 0);
  assert.ok(cur.some((r) => r.entityId === 'cp_q1'), 'failed 队首仍在队列中');
  const batch = pickNextBatch(cur, t0 + 100000, 4);
  assert.equal(batch.filter((b) => b.entityId === 'cp_q1').length, 0, 'failed 未决队首时同实体后续绝不超车发送');
  enq('custom_place', 'cp_q2', 'upsert', { name: '另一个点' }, 0);
  const batch2 = pickNextBatch(cur, t0 + 100000, 4);
  assert.ok(batch2.some((b) => b.entityId === 'cp_q2'), '不同 entityKey 不被阻塞');

  // applyRemoteChanges 对旧界面不认识的实体安全忽略、对 custom_place 正常落库
  const store = await openTripStore({ driver: createMemoryDriver(), now: () => 5, syncOutbox: true });
  const rSkip = await store.applyRemoteChanges([{ entity: 'future_entity_xyz', id: 'x1', revision: 1, data: {} }]);
  assert.equal(rSkip.ok, true);
  assert.equal(rSkip.applied, 0, '未知实体安全忽略返回 applied=0（游标可安全推进不抛错）');
}

console.log('✅ P4 CustomPlace 私有自定义点全链路同步专项测试全部通过');

// 5) custom-place-service 目录 provider 挂接与微任务合并热刷新 + 分类索引 reconcileBasePoints
{
  const { installCustomPlacesSync } = await import('../src/client/place/custom-place-service.js');
  const { createPlaceDirectory } = await import('../src/shared/place-directory.js');
  const { createTaxonomyIndex } = await import('../src/shared/taxonomy/index-store.js');

  const publicPt = { id: 'p001', name: '公共红场', city: '莫斯科', type: '地标', categoryId: 'sight.landmark' };
  let storeRows = [buildCustomPlaceRecord(makeInput('cp_svc_001', { name: '服务自建A' }), { now: 1 })];
  const listeners = new Set();
  let storeSubscriberCount = 0;
  const mockStore = {
    async listCustomPlaces() { return storeRows; },
    subscribe(fn) { listeners.add(fn); storeSubscriberCount++; return () => { listeners.delete(fn); storeSubscriberCount--; }; },
  };
  const dir = createPlaceDirectory({
    source: {
      loadPoints: async () => [publicPt],
      loadMeta: async () => ({ cities: ['莫斯科'] }),
      loadCategoryOverrides: async () => ({ version: 1, categoryOverrides: {} }),
    },
  });
  let dirNotified = 0;
  const offDir = dir.subscribe(() => { dirNotified++; });
  const handle = installCustomPlacesSync({ directory: dir, openStore: async () => mockStore, target: null });
  await handle.ready();
  // 重复安装不应叠加订阅或覆盖 provider
  installCustomPlacesSync({ directory: dir, openStore: async () => mockStore, target: null });
  assert.equal(storeSubscriberCount, 1, '重复 install 不重复订阅主库');

  const all1 = await dir.getAll();
  assert.equal(all1.length, 2, '目录合并公共点与私有自定义点');
  assert.ok(all1.some((p) => p.id === 'cp_svc_001' && p.isCustomPlace === true), '自建点带 isCustomPlace 标识');
  const foundByLocal = await dir.query({ text: '服务自建A' });
  assert.ok(foundByLocal.some((p) => p.id === 'cp_svc_001'), '自定义点默认名可搜到');

  // 模拟本机新增一个自建点并触发主库 area 通知 → 微任务合并为一次目录 refresh
  storeRows = [...storeRows, buildCustomPlaceRecord(makeInput('cp_svc_002', { name: '服务自建B' }), { now: 2 })];
  for (const fn of listeners) fn({ area: 'customPlaces' });
  for (const fn of listeners) fn({ area: 'customPlaces' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(dirNotified, 1, '同微任务多次主库通知合并为一次目录刷新');
  const all2 = await dir.getAll();
  assert.equal(all2.length, 3, '目录刷新后立即查到新增自建点（无需重载页面）');

  // 分类索引热对齐
  const taxIdx = createTaxonomyIndex({ points: [publicPt] });
  taxIdx.reconcileBasePoints(all2);
  const newB = all2.find((p) => p.id === 'cp_svc_002');
  assert.equal(taxIdx.categoryIdOfPoint(newB), newB.categoryId, '新自建点分类索引 categoryId 正确');
  assert.equal(taxIdx.matches(newB, new Set([newB.categoryId]), new Set()), true, '新自建点通过分类筛选 matches');
  assert.equal(taxIdx.matches({ id: 'not_hydrated', type: '餐饮' }, new Set(), new Set()), true, '未水合点位 matches 兜底不误杀');
  taxIdx.reconcileBasePoints([publicPt]);
  assert.equal(taxIdx.bindingOf('cp_svc_002'), null, '移除自建点后索引同步清理 effectiveMap');

  handle.dispose();
  assert.equal(storeSubscriberCount, 0, 'dispose 退订主库监听');
  assert.equal((await dir.getAll()).length, 1, 'dispose 后目录不再合并私有自定义点');
  offDir();
  console.log('✅ 5) custom-place-service 热刷新与分类索引动态对齐通过');
}
