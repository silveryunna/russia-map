// 轨迹 PTC1 压缩块传输层（从原 track-sync-coordinator 提取成熟的二进制块逻辑；本模块不含任何同步调度/台账，只负责块的上传与下载验真）
// 铁律保留：
// - 同一 session 的 gzip 编码字节在内存 preparedCache 复用：重试原样重发相同字节（blob sha 不变）；
// - 不可变封口块绝不盲目覆盖：同 seq sha 冲突先下载远端块解码比对观测点（pointsEquivalent），内容一致仅压缩头差异则采用远端 sha 收敛，
//   真分歧列入 conflicts 绝不覆盖；
// - 下载按清单分批拉齐并逐块 sha256 验真后整段 rebuildSessionFromChunks，任何一块缺失或哈希不符直接抛错绝不写入半成品；
// - 服务端清单（manifest）为准判断哪些 seq 需上传；已存在同 sha 块服务端幂等返回 already-stored 不重写磁盘。

import { PTC1_DEFAULT_MAX_POINTS } from '../../domain/track/chunk-codec.js';
import { packSessionForCloud, rebuildSessionFromChunks } from '../../domain/track/cloud-pack.js';
import { decodePtc1Gzip, encodePtc1Gzip, sha256HexOfBytes } from '../../shared/track/ptc1-gzip.js';

export const TRACK_UPLOAD_BATCH = 20;
export const TRACK_DOWNLOAD_BATCH = 100;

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

const FLAG_COMPARE_MASK = 1 | 2 | 4 | 8 | 16;
const normEffFlags = (p) => ((Number.isInteger(p.flags) ? p.flags : 0) | (p.timeMs == null ? 4 : 0)) & FLAG_COMPARE_MASK;
const eqF32 = (a, b) => (a == null && b == null) || (Number.isFinite(a) && Number.isFinite(b) && Math.fround(a) === Math.fround(b));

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

export function createTrackBlobTransfer({ api } = {}) {
  if (!api) throw new Error('createTrackBlobTransfer 需要 trackApi');
  const preparedCache = new Map(); // sessionId -> [{ seq, pointCount, dataBase64, points }]

  async function ensurePrepared(session) {
    const { chunks } = packSessionForCloud(session);
    const cached = preparedCache.get(session.id);
    if (cached && cached.length === chunks.length && cached.every((c, i) => c.seq === chunks[i].seq && c.pointCount === chunks[i].pointCount)) {
      return cached;
    }
    const prepared = [];
    for (const c of chunks) {
      const gz = await encodePtc1Gzip(c.points, { maxPoints: PTC1_DEFAULT_MAX_POINTS });
      prepared.push({ seq: c.seq, pointCount: c.pointCount, dataBase64: bytesToBase64(gz), points: c.points });
    }
    preparedCache.set(session.id, prepared);
    return prepared;
  }

  async function reconcileConflict(sessionId, preparedItem) {
    try {
      const dl = await api.downloadChunks(sessionId, [preparedItem.seq]);
      const hit = (dl.chunks || []).find((x) => x.seq === preparedItem.seq);
      if (!hit) return null;
      const u8 = base64ToBytes(hit.dataBase64);
      if (await sha256HexOfBytes(u8) !== hit.blobSha256) return null;
      const dec = await decodePtc1Gzip(u8, { maxPoints: PTC1_DEFAULT_MAX_POINTS });
      return pointsEquivalent(preparedItem.points, dec.points) ? hit.blobSha256 : null;
    } catch { return null; }
  }

  /** 上传某 session 的全部缺失/未确认压缩块（元数据是否推 SyncCore 由调用方决定；本函数只保证块就绪） */
  async function uploadSessionBlobs(session) {
    let manifest = null;
    try { manifest = await api.getChunkManifest(session.id); }
    catch (e) { if (!e || e.status !== 404) throw e; }

    const prepared = await ensurePrepared(session);
    if (!prepared.length) return { ok: false, error: 'empty', conflicts: [], rejected: [] };
    const remoteBySeq = new Map(((manifest && manifest.chunks) || []).map((c) => [c.seq, c]));
    // 清单里完全没有的 seq 必传；已存在的 seq 也交给服务端幂等核对（同 sha 走 already-stored 零重写，异 sha 走 conflict 对账）
    const toUpload = prepared.filter((p) => true);

    const conflicts = [];
    const rejected = [];
    let uploaded = 0, alreadyStored = 0;
    let sessionRevision = null, createdPlaceholder = false;
    for (let off = 0; off < toUpload.length; off += TRACK_UPLOAD_BATCH) {
      const batch = toUpload.slice(off, off + TRACK_UPLOAD_BATCH);
      const res = await api.uploadChunks(session.id, batch.map(({ seq, pointCount, dataBase64 }) => ({ seq, pointCount, dataBase64 })));
      if (res && res.createdSessionPlaceholder) createdPlaceholder = true;
      if (res && Number.isInteger(res.sessionRevision)) sessionRevision = res.sessionRevision;
      for (const r of res.results || []) {
        const localItem = batch.find((b) => b.seq === r.seq);
        if (r.status === 'stored') uploaded++;
        else if (r.status === 'already-stored') alreadyStored++;
        else if (r.status === 'io-error') throw Object.assign(new Error(r.error || '云端写盘暂未完成'), { status: 503 });
        else if (r.status === 'conflict') {
          const convergedSha = localItem ? await reconcileConflict(session.id, localItem) : null;
          if (convergedSha) alreadyStored++;
          else conflicts.push({ seq: r.seq, error: r.error || '不可变块内容分歧' });
        } else {
          rejected.push({ seq: r.seq, error: r.error || '云端拒收该块' });
        }
      }
    }
    void remoteBySeq;
    return { ok: conflicts.length === 0 && rejected.length === 0, uploaded, alreadyStored, totalChunks: prepared.length, conflicts, rejected, sessionRevision, createdPlaceholder };
  }

  /** 按服务端元数据与清单下载全部块、逐块 sha256 验真并整段重建 session（绝不写半成品；由上层写入本地库） */
  async function downloadAndRebuildSession(metaDto, { localWaypoints = [] } = {}) {
    const manifest = await api.getChunkManifest(metaDto.id);
    const mChunks = (manifest.chunks || []).map((c) => c).sort((a, b) => a.seq - b.seq);
    if (!mChunks.length) return null;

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

    return rebuildSessionFromChunks(metaDto, fullSet, {
      waypoints: localWaypoints || [],
      id: metaDto.id,
      createdAtMs: metaDto.createdAtMs,
    });
  }

  return { uploadSessionBlobs, downloadAndRebuildSession };
}
