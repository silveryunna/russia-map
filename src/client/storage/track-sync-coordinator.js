// 成员私有轨迹云端同步协调器（GPX-2 前端组合器）
// 设计边界：
// - 只服务登录成员（userId 必填，游客返回 null 永不实例化）；所有远端请求严格走带当前成员 token 的 api；
// - 纯领域打包/还原在 src/domain/track/cloud-pack.js，本模块只做编排（本地库 + API + 非敏感同步台账）；
// - 串行单飞队列保证同一成员任意时刻只有一个上传/下载事务在跑；每次会话的 gzip 编码结果在内存缓存复用，
//   断网/超时重试发送完全相同的 dataBase64 字符串（哈希针对该压缩字节不变）；
// - 不可变块冲突绝不盲目覆盖：先拉远端同 seq 块解码比对观测内容，内容一致仅压缩头差异时采用远端 sha 收敛；
//   内容真分歧时上报 conflict 并保留双方数据，交给上层提示；
// - 本机删除 = 本机立即删 + 云端软删（14 天可恢复）；断网时记入 pendingDeletes 台账，恢复在线后先补软删，防止下次拉取“复活”。
import { PTC1_DEFAULT_MAX_POINTS } from '../../domain/track/chunk-codec.js';
import { packSessionForCloud, rebuildSessionFromChunks, sessionToCloudMeta, SHA256_HEX_RE } from '../../domain/track/cloud-pack.js';
import { decodePtc1Gzip, encodePtc1Gzip, sha256HexOfBytes } from '../../shared/track/ptc1-gzip.js';
import { computeTrackFingerprint } from './track-store.js';

export const TRACK_SYNC_META_KEY_BASE = 'travel-track-sync-meta-v1';
export const TRACK_UPLOAD_BATCH = 20; // 服务端硬上限 50；保守每批 20 块控制单次 JSON 体积
export const TRACK_DOWNLOAD_BATCH = 100; // 服务端单次下载硬上限 100

export function trackSyncMetaStorageKey(userId) {
  return `${TRACK_SYNC_META_KEY_BASE}:u-${encodeURIComponent(String(userId))}`;
}

export function bytesToBase64(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < u8.length; i += CHUNK) {
    binary += String.fromCharCode(...u8.subarray(i, Math.min(i + CHUNK, u8.length)));
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function emptyMeta() {
  return { version: 1, sessions: {}, pendingDeletes: {} };
}

function loadMeta(storage, key) {
  try {
    const raw = storage ? storage.getItem(key) : null;
    if (!raw) return emptyMeta();
    const j = JSON.parse(raw);
    return {
      version: 1,
      sessions: j && typeof j.sessions === 'object' && j.sessions ? j.sessions : {},
      pendingDeletes: j && typeof j.pendingDeletes === 'object' && j.pendingDeletes ? j.pendingDeletes : {},
    };
  } catch {
    return emptyMeta();
  }
}

function saveMeta(storage, key, meta) {
  try { if (storage) storage.setItem(key, JSON.stringify(meta)); } catch { /* 存储满不阻断当次同步 */ }
}

const FLAG_COMPARE_MASK = 1 | 2 | 4 | 8 | 16; // 合成、推算精度、无时间、段起点、route 段
const normEffFlags = (p) => ((Number.isInteger(p.flags) ? p.flags : 0) | (p.timeMs == null ? 4 : 0)) & FLAG_COMPARE_MASK;
const eqF32 = (a, b) => (a == null && b == null) || (Number.isFinite(a) && Number.isFinite(b) && Math.fround(a) === Math.fround(b));

/** 按 PTC1 实际编码精度比对观测内容（经纬度 1e7、海拔 float32、flags 统一补 NO_TIME 位） */
export function pointsEquivalent(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (Math.round(x.lat * 1e7) !== Math.round(y.lat * 1e7) || Math.round(x.lon * 1e7) !== Math.round(y.lon * 1e7)) return false;
    if ((x.timeMs ?? null) !== (y.timeMs ?? null)) return false;
    if (!eqF32(x.ele, y.ele)) return false;
    if (normEffFlags(x) !== normEffFlags(y)) return false;
  }
  return true;
}

