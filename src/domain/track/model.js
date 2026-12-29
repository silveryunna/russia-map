// TrackSession 领域契约（schemaVersion 1，纯函数、零 IO；默认 visibility='private'，公开必须另做快照）
// 核心原则：原始观测不可变；summary / 清洗后段均为派生结果，可随算法升级重算而不删原始数据。
import { isValidLatLon, segmentsBoundingBox } from './geo.js';
import { computeTrackSummary, computeSegmentMetrics } from './metrics.js';

export const TRACK_SCHEMA_VERSION = 1;
export const TRACK_ACTIVITIES = Object.freeze(['run', 'walk', 'cycle', 'hike', 'mixed', 'unknown']);
export const TRACK_SOURCES = Object.freeze(['gpx', 'csv', 'browser', 'native']);

function normalizeSegment(seg) {
  const pts = (seg.points || []).map((p) => ({
    lat: p.lat,
    lon: p.lon,
    ele: Number.isFinite(p.ele) ? p.ele : null,
    timeMs: Number.isFinite(p.timeMs) ? p.timeMs : null,
    ...(Number.isFinite(p.acc) ? { acc: p.acc } : {}),
    ...(p.accEstimated ? { accEstimated: true } : {}),
  }));
  const m = computeSegmentMetrics({ ...seg, points: pts });
  const synthetic = seg.synthetic === true || seg.sourceKind === 'inferred';
  return {
    kind: seg.kind === 'route' ? 'route' : 'track',
    sourceKind: synthetic ? 'inferred' : 'observed',
    synthetic,
    timeKind: m.timeKind,
    points: pts,
  };
}

export function createTrackSession(input = {}) {
  const segments = (input.segments || []).filter((s) => s && Array.isArray(s.points) && s.points.length).map(normalizeSegment);
  const summary = computeTrackSummary(segments);
  const waypoints = (input.waypoints || []).filter((w) => isValidLatLon(w.lat, w.lon)).map((w) => ({
    lat: w.lat, lon: w.lon,
    ele: Number.isFinite(w.ele) ? w.ele : null,
    timeMs: Number.isFinite(w.timeMs) ? w.timeMs : null,
    name: typeof w.name === 'string' ? w.name : '',
  }));
  return {
    schemaVersion: TRACK_SCHEMA_VERSION,
    id: String(input.id || ''),
    title: typeof input.title === 'string' && input.title.trim() ? input.title.trim() : '未命名轨迹',
    activity: TRACK_ACTIVITIES.includes(input.activity) ? input.activity : 'unknown',
    source: TRACK_SOURCES.includes(input.source) ? input.source : 'gpx',
    visibility: input.visibility === 'public' ? 'public' : 'private', // 默认私有
    timeZone: typeof input.timeZone === 'string' ? input.timeZone : 'UTC',
    bbox: segmentsBoundingBox(segments),
    timeKind: summary.timeKind,
    startMs: summary.startMs,
    endMs: summary.endMs,
    summary: {
      pointCount: summary.pointCount,
      segmentCount: summary.segmentCount,
      distanceM: summary.distanceM,
      movingMs: summary.movingMs,
      durationMs: summary.durationMs,
      elevationGainM: summary.elevationGainM,
      elevationLossM: summary.elevationLossM,
      gapsCount: summary.gapsCount,
      movingDistanceM: summary.movingDistanceM,
      paceSecPerKm: summary.paceSecPerKm,
    },
    segments,
    waypoints,
    createdAtMs: Number.isFinite(input.createdAtMs) ? input.createdAtMs : null,
  };
}

export function validateTrackSession(s) {
  const errors = [];
  if (!s || typeof s !== 'object' || Array.isArray(s)) return { ok: false, errors: ['TrackSession 必须是对象'] };
  if (s.schemaVersion !== TRACK_SCHEMA_VERSION) errors.push('schemaVersion 必须为 ' + TRACK_SCHEMA_VERSION);
  if (typeof s.id !== 'string' || !s.id.trim() || s.id.length > 120) errors.push('id 必须是非空且不超过 120 字符的字符串');
  if (typeof s.title !== 'string' || !s.title.trim()) errors.push('title 不能为空');
  if (!TRACK_ACTIVITIES.includes(s.activity)) errors.push('activity 非法: ' + String(s.activity));
  if (!TRACK_SOURCES.includes(s.source)) errors.push('source 非法: ' + String(s.source));
  if (!['private', 'public'].includes(s.visibility)) errors.push('visibility 只能是 private 或 public');
  if (!Array.isArray(s.segments)) errors.push('segments 必须是数组');
  else {
    for (let i = 0; i < s.segments.length; i++) {
      const seg = s.segments[i];
      if (!seg || !Array.isArray(seg.points) || !seg.points.length) { errors.push(`segments[${i}] 为空或 points 非数组`); continue; }
      if (!['observed', 'inferred'].includes(seg.sourceKind)) errors.push(`segments[${i}] sourceKind 非法`);
      if (seg.synthetic === true && seg.sourceKind !== 'inferred') errors.push(`segments[${i}] synthetic 段必须标记 sourceKind=inferred，严禁混充实测段`);
      for (let j = 0; j < seg.points.length; j++) {
        const p = seg.points[j];
        if (!p || !isValidLatLon(p.lat, p.lon)) { errors.push(`segments[${i}].points[${j}] 坐标非法`); break; }
        if (p.timeMs !== null && !Number.isFinite(p.timeMs)) { errors.push(`segments[${i}].points[${j}] timeMs 非法`); break; }
      }
    }
  }
  if (s.waypoints !== undefined && (!Array.isArray(s.waypoints) || s.waypoints.some((w) => !w || !isValidLatLon(w.lat, w.lon)))) {
    errors.push('waypoints 含非法坐标');
  }
  return { ok: errors.length === 0, errors };
}

/** 规范化观测点序列字符串（用于 SHA-256 文件/内容指纹输入：只含 observed 真实段，经纬度量化到 1e-7 度） */
export function canonicalFingerprintInput(session) {
  const rows = [];
  for (const seg of (session && session.segments) || []) {
    if (seg.sourceKind === 'inferred' || seg.synthetic === true) continue;
    for (const p of seg.points) {
      rows.push(`${Math.round(p.lat * 1e7)},${Math.round(p.lon * 1e7)},${p.timeMs ?? ''}`);
    }
    rows.push('|');
  }
  return rows.join(';');
}
