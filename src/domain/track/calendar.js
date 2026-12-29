// 跑步月历纯领域模型（GPX 每日轨迹回顾）：纯日期几何与网格计算，不读系统时钟、不碰 DOM/存储
// 日归属口径严格对齐 daily.js：有时间的段按相邻观测点“间隔起点本地日”归属；geometry-only 段不进具体日历日。
import { dayKeyFromMs, isValidDayKey } from './daily.js';
import { DEFAULT_GAP_MS } from './metrics.js';

const DAY_MS = 86400000;

/** 里程 → 热力档位（纯函数阈值，UI 只按档位映射令牌透明度，不在 JS 写色值） */
export function intensityLevelForDistance(distanceM) {
  if (!Number.isFinite(distanceM) || distanceM <= 0) return 0;
  if (distanceM < 3000) return 1;
  if (distanceM < 5000) return 2;
  if (distanceM < 10000) return 3;
  return 4;
}

/** 月份平移（跨年安全，delta 可为负） */
export function shiftMonth(year, month, delta) {
  const idx = year * 12 + (month - 1) + Math.trunc(delta || 0);
  const y = Math.floor(idx / 12);
  return { year: y, month: idx - y * 12 + 1 };
}

/** 月内合计：只统计该自然月内 distanceM>0 的活跃日 */
export function monthTotals(days = {}, year, month) {
  const prefix = `${year}-${String(month).padStart(2, '0')}-`;
  let distanceM = 0, movingMs = 0, activeDays = 0, maxDayDistanceM = 0;
  for (const k of Object.keys(days || {})) {
    if (!k.startsWith(prefix)) continue;
    const d = days[k];
    const dm = Number.isFinite(d?.distanceM) ? d.distanceM : 0;
    distanceM += dm;
    movingMs += Number.isFinite(d?.movingMs) ? d.movingMs : 0;
    if (dm > 0) activeDays++;
    if (dm > maxDayDistanceM) maxDayDistanceM = dm;
  }
  return { distanceM: Math.round(distanceM * 10) / 10, movingMs: Math.round(movingMs), activeDays, maxDayDistanceM };
}

/**
 * 生成周一开头的月历网格（4–6 行 × 7 列，含首尾相邻月补齐格但标 inMonth=false）
 * days 为 dailyActivitySummary().days 结构；每格含 dateKey/dayOfMonth/inMonth/distanceM/sessionCount/level/isToday/isSelected。
 */
export function buildMonthCalendar({ year, month, days = {}, todayKey = null, selectedKey = null } = {}) {
  if (!Number.isInteger(year) || year < 1970 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error('非法年月');
  }
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstDayOfWeek = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0 周日
  const leading = (firstDayOfWeek + 6) % 7; // 周一开头的前置格数
  const totalCells = Math.ceil((leading + daysInMonth) / 7) * 7;
  const startMs = Date.UTC(year, month - 1, 1) - leading * DAY_MS;

  const cells = [];
  for (let i = 0; i < totalCells; i++) {
    const d = new Date(startMs + i * DAY_MS);
    const dateKey = d.toISOString().slice(0, 10);
    const inMonth = i >= leading && i < leading + daysInMonth;
    const rec = days[dateKey] || null;
    const distanceM = rec?.distanceM || 0;
    cells.push({
      dateKey,
      dayOfMonth: d.getUTCDate(),
      inMonth,
      distanceM,
      movingMs: rec?.movingMs || 0,
      sessionCount: rec?.sessionCount || 0,
      level: inMonth ? intensityLevelForDistance(distanceM) : 0,
      isToday: dateKey === todayKey,
      isSelected: dateKey === selectedKey,
    });
  }
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return { year, month, daysInMonth, leading, weeks };
}

/** 找出对指定本地日期有距离贡献的会话列表（区间判定规则与 dailyActivitySummary 完全一致，结果去重并保持传入顺序） */
export function sessionsForDayKey(sessions = [], dayKey, utcOffsetMinutes = 0, { maxGapMs = DEFAULT_GAP_MS } = {}) {
  if (!isValidDayKey(dayKey)) return [];
  const ids = new Set();
  const out = [];
  for (const s of sessions || []) {
    if (!s || ids.has(s.id)) continue;
    let hit = false;
    for (const seg of s.segments || []) {
      if (seg.timeKind === 'geometry-only') continue;
      const pts = seg.points || [];
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if (!Number.isFinite(a.timeMs) || !Number.isFinite(b.timeMs)) continue;
        const dt = b.timeMs - a.timeMs;
        if (dt < 0 || dt > maxGapMs) continue;
        if (dayKeyFromMs(a.timeMs, utcOffsetMinutes) === dayKey) { hit = true; break; }
      }
      if (hit) break;
    }
    if (hit) { ids.add(s.id); out.push(s); }
  }
  return out;
}
