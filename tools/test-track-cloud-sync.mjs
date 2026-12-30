#!/usr/bin/env node
// 成员云端轨迹同步全链路集成测试（P1.3 统一 SyncCore Outbox + track_meta 扩展 + PTC1 块传输层 + 兼容门面）：
// 真实 Fastify app.inject 路由 + node:sqlite 迁移 + 真实临时磁盘 .gz + 标准 Web Streams CompressionStream/DecompressionStream。
// 覆盖：游客不建门面；多段（含无时间 route 段、合成段、跨段 carryOver 边界）云端往返段数/断段/指纹完全一致；
// 不可变块幂等与零 revision 空转；断网中断重传发送字节完全一致的 dataBase64；第二台设备仅靠统一引擎 syncNow 自动拉块重建与哈希验真；
// 同指纹不同会话 ID 去重且在传块/建占位前退出（云端 0 行）；跨账号互不可见；离线删除入统一 Outbox、重启持久保留、联网软删抹隐私字段且跨设备不复活。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { createTrackSession } from '../src/domain/track/model.js';
import { packSessionForCloud, rebuildSessionFromChunks } from '../src/domain/track/cloud-pack.js';
import { encodePtc1Gzip, decodePtc1Gzip } from '../src/shared/track/ptc1-gzip.js';
import { openLocalTrackStore, computeTrackFingerprint } from '../src/client/storage/track-store.js';
import { openTripStore, createMemoryDriver } from '../src/client/storage/trip-store.js';
import { createTrackApi } from '../src/client/api/modules/tracks.js';
import { createSyncApi } from '../src/client/api/modules/sync.js';
import { createSyncEngine } from '../src/client/storage/sync-engine.js';
import { createTrackBlobTransfer } from '../src/client/storage/track-blob-transfer.js';
import { createEntityExtensions } from '../src/client/storage/entity-extensions.js';
import { createUnifiedTrackSyncFacade } from '../src/client/storage/track-sync-facade.js';

const trackDir = mkdtempSync(join(tmpdir(), 'niuma-tracksync-e2e-'));
const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: { adminInitialPassword: 'AdminSecret!2026', trackDir },
});

const BASE = Date.parse('2026-05-20T05:00:00Z');
function makeRichSession(id, offsetM = 0) {
  const seg1 = [];
  for (let i = 0; i < 500; i++) {
    seg1.push({ lat: 55.7512345678 + i * 0.00011, lon: 37.6111222333 + i * 0.00013, ele: 150.3 + i * 0.37, timeMs: BASE + offsetM + i * 5000 });
  }
  const seg2 = [];
  for (let i = 0; i < 30; i++) {
    seg2.push({ lat: 55.80 + i * 0.0002, lon: 37.70 + i * 0.0002, ele: 160.25, timeMs: null });
  }
  const seg3 = [];
  for (let i = 0; i < 6; i++) {
    seg3.push({ lat: 55.90 + i * 0.0003, lon: 37.80, ele: 170, timeMs: BASE + offsetM + 9000000 + i * 4000 });
  }
  return createTrackSession({
    id,
    title: '多段综合测试跑',
    activity: 'run',
    source: 'gpx',
    timeZone: 'Europe/Moscow',
    segments: [
      { kind: 'track', sourceKind: 'observed', points: seg1 },
      { kind: 'route', sourceKind: 'observed', points: seg2 },
      { kind: 'track', sourceKind: 'inferred', synthetic: true, points: seg3 },
    ],
    createdAtMs: BASE + 1000,
  });
}

