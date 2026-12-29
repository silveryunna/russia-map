// 成员私有轨迹云端存储路由（GPX-2）：
// - 所有接口强制 requireUser 且强制 owner_id = req.user.id；非本人访问指定 session 一律 404（不泄露他人轨迹是否存在）；
// - 游客请求一律 401（规则：成员内容上云，游客内容不上云）；公开只读接口与 /api/v1/public/* 完全不包含轨迹原始块；
// - 不可变封口块：同 (owner_id, session_id, seq) 相同 sha 重传幂等返回 already-stored，不同内容返回 conflict 绝不覆盖；
// - 崩溃自愈：DB 提交后才原子写盘；若中途崩溃导致行在而磁盘文件缺失，客户端重传时 already-stored 分支自动补写缺失文件；
// - 去重：track_import_keys 以 (owner_id, fingerprint_sha256) 为主键（数据库级 UNIQUE），跨设备并发认领只有一方成功；
// - 软删墓碑：默认 14 天撤销期，软删时即清空会话表中的精确 bbox/start/end；到期或手动永久删除时物理清块与无引用 gzip 文件。
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { existsSync } from 'node:fs';
import { requireUser } from '../plugins/auth.js';
import { decodeChunkBody, PTC1_HEADER_BYTES, PTC1_POINT_STRIDE } from '../../src/domain/track/chunk-codec.js';
import { TRACK_ACTIVITIES, TRACK_SOURCES } from '../../src/domain/track/model.js';
import { storeTrackBlobFile, readTrackBlobFile, absTrackBlobPath, trackRelPathForSha } from './track-store.js';
import { createBlobStore } from '../storage/blob-store.js';
import { createSyncCore } from '../sync/core.js';

export const TRACK_LIMITS = Object.freeze({
  maxChunksPerUpload: 50,
  maxChunksPerDownload: 100,
  maxChunkCompressedBytes: 512 * 1024,
  chunkMaxPointsDecode: 2000,
  tombstoneRetentionMs: 14 * 86400 * 1000,
  purgeBatchLimit: 20,
});

const SHA_RE = /^[0-9a-f]{64}$/;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export function rowToDto(r) {
  let bbox = null;
  try { if (r.bbox_json) bbox = JSON.parse(r.bbox_json); } catch { bbox = null; }
  return {
    id: r.id, title: r.title, activity: r.activity, source: r.source, timeZone: r.time_zone,
    startMs: r.start_ms, endMs: r.end_ms,
    distanceM: r.distance_m, movingMs: r.moving_ms, elevationGainM: r.elevation_gain_m,
    bbox, visibility: r.visibility, revision: r.revision, deletedAt: r.deleted_at,
    createdAtMs: r.created_at_ms, updatedAtMs: r.updated_at_ms,
    chunkCount: Number(r.chunk_count ?? 0),
  };
}

function isIntOrNull(v) { return v === null || v === undefined || (Number.isInteger(v) && Math.abs(v) <= 8640000000000000); }
function isNonNegFinite(v) { return v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= 0); }

