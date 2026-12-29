// 原生持续定位点流 → TrackSession 纯领域转换（GPX-3）：零 IO、不读系统时钟，id/createdAtMs/timeZone 由调用方注入
// 断段铁律：相邻定位点时间间隔超过 maxGapMs（隧道/桥洞内定位丢失）时另起新段，绝不用一条假直线穿过空白。
import { isValidLatLon } from './geo.js';
import { createTrackSession } from './model.js';

export const NATIVE_MAX_GAP_MS = 120000;

export function nativePointsToSegments(inputPoints = [], { maxGapMs = NATIVE_MAX_GAP_MS } = {}) {
  const clean = [];
  for (const p of Array.isArray(inputPoints) ? inputPoints : []) {
    if (!p || !isValidLatLon(p.lat, p.lon)) continue;
    clean.push({
      lat: p.lat,
      lon: p.lon,
      ele: Number.isFinite(p.ele) ? p.ele : null,
      timeMs: Number.isFinite(p.timeMs) ? p.timeMs : null,
      ...(Number.isFinite(p.acc) ? { acc: p.acc } : {}),
      ...((Number.isFinite(p.acc) && p.accEstimated) ? { accEstimated: true } : {}),
    });
  }
  // 拷贝后按时间稳定排序（原生回调偶发乱序交付时先恢复时间序；Array.prototype.sort 现代 JS 保证稳定）
  clean.sort((a, b) => (a.timeMs ?? 0) - (b.timeMs ?? 0));

  const groups = [];
  let cur = null;
  let prevTime = null;
  for (const p of clean) {
    const gap = (p.timeMs !== null && prevTime !== null) ? (p.timeMs - prevTime) : 0;
    if (!cur || gap > maxGapMs || gap < 0) {
      cur = { kind: 'track', sourceKind: 'observed', points: [] };
      groups.push(cur);
    }
    cur.points.push(p);
    if (p.timeMs !== null) prevTime = p.timeMs;
  }
  return groups.filter((g) => g.points.length >= 2);
}

export function nativeRecordingToSession(record, { id, title = '原生跑步记录', activity = 'run', createdAtMs, timeZone = 'UTC', maxGapMs = NATIVE_MAX_GAP_MS } = {}) {
  if (!id || typeof id !== 'string') throw new Error('原生轨迹转会话必须提供非空字符串 id');
  const segments = nativePointsToSegments(record?.points || [], { maxGapMs });
  return createTrackSession({
    id,
    title: title || '原生跑步记录',
    activity,
    source: 'native',
    visibility: 'private',
    timeZone: typeof timeZone === 'string' && timeZone ? timeZone : 'UTC',
    segments,
    waypoints: [],
    createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : (record?.startedAtMs ?? null),
  });
}
