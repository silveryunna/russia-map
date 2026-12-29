// 成员云端轨迹 PTC1 打包/还原纯函数（GPX-2 云同步领域层，零 IO、不读时钟）
// 多段无损原则：TrackSession.segments[] 扁平化为 PTC1 点流时打上 SEGMENT_START / SEGMENT_ROUTE / SYNTHETIC 标记，
// 相邻块由 packTrackIntoChunks 做位置性 carryOver（seq>0 块首点恒等于上一块末点）；
// 还原时按位置丢弃 seq>0 块首点（不靠时间/经纬度值猜测，避免“新段起点恰好等于上段末点”被误删），再按 SEGMENT_START 切回段。
import { POINT_FLAGS, packTrackIntoChunks } from './chunk-codec.js';
import { createTrackSession } from './model.js';

export const CLOUD_CHUNK_MAX_POINTS = 400;
export const CLOUD_CHUNK_MAX_SPAN_MS = 20 * 60 * 1000;
export const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

/** 把多段 TrackSession 展开为带边界 flags 的扁平点序列（不修改原对象） */
export function flattenSessionForPtc1(session) {
  const out = [];
  for (const seg of (session && session.segments) || []) {
    const pts = Array.isArray(seg.points) ? seg.points : [];
    const segFlags = (seg.synthetic || seg.sourceKind === 'inferred' ? POINT_FLAGS.SYNTHETIC : 0)
      | (seg.kind === 'route' ? POINT_FLAGS.SEGMENT_ROUTE : 0);
    pts.forEach((p, idx) => {
      const baseFlags = Number.isInteger(p.flags) ? (p.flags & (POINT_FLAGS.SEGMENT_START | POINT_FLAGS.SEGMENT_ROUTE)) : 0;
      out.push({
        lat: p.lat,
        lon: p.lon,
        ele: Number.isFinite(p.ele) ? p.ele : null,
        speed: Number.isFinite(p.speed) ? p.speed : null,
        acc: Number.isFinite(p.acc) ? p.acc : null,
        timeMs: Number.isFinite(p.timeMs) ? p.timeMs : null,
        accEstimated: !!p.accEstimated,
        synthetic: !!(seg.synthetic || seg.sourceKind === 'inferred'),
        flags: baseFlags | segFlags | (idx === 0 ? POINT_FLAGS.SEGMENT_START : 0),
      });
    });
  }
  return out;
}

/** 把会话分块为不可变封口计划（默认 ≤400 点 / ≤20 分钟，相邻块共享 1 个位置性边界点） */
export function packSessionForCloud(session, { maxPoints = CLOUD_CHUNK_MAX_POINTS, maxSpanMs = CLOUD_CHUNK_MAX_SPAN_MS } = {}) {
  const flat = flattenSessionForPtc1(session);
  if (!flat.length) return { chunks: [], flatPointCount: 0 };
  const chunks = packTrackIntoChunks(flat, { maxPoints, maxSpanMs });
  return { chunks, flatPointCount: flat.length };
}

/** 会话元数据 → PUT /api/v1/me/tracks/:id 请求体（只含服务端接受的私有轨迹字段） */
export function sessionToCloudMeta(session, { fingerprintSha256, baseRevision } = {}) {
  const s = session.summary || {};
  const body = {
    title: session.title || '轨迹',
    activity: session.activity || 'unknown',
    source: session.source || 'gpx',
    visibility: 'private',
    timeZone: session.timeZone || 'UTC',
    startMs: Number.isInteger(session.startMs) ? session.startMs : null,
    endMs: Number.isInteger(session.endMs) ? session.endMs : null,
    distanceM: Number.isFinite(s.distanceM) ? s.distanceM : 0,
    movingMs: Number.isFinite(s.movingMs) ? Math.round(s.movingMs) : 0,
    elevationGainM: Number.isFinite(s.elevationGainM) ? s.elevationGainM : 0,
    bbox: session.bbox && Number.isFinite(session.bbox.minLat) ? session.bbox : null,
  };
  if (SHA256_HEX_RE.test(fingerprintSha256 || '')) body.fingerprintSha256 = fingerprintSha256;
  if (Number.isInteger(baseRevision) && baseRevision >= 1) body.baseRevision = baseRevision;
  return body;
}

/**
 * 按 seq 升序排列的解码块 [{ seq, pointCount, points }] 还原为 TrackSession。
 * chunks 必须连续从 0 开始（由调用方按远端清单核对完整性；缺块时抛错拒绝拼出错误连线）。
 */
export function rebuildSessionFromChunks(meta, chunks, { waypoints = [], id, createdAtMs } = {}) {
  const ordered = [...(chunks || [])].sort((a, b) => a.seq - b.seq);
  if (!ordered.length) throw new Error('云端轨迹没有任何压缩块，拒绝还原空轨迹');
  ordered.forEach((c, i) => {
    if (c.seq !== i) throw new Error(`云端轨迹块序号不连续（缺 seq=${i}），拒绝拼接近似轨迹`);
  });

  const flat = [];
  for (const c of ordered) {
    const pts = Array.isArray(c.points) ? c.points : [];
    // 位置性 carryOver 去重：packTrackIntoChunks 保证 seq>0 的首点就是上一块末点的副本
    for (let i = (c.seq > 0 ? 1 : 0); i < pts.length; i++) flat.push(pts[i]);
  }

  const segments = [];
  let cur = null;
  for (const p of flat) {
    const flags = Number.isInteger(p.flags) ? p.flags : 0;
    const isStart = (flags & POINT_FLAGS.SEGMENT_START) !== 0 || !cur;
    if (isStart) {
      cur = {
        kind: (flags & POINT_FLAGS.SEGMENT_ROUTE) !== 0 ? 'route' : 'track',
        synthetic: (flags & POINT_FLAGS.SYNTHETIC) !== 0,
        points: [],
      };
      segments.push(cur);
    }
    cur.points.push({
      lat: p.lat,
      lon: p.lon,
      ele: Number.isFinite(p.ele) ? p.ele : null,
      timeMs: Number.isFinite(p.timeMs) ? p.timeMs : null,
      ...(Number.isFinite(p.acc) ? { acc: p.acc } : {}),
      ...((flags & POINT_FLAGS.ACC_ESTIMATED) !== 0 ? { accEstimated: true } : {}),
    });
  }

  const sid = id || meta.id;
  return createTrackSession({
    id: sid,
    title: meta.title,
    activity: meta.activity,
    source: meta.source,
    visibility: 'private',
    timeZone: meta.timeZone || 'UTC',
    segments,
    waypoints,
    createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : meta.createdAtMs,
  });
}