export function validateSessionMeta(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return '请求体必须是对象';
  if (body.title !== undefined && (typeof body.title !== 'string' || body.title.length > 160)) return 'title 必须是长度不超过 160 的字符串';
  if (body.activity !== undefined && !TRACK_ACTIVITIES.includes(body.activity)) return 'activity 非法: ' + String(body.activity);
  if (body.source !== undefined && !TRACK_SOURCES.includes(body.source)) return 'source 非法: ' + String(body.source);
  if (body.visibility !== undefined && body.visibility !== 'private') return '轨迹库存储仅接受 private（公开需另建隐私裁剪快照）';
  if (body.timeZone !== undefined && body.timeZone !== null) {
    if (typeof body.timeZone !== 'string' || body.timeZone.length > 64) return 'timeZone 非法';
    try { new Intl.DateTimeFormat('en-US', { timeZone: body.timeZone }); } catch { return '非法 IANA 时区: ' + body.timeZone; }
  }
  if (!isIntOrNull(body.startMs) || !isIntOrNull(body.endMs)) return 'startMs/endMs 必须是整数毫秒或 null';
  if (Number.isInteger(body.startMs) && Number.isInteger(body.endMs) && body.endMs < body.startMs) return 'endMs 不能早于 startMs';
  for (const k of ['distanceM', 'movingMs', 'elevationGainM']) if (!isNonNegFinite(body[k]) || (body[k] !== undefined && body[k] > 1e12)) return k + ' 必须是非负有限数值且不过大';
  if (body.bbox !== undefined && body.bbox !== null) {
    const b = body.bbox;
    if (typeof b !== 'object' || !Number.isFinite(b.minLat) || !Number.isFinite(b.minLon) || !Number.isFinite(b.maxLat) || !Number.isFinite(b.maxLon)
      || b.minLat < -90 || b.maxLat > 90 || b.minLon < -180 || b.maxLon > 180 || b.minLat > b.maxLat || b.minLon > b.maxLon) return 'bbox 坐标范围非法';
  }
  if (body.baseRevision !== undefined && (!Number.isInteger(body.baseRevision) || body.baseRevision < 0)) return 'baseRevision 必须是非负整数';
  if (body.fingerprintSha256 !== undefined && body.fingerprintSha256 !== null && (typeof body.fingerprintSha256 !== 'string' || !SHA_RE.test(body.fingerprintSha256))) {
    return 'fingerprintSha256 必须是 64 位小写十六进制';
  }
  return '';
}

/** 服务端不信任客户端自报点数/时间范围：自行解压（带原生 maxOutputLength 防爆弹）、按 PTC1 帧解码并计算 sha 与时间范围 */
function decodeAndInspectChunk(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return { error: 'chunk 条目必须是对象' };
  const seq = item.seq;
  if (!Number.isInteger(seq) || seq < 0 || seq > 10000000) return { seq: null, error: 'seq 必须是非负整数' };
  const b64 = item.dataBase64;
  if (typeof b64 !== 'string' || !b64 || !B64_RE.test(b64) || b64.length > TRACK_LIMITS.maxChunkCompressedBytes * 2) {
    return { seq, error: 'dataBase64 不是有效或超限的 base64 内容' };
  }
  const approxBytes = Math.floor(b64.length * 3 / 4);
  if (approxBytes > TRACK_LIMITS.maxChunkCompressedBytes + 4) return { seq, error: '压缩块超过字节上限' };
  const buf = Buffer.from(b64, 'base64');
  if (buf.length < 18 || buf.length > TRACK_LIMITS.maxChunkCompressedBytes || buf[0] !== 0x1f || buf[1] !== 0x8b) {
    return { seq, error: '压缩块大小或 gzip 魔数校验未通过' };
  }

  let raw;
  try {
    raw = gunzipSync(buf, { maxOutputLength: PTC1_HEADER_BYTES + TRACK_LIMITS.chunkMaxPointsDecode * PTC1_POINT_STRIDE });
  } catch (e) {
    return { seq, error: e && e.code === 'ERR_BUFFER_TOO_LARGE' ? '解压体积超过上限（疑似压缩炸弹）' : 'gzip 解压失败（损坏或非标准 gzip）' };
  }
  let decoded;
  try { decoded = decodeChunkBody(raw, { maxPoints: TRACK_LIMITS.chunkMaxPointsDecode }); }
  catch (e) { return { seq, error: 'PTC1 帧校验未通过：' + (e.message || '') }; }

  if (item.pointCount !== undefined && item.pointCount !== decoded.pointCount) {
    return { seq, error: '声明 pointCount 与帧内实际点数不一致' };
  }
  const times = [];
  for (const p of decoded.points) if (Number.isFinite(p.timeMs)) times.push(p.timeMs);
  const startMs = times.length ? Math.min(...times) : null;
  const endMs = times.length ? Math.max(...times) : null;
  const sha256 = createHash('sha256').update(buf).digest('hex');
  return { valid: { seq, pointCount: decoded.pointCount, startMs, endMs, sha256, buf, blobPath: trackRelPathForSha(sha256) } };
}

