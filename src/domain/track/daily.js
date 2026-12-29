// 日维度跑步统计与连续天数（streak）纯计算：utcOffsetMinutes 由调用方显式传入（如北京 UTC+8 传 480），不读系统时钟
import { haversineMeters, pathDistanceMeters } from './geo.js';
import { DEFAULT_GAP_MS } from './metrics.js';

const DAY_MS = 86400000;

export function dayKeyFromMs(ms, utcOffsetMinutes = 0) {
  if (!Number.isFinite(ms)) return null;
  const localDay = Math.floor((ms + utcOffsetMinutes * 60000) / DAY_MS);
  return new Date(localDay * DAY_MS).toISOString().slice(0, 10);
}

export function isValidDayKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const ms = Date.parse(key + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === key;
}

export function dayNumberFromKey(key) {
  if (!isValidDayKey(key)) return null;
  return Math.round(Date.parse(key + 'T00:00:00Z') / DAY_MS);
}

export function dayKeyFromNumber(n) {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** 汇总各日运动距离与移动时长：有时间的段按“相邻点间隔的起点本地日”精确归属（跨午夜自然切分），无时间几何段单列 undated */
export function dailyActivitySummary(sessions = [], { utcOffsetMinutes = 0, maxGapMs = DEFAULT_GAP_MS, movingSpeedThresholdMps = 0.5 } = {}) {
  const byDay = new Map();
  let undatedDistanceM = 0;

  const ensureDay = (k) => {
    if (!byDay.has(k)) byDay.set(k, { dateKey: k, distanceM: 0, movingMs: 0, sessionIds: new Set() });
    return byDay.get(k);
  };

  for (const s of sessions || []) {
    for (const seg of (s && s.segments) || []) {
      const pts = seg.points || [];
      if (seg.timeKind === 'geometry-only') {
        undatedDistanceM += pathDistanceMeters(pts);
        continue;
      }
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]; const b = pts[i];
        if (!Number.isFinite(a.timeMs) || !Number.isFinite(b.timeMs)) continue;
        const dt = b.timeMs - a.timeMs;
        if (dt < 0 || dt > maxGapMs) continue; // 长断档空白不累计运动数据
        const d = haversineMeters(a, b);
        const k = dayKeyFromMs(a.timeMs, utcOffsetMinutes);
        const row = ensureDay(k);
        row.distanceM += d;
        if (dt > 0 && d / (dt / 1000) >= movingSpeedThresholdMps) row.movingMs += dt;
        if (s && s.id) row.sessionIds.add(s.id);
      }
    }
  }

  const days = {};
  const keys = [...byDay.keys()].sort();
  for (const k of keys) {
    const r = byDay.get(k);
    days[k] = {
      dateKey: k,
      distanceM: Math.round(r.distanceM * 10) / 10,
      movingMs: Math.round(r.movingMs),
      sessionCount: r.sessionIds.size,
    };
  }
  return {
    days,
    activeDateKeys: keys,
    undatedDistanceM: Math.round(undatedDistanceM * 10) / 10,
  };
}

/**
 * 连续天数计算：传 todayKey 时按习惯打卡口径（今天已跑从今天往前数；今天未跑但昨天已跑则从昨天往前数；其余为 0）；
 * 不传 todayKey 时锚定最近一次活跃日（适合回看导入历史数据）。
 */
export function computeStreak(activeDateKeys = [], { todayKey = null } = {}) {
  const set = new Set();
  for (const k of activeDateKeys) { const n = dayNumberFromKey(k); if (n !== null) set.add(n); }
  const sorted = [...set].sort((a, b) => a - b);
  if (!sorted.length) return { currentStreakDays: 0, longestStreakDays: 0, totalActiveDays: 0, lastActiveDate: null };

  let longest = 1, run = 1;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - sorted[i - 1] === 1) run++;
    else run = 1;
    if (run > longest) longest = run;
  }

  let anchor = sorted[sorted.length - 1];
  if (todayKey !== null) {
    const tn = dayNumberFromKey(todayKey);
    if (tn === null) throw new Error('非法 todayKey: ' + String(todayKey));
    if (set.has(tn)) anchor = tn;
    else if (set.has(tn - 1)) anchor = tn - 1;
    else return { currentStreakDays: 0, longestStreakDays: longest, totalActiveDays: sorted.length, lastActiveDate: dayKeyFromNumber(sorted[sorted.length - 1]) };
  }

  let cur = 0; let cursor = anchor;
  while (set.has(cursor)) { cur++; cursor--; }
  return {
    currentStreakDays: cur,
    longestStreakDays: longest,
    totalActiveDays: sorted.length,
    lastActiveDate: dayKeyFromNumber(sorted[sorted.length - 1]),
  };
}