export function createMemberTrackSync({ userId, localStore, api, storage, nowMs, logger } = {}) {
  if (!userId || !localStore || !api) return null;
  const metaKey = trackSyncMetaStorageKey(userId);
  const metaStoreRef = storage !== undefined ? storage : defaultStorage();
  const clock = typeof nowMs === 'function' ? nowMs : () => Date.now();
  let meta = loadMeta(metaStoreRef, metaKey);
  const preparedCache = new Map(); // sessionId -> [{ seq, pointCount, dataBase64, points }]（同会话内重试复用同一份压缩字节）
  const log = typeof logger === 'function' ? logger : () => {};

  let tail = Promise.resolve();
  const enqueue = (fn) => {
    const run = tail.then(fn, fn);
    tail = run.catch(() => {});
    return run;
  };
  const persistMeta = () => saveMeta(metaStoreRef, metaKey, meta);

  async function ensurePrepared(session) {
    const { chunks } = packSessionForCloud(session);
    const cached = preparedCache.get(session.id);
    if (cached && cached.length === chunks.length && cached.every((c, i) => c.seq === chunks[i].seq && c.pointCount === chunks[i].pointCount)) {
      return cached;
    }
    const prepared = [];
    for (const c of chunks) {
      const gz = await encodePtc1Gzip(c.points, { maxPoints: PTC1_DEFAULT_MAX_POINTS });
      prepared.push({ seq: c.seq, pointCount: c.pointCount, dataBase64: bytesToBase64(gz), bytes: gz, points: c.points });
    }
    preparedCache.set(session.id, prepared);
    return prepared;
  }

  /** 处理同 seq sha 冲突：下载远端块比对解码观测点；仅压缩编码差异时收敛到远端 sha，真分歧返回 false */
  async function reconcileConflict(sessionId, preparedItem, remoteItem) {
    try {
      const dl = await api.downloadChunks(sessionId, [preparedItem.seq]);
      const hit = (dl.chunks || []).find((x) => x.seq === preparedItem.seq);
      if (!hit) return false;
      const u8 = base64ToBytes(hit.dataBase64);
      if (await sha256HexOfBytes(u8) !== hit.blobSha256) return false;
      const dec = await decodePtc1Gzip(u8, { maxPoints: PTC1_DEFAULT_MAX_POINTS });
      return pointsEquivalent(preparedItem.points, dec.points);
    } catch {
      return false;
    }
  }

  async function pushOneInner(session, { fingerprint } = {}) {
    if (meta.pendingDeletes[session.id]) return { status: 'pending-delete', sessionId: session.id };
    let fp = fingerprint;
    if (!SHA256_HEX_RE.test(fp || '')) {
      fp = await computeTrackFingerprint(session);
    }
    const rec = meta.sessions[session.id] || null;
    let manifestBefore = null;
    try {
      manifestBefore = await api.getChunkManifest(session.id);
    } catch (e) {
      if (!e || e.status !== 404) throw e;
    }
    // 快路径：本机指纹、点数与云端块清单及已同步哈希完全一致 → 零写入跳过（不空转云端 revision，也不重复 gzip）
    if (rec && manifestBefore && rec.fingerprint === fp && rec.pointCount === session.summary?.pointCount
      && Object.keys(rec.chunkShas || {}).length === (manifestBefore.chunks || []).length
      && (manifestBefore.chunks || []).every((c) => rec.chunkShas[c.seq] === c.blobSha256)) {
      return { status: 'unchanged', sessionId: session.id, totalChunks: manifestBefore.chunks.length, uploaded: 0, alreadyStored: manifestBefore.chunks.length, conflicts: [], rejected: [] };
    }

    const prepared = await ensurePrepared(session);
    if (!prepared.length) return { status: 'empty', sessionId: session.id };

    let putRes;
    try {
      putRes = await api.putTrackMeta(session.id, sessionToCloudMeta(session, { fingerprintSha256: fp, baseRevision: manifestBefore ? rec?.cloudRevision : undefined }));
    } catch (e) {
      if (e && e.status === 409) {
        if (e.code === 'duplicate-fingerprint') {
          return { status: 'duplicate-fingerprint', sessionId: session.id, existingSessionId: e.data?.existingSessionId || null };
        }
        if (e.code === 'track-deleted') {
          return { status: 'remote-deleted', sessionId: session.id };
        }
        if (e.code === 'revision-conflict' && e.data?.track && !e.data.track.deletedAt) {
          putRes = await api.putTrackMeta(session.id, sessionToCloudMeta(session, { fingerprintSha256: fp, baseRevision: e.data.track.revision }));
        } else {
          throw e;
        }
      } else {
        throw e;
      }
    }

    const manifest = await api.getChunkManifest(session.id);
    const remoteBySeq = new Map((manifest.chunks || []).map((c) => [c.seq, c]));
    const localShas = { ...(rec?.chunkShas || {}) };
    const toUpload = prepared.filter((p) => {
      const r = remoteBySeq.get(p.seq);
      if (!r) return true;
      if (localShas[p.seq] === r.blobSha256) return false;
      return true;
    });

    const conflicts = [];
    const rejected = [];
    let uploaded = 0, alreadyStored = 0;

    for (let off = 0; off < toUpload.length; off += TRACK_UPLOAD_BATCH) {
      const batch = toUpload.slice(off, off + TRACK_UPLOAD_BATCH);
      // apiFetch 抛错（网络中断/超时 status=0）直接冒泡给外层，preparedCache 保留原 gzip 字节供下次原样重传
      const res = await api.uploadChunks(session.id, batch.map(({ seq, pointCount, dataBase64 }) => ({ seq, pointCount, dataBase64 })));
      for (const r of res.results || []) {
        const localItem = batch.find((b) => b.seq === r.seq);
        if (r.status === 'stored') { localShas[r.seq] = r.blobSha256; uploaded++; }
        else if (r.status === 'already-stored') { localShas[r.seq] = r.blobSha256; alreadyStored++; }
        else if (r.status === 'io-error') { throw Object.assign(new Error(r.error || '云端写盘暂未完成'), { status: 503 }); }
        else if (r.status === 'conflict') {
          const ok = localItem && await reconcileConflict(session.id, localItem, r);
          if (ok && r.existingBlobSha256) {
            localShas[r.seq] = r.existingBlobSha256;
            alreadyStored++;
          } else conflicts.push({ seq: r.seq, error: r.error || '不可变块内容分歧' });
        } else {
          rejected.push({ seq: r.seq, error: r.error || '云端拒收该块' });
        }
      }
    }

    const clean = conflicts.length === 0 && rejected.length === 0;
    if (clean) {
      meta.sessions[session.id] = {
        cloudRevision: putRes.track.revision,
        fingerprint: fp,
        pointCount: session.summary?.pointCount ?? 0,
        chunkShas: localShas,
        syncedAtMs: clock(),
      };
      delete meta.pendingDeletes[session.id];
      persistMeta();
    }
    log('push', session.id, clean ? 'synced' : 'partial', uploaded, alreadyStored);
    return {
      status: clean ? 'synced' : 'partial',
      sessionId: session.id,
      uploaded, alreadyStored,
      totalChunks: prepared.length,
      conflicts, rejected,
    };
  }

  async function pullInner({ skipIds } = {}) {
    let listRes;
    try { listRes = await api.listTracks({ limit: 500 }); }
    catch (e) { if (e && e.status === 0) return { offline: true, pulled: 0, checked: 0 }; throw e; }

    const remoteActive = (listRes.tracks || []).filter((t) => !t.deletedAt);
    let pulled = 0, skipped = 0;
    const failures = [];

    for (const metaDto of remoteActive) {
      if (meta.pendingDeletes[metaDto.id] || (skipIds && skipIds.has(metaDto.id))) { skipped++; continue; }
      try {
        const local = await localStore.getSession(metaDto.id);
        const syncRec = meta.sessions[metaDto.id];
        if (local && syncRec && syncRec.cloudRevision === metaDto.revision && Object.keys(syncRec.chunkShas || {}).length === metaDto.chunkCount) {
          skipped++;
          continue;
        }
        const manifest = await api.getChunkManifest(metaDto.id);
        const mChunks = (manifest.chunks || []).map((c) => c).sort((a, b) => a.seq - b.seq);
        if (!mChunks.length) { skipped++; continue; }

        // 还原要求 seq 从 0 连续，因此一旦确认需要拉取就按批次拉齐全部清单块并逐块验哈希
        const downloaded = new Map();
        const allSeqs = mChunks.map((c) => c.seq);
        for (let off = 0; off < allSeqs.length; off += TRACK_DOWNLOAD_BATCH) {
          const dl = await api.downloadChunks(metaDto.id, allSeqs.slice(off, off + TRACK_DOWNLOAD_BATCH));
          if ((dl.missingOnDisk || []).length) throw new Error('云端部分压缩块暂不可用，本次不写入半成品');
          for (const item of dl.chunks || []) downloaded.set(item.seq, item);
        }

        const fullSet = [];
        for (const m of mChunks) {
          const item = downloaded.get(m.seq);
          if (!item) throw new Error('缺少 seq=' + m.seq + ' 块数据');
          const u8 = base64ToBytes(item.dataBase64);
          if (await sha256HexOfBytes(u8) !== item.blobSha256) throw new Error('压缩块哈希校验失败，拒绝写入本机库');
          const dec = await decodePtc1Gzip(u8, { maxPoints: PTC1_DEFAULT_MAX_POINTS });
          fullSet.push({ seq: m.seq, pointCount: dec.pointCount, points: dec.points });
        }

        const rebuilt = rebuildSessionFromChunks(metaDto, fullSet, {
          waypoints: local?.waypoints || [],
          id: metaDto.id,
          createdAtMs: metaDto.createdAtMs,
        });
        const fp = await computeTrackFingerprint(rebuilt);
        await localStore.put(rebuilt, fp);
        meta.sessions[metaDto.id] = {
          cloudRevision: metaDto.revision,
          fingerprint: fp,
          pointCount: rebuilt.summary?.pointCount ?? 0,
          chunkShas: Object.fromEntries(mChunks.map((c) => [c.seq, c.blobSha256])),
          syncedAtMs: clock(),
        };
        persistMeta();
        pulled++;
      } catch (e) {
        failures.push({ sessionId: metaDto.id, error: String(e && e.message || e) });
      }
    }
    return { pulled, skipped, checked: remoteActive.length, failures };
  }

  async function syncNowInner({ pull = true } = {}) {
    const pushed = [];
    // 1) 先清断网积压的待删队列：成功或 404 视为完成，网络错误立即停止后续上传（防止刚删完又传回去）
    for (const id of Object.keys(meta.pendingDeletes)) {
      try {
        await api.softDeleteTrack(id);
        delete meta.pendingDeletes[id];
        persistMeta();
      } catch (e) {
        if (e && e.status === 404) { delete meta.pendingDeletes[id]; persistMeta(); continue; }
        if (e && e.status === 0) return { offline: true, pushed, pulled: 0 };
        pushed.push({ sessionId: id, status: 'delete-error', error: String(e.message || e) });
      }
    }

    // 2) 推送本机未上云或有缺块的轨迹
    const locals = (await localStore.listSessions()).filter((s) => s && s.schemaVersion && Array.isArray(s.segments) && s.segments.length);
    const pushFailedIds = new Set();
    for (const s of locals) {
      try {
        const r = await pushOneInner(s);
        pushed.push(r);
        if (r.status === 'conflict' || r.status === 'partial' || r.status === 'remote-deleted') pushFailedIds.add(s.id);
      } catch (e) {
        pushFailedIds.add(s.id);
        pushed.push({ sessionId: s.id, status: (e && e.status === 0) ? 'offline' : 'error', error: String(e && e.message || e) });
        if (e && e.status === 0) return { offline: true, pushed, pulled: 0 };
      }
    }

    // 3) 拉取云端有而本机缺/不一致的轨迹（本机刚推失败且存在冲突的会话不盲目拉取覆盖）
    let pullRes = { pulled: 0, skipped: 0, failures: [] };
    if (pull) {
      pullRes = await pullInner({ skipIds: pushFailedIds });
    }
    return { offline: false, pushed, pull: pullRes, pulled: pullRes.pulled || 0 };
  }

  return {
    userId,
    metaStorageKey: metaKey,
    getSyncMeta: (sessionId) => meta.sessions[sessionId] ? JSON.parse(JSON.stringify(meta.sessions[sessionId])) : null,
    pushSession: (session, opts) => enqueue(() => pushOneInner(session, opts)),
    pullFromCloud: () => enqueue(() => pullInner()),
    syncNow: (opts) => enqueue(() => syncNowInner(opts)),
    deleteSession: (sessionId) => enqueue(async () => {
      await localStore.deleteSession(sessionId);
      delete meta.sessions[sessionId];
      meta.pendingDeletes[sessionId] = true;
      persistMeta();
      try {
        await api.softDeleteTrack(sessionId);
        delete meta.pendingDeletes[sessionId];
        persistMeta();
        return { status: 'soft-deleted' };
      } catch (e) {
        if (e && e.status === 404) {
          delete meta.pendingDeletes[sessionId];
          persistMeta();
          return { status: 'already-gone' };
        }
        return { status: 'queued', pendingUploadDelete: true };
      }
    }),
  };
}
