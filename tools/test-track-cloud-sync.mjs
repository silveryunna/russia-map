#!/usr/bin/env node
// 成员云端轨迹同步协调器全链路集成测试（GPX-2 前端组合器）：
// 真实 Fastify app.inject 路由 + node:sqlite 006 迁移 + 真实临时磁盘 .gz + 标准 Web Streams CompressionStream/DecompressionStream。
// 覆盖：游客不建协调器；多段（含无时间 route 段、合成段、跨段 carryOver 边界）云端往返段数/断段/指纹完全一致；
// 不可变块幂等与零 revision 空转；断网中断重传发送字节完全一致的 dataBase64；跨设备补拉重建与哈希验真；
// 同指纹不同会话 ID 服务端去重不重复建库；跨账号互不可见；离线删除入 pendingDeletes 队列、重启持久保留、联网先软删防复活。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { createTrackSession } from '../src/domain/track/model.js';
import { packSessionForCloud, rebuildSessionFromChunks } from '../src/domain/track/cloud-pack.js';
import { encodePtc1Gzip, decodePtc1Gzip } from '../src/shared/track/ptc1-gzip.js';
import { openLocalTrackStore, computeTrackFingerprint } from '../src/client/storage/track-store.js';
import { createMemberTrackSync } from '../src/client/storage/track-sync-coordinator.js';
import { createTrackApi } from '../src/client/api/modules/tracks.js';

const trackDir = mkdtempSync(join(tmpdir(), 'niuma-tracksync-e2e-'));
const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: { adminInitialPassword: 'AdminSecret!2026', trackDir },
});

function makeMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    dump: () => Object.fromEntries(m),
  };
}