/** 清理到期软删墓碑：物理删除会话行（级联删 chunk 元数据与 import_keys）并将候选 blob 标记进 blob_gc（磁盘文件由 BlobStore 满 24h 宽限期回收） */
export function purgeExpiredTrackTombstones({ db, tx, trackDir, blobStore = null, nowMs = Date.now(), retentionMs = TRACK_LIMITS.tombstoneRetentionMs, limit = TRACK_LIMITS.purgeBatchLimit }) {
  const bs = blobStore || createBlobStore({ db, trackDir });
  const expired = db.prepare('SELECT owner_id, id FROM track_sessions WHERE deleted_at IS NOT NULL AND deleted_at + ? <= ? ORDER BY deleted_at ASC LIMIT ?')
    .all(retentionMs, nowMs, limit);
  if (!expired.length) return { purgedCount: 0, releasedBlobCount: 0, removedFileCount: 0 };

  const blobPaths = new Set();
  tx(() => {
    for (const r of expired) {
      for (const b of db.prepare('SELECT blob_path FROM track_chunks WHERE owner_id = ? AND session_id = ?').all(r.owner_id, r.id)) blobPaths.add(b.blob_path);
      db.prepare('DELETE FROM track_import_keys WHERE owner_id = ? AND session_id = ?').run(r.owner_id, r.id);
      db.prepare('DELETE FROM track_sessions WHERE owner_id = ? AND id = ? AND deleted_at IS NOT NULL').run(r.owner_id, r.id);
    }
    if (blobPaths.size) bs.release([...blobPaths]); // 纯 SQL 标记，安全放进同一事务
  });
  return { purgedCount: expired.length, releasedBlobCount: blobPaths.size, removedFileCount: 0 };
}

