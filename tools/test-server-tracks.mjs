#!/usr/bin/env node
// GPX-2 成员私有轨迹存储集成测试（真实 Fastify app.inject + node:sqlite 006 迁移 + 真实临时磁盘 trackDir）：
// 覆盖：游客全 401、admin 也不可读他人私人轨迹（404）、元数据乐观锁与强制 private、复合主键跨用户同 id 不撞、
// 指纹数据库级 UNIQUE 认领、不可变块重传幂等与异内容 conflict 拒覆盖、服务端解压点数核验与防压缩炸弹、
// DB 有行而磁盘文件缺失时重传自愈补写、跨用户共享物理 blob 引用计数、软删抹精确信息/撤销恢复/到期物理清除、
// 永久删除 confirm 闸与删号级联清理磁盘文件。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createApp } from '../server/app.js';
import { encodeChunkBody } from '../src/domain/track/chunk-codec.js';
import { absTrackBlobPath } from '../server/modules/track-store.js';
import { purgeExpiredTrackTombstones } from '../server/modules/tracks.js';

const trackDir = mkdtempSync(join(tmpdir(), 'niuma-tracks-e2e-'));
const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: { adminInitialPassword: 'AdminSecret!2026', trackDir },
});

const call = (method, url, { token, body } = {}) => {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return app.inject({ method, url, headers, ...(body !== undefined ? { payload: body } : {}) });
};

let seqSeed = 0;
function makeChunkPayload({ pointCount = 30, baseOffsetSec = 0, tag = 1 } = {}) {
  const seqTag = ++seqSeed;
  const baseMs = Date.parse('2026-05-10T06:00:00Z') + baseOffsetSec * 1000;
  const pts = [];
  for (let i = 0; i < pointCount; i++) {
    pts.push({ lat: 55.75 + (tag * 0.01 + seqTag * 0.000001) + i * 0.0001, lon: 37.62 + i * 0.0001, ele: 150 + i % 5, timeMs: baseMs + i * 4000 });
  }
  const body = encodeChunkBody(pts, { baseEpochMs: baseMs });
  const gz = gzipSync(Buffer.from(body));
  return { dataBase64: gz.toString('base64'), pointCount, rawGzBase64: gz.toString('base64'), pts, baseMs };
}

const countDiskBlobs = () => readdirSync(trackDir, { recursive: true }).map(String).filter((f) => f.endsWith('.gz')).length;
const fpHex = (ch = 'a') => ch.repeat(64);
// 统一经 /api/v1/sync/v2/push 写 track_meta（替代已下线的 PUT/DELETE 旧壳）
let midSeq = 0;
async function pushTrackMeta(token, id, op, data, baseRevision = 0) {
  const r = await call('POST', '/api/v1/sync/v2/push', {
    token,
    body: { clientSchemaVersion: 1, mutations: [{ mutationId: `srv-trk-m-${++midSeq}`, entity: 'track_meta', id, op, baseRevision, ...(op === 'upsert' ? { data: { ...data, id } } : {}) }] },
  });
  assert.equal(r.statusCode, 200, 'sync push HTTP 200');
  return r.json().results[0];
}
const srvRev = (id, ownerUsername) => app.niuma.db.prepare('SELECT revision FROM track_sessions WHERE id = ? AND owner_id = (SELECT id FROM users WHERE username = ?)').get(id, ownerUsername)?.revision ?? 0;

