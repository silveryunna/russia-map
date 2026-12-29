// 轨迹指标纯计算：距离、移动/停留/记录空白时长、配速与去噪海拔爬升（派生结果随时可重算，不改原始点）
import { haversineMeters, pathDistanceMeters } from './geo.js';

export const DEFAULT_GAP_MS = 10 * 60 * 1000; // 10 分钟无记录视为断档空白（不当作停留、不跨空档连线）

export function elevationGainLoss(points = [], thresholdM = 3) {
  const vals = [];
  for (const p of points) if (typeof p.ele === 'number' && Number.isFinite(p.ele)) vals.push(p.ele);
  if (vals.length < 2) {
    return {
      elevationGainM: 0,
      elevationLossM: 0,
      minEle: vals.length ? vals[0] : null,
      maxEle: vals.length ? vals[0] : null,
    };
  }
  let minEle = vals[0]; let maxEle = vals[0];
  for (const v of vals) { if (v < minEle) minEle = v; if (v > maxEle) maxEle = v; }
  let ref = vals[0]; let gain = 0; let loss = 0;
  for (let i = 1; i < vals.length; i++) {
    const v = vals[i];
    const diff = v - ref;
    if (Math.abs(diff) >= thresholdM) {
      if (diff > 0) gain += diff; else loss += -diff;
      ref = v;
    }
  }
  return {
    elevationGainM: Math.round(gain * 10) / 10,
    elevationLossM: Math.round(loss * 10) / 10,
    minEle: Math.round(minEle * 10) / 10,
    maxEle: Math.round(maxEle * 10) / 10,
  };
}

/** 单段指标：timeKind = timed | geometry-only | partial-time */
export function computeSegmentMetrics(segmentOrPoints, options = {}) {
  const seg = Array.isArray(segmentOrPoints) ? { points: segmentOrPoints } : (segmentOrPoints || {});
  const points = Array.isArray(seg.points) ? seg.points : [];
  const maxGapMs = options.maxGapMs || DEFAULT_GAP_MS;
  const movingSpeedThresholdMps = options.movingSpeedThresholdMps ?? 0.5;
  const distanceM = Math.round(pathDistanceMeters(points) * 10) / 10;
  const timeKind = seg.timeKind || inferPointsTimeKind(points);
  const synthetic = seg.synthetic === true || seg.sourceKind === 'inferred';

  let startMs = null, endMs = null;
  for (const p of points) {
    if (!Number.isFinite(p.timeMs)) continue;
    if (startMs === null || p.timeMs < startMs) startMs = p.timeMs;
    if (endMs === null || p.timeMs > endMs) endMs = p.timeMs;
  }

  let movingMs = 0, stationaryMs = 0, gapMs = 0, gapsCount = 0, untimedIntervals = 0, nonMonotonicCount = 0;
  let movingDistanceM = 0, timedIntervalMs = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]; const b = points[i];
    if (!Number.isFinite(a.timeMs) || !Number.isFinite(b.timeMs)) { untimedIntervals++; continue; }
    const dt = b.timeMs - a.timeMs;
    if (dt < 0) { nonMonotonicCount++; continue; }
    if (dt === 0) continue;
    const d = haversineMeters(a, b);
    if (dt > maxGapMs) { gapMs += dt; gapsCount++; continue; }
    timedIntervalMs += dt;
    const speed = d / (dt / 1000);
    if (speed >= movingSpeedThresholdMps) {
      movingMs += dt;
      movingDistanceM += d;
    } else {
      stationaryMs += dt;
    }
  }

  const roundMs = (ms) => Math.round(ms);
  const paceFrom = (ms, dist) => (ms > 0 && dist > 0 ? Math.round((ms / 1000) / (dist / 1000) * 10) / 10 : null);
  const elev = elevationGainLoss(points, options.elevationThresholdM || 3);

  return {
    pointCount: points.length,
    timeKind,
    synthetic,
    sourceKind: seg.sourceKind || 'observed',
    startMs,
    endMs,
    spanMs: startMs !== null ? Math.max(0, endMs - startMs) : null,
    durationMs: roundMs(timedIntervalMs), // 剔除长断档空白后的实际记录时长
    movingMs: roundMs(movingMs),
    stationaryMs: roundMs(stationaryMs),
    gapMs: roundMs(gapMs),
    gapsCount,
    untimedIntervals,
    nonMonotonicCount,
    distanceM,
    movingDistanceM: Math.round(movingDistanceM * 10) / 10,
    paceSecPerKm: paceFrom(movingMs, movingDistanceM), // 移动配速 = 移动时长 / 移动距离（秒/公里）
    overallPaceSecPerKm: paceFrom(timedIntervalMs, distanceM), // 全程均配（含静止、不含长断档）
    ...elev,
  };
}

function inferPointsTimeKind(points) {
  if (!points.length) return 'geometry-only';
  const timed = points.filter((p) => Number.isFinite(p && p.timeMs)).length;
  if (timed === points.length) return 'timed';
  if (timed === 0) return 'geometry-only';
  return 'partial-time';
}

/** 整条会话摘要（段间不跨空档求和距离；时长、爬升按段汇总） */
export function computeTrackSummary(segments = [], options = {}) {
  let distanceM = 0, movingMs = 0, durationMs = 0, elevationGainM = 0, elevationLossM = 0, gapsCount = 0, pointCount = 0, movingDistanceM = 0;
  let startMs = null, endMs = null, segmentCount = 0, timedSegments = 0;
  for (const seg of segments) {
    if (!seg || !Array.isArray(seg.points) || !seg.points.length) continue;
    segmentCount++;
    pointCount += seg.points.length;
    const m = computeSegmentMetrics(seg, options);
    distanceM += m.distanceM;
    movingMs += m.movingMs;
    movingDistanceM += m.movingDistanceM;
    durationMs += m.durationMs;
    elevationGainM += m.elevationGainM;
    elevationLossM += m.elevationLossM;
    gapsCount += m.gapsCount;
    if (m.startMs !== null) {
      timedSegments++;
      startMs = startMs === null ? m.startMs : Math.min(startMs, m.startMs);
      endMs = endMs === null ? m.endMs : Math.max(endMs, m.endMs);
    }
  }
  const timeKind = !segmentCount ? 'geometry-only' : (timedSegments === 0 ? 'geometry-only' : (timedSegments === segmentCount ? 'timed' : 'mixed'));
  const round1 = (v) => Math.round(v * 10) / 10;
  return {
    pointCount,
    segmentCount,
    timedSegments,
    timeKind,
    startMs,
    endMs,
    distanceM: round1(distanceM),
    movingMs: Math.round(movingMs),
    durationMs: Math.round(durationMs),
    elevationGainM: round1(elevationGainM),
    elevationLossM: round1(elevationLossM),
    gapsCount,
    movingDistanceM: round1(movingDistanceM),
    paceSecPerKm: movingMs > 0 && movingDistanceM > 0 ? Math.round((movingMs / 1000) / (movingDistanceM / 1000) * 10) / 10 : null,
  };
}

export function formatPaceMinSec(paceSecPerKm) {
  if (!Number.isFinite(paceSecPerKm) || paceSecPerKm <= 0) return '—';
  const totalSec = Math.round(paceSecPerKm);
  const m = Math.floor(totalSec / 60); const s = totalSec % 60;
  return `${m}'${String(s).padStart(2, '0')}"/km`;
}