const BASE = Date.parse('2026-05-20T05:00:00Z');
function makeRichSession(id, offsetM = 0) {
  const seg1 = [];
  for (let i = 0; i < 500; i++) {
    seg1.push({ lat: 55.7512345678 + i * 0.00011, lon: 37.6111222333 + i * 0.00013, ele: 150.3 + i * 0.37, timeMs: BASE + offsetM + i * 5000 });
  }
  const seg2 = [];
  for (let i = 0; i < 30; i++) {
    // 无时间 route 段，起点刻意紧接 seg1 末点附近，检验位置性 carryOver 不误删新段起点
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

  // 网络桥：把浏览器 fetch 语义翻译到 app.inject；支持注入“下一次块上传掉线”故障与全局断网开关
  const net = { dropNextChunkUpload: false, offline: false, chunkPostBodies: [] };
  const fetchImpl = async (url, init = {}) => {
    if (net.offline) throw new Error('simulated network offline');
    const u = new URL(url, 'http://localhost');
    const path = u.pathname + u.search;
    if (net.dropNextChunkUpload && init.method === 'POST' && path.endsWith('/chunks')) {
      net.dropNextChunkUpload = false;
      net.chunkPostBodies.push(init.body);
      throw new Error('simulated socket hang up during upload');
    }
    if (init.method === 'POST' && path.endsWith('/chunks')) net.chunkPostBodies.push(init.body);
    const res = await app.inject({
      method: init.method || 'GET',
      url: path,
      headers: init.headers || {},
      ...(init.body !== undefined ? { payload: JSON.parse(init.body) } : {}),
    });
    return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: async () => res.json() };
  };

  // 1) 游客铁律：null userId 绝不实例化协调器；无 token 调真实接口 401
  assert.equal(createMemberTrackSync({ userId: null, localStore: {}, api: {} }), null);
  assert.equal((await call('GET', '/api/v1/me/tracks')).statusCode, 401);

  // 2) 纯领域多段云打包/还原：段数、kind、synthetic、无时间标记与指纹全等（即使中间经过分块 carryOver）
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

  // 3) 成员 A 首次推送：服务端私有会话 + 不可变块 + 指纹绑定 + 磁盘 gzip；二次推送零写入（revision 不空转）
  const localA = await openLocalTrackStore({ userId: userAId, idb: null });
  const storeA = makeMemoryStorage();
  const syncA = createMemberTrackSync({ userId: userAId, localStore: localA, api: createTrackApi({ fetchImpl, token: tokA }), storage: storeA, nowMs: () => BASE + 123456 });
  const fpA = await computeTrackFingerprint(original);
  const push1 = await syncA.pushSession(original, { fingerprint: fpA });
  assert.equal(push1.status, 'synced');
  assert.equal(push1.totalChunks, packed.chunks.length);
  const srvRowA = app.niuma.db.prepare('SELECT visibility, revision FROM track_sessions WHERE id = ?').get(original.id);
  assert.equal(srvRowA.visibility, 'private');
  const revAfterFirst = srvRowA.revision;
  const dbChunkCount = app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_chunks WHERE session_id = ?').get(original.id).c;
  assert.equal(dbChunkCount, packed.chunks.length);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_import_keys WHERE fingerprint_sha256 = ? AND session_id = ?').get(fpA, original.id).c, 1);

  const pushAgain = await syncA.pushSession(original, { fingerprint: fpA });
  assert.equal(pushAgain.status, 'unchanged');
  assert.equal(app.niuma.db.prepare('SELECT revision FROM track_sessions WHERE id = ?').get(original.id).revision, revAfterFirst, '无变更重推不空转 revision');

  // 4) 断网中断重传：第一次块 POST 模拟 socket 掉线抛 status=0，重试发送字节完全一致的 dataBase64 且无重复行
  const sessB = makeRichSession('sess_net_retry_2', 86400000);
  const bPackCount = packSessionForCloud(sessB).chunks.length;
  net.dropNextChunkUpload = true;
  net.chunkPostBodies.length = 0;
  let threwNetwork = false;
  try { await syncA.pushSession(sessB); } catch (e) { threwNetwork = e.status === 0; }
  assert.ok(threwNetwork, '模拟掉线应以网络错误 status=0 抛出（可重试语义）');
  assert.equal(net.chunkPostBodies.length, 1);
  const retryRes = await syncA.pushSession(sessB);
  assert.equal(retryRes.status, 'synced');
  assert.equal(net.chunkPostBodies[1], net.chunkPostBodies[0], '重试复用缓存的同一份 gzip 字节（dataBase64 字符串逐字相同）');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_chunks WHERE session_id = ?').get(sessB.id).c, bPackCount);

  // 5) 同账号指纹防重：同一观测轨迹换一个新本地 id 推送 → 服务端 409 duplicate-fingerprint 收敛，不建重复云会话
  const cloneDiffId = { ...original, id: 'sess_clone_dup_3' };
  const dupPush = await syncA.pushSession(cloneDiffId);
  assert.equal(dupPush.status, 'duplicate-fingerprint');
  assert.equal(dupPush.existingSessionId, original.id);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_sessions WHERE id = ?').get('sess_clone_dup_3').c, 0);

  // 6) 全新设备（新本机库 + 新同步台账）按清单拉缺失块并验真哈希重建；revision 与段边界/指纹保持
  const device2Store = await openLocalTrackStore({ userId: userAId, idb: null });
  const storeA2 = makeMemoryStorage();
  const syncA2 = createMemberTrackSync({ userId: userAId, localStore: device2Store, api: createTrackApi({ fetchImpl, token: tokA }), storage: storeA2 });
  const pull2 = await syncA2.pullFromCloud();
  assert.equal(pull2.pulled, 2, '第二台设备从云端拉回 2 条轨迹');
  assert.deepEqual(pull2.failures, []);
  const pulledOrig = await device2Store.getSession(original.id);
  assert.ok(pulledOrig, '设备 2 本机库已写入原会话');
  assert.deepEqual(pulledOrig.segments.map((s) => s.points.length), [500, 30, 6]);
  assert.deepEqual(pulledOrig.segments.map((s) => s.kind), ['track', 'route', 'track']);
  assert.equal(await computeTrackFingerprint(pulledOrig), fpA, '跨端拉取重建后 SHA-256 指纹与原文件一致');
  assert.equal(app.niuma.db.prepare('SELECT revision FROM track_sessions WHERE id = ?').get(original.id).revision, revAfterFirst, '纯下载不改动云端会话 revision');

  // 7) 跨账号隔离：成员 B 拉不到 A 的任何轨迹，按 id 下载块 404
  const localB = await openLocalTrackStore({ userId: app.niuma.db.prepare('SELECT id FROM users WHERE username = ?').get('syncuserb').id, idb: null });
  const syncB = createMemberTrackSync({ userId: 'other', localStore: localB, api: createTrackApi({ fetchImpl, token: tokB }), storage: makeMemoryStorage() });
  const pullB = await syncB.pullFromCloud();
  assert.equal(pullB.pulled, 0);
  assert.equal((await localB.listSessions()).length, 0);
  await assert.rejects(() => createTrackApi({ fetchImpl, token: tokB }).getChunkManifest(original.id), (e) => e.status === 404);

  // 8) 离线删除防复活：设备 2 断网删本地 → 入 pendingDeletes → 断网 syncNow 不拉回 → 换实例重启（共享持久 storage）联网 → 先补云端软删再拉，绝不复活
  net.offline = true;
  const delRes = await syncA2.deleteSession(original.id);
  assert.equal(delRes.status, 'queued');
  assert.equal(await device2Store.getSession(original.id), null, '本机立即移除');
  // 断网状态执行 syncNow：直接返回 offline，不触碰远端也不拉回
  const offlineSync = await syncA2.syncNow();
  assert.equal(offlineSync.offline, true);
  assert.equal(await device2Store.getSession(original.id), null);

  net.offline = false;
  const device2StoreRestart = device2Store;
  const syncA2Restart = createMemberTrackSync({ userId: userAId, localStore: device2StoreRestart, api: createTrackApi({ fetchImpl, token: tokA }), storage: storeA2 });
  const afterRestart = await syncA2Restart.syncNow();
  assert.equal(afterRestart.offline, false);
  const srvAfterSoft = app.niuma.db.prepare('SELECT deleted_at, bbox_json, start_ms FROM track_sessions WHERE id = ?').get(original.id);
  assert.ok(srvAfterSoft.deleted_at !== null && srvAfterSoft.bbox_json === null && srvAfterSoft.start_ms === null, '联网后先补做了云端软删并抹掉精确字段');
  assert.equal(await device2StoreRestart.getSession(original.id), null, '重启同步后已删轨迹绝不被云端拉回复活');
  assert.equal((await device2StoreRestart.getSession(sessB.id))?.id, sessB.id, '未删的另一条轨迹仍在');

  console.log('成员云端轨迹同步协调器全链路集成测试全部通过');
} finally {
  await app.close();
  rmSync(trackDir, { recursive: true, force: true });
}
