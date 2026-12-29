#!/usr/bin/env node
// 跑步月历纯领域模型回归测试（跨午夜归属一致性、月网格 4–6 行、闰年、跨年平移、热力档位与月度合计）
import assert from 'node:assert/strict';
import { dailyActivitySummary, computeStreak } from '../src/domain/track/daily.js';
import { buildMonthCalendar, intensityLevelForDistance, monthTotals, sessionsForDayKey, shiftMonth } from '../src/domain/track/calendar.js';

// 1) 热力阈值边界
assert.equal(intensityLevelForDistance(0), 0);
assert.equal(intensityLevelForDistance(-5), 0);
assert.equal(intensityLevelForDistance(100), 1);
assert.equal(intensityLevelForDistance(2999.9), 1);
assert.equal(intensityLevelForDistance(3000), 2);
assert.equal(intensityLevelForDistance(5000), 3);
assert.equal(intensityLevelForDistance(10000), 4);

// 2) 闰年 2028-02 与周一开头偏移：2028-02-01 是周二 → leading=1，29 天 + 1 = 30 → 5 行；普通 6 行月检查
const feb = buildMonthCalendar({ year: 2028, month: 2, todayKey: '2028-02-29', selectedKey: '2028-02-01' });
assert.equal(feb.daysInMonth, 29);
assert.equal(feb.leading, 1);
assert.equal(feb.weeks.length, 5);
assert.ok(feb.weeks.every((w) => w.length === 7));
assert.equal(feb.weeks[0][0].inMonth, false);
assert.equal(feb.weeks[0][1].dateKey, '2028-02-01');
assert.equal(feb.weeks[4][6].inMonth, false);
assert.ok(feb.cells === undefined);
const flatCells = feb.weeks.flat();
assert.equal(flatCells.find((c) => c.dateKey === '2028-02-29').isToday, true);
assert.equal(flatCells.find((c) => c.dateKey === '2028-02-01').isSelected, true);

// 3) 跨年夜月平移与非法年月抛错
assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 });
assert.deepEqual(shiftMonth(2026, 1, -1), { year: 2025, month: 12 });
assert.deepEqual(shiftMonth(2026, 6, -18), { year: 2024, month: 12 });
assert.throws(() => buildMonthCalendar({ year: 2026, month: 13 }), /非法年月/);

// 4) 跨午夜归属 + sessionsForDayKey 与 dailyActivitySummary 严格对齐（北京 UTC+8 = 480）
// 23:50 起每 5 分钟一段共 6 段（跨到次日 00:15），相邻间隔的起点分别落在第 1 天与第 2 天
const baseMs = Date.parse('2026-06-10T15:50:00Z'); // 北京 23:50
const mkSegPts = (n, startMs) => Array.from({ length: n }, (_, i) => ({ lat: 55.75 + i * 0.001, lon: 37.62, timeMs: startMs + i * 300000 }));
const pCross = mkSegPts(6, baseMs);
const crossSession = {
  id: 's_cross', title: '跨午夜跑', summary: { pointCount: 6 },
  segments: [{ timeKind: 'timed', points: pCross }],
};
// 另一段全部落在 6 月 10 日上午（北京时）的同会话另一个段，测试同会话只被收集一次
const amStart = Date.parse('2026-06-10T01:00:00Z'); // 北京 09:00
crossSession.segments.push({ timeKind: 'timed', points: mkSegPts(4, amStart) });
const otherSession = { id: 's_other', title: '次日跑', segments: [{ timeKind: 'timed', points: mkSegPts(6, baseMs + 86400000) }] };
const untimed = { id: 's_untimed', title: '无时间几何', segments: [{ timeKind: 'geometry-only', points: [{ lat: 55.7, lon: 37.5 }, { lat: 55.71, lon: 37.5 }] }] };

const ds = dailyActivitySummary([crossSession, otherSession, untimed], { utcOffsetMinutes: 480 });
assert.ok(ds.days['2026-06-10'].distanceM > 0 && ds.days['2026-06-11'].distanceM > 0, '跨午夜跑量被切分到相邻两天');
const day10Sessions = sessionsForDayKey([crossSession, otherSession, untimed], '2026-06-10', 480);
assert.deepEqual(day10Sessions.map((s) => s.id), ['s_cross'], '6/10 只命中跨午夜会话，上午段同属该会话只出现一次');
const day11Sessions = sessionsForDayKey([crossSession, otherSession, untimed], '2026-06-11', 480);
assert.deepEqual(day11Sessions.map((s) => s.id).sort(), ['s_cross', 's_other'].sort(), '6/11 命中跨午夜会话次日凌晨部分与次日另一会话');
assert.equal(sessionsForDayKey([untimed], '2026-06-10', 480).length, 0, '无时间路线不硬塞进某天');
assert.ok(ds.undatedDistanceM > 0);

// 5) 月度合计只算目标月份、streak 连续统计正常
const dsMap = { ...ds.days, '2026-05-31': { dateKey: '2026-05-31', distanceM: 99999, movingMs: 1000, sessionCount: 1 } };
const mt = monthTotals(dsMap, 2026, 6);
assert.equal(mt.activeDays, 3); // 6/10、6/11 与 otherSession 跨到的 6/12
assert.ok(mt.distanceM < dsMap['2026-05-31'].distanceM, '月度合计不把上月末数据算进来');
const cal = buildMonthCalendar({ year: 2026, month: 6, days: dsMap, selectedKey: '2026-06-10' });
const c10 = cal.weeks.flat().find((c) => c.dateKey === '2026-06-10');
assert.equal(c10.inMonth, true);
assert.ok(c10.level >= 1 && c10.distanceM === ds.days['2026-06-10'].distanceM);
assert.equal(computeStreak(ds.activeDateKeys, { todayKey: '2026-06-11' }).currentStreakDays, 2);

console.log('跑步月历纯领域模型测试全部通过');