export function registerTrackRoutes(app, { db, tx, trackDir, blobStore, syncCore = null, retentionMs = TRACK_LIMITS.tombstoneRetentionMs }) {
  const syncCoreInst = syncCore || createSyncCore({ db, tx });
  const getOwnSession = (ownerId, id) => db.prepare('SELECT *, (SELECT COUNT(*) FROM track_chunks c WHERE c.owner_id = s.owner_id AND c.session_id = s.id) AS chunk_count FROM track_sessions s WHERE s.owner_id = ? AND s.id = ?').get(ownerId, id);
  const readExistingKey = (ownerId, fp) => db.prepare('SELECT session_id FROM track_import_keys WHERE owner_id = ? AND fingerprint_sha256 = ?').get(ownerId, fp);

  // 1) 会话元数据列表（默认不含软删墓碑；首次/分页前顺带做一次有界墓碑过期清理）
  app.get('/api/v1/me/tracks', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    try { purgeExpiredTrackTombstones({ db, tx, trackDir, blobStore, retentionMs, limit: TRACK_LIMITS.purgeBatchLimit }); } catch { /* 清理失败不影响读取 */ }
    const includeDeleted = req.query?.includeDeleted === '1';
    const limit = Math.max(1, Math.min(500, Math.trunc(Number(req.query?.limit) || 100)));
    const offset = Math.max(0, Math.trunc(Number(req.query?.offset) || 0));
    const where = includeDeleted ? 'owner_id = ? AND revision > 0' : 'owner_id = ? AND deleted_at IS NULL AND revision > 0';
    const rows = db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM track_chunks c WHERE c.owner_id = s.owner_id AND c.session_id = s.id) AS chunk_count FROM track_sessions s WHERE ${where} ORDER BY COALESCE(start_ms, created_at_ms) DESC LIMIT ? OFFSET ?`).all(req.user.id, limit, offset);
    return { tracks: rows.map(rowToDto), serverTimeMs: Date.now() };
  });

  // 2) 创建/更新会话元数据（乐观锁 baseRevision + 可选 fingerprintSha256 原子绑定防多端重复导入）
  app.put('/api/v1/me/tracks/:sessionId', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const sid = req.params.sessionId;
    if (!SESSION_ID_RE.test(sid)) return reply.code(400).send({ error: 'sessionId 格式非法（仅允许字母数字下划线短横线，≤120 字符）' });
    const err = validateSessionMeta(req.body || {});
    if (err) return reply.code(400).send({ error: err });
    const body = req.body || {};
    const ownerId = req.user.id;
    const now = Date.now();

    const res = tx(() => {
      const existing = getOwnSession(ownerId, sid);
      if (existing && existing.deleted_at) return { conflictTombstone: true };
      if (existing && body.baseRevision !== undefined && body.baseRevision !== existing.revision) {
        return { revConflict: true, track: rowToDto(existing) };
      }
      if (body.fingerprintSha256) {
        const keyRow = readExistingKey(ownerId, body.fingerprintSha256);
        if (keyRow && keyRow.session_id !== sid) return { dupConflict: true, existingSessionId: keyRow.session_id };
        if (!keyRow) {
          db.prepare('INSERT INTO track_import_keys(owner_id, fingerprint_sha256, session_id, created_at_ms) VALUES(?, ?, ?, ?)').run(ownerId, body.fingerprintSha256, sid, now);
        }
      }
      const vals = {
        title: body.title !== undefined ? (body.title.trim() || '轨迹') : (existing ? existing.title : '轨迹'),
        activity: body.activity || (existing ? existing.activity : 'run'),
        source: body.source || (existing ? existing.source : 'gpx'),
        startMs: body.startMs !== undefined ? body.startMs : (existing ? existing.start_ms : null),
        endMs: body.endMs !== undefined ? body.endMs : (existing ? existing.end_ms : null),
        timeZone: body.timeZone || (existing ? existing.time_zone : 'UTC'),
        distanceM: body.distanceM !== undefined ? body.distanceM : (existing ? existing.distance_m : 0),
        movingMs: body.movingMs !== undefined ? Math.round(body.movingMs) : (existing ? existing.moving_ms : 0),
        elevationGainM: body.elevationGainM !== undefined ? body.elevationGainM : (existing ? existing.elevation_gain_m : 0),
        bboxJson: body.bbox !== undefined ? (body.bbox ? JSON.stringify(body.bbox) : null) : (existing ? existing.bbox_json : null),
      };
      // 统一委托 SyncCore applySingle（track_meta adapter）写 track_sessions + sync_ops，旧 PUT 壳也不产生独立流水盲区
      const r = syncCoreInst.applySingle(ownerId, {
        mutationId: 'rest-track-' + now + '-' + Math.random().toString(36).slice(2, 10),
        entity: 'track_meta', id: sid, op: 'upsert', baseRevision: body.baseRevision !== undefined ? body.baseRevision : (existing ? existing.revision : 0),
        data: { id: sid, title: vals.title, activity: vals.activity, source: vals.source, startMs: vals.startMs, endMs: vals.endMs, timeZone: vals.timeZone, distanceM: vals.distanceM, movingMs: vals.movingMs, elevationGainM: vals.elevationGainM, bbox: vals.bboxJson ? JSON.parse(vals.bboxJson) : null, visibility: 'private', ...(body.fingerprintSha256 ? { fingerprintSha256: body.fingerprintSha256 } : {}) },
      }, { nowMs: now });
      if (r.status === 'conflict') return { revConflict: true, track: rowToDto(getOwnSession(ownerId, sid)) };
      if (r.status === 'rejected') return { badRequest: r.error || '元数据校验失败' };
      return { track: rowToDto(getOwnSession(ownerId, sid)), created: !existing };
    });

    if (res.conflictTombstone) return reply.code(409).send({ error: '该轨迹已软删，请先恢复或永久删除', code: 'track-deleted' });
    if (res.badRequest) return reply.code(400).send({ error: res.badRequest });
    if (res.revConflict) return reply.code(409).send({ error: '轨迹元数据版本冲突', code: 'revision-conflict', track: res.track });
    if (res.dupConflict) return reply.code(409).send({ error: '相同轨迹文件已导入过该账号，未重复创建会话', code: 'duplicate-fingerprint', existingSessionId: res.existingSessionId });
    return reply.code(res.created ? 201 : 200).send({ track: res.track, created: res.created });
  });

  // 3) 批量上传不可变 chunk（单条业务失败不拖垮整批；结果区分 stored / already-stored / conflict / rejected）
  app.post('/api/v1/me/tracks/:sessionId/chunks', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const sid = req.params.sessionId;
    const ownerId = req.user.id;
    const sess = getOwnSession(ownerId, sid);
    if (sess && sess.deleted_at) return reply.code(404).send({ error: '轨迹不存在' });

    const list = req.body?.chunks;
    if (!Array.isArray(list) || list.length < 1 || list.length > TRACK_LIMITS.maxChunksPerUpload) {
      return reply.code(400).send({ error: `chunks 必须是 1–${TRACK_LIMITS.maxChunksPerUpload} 条数组` });
    }

    // 先在事务外做重 CPU 解压与帧校验，缩短 SQLite 写事务锁持有时间
    const inspected = list.map((item) => ({ rawSeq: item?.seq ?? null, result: decodeAndInspectChunk(item) }));
    const now = Date.now();

    let createdPlaceholder = false;
    const plan = tx(() => {
      let curSess = getOwnSession(ownerId, sid);
      if (!curSess && inspected.some((e) => e.result && e.result.valid)) {
        // P1.3 SyncCore track_meta 先传块后推元数据的内部容器行：不写 sync_ops（跨设备在正式元数据入流水前完全不可见）
        // revision=0 且 updated_at_ms=0 双哨兵：正式 track_meta 首次 upsert（baseRevision=0）后 revision 恰为 1、updated_at_ms 为真实毫秒
        db.prepare(`INSERT INTO track_sessions(owner_id, id, title, activity, source, start_ms, end_ms, time_zone, distance_m, moving_ms, elevation_gain_m, bbox_json, visibility, revision, deleted_at, created_at_ms, updated_at_ms)
          VALUES (?, ?, '轨迹', 'unknown', 'gpx', NULL, NULL, 'UTC', 0, 0, 0, NULL, 'private', 0, NULL, ?, 0)`).run(ownerId, sid, now);
        curSess = getOwnSession(ownerId, sid);
        createdPlaceholder = true;
      }
      const results = new Array(list.length);
      const toWriteFiles = []; // 去重后待确保存在的物理块 { sha256, buf, blobPath }
      const seenFiles = new Set();
      let stored = 0, alreadyStored = 0, conflicts = 0, rejected = 0;

      inspected.forEach((entry, idx) => {
        const d = entry.result;
        if (!d.valid) { results[idx] = { seq: entry.rawSeq, status: 'rejected', error: d.error }; rejected++; return; }
        const v = d.valid;
        const row = db.prepare('SELECT point_count, blob_sha256 FROM track_chunks WHERE owner_id = ? AND session_id = ? AND seq = ?').get(ownerId, sid, v.seq);
        if (row) {
          if (row.blob_sha256 === v.sha256 && row.point_count === v.pointCount) {
            results[idx] = { seq: v.seq, status: 'already-stored', blobSha256: v.sha256, pointCount: v.pointCount };
            alreadyStored++;
            if (blobStore) blobStore.retain([v.blobPath]); // 重新确认引用：取消任何待回收标记
            // 自愈：行存在但磁盘文件缺失（如上次提交后崩溃或磁盘被清理），借重传机会补写
            const abs = absTrackBlobPath(trackDir, v.blobPath);
            if (!seenFiles.has(v.blobPath) && (!abs || !existsSync(abs))) { seenFiles.add(v.blobPath); toWriteFiles.push(v); }
          } else {
            results[idx] = { seq: v.seq, status: 'conflict', error: '不可变封口块该 seq 已存在且内容不同，拒绝覆盖', existingBlobSha256: row.blob_sha256 };
            conflicts++;
          }
          return;
        }
        db.prepare(`INSERT INTO track_chunks(owner_id, session_id, seq, start_ms, end_ms, point_count, blob_sha256, blob_path, compressed_bytes, created_at_ms) VALUES(?,?,?,?,?,?,?,?,?,?)`)
          .run(ownerId, sid, v.seq, v.startMs, v.endMs, v.pointCount, v.sha256, v.blobPath, v.buf.length, now);
        if (blobStore) blobStore.retain([v.blobPath]); // 新引用同事务清除 blob_gc 标记
        results[idx] = { seq: v.seq, status: 'stored', blobSha256: v.sha256, pointCount: v.pointCount };
        stored++;
        if (!seenFiles.has(v.blobPath)) { seenFiles.add(v.blobPath); toWriteFiles.push(v); }
      });
      if (stored > 0) db.prepare('UPDATE track_sessions SET updated_at_ms = ? WHERE owner_id = ? AND id = ? AND updated_at_ms > 0').run(now, ownerId, sid);
      return { results, toWriteFiles, stored, alreadyStored, conflicts, rejected };
    });

    // DB 已提交：原子写物理文件；写失败的项标记 io-error，下次客户端重传会由 already-stored 自愈分支补写成功
    let ioErrorCount = 0;
    for (const vf of plan.toWriteFiles) {
      try { storeTrackBlobFile({ trackDir, buf: vf.buf, sha256: vf.sha256, maxBytes: TRACK_LIMITS.maxChunkCompressedBytes }); }
      catch (e) {
        ioErrorCount++;
        for (const r of plan.results) {
          if ((r.status === 'stored' || r.status === 'already-stored') && r.blobSha256 === vf.sha256) {
            r.status = 'io-error'; r.error = '压缩块写盘失败，请重试上传同一块：' + (e.message || '');
          }
        }
      }
    }

    return {
      results: plan.results,
      stored: plan.stored - ioErrorCount,
      alreadyStored: plan.alreadyStored,
      conflicts: plan.conflicts,
      rejected: plan.rejected,
      createdSessionPlaceholder: createdPlaceholder,
      sessionRevision: Number(db.prepare('SELECT revision FROM track_sessions WHERE owner_id = ? AND id = ?').get(ownerId, sid)?.revision ?? 0),
      serverTimeMs: Date.now(),
    };
  });

  // 4) 拉取 chunk 清单（不含原始点数据）与按需下载缺失块（均严格 owner 隔离，跨用户 404）
  app.get('/api/v1/me/tracks/:sessionId/chunks', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const sess = getOwnSession(req.user.id, req.params.sessionId);
    if (!sess) return reply.code(404).send({ error: '轨迹不存在' });
    const rows = db.prepare('SELECT seq, point_count, start_ms, end_ms, blob_sha256, compressed_bytes FROM track_chunks WHERE owner_id = ? AND session_id = ? ORDER BY seq ASC').all(req.user.id, req.params.sessionId);
    return {
      chunks: rows.map((r) => ({ seq: r.seq, pointCount: r.point_count, startMs: r.start_ms, endMs: r.end_ms, blobSha256: r.blob_sha256, compressedBytes: r.compressed_bytes })),
      totalPointCount: rows.reduce((s, r) => s + r.point_count, 0),
    };
  });

  app.post('/api/v1/me/tracks/:sessionId/chunks/download', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const sess = getOwnSession(req.user.id, req.params.sessionId);
    if (!sess) return reply.code(404).send({ error: '轨迹不存在' });
    const seqs = [...new Set((Array.isArray(req.body?.seqs) ? req.body.seqs : []).filter((s) => Number.isInteger(s) && s >= 0))];
    if (!seqs.length || seqs.length > TRACK_LIMITS.maxChunksPerDownload) return reply.code(400).send({ error: `seqs 必须是 1–${TRACK_LIMITS.maxChunksPerDownload} 个非负整数` });
    const placeholders = seqs.map(() => '?').join(',');
    const rows = db.prepare(`SELECT seq, blob_path, blob_sha256 FROM track_chunks WHERE owner_id = ? AND session_id = ? AND seq IN (${placeholders}) ORDER BY seq ASC`).all(req.user.id, req.params.sessionId, ...seqs);
    const out = []; const missingOnDisk = [];
    for (const r of rows) {
      const buf = readTrackBlobFile({ trackDir, relPath: r.blob_path, maxBytes: TRACK_LIMITS.maxChunkCompressedBytes });
      if (!buf) { missingOnDisk.push(r.seq); continue; }
      out.push({ seq: r.seq, blobSha256: r.blob_sha256, dataBase64: buf.toString('base64') });
    }
    return { chunks: out, missingOnDisk, serverTimeMs: Date.now() };
  });

  // 5) 文件指纹原子认领（预检重复导入：即使两端同时导入同一 GPX，(owner_id, fingerprint) 主键保证只归一方）
  app.post('/api/v1/me/tracks/claim-fingerprint', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const { fingerprintSha256, sessionId } = req.body || {};
    if (typeof fingerprintSha256 !== 'string' || !SHA_RE.test(fingerprintSha256)) return reply.code(400).send({ error: 'fingerprintSha256 必须是 64 位小写 hex' });
    if (typeof sessionId !== 'string' || !SESSION_ID_RE.test(sessionId)) return reply.code(400).send({ error: 'sessionId 格式非法' });
    const ownerId = req.user.id;
    const res = tx(() => {
      const row = readExistingKey(ownerId, fingerprintSha256);
      if (row) return { claimed: false, existingSessionId: row.session_id };
      db.prepare('INSERT INTO track_import_keys(owner_id, fingerprint_sha256, session_id, created_at_ms) VALUES(?, ?, ?, ?)').run(ownerId, fingerprintSha256, sessionId, Date.now());
      return { claimed: true, existingSessionId: sessionId };
    });
    return res;
  });

  // 6) 软删（清空墓碑中的精确时间与 bbox）→ 撤销期内恢复 → 永久物理删除（硬删需 confirm:true 防误触）
  app.delete('/api/v1/me/tracks/:sessionId', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const sess = getOwnSession(req.user.id, req.params.sessionId);
    if (!sess) return reply.code(404).send({ error: '轨迹不存在' });
    const now = Date.now();
    if (!sess.deleted_at) {
      db.prepare('UPDATE track_sessions SET deleted_at=?, revision=revision+1, bbox_json=NULL, start_ms=NULL, end_ms=NULL, updated_at_ms=? WHERE owner_id=? AND id=?').run(now, now, req.user.id, req.params.sessionId);
    }
    return { ok: true, deletedAt: sess.deleted_at || now, purgeAfterMs: (sess.deleted_at || now) + retentionMs, undoWindowDays: Math.round(retentionMs / 86400000) };
  });

  app.post('/api/v1/me/tracks/:sessionId/restore', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const sess = getOwnSession(req.user.id, req.params.sessionId);
    if (!sess || !sess.deleted_at) return reply.code(404).send({ error: '没有可恢复的已删除轨迹' });
    const now = Date.now();
    if (now - sess.deleted_at > retentionMs) return reply.code(410).send({ error: '已超过撤销期，该轨迹无法恢复' });
    // 起止时间可从保留的 chunk 元数据恢复；bbox 由客户端拉取 chunk 点集后重算
    const bounds = db.prepare('SELECT MIN(start_ms) AS mn, MAX(end_ms) AS mx FROM track_chunks WHERE owner_id = ? AND session_id = ?').get(req.user.id, req.params.sessionId);
    db.prepare('UPDATE track_sessions SET deleted_at=NULL, start_ms=?, end_ms=?, revision=revision+1, updated_at_ms=? WHERE owner_id=? AND id=?')
      .run(bounds ? bounds.mn : null, bounds ? bounds.mx : null, now, req.user.id, req.params.sessionId);
    return { ok: true, track: rowToDto(getOwnSession(req.user.id, req.params.sessionId)) };
  });

  app.delete('/api/v1/me/tracks/:sessionId/permanent', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    if (req.body?.confirm !== true) return reply.code(400).send({ error: '永久删除会物理清除云端轨迹块，需显式传 confirm:true' });
    const ownerId = req.user.id; const sid = req.params.sessionId;
    const blobPaths = tx(() => {
      const rows = db.prepare('SELECT blob_path FROM track_chunks WHERE owner_id = ? AND session_id = ?').all(ownerId, sid).map((r) => r.blob_path);
      db.prepare('DELETE FROM track_import_keys WHERE owner_id = ? AND session_id = ?').run(ownerId, sid);
      const info = db.prepare('DELETE FROM track_sessions WHERE owner_id = ? AND id = ?').run(ownerId, sid);
      if (!info.changes) return null;
      if (blobStore && rows.length) blobStore.release(rows); // 标记进 blob_gc，磁盘文件满 24h 宽限期后回收
      return rows;
    });
    if (!blobPaths) return reply.code(404).send({ error: '轨迹不存在' });
    return { ok: true, releasedBlobCount: blobPaths.length };
  });
}