try {
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mkUser = async (u, p) => {
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p } });
    return (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json().token;
  };
  const tokA = await mkUser('trkusera', 'TrackPassA!123');
  const tokB = await mkUser('trkuserb', 'TrackPassB!123');
  const userCInfo = (await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'trkuserc', password: 'TrackPassC!123' } })).json();
  const tokC = (await call('POST', '/api/v1/auth/login', { body: { username: 'trkuserc', password: 'TrackPassC!123' } })).json().token;

  // 1) 表已建与游客全 401 闸
  const tables = app.niuma.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('track_sessions','track_chunks','track_import_keys')").all().map((r) => r.name);
  assert.equal(tables.length, 3, '006 迁移三张轨迹表全部就位');
  assert.equal((await call('GET', '/api/v1/me/tracks')).statusCode, 401);
  assert.equal((await call('POST', '/api/v1/me/tracks/s1/chunks', { body: { chunks: [] } })).statusCode, 401);
  assert.equal((await call('GET', '/api/v1/me/tracks/s1/chunks')).statusCode, 401);
  assert.equal((await call('POST', '/api/v1/me/tracks/s1/chunks/download', { body: { seqs: [0] } })).statusCode, 401);
  assert.equal((await call('POST', '/api/v1/me/tracks/claim-fingerprint', { body: {} })).statusCode, 401);
  assert.equal((await call('POST', '/api/v1/me/tracks/s1/restore', { body: {} })).statusCode, 401);
  assert.equal((await call('DELETE', '/api/v1/me/tracks/s1/permanent', { body: { confirm: true } })).statusCode, 401);
  assert.equal((await call('PUT', '/api/v1/me/tracks/s1', { body: {} })).statusCode, 404, '旧 PUT 写壳已下线 404');
  assert.equal((await call('DELETE', '/api/v1/me/tracks/s1')).statusCode, 404, '旧 DELETE 软删壳已下线 404');

  // 2) 元数据校验、强制 private 与乐观锁
  const metaA = { title: '莫斯科晨跑', activity: 'run', source: 'gpx', timeZone: 'Europe/Moscow', visibility: 'private', distanceM: 5200.5, movingMs: 1700000, elevationGainM: 64 };
  const c1 = await pushTrackMeta(tokA, 's_A1', 'upsert', metaA, 0);
  assert.equal(c1.status, 'applied');
  assert.equal(c1.revision, 1);
  assert.equal((await call('GET', '/api/v1/me/tracks', { token: tokA })).json().tracks[0].visibility, 'private');
  assert.equal((await pushTrackMeta(tokA, 's_pub', 'upsert', { ...metaA, visibility: 'public' }, 0)).status, 'rejected', '轨迹库拒绝直接写 public');
  assert.equal((await pushTrackMeta(tokA, 's_tz', 'upsert', { ...metaA, timeZone: 'Mars/Olympus' }, 0)).status, 'rejected', '非法 IANA 时区被拒');
  const staleUpd = await pushTrackMeta(tokA, 's_A1', 'upsert', { ...metaA, title: '改名' }, 0);
  assert.equal(staleUpd.status, 'conflict', 'baseRevision 过期返回 conflict');
  assert.equal((await call('GET', '/api/v1/me/tracks', { token: tokA })).json().tracks[0].title, '莫斯科晨跑', '冲突更新零写入');
  assert.equal((await call('PUT', '/api/v1/me/tracks/s_A1', { token: tokA, body: metaA })).statusCode, 404, '旧 PUT 带 token 同样 404');
  assert.equal((await call('DELETE', '/api/v1/me/tracks/s_A1', { token: tokA })).statusCode, 404, '旧 DELETE 带 token 同样 404');

  // 3) 指纹原子认领 UNIQUE：同账号重复导入拦截；不同账号各自独立；同 sessionId 跨用户不撞
  const fp = fpHex('a');
  assert.equal((await call('POST', '/api/v1/me/tracks/claim-fingerprint', { token: tokA, body: { fingerprintSha256: fp, sessionId: 's_A1' } })).json().claimed, true);
  const claimAgain = await call('POST', '/api/v1/me/tracks/claim-fingerprint', { token: tokA, body: { fingerprintSha256: fp, sessionId: 's_A2' } });
  assert.equal(claimAgain.json().claimed, false);
  assert.equal(claimAgain.json().existingSessionId, 's_A1');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_sessions WHERE id = ?').get('s_A2').c, 0, '重复认领不在服务端建会话行');

  // B 与 A 使用完全相同的 sessionId='s_A1' 和相同文件指纹（各自 owner_id 不同，应各自独立成功）
  assert.equal((await call('POST', '/api/v1/me/tracks/claim-fingerprint', { token: tokB, body: { fingerprintSha256: fp, sessionId: 's_A1' } })).json().claimed, true);
  assert.equal((await pushTrackMeta(tokB, 's_A1', 'upsert', { ...metaA, title: 'B的同名会话', fingerprintSha256: fp }, 0)).status, 'applied');
  assert.equal((await call('GET', '/api/v1/me/tracks/s_A1/chunks', { token: tokA })).json().chunks.length, 0, '同 id 不同 owner 的块清单互不混串');

  // 非本人（含 admin）访问他人私人轨迹一律 404
  assert.equal((await call('GET', '/api/v1/me/tracks/s_A1/chunks', { token: adminTok })).statusCode, 404, 'admin 用自己的 owner_id 查不到 A 的轨迹');
  assert.equal((await call('POST', '/api/v1/me/tracks/s_A1/chunks/download', { token: tokB, body: { seqs: [0] } })).json().chunks.length, 0, 'B 在自有 s_A1 会话下只能下载自己的块（未传则 0）');
  assert.equal((await call('POST', '/api/v1/me/tracks/s_A1/chunks', { token: tokB, body: { chunks: [{ seq: 0, ...makeChunkPayload({ pointCount: 5, tag: 9 }) }] } })).statusCode, 200);

  // 4) 不可变块上传：批量部分失败不拖垮合法块、服务端自算点数、重传幂等、异内容冲突拒覆盖、炸弹拦截
  const c0 = makeChunkPayload({ pointCount: 40, baseOffsetSec: 0, tag: 1 });
  const c1p = makeChunkPayload({ pointCount: 50, baseOffsetSec: 200, tag: 1 });
  const c2 = makeChunkPayload({ pointCount: 30, baseOffsetSec: 400, tag: 1 });
  const cWrongCount = makeChunkPayload({ pointCount: 20, baseOffsetSec: 600, tag: 1 });
  const bombPayload = { seq: 77, pointCount: 1, dataBase64: gzipSync(Buffer.alloc(4 * 1024 * 1024, 0)).toString('base64') };

  const up1 = await call('POST', '/api/v1/me/tracks/s_A1/chunks', {
    token: tokA,
    body: {
      chunks: [
        { seq: 0, pointCount: 999, ...{ dataBase64: c0.dataBase64 } }, // 故意写错自报点数 999 → 应 rejected
        { seq: 0, pointCount: 40, dataBase64: c0.dataBase64 },          // 注意：与上一项同 seq 0 但上一项失败不入库
        { seq: 1, dataBase64: c1p.dataBase64 },                        // 不传 pointCount 由服务端帧解码得出
        { seq: 2, dataBase64: c2.dataBase64 },
        { ...cWrongCount, seq: 3, pointCount: 21 },                     // 自报 21 vs 实际 20 → rejected
        bombPayload,                                                   // 4MB 解压炸弹 → rejected
      ],
    },
  });
  assert.equal(up1.statusCode, 200);
  const rs = up1.json().results;
  assert.deepEqual(rs.map((r) => r.status), ['rejected', 'stored', 'stored', 'stored', 'rejected', 'rejected']);
  assert.equal(up1.json().stored, 3);
  assert.equal(rs[1].pointCount, 40);
  assert.equal(rs[2].pointCount, 50, '服务端从帧解码得出真实 50 点而非信客户端');

  // 同内容重传 → 全部 already-stored，DB 行数与磁盘文件数不变
  const beforeReuploadBlobs = countDiskBlobs();
  const upReplay = await call('POST', '/api/v1/me/tracks/s_A1/chunks', {
    token: tokA,
    body: { chunks: [{ seq: 0, dataBase64: c0.dataBase64 }, { seq: 1, dataBase64: c1p.dataBase64 }] },
  });
  assert.deepEqual(upReplay.json().results.map((r) => r.status), ['already-stored', 'already-stored']);
  assert.equal(countDiskBlobs(), beforeReuploadBlobs, '幂等重传不产生重复物理文件');

  // 同 seq 不同内容 → conflict 且原块内容绝不被覆盖
  const evilSeq0 = makeChunkPayload({ pointCount: 40, baseOffsetSec: 99999, tag: 5 });
  const upConflict = await call('POST', '/api/v1/me/tracks/s_A1/chunks', { token: tokA, body: { chunks: [{ seq: 0, dataBase64: evilSeq0.dataBase64 }] } });
  assert.equal(upConflict.json().results[0].status, 'conflict');
  const dl0 = await call('POST', '/api/v1/me/tracks/s_A1/chunks/download', { token: tokA, body: { seqs: [0] } });
  assert.equal(dl0.json().chunks[0].dataBase64, c0.rawGzBase64, '冲突后下载到的仍是首次封口的原始块');

  // 行在而磁盘文件丢失 → 重传触发自愈补写
  const row1Meta = app.niuma.db.prepare('SELECT blob_path FROM track_chunks WHERE session_id = ? AND seq = 1').get('s_A1');
  const abs1 = absTrackBlobPath(trackDir, row1Meta.blob_path);
  assert.ok(existsSync(abs1));
  unlinkSync(abs1);
  assert.equal(existsSync(abs1), false);
  const heal = await call('POST', '/api/v1/me/tracks/s_A1/chunks', { token: tokA, body: { chunks: [{ seq: 1, dataBase64: c1p.dataBase64 }] } });
  assert.equal(heal.json().results[0].status, 'already-stored');
  assert.equal(existsSync(abs1), true, '重传时自动补写了缺失的磁盘压缩块');
  assert.equal((await call('POST', '/api/v1/me/tracks/s_A1/chunks/download', { token: tokA, body: { seqs: [1] } })).json().chunks[0].dataBase64, c1p.rawGzBase64);

  // 5) 跨用户共享物理 blob 引用计数：B 上传与 A 完全相同的块内容 → 共用同一路径，B 永久删除时文件不删
  const manifestA = await call('GET', '/api/v1/me/tracks/s_A1/chunks', { token: tokA });
  assert.equal(manifestA.json().chunks.length, 3);
  assert.equal(manifestA.json().totalPointCount, 120);
  const pathBeforeShared = app.niuma.db.prepare('SELECT COUNT(DISTINCT blob_path) AS n FROM track_chunks').get().n;
  const upBShared = await call('POST', '/api/v1/me/tracks/s_A1/chunks', { token: tokB, body: { chunks: [{ seq: 1, dataBase64: c0.dataBase64 }] } });
  assert.equal(upBShared.json().results[0].status, 'stored');
  const c0ShaRow = app.niuma.db.prepare('SELECT blob_path FROM track_chunks WHERE session_id = ? AND seq = 0 AND owner_id = (SELECT id FROM users WHERE username = ?)').get('s_A1', 'trkusera');
  const bSeq1Row = app.niuma.db.prepare('SELECT blob_path FROM track_chunks WHERE session_id = ? AND seq = 1 AND owner_id = (SELECT id FROM users WHERE username = ?)').get('s_A1', 'trkuserb');
  assert.equal(bSeq1Row.blob_path, c0ShaRow.blob_path, 'B 上传同内容块复用 A 的 blob_path');
  const ownersOfC0Path = app.niuma.db.prepare('SELECT COUNT(DISTINCT owner_id) AS n FROM track_chunks WHERE blob_path = ?').get(c0ShaRow.blob_path).n;
  assert.equal(ownersOfC0Path, 2, 'A 与 B 的同内容块在数据库里共享同一个内容寻址物理文件路径');

  assert.equal((await call('DELETE', '/api/v1/me/tracks/s_A1/permanent', { token: tokB, body: {} })).statusCode, 400, '硬删缺 confirm:true 被拒');
  const hardB = await call('DELETE', '/api/v1/me/tracks/s_A1/permanent', { token: tokB, body: { confirm: true } });
  assert.equal(hardB.statusCode, 200);
  assert.equal(existsSync(absTrackBlobPath(trackDir, c0ShaRow.blob_path)), true, 'B 永久删除后，仍被 A 引用的共享文件保留');
  assert.equal((await call('POST', '/api/v1/me/tracks/s_A1/chunks/download', { token: tokA, body: { seqs: [0] } })).json().chunks.length, 1, 'A 的轨迹完全不受 B 删库影响');
  assert.ok(pathBeforeShared >= 0);

  // 6) 软删墓碑抹精确信息 + 同事务释放指纹键 → 撤销恢复（含 sync_ops 流水） → 再次软删模拟到期 → 物理清除与磁盘文件回收
  const delSoftR = await pushTrackMeta(tokA, 's_A1', 'delete', null, srvRev('s_A1', 'trkusera'));
  assert.equal(delSoftR.status, 'applied', '经 SyncCore 软删成功');
  const tombRow = app.niuma.db.prepare('SELECT deleted_at, bbox_json, start_ms, end_ms FROM track_sessions WHERE id = ?').get('s_A1');
  assert.ok(tombRow.deleted_at !== null && tombRow.bbox_json === null && tombRow.start_ms === null && tombRow.end_ms === null, '软删时立即从会话行抹掉 bbox 与精确起止时间');
  assert.equal((await call('GET', '/api/v1/me/tracks', { token: tokA })).json().tracks.some((t) => t.id === 's_A1'), false);
  assert.equal((await call('GET', '/api/v1/me/tracks?includeDeleted=1', { token: tokA })).json().tracks.some((t) => t.id === 's_A1'), true);
  assert.equal((await call('POST', '/api/v1/me/tracks/s_A1/chunks', { token: tokA, body: { chunks: [{ seq: 5, dataBase64: c0.dataBase64 }] } })).statusCode, 404);

  const keysAfterSoftDel = app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_import_keys WHERE session_id = ? AND owner_id = (SELECT id FROM users WHERE username = ?)').get('s_A1', 'trkusera').c;
  assert.equal(keysAfterSoftDel, 0, '软删同事务释放 track_import_keys 指纹键（N1）');

  const restore = await call('POST', '/api/v1/me/tracks/s_A1/restore', { token: tokA });
  assert.equal(restore.statusCode, 200);
  assert.equal(restore.json().track.deletedAt, null);
  assert.equal(restore.json().track.startMs, c0.baseMs, '恢复时从保留的块元数据找回起止时间');
  const restoreRev = restore.json().track.revision;
  const lastRestoreOp = app.niuma.db.prepare("SELECT op, revision FROM sync_ops WHERE entity_type = 'track_meta' AND entity_id = 's_A1' ORDER BY seq DESC LIMIT 1").get();
  assert.ok(lastRestoreOp && lastRestoreOp.op === 'upsert' && lastRestoreOp.revision === restoreRev, 'restore 同事务写入 sync_ops 恢复流水');
  const prevSeqRow = app.niuma.db.prepare("SELECT seq FROM sync_ops WHERE entity_type = 'track_meta' AND entity_id = 's_A1' ORDER BY seq DESC LIMIT 1 OFFSET 1").get();
  const pullAfterRestore = await call('GET', `/api/v1/sync/v2/pull?cursor=${prevSeqRow ? prevSeqRow.seq : 0}&limit=200`, { token: tokA });
  assert.ok(pullAfterRestore.json().changes.some((c) => c.entity === 'track_meta' && c.id === 's_A1' && !c.deletedAt), '增量 pull 拉到恢复后的轨迹快照');
  assert.equal((await call('POST', '/api/v1/me/tracks/s_A1/chunks/download', { token: tokA, body: { seqs: [0, 1] } })).json().chunks.length, 2, '撤销期内块数据完整可下载');

  // 再次软删并把时间拨到 15 天前 → 触发 purge → 行与物理文件全清
  assert.equal((await pushTrackMeta(tokA, 's_A1', 'delete', null, restoreRev)).status, 'applied');
  const pastMs = Date.now() - 15 * 86400000;
  app.niuma.db.prepare('UPDATE track_sessions SET deleted_at = ? WHERE id = ?').run(pastMs, 's_A1');
  const purged = purgeExpiredTrackTombstones({ db: app.niuma.db, tx: app.niuma.tx, trackDir, blobStore: app.niuma.blobStore, nowMs: Date.now(), retentionMs: 14 * 86400000 });
  assert.equal(purged.purgedCount, 1);
  assert.ok(purged.releasedBlobCount >= 2, '到期墓碑清理把无引用压缩块登记进 blob_gc');
  assert.equal(purged.removedFileCount, 0, 'purge 不立即 unlink 物理文件（24h 宽限期保护）');
  const gcAfterPurge = app.niuma.blobStore.sweep({ force: true });
  assert.ok(gcAfterPurge.removedCount >= 2, 'BlobStore sweep 后无引用物理压缩块被回收');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_sessions WHERE id = ?').get('s_A1').c, 0);
  assert.equal(app.niuma.db.prepare("SELECT COUNT(*) AS c FROM track_chunks WHERE session_id = 's_A1'").get().c, 0, '所有用户 s_A1 已清? 注意 B 的已永久删，A 的级联清空');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_import_keys WHERE session_id = ?').get('s_A1').c, 0, '关联 import_keys 一并清除可重新导入');

  // 7) 删号级联清 DB 轨迹行与无引用磁盘块
  assert.equal(countDiskBlobs(), 0, '所有已删轨迹的磁盘压缩块已回收干净（当前目录 0 个 .gz）');
  const cMeta = await pushTrackMeta(tokC, 's_C1', 'upsert', { ...metaA, title: 'C的轨迹' }, 0);
  assert.equal(cMeta.status, 'applied');
  await call('POST', '/api/v1/me/tracks/s_C1/chunks', { token: tokC, body: { chunks: [{ seq: 0, dataBase64: makeChunkPayload({ tag: 77 }).dataBase64 }] } });
  assert.equal(countDiskBlobs(), 1, 'C 上传 1 个块后磁盘有 1 个压缩块');
  const userCId = userCInfo.id || app.niuma.db.prepare('SELECT id FROM users WHERE username = ?').get('trkuserc').id;
  const delUserC = await call('DELETE', `/api/v1/users/${userCId}`, { token: adminTok });
  assert.equal(delUserC.statusCode, 200);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_sessions WHERE owner_id = ?').get(userCId).c, 0, '删号级联清 track_sessions');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM track_chunks WHERE owner_id = ?').get(userCId).c, 0, '删号级联清 track_chunks');
  assert.equal(countDiskBlobs(), 1, '删号后磁盘文件先受 24h 宽限期保护（不立即物理删除）');
  app.niuma.blobStore.sweep({ force: true });
  assert.equal(countDiskBlobs(), 0, 'BlobStore GC sweep 后无引用轨迹磁盘文件被回收');

  console.log('成员私有轨迹存储服务端路由与磁盘回收集成测试全部通过');
} finally {
  await app.close();
  try { rmSync(trackDir, { recursive: true, force: true }); } catch { /* 忽略测试临时目录清理异常 */ }
}
