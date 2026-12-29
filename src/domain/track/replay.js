// 时间轴回放采样纯模型（GPX-1 基础二维版）：给时刻求插值位置；记录空白区间不跨空档假移动
import { DEFAULT_GAP_MS } from './metrics.js';
import { haversineMeters } from './geo.js';

/** 在单个有序时间序列段内二分查找相邻时间包围点；点序列须按 timeMs 单调非降排列 */
export function sampleSegmentAtTime(segment, timeMs, { maxSampleGapMs = DEFAULT_GAP_MS } = {}) {
  const timed = (segment.points || []).filter((p) => Number.isFinite(p.timeMs)).sort((a, b) => a.timeMs - b.timeMs);
  if (!timed.length || !Number.isFinite(timeMs)) return { status: 'untimed' };
  if (timeMs < timed[0].timeMs || timeMs > timed[timed.length - 1].timeMs) return { status: 'outside' };

  let lo = 0, hi = timed.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (timed[mid].timeMs < timeMs) lo = mid + 1; else hi = mid - 1;
  }
  const nextIdx = Math.min(lo, timed.length - 1);
  const prevIdx = Math.max(0, nextIdx - 1);
  const a = timed[prevIdx]; const b = timed[nextIdx];
  const dt = b.timeMs - a.timeMs;
  if (dt > maxSampleGapMs) {
    return { status: 'in-gap', gapMs: dt, anchorLat: a.lat, anchorLon: a.lon };
  }
  if (dt <= 0) return { status: 'on-track', lat: b.lat, lon: b.lon, timeMs, fraction: 0 };
  const f = (timeMs - a.timeMs) / dt;
  return {
    status: 'on-track',
    lat: a.lat + (b.lat - a.lat) * f,
    lon: a.lon + (b.lon - a.lon) * f,
    timeMs,
    fraction: Math.round(f * 1000) / 1000,
  };
}

/** 跨多段查找时刻位置：优先返回 on-track；若落在某段内部空白则返回该段 in-gap（避免跳到其它段伪造位置） */
export function positionAtTime(segments = [], timeMs, options = {}) {
  if (!Number.isFinite(timeMs)) return { status: 'outside' };
  let sawInGap = null;
  for (const seg of segments) {
    const r = sampleSegmentAtTime(seg, timeMs, options);
    if (r.status === 'on-track') return { ...r, segmentKind: seg.kind || 'track' };
    if (r.status === 'in-gap' && !sawInGap) sawInGap = r;
  }
  return sawInGap || { status: 'outside' };
}

/**
 * 构建二维回放时间轴模型（纯函数）：
 *  - 相邻有时间的点对若间隔 > maxGapMs 记为记录空白（不进回放时钟，也不跨空档插值），计入 skippedGapMs；
 *  - 速度低于阈值的间隔标为 'stay'（停留）：collapseStays=true 时不进入回放 pieces（直接跳过停留）；
 *  - 每条 piece 记录原时间区间、回放累计时间区间与里程累计，供 O(log n) 二分采样。
 */
export function buildReplayTimeline(segments = [], {
  movingSpeedThresholdMps = 0.5,
  maxGapMs = DEFAULT_GAP_MS,
  collapseStays = false,
} = {}) {
  const pieces = [];
  let replayCursorMs = 0, skippedStayMs = 0, skippedGapMs = 0, distCumM = 0;
  let startOrigMs = null, endOrigMs = null;

  for (const seg of segments || []) {
    // 相邻原始点在序列中的直接关系（按数组顺序，不跨段连接）
    const pts = seg && Array.isArray(seg.points) ? seg.points : [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]; const b = pts[i];
      if (!Number.isFinite(a.timeMs) || !Number.isFinite(b.timeMs)) continue;
      const dt = b.timeMs - a.timeMs;
      if (dt < 0) continue;
      if (dt > maxGapMs) { skippedGapMs += dt; continue; }
      if (dt === 0) continue;
      const d = haversineMeters(a, b);
      const speed = d / (dt / 1000);
      const mode = speed < movingSpeedThresholdMps ? 'stay' : 'move';
      if (startOrigMs === null || a.timeMs < startOrigMs) startOrigMs = a.timeMs;
      if (endOrigMs === null || b.timeMs > endOrigMs) endOrigMs = b.timeMs;
      if (collapseStays && mode === 'stay') { skippedStayMs += dt; continue; }
      pieces.push({
        mode,
        origStartMs: a.timeMs,
        origEndMs: b.timeMs,
        replayStartMs: replayCursorMs,
        replayEndMs: replayCursorMs + dt,
        lat0: a.lat, lon0: a.lon, lat1: b.lat, lon1: b.lon,
        distanceM: d,
        distBeforeM: distCumM,
      });
      replayCursorMs += dt;
      distCumM += d;
    }
  }
  const model = { pieces, totalReplayMs: replayCursorMs, skippedStayMs, skippedGapMs, distanceTotalM: distCumM, startOrigMs, endOrigMs, collapseStays };
  return model;
}


/** 在回放时间轴上采样（二分查找 piece）：同时给出插值经纬度、对应原轨迹时间与已走里程 */
export function sampleReplayTimeline(model, replayTimeMs = 0) {
  const total = model && model.totalReplayMs ? model.totalReplayMs : 0;
  if (!model || !model.pieces || !model.pieces.length || total <= 0) {
    return { status: 'empty', replayTimeMs: 0, totalReplayMs: 0, lat: null, lon: null, distanceDoneM: 0, distanceTotalM: 0 };
  }
  const t = Math.max(0, Math.min(total, Number.isFinite(replayTimeMs) ? replayTimeMs : 0));
  const pieces = model.pieces;
  let lo = 0, hi = pieces.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pieces[mid].replayEndMs <= t) lo = mid + 1;
    else if (pieces[mid].replayStartMs > t) hi = mid - 1;
    else { lo = mid; break; }
  }
  const idx = Math.min(lo, pieces.length - 1);
  const p = pieces[idx];
  const dur = p.replayEndMs - p.replayStartMs;
  const f = dur > 0 ? Math.max(0, Math.min(1, (t - p.replayStartMs) / dur)) : 0;
  return {
    status: t >= total ? 'end' : 'on-track',
    replayTimeMs: t,
    totalReplayMs: total,
    origTimeMs: p.origStartMs + (p.origEndMs - p.origStartMs) * f,
    lat: p.lat0 + (p.lat1 - p.lat0) * f,
    lon: p.lon0 + (p.lon1 - p.lon0) * f,
    distanceDoneM: p.distBeforeM + p.distanceM * f,
    distanceTotalM: model.distanceTotalM,
    mode: p.mode,
  };
}

export function advanceReplay(model, currentMs = 0, deltaWallMs = 0, speedMultiplier = 1, { loop = false } = {}) {
  const total = model && model.totalReplayMs ? model.totalReplayMs : 0;
  if (total <= 0) return { replayTimeMs: 0, ended: true };
  const next = currentMs + Math.max(0, deltaWallMs) * Math.max(0.25, speedMultiplier);
  if (next >= total) {
    if (loop) return { replayTimeMs: next % total, ended: false };
    return { replayTimeMs: total, ended: true };
  }
  return { replayTimeMs: next, ended: false };
}