try {
  const call = (method, url, { token, body } = {}) => app.inject({
    method, url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { payload: body } : {}),
  });
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mkUser = async (u, p) => {
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p } });
    return (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json().token;
  };
  const tokA = await mkUser('syncusera', 'SyncPassA!123');
  const tokB = await mkUser('syncuserb', 'SyncPassB!123');
  const userAId = app.niuma.db.prepare('SELECT id FROM users WHERE username = ?').get('syncusera').id;
  const userBId = app.niuma.db.prepare('SELECT id FROM users WHERE username = ?').get('syncuserb').id;

  // 网络桥：把浏览器 fetch 语义翻译到 app.inject；支持注入“下一次块上传掉线”故障与全局断网开关
  const net = { dropNextChunkUpload: false, offline: false, chunkPostBodies: [] };
  const makeFetch = (token) => async (url, init = {}) => {
    if (net.offline) throw Object.assign(new Error('simulated network offline'), { status: 0 });
    const u = new URL(url, 'http://localhost');
    const path = u.pathname + u.search;
    if (net.dropNextChunkUpload && init.method === 'POST' && path.endsWith('/chunks')) {
      net.dropNextChunkUpload = false;
      net.chunkPostBodies.push(init.body);
      throw Object.assign(new Error('simulated socket hang up during upload'), { status: 0 });
    }
    if (init.method === 'POST' && path.endsWith('/chunks')) net.chunkPostBodies.push(init.body);
    const res = await app.inject({
      method: init.method || 'GET',
      url: path,
      headers: { ...(init.headers || {}), authorization: `Bearer ${token}` },
      ...(init.body !== undefined ? { payload: JSON.parse(init.body) } : {}),
    });
    return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: async () => res.json() };
  };

  // 组装一套「单设备」：独立主库（含 trackSessions + Outbox 同库）+ track-store 薄适配 + 块传输 + 扩展 + 统一 SyncEngine + 门面
  async function makeDevice(userId, token) {
    const fetchImpl = makeFetch(token);
    const store = await openTripStore({ driver: createMemoryDriver(), syncOutbox: true });
    const localStore = await openLocalTrackStore({ userId, idb: null, mainStore: store });
    const trackApi = createTrackApi({ fetchImpl });
    const trackTransfer = createTrackBlobTransfer({ api: trackApi });
    const ext = createEntityExtensions({ store, trackApi, trackTransfer });
    const engine = createSyncEngine({
      store, userId, api: createSyncApi({ fetchImpl }), extensions: ext.extensions,
      onlineFn: () => !net.offline, autoFlush: false, autoPullOnStart: false,
    });
    const facade = createUnifiedTrackSyncFacade({ userId, localStore, engineProvider: async () => engine, dedupResults: ext.dedupResults });
    return { store, localStore, trackApi, trackTransfer, engine, facade };
  }

  // 1) 游客铁律：null userId 返回 null 门面；无 token 调真实接口 401
  assert.equal(createUnifiedTrackSyncFacade({ userId: null, localStore: {}, engineProvider: async () => null }), null);
  assert.equal((await call('GET', '/api/v1/me/tracks')).statusCode, 401);
  assert.equal((await call('POST', '/api/v1/sync/v2/push', { body: { mutations: [] } })).statusCode, 401);

  // 2) 纯领域多段云打包/还原：段数、kind、synthetic、无时间标记与指纹全等
  const original = makeRichSession('sess_rich_1');
  const packed = packSessionForCloud(original);
  assert.ok(packed.chunks.length >= 3, `长轨迹应拆成多块（实际 ${packed.chunks.length} 块）`);
  const decodedPure = [];
  for (const c of packed.chunks) {
    const gz = await encodePtc1Gzip(c.points);
    decodedPure.push({ seq: c.seq, ...(await decodePtc1Gzip(gz)) });
  }
  const pureRebuilt = rebuildSessionFromChunks({ ...original, createdAtMs: original.createdAtMs }, decodedPure, { createdAtMs: original.createdAtMs });
  assert.equal(pureRebuilt.segments.length, 3);
  assert.deepEqual(pureRebuilt.segments.map((s) => s.kind), ['track', 'route', 'track']);
  assert.deepEqual(pureRebuilt.segments.map((s) => s.synthetic), [false, false, true]);
  assert.deepEqual(pureRebuilt.segments.map((s) => s.points.length), [500, 30, 6]);
  assert.ok(pureRebuilt.segments[1].points.every((p) => p.timeMs === null), '无时间几何段还原后仍无伪造时间');
  assert.equal(await computeTrackFingerprint(pureRebuilt), await computeTrackFingerprint(original), '段边界无损还原使指纹完全一致');

  // 3) 成员 A 首次推送：统一引擎 Outbox → 先传块（内部占位）→ 推 track_meta 入 sync_ops → 私有会话 + 不可变块 + 指纹绑定；二次推送 revision 不空转
  const devA1 = await makeDevice(userAId, tokA);
  const fpA = await computeTrackFingerprint(original);
  const push1 = await devA1.facade.pushSession(original, { fingerprint: fpA });
  assert.equal(push1.status, 'synced');
  const srvRowA = app.niuma.db.prepare('SELECT visibility, revision FROM track_sessions WHERE id = ?').get(original.id);
  assert.equal(srvRowA.visibility, 'private');
  assert.equal(srvRowA.revision, 1, '首次正式 track_meta 写入 revision=1（内部占位不占版本号）');
  const revAfterFirst = srvRowA.revision;
  const dbChunkCount = app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_chunks WHERE session_id = ?').get(original.id).c;
  assert.equal(dbChunkCount, packed.chunks.length);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_import_keys WHERE fingerprint_sha256 = ? AND session_id = ?').get(fpA, original.id).c, 1);
  assert.ok(app.niuma.db.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type = 'track_meta' AND entity_id = ?").get(original.id).c >= 1, '轨迹元数据写入唯一 sync_ops 流水');
  assert.equal(devA1.facade.getSyncMeta(original.id)?.cloudRevision, revAfterFirst, '门面徽标缓存可见云端版本');

  const pushAgain = await devA1.facade.pushSession(original, { fingerprint: fpA });
  assert.ok(pushAgain.status === 'unchanged' || pushAgain.status === 'synced');
  assert.equal(app.niuma.db.prepare('SELECT revision FROM track_sessions WHERE id = ?').get(original.id).revision, revAfterFirst, '无变更重推不空转 revision');

  // 4) 断网中断重传：第一次块 POST 模拟 socket 掉线抛 status=0，重试发送字节完全一致的 dataBase64 且无重复行
  const sessB = makeRichSession('sess_net_retry_2', 86400000);
  const bPackCount = packSessionForCloud(sessB).chunks.length;
  net.dropNextChunkUpload = true;
  net.chunkPostBodies.length = 0;
  let threwNetwork = false;
  try { await devA1.facade.pushSession(sessB); } catch (e) { threwNetwork = e.status === 0; }
  assert.ok(threwNetwork, '模拟掉线应以网络错误 status=0 抛出（可重试语义）');
  assert.equal(net.chunkPostBodies.length, 1);
  const retryRes = await devA1.facade.pushSession(sessB);
  assert.equal(retryRes.status, 'synced');
  assert.equal(net.chunkPostBodies[1], net.chunkPostBodies[0], '重试复用缓存的同一份 gzip 字节（dataBase64 字符串逐字相同）');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_chunks WHERE session_id = ?').get(sessB.id).c, bPackCount);

  // 5) 同账号指纹防重：同一观测轨迹换一个新本地 id 推送 → 先认领去重直接退出（服务端 0 会话、0 块、0 占位残留）
  const cloneDiffId = { ...original, id: 'sess_clone_dup_3' };
  const dupPush = await devA1.facade.pushSession(cloneDiffId);
  assert.equal(dupPush.status, 'duplicate-fingerprint');
  assert.equal(dupPush.existingSessionId, original.id);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_sessions WHERE id = ?').get('sess_clone_dup_3').c, 0, '重复指纹不得留下占位会话行');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_chunks WHERE session_id = ?').get('sess_clone_dup_3').c, 0);
  // N2 刀 2 新行为：本地临时副本行归并到云端真身 id，不再留 cloudDedupOf 幽灵行（删除真身时删的就是云端真身）
  assert.equal(await devA1.store.getTrackRecord('sess_clone_dup_3'), null, '本地重复指纹临时行已归一删除');
  const canonRecA = await devA1.store.getTrackRecord(original.id);
  assert.ok(canonRecA && canonRecA.serverRevision === revAfterFirst && !canonRecA.cloudDedupOf, '本地只保留带正确 serverRevision 的真身行，无持久化 cloudDedupOf 标记');

  // 6) 全新设备：不调用任何专门拉轨迹接口，只跑统一引擎 engine2.syncNow() 即自动 pull track_meta 并下载块重建
  const devA2 = await makeDevice(userAId, tokA);
  const pull2 = await devA2.facade.pullFromCloud();
  assert.equal(pull2.pulled, 2, '第二台设备经统一 pull 拉回 2 条轨迹');
  // 再验证纯 engine.syncNow 对第三条新轨迹同样自动生效（不手动调 pullFromCloud）
  const sessC = makeRichSession('sess_auto_engine_4', 2 * 86400000);
  await devA1.facade.pushSession(sessC);
  const beforeAuto = (await devA2.localStore.listSessions()).length;
  await devA2.engine.syncNow();
  const afterAuto = await devA2.localStore.listSessions();
  assert.equal(afterAuto.length - beforeAuto, 1, '第二台设备仅 engine.syncNow() 即自动同步到新轨迹（无独立轮询/手动同步轨）');

  const pulledOrig = await devA2.localStore.getSession(original.id);
  assert.ok(pulledOrig, '设备 2 本机库已写入原会话');
  assert.deepEqual(pulledOrig.segments.map((s) => s.points.length), [500, 30, 6]);
  assert.deepEqual(pulledOrig.segments.map((s) => s.kind), ['track', 'route', 'track']);
  assert.ok(pulledOrig.segments[1].points.every((p) => p.timeMs === null));
  assert.equal(await computeTrackFingerprint(pulledOrig), fpA, '跨端拉取重建后 SHA-256 指纹与原文件一致');
  assert.equal(app.niuma.db.prepare('SELECT revision FROM track_sessions WHERE id = ?').get(original.id).revision, revAfterFirst, '纯下载不改动云端会话 revision');

  // 6b) 哈希防半成品：篡改下载块字节后 downloadAndRebuildSession 必须拒绝且不写本机
  const goodTrackApi = devA2.trackApi;
  const badTrackApi = {
    ...goodTrackApi,
    async downloadChunks(sid, seqs) {
      const r = await goodTrackApi.downloadChunks(sid, seqs);
      return { ...r, chunks: (r.chunks || []).map((c, i) => (i === 0 ? { ...c, dataBase64: c.dataBase64.slice(0, -4) + 'AAAA' } : c)) };
    },
  };
  const badTransfer = createTrackBlobTransfer({ api: badTrackApi });
  const srvMetaDto = app.niuma.db.prepare('SELECT * FROM track_sessions WHERE id = ?').get(sessC.id);
  await assert.rejects(
    () => badTransfer.downloadAndRebuildSession({ id: sessC.id, createdAtMs: srvMetaDto.created_at_ms, title: srvMetaDto.title }),
    /哈希校验失败/,
    '压缩块哈希被篡改时必须抛错拒绝重建',
  );

  // 7) 跨账号隔离：成员 B 拉不到 A 的任何轨迹，按 id 下载块 404
  const devB = await makeDevice(userBId, tokB);
  const pullB = await devB.facade.pullFromCloud();
  assert.equal(pullB.pulled, 0);
  assert.equal((await devB.localStore.listSessions()).length, 0);
  await assert.rejects(() => devB.trackApi.getChunkManifest(original.id), (e) => e.status === 404);

  // 8) 离线删除防复活：设备 2 断网删本地 → 入统一 Outbox(op:delete) → 断网 syncNow 不拉回 → 复用同一 store 新建引擎/门面模拟重启 → 联网先软删且抹隐私字段，跨端同步移除
  net.offline = true;
  const delRes = await devA2.facade.deleteSession(original.id);
  assert.equal(delRes.status, 'queued');
  assert.equal(await devA2.localStore.getSession(original.id), null, '本机立即移除');
  const obAfterDel = await devA2.store.listOutbox();
  assert.ok(obAfterDel.some((i) => i.entity === 'track_meta' && i.entityId === original.id && i.op === 'delete'), '删除意图持久保存在统一 Outbox');
  const offlineSync = await devA2.facade.syncNow();
  assert.equal(offlineSync.offline, true);
  assert.equal(await devA2.localStore.getSession(original.id), null);

  net.offline = false;
  // 模拟重启：复用持久化主库 store，新建引擎与门面（内存缓存全清）
  const restartTrackTransfer = createTrackBlobTransfer({ api: devA2.trackApi });
  const restartExt = createEntityExtensions({ store: devA2.store, trackApi: devA2.trackApi, trackTransfer: restartTrackTransfer });
  const restartEngine = createSyncEngine({
    store: devA2.store, userId: userAId, api: createSyncApi({ fetchImpl: makeFetch(tokA) }),
    extensions: restartExt.extensions,
    onlineFn: () => !net.offline, autoFlush: false, autoPullOnStart: false,
  });
  const restartFacade = createUnifiedTrackSyncFacade({ userId: userAId, localStore: devA2.localStore, engineProvider: async () => restartEngine, dedupResults: new Map() });
  const afterRestart = await restartFacade.syncNow();
  assert.equal(afterRestart.offline, false);
  const srvAfterSoft = app.niuma.db.prepare('SELECT deleted_at, bbox_json, start_ms, end_ms FROM track_sessions WHERE id = ?').get(original.id);
  assert.ok(srvAfterSoft.deleted_at !== null && srvAfterSoft.bbox_json === null && srvAfterSoft.start_ms === null && srvAfterSoft.end_ms === null, '联网后补做云端软删并抹掉精确字段');
  assert.equal(await devA2.localStore.getSession(original.id), null, '重启同步后已删轨迹绝不被云端拉回复活');
  assert.equal((await devA2.localStore.getSession(sessB.id))?.id, sessB.id, '未删的另一条轨迹仍在');

  // 设备 1 也收到墓碑并移除本机副本
  await devA1.engine.syncNow();
  assert.equal(await devA1.localStore.getSession(original.id), null, '设备 1 通过统一同步收到删除墓碑并移除本地轨迹');

  // 9) N3 删除 baseRevision 冲突自动 rebase 重推成功（他端先改标题推高 revision，本机删除不卡 conflict）
  {
    const sessDelC = makeRichSession('sess_del_conflict_9', 3 * 86400000);
    await devA1.facade.pushSession(sessDelC);
    // 他端直接经 SyncCore 改标题把 revision 推到 2
    const pushOther = await call('POST', '/api/v1/sync/v2/push', { token: tokA, body: { clientSchemaVersion: 1, mutations: [{ mutationId: 'other-edit-del-9', entity: 'track_meta', id: sessDelC.id, op: 'upsert', baseRevision: 1, data: { id: sessDelC.id, title: '他端改过的标题', activity: 'run', source: 'gpx', timeZone: 'UTC', visibility: 'private' } }] } });
    assert.equal(pushOther.statusCode, 200);
    assert.equal(app.niuma.db.prepare('SELECT revision FROM track_sessions WHERE id = ?').get(sessDelC.id).revision, 2);
    const delConflictRes = await devA1.facade.deleteSession(sessDelC.id);
    assert.equal(delConflictRes.status, 'soft-deleted', '删除遇 baseRevision 冲突自动 rebase 并同步完成（不再假排队）');
    assert.ok(app.niuma.db.prepare('SELECT deleted_at FROM track_sessions WHERE id = ?').get(sessDelC.id).deleted_at, '服务端轨迹已软删');
    assert.equal((await devA1.store.listOutbox()).filter((o) => o.entityId === sessDelC.id).length, 0, '删除队列项正常出队无 conflict 残留');
  }

  // 10) P1-1 回归：服务端存在正式 track_meta 行但块清单为空 → prepareRemoteChange 抛错阻断 pull 游标与落库（绝不静默 continue）
  {
    const ghostId = 'ghost_no_chunks_10';
    const { createSyncCore } = await import('../server/sync/core.js');
    const core = createSyncCore({ db: app.niuma.db, tx: app.niuma.tx });
    app.niuma.tx(() => core.applySingle(userAId, {
      mutationId: 'ghost-meta-only-10', entity: 'track_meta', id: ghostId, op: 'upsert', baseRevision: 0,
      data: { id: ghostId, title: '只有元数据无块', activity: 'run', source: 'gpx', timeZone: 'UTC', visibility: 'private' },
    }));
    const cursorBeforeGhost = Number(await devA2.store.getMeta('sync:v2:cursor') || 0);
    await assert.rejects(() => devA2.engine.pull(), (e) => e && e.status === 503, '块清单为空时 pull 抛可重试错误');
    assert.equal(Number(await devA2.store.getMeta('sync:v2:cursor') || 0), cursorBeforeGhost, '块未拉全时游标绝不推进');
    assert.equal(await devA2.store.getTrackRecord(ghostId), null, '块未拉全时不写本地半成品');
    // 清理幽灵测试数据，避免影响测试关闭
    app.niuma.db.prepare('DELETE FROM track_sessions WHERE id = ?').run(ghostId);
    app.niuma.db.prepare("DELETE FROM sync_ops WHERE entity_type = 'track_meta' AND entity_id = ?").run(ghostId);
  }

  // 11) 回归：track_meta 的 discardItem（放弃本地修改/放弃本地删除）与 resolveConflict('server')（保留服务端）必须下载块重建完整 session 后 force 覆盖本地
  {
    const sessRb = makeRichSession('sess_rb_discard_11', 5 * 86400000);
    await devA1.facade.pushSession(sessRb);
    const fpRb = await computeTrackFingerprint(sessRb);
    const segCountsRb = sessRb.segments.map((s) => s.points.length);

    // A) 本地未推送修改 + 本地 serverRevision 被人为置高（>= 远端）：discardItem 必须 force 跳过防回退早退、重建云端完整轨迹恢复
    await devA1.store.saveTrackSession({ ...sessRb, title: '本机未推送的错误改名' }, fpRb);
    const recDirty = await devA1.store.getTrackRecord(sessRb.id);
    await devA1.store.putTrackRecord({ ...recDirty, serverRevision: 999 }); // 模拟本地版本号虚高，验证 force 不被 >= 早退拦截
    const obA = (await devA1.store.listOutbox()).find((o) => o.entity === 'track_meta' && o.entityId === sessRb.id && o.op === 'upsert');
    assert.ok(obA, '本地改名产生待同步 Outbox 项');
    const dA = await devA1.engine.discardItem(obA.id);
    assert.equal(dA.ok, true, 'track_meta discardItem 必须成功（不得因裸传 DTO 抛拒绝写半成品）: ' + JSON.stringify(dA));
    const afterA = await devA1.localStore.getSession(sessRb.id);
    assert.ok(afterA && afterA.title === sessRb.title, 'Discard 后本地标题恢复为服务端权威值');
    assert.deepEqual(afterA.segments.map((s) => s.points.length), segCountsRb, 'Discard 后完整轨迹点集从云端块重建');
    assert.equal(await computeTrackFingerprint(afterA), fpRb, 'Discard 后重建轨迹指纹与云端原轨迹一致');
    assert.equal((await devA1.store.listOutbox()).filter((o) => o.entityId === sessRb.id).length, 0, 'Discard 成功后队列项出队');

    // B) 冲突项 resolveConflict(id, 'server')（保留服务端）：本地改坏几何段数后从云端块完整重建
    await devA1.store.saveTrackSession({ ...sessRb, title: '冲突的本机版本', segments: sessRb.segments.slice(0, 1) }, fpRb);
    const obB = (await devA1.store.listOutbox()).find((o) => o.entity === 'track_meta' && o.entityId === sessRb.id && o.op === 'upsert');
    assert.ok(obB, '冲突测试前存在 Outbox upsert 项');
    await devA1.store.putOutboxRecord({ ...obB, status: 'conflict', serverData: { title: sessRb.title }, serverRevision: 1, lastError: '模拟冲突' });
    const rB = await devA1.engine.resolveConflict(obB.id, 'server');
    assert.equal(rB.ok, true, 'track_meta resolveConflict(server) 必须成功: ' + JSON.stringify(rB));
    const afterB = await devA1.localStore.getSession(sessRb.id);
    assert.ok(afterB && afterB.title === sessRb.title, '保留服务端后本地采用云端标题');
    assert.deepEqual(afterB.segments.map((s) => s.points.length), segCountsRb, '保留服务端后本地被改短的段数恢复完整');
    assert.equal(await computeTrackFingerprint(afterB), fpRb, '保留服务端后几何与云端块完全一致');

    // C) 本地误删轨迹产生 op:'delete' 队列 → Discard 放弃删除意图 → 从服务端拉回完整轨迹恢复本机显示
    await devA1.store.deleteTrackSession(sessRb.id);
    assert.equal(await devA1.localStore.getSession(sessRb.id), null, '本地已删除本机行');
    const obDel = (await devA1.store.listOutbox()).find((o) => o.entity === 'track_meta' && o.entityId === sessRb.id && o.op === 'delete');
    assert.ok(obDel, '删除意图已进入 Outbox');
    const dC = await devA1.engine.discardItem(obDel.id);
    assert.equal(dC.ok, true, '放弃本地删除 Discard 必须成功');
    const afterC = await devA1.localStore.getSession(sessRb.id);
    assert.ok(afterC && (await computeTrackFingerprint(afterC)) === fpRb, '放弃删除后本机轨迹完整恢复');
    assert.equal((await devA1.store.listOutbox()).filter((o) => o.entityId === sessRb.id).length, 0, '队列恢复干净');
  }

  console.log('成员云端轨迹统一 SyncCore 同步 + 主库同事务 Outbox + 指纹归一/软删释放 + 删除自动 rebase + P1-1 空清单阻断 全链路测试通过');
} finally {
  await app.close();
  rmSync(trackDir, { recursive: true, force: true });
}
