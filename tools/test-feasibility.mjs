#!/usr/bin/env node
import { buildHistory, adjustLeg, legKey, normalizeLegMode, RATIO_MIN, RATIO_MAX } from '../src/domain/trip/history-prior.js';
// P2 可行性引擎质量门：硬约束（闭馆/最后入场/超时/重叠/跨日/重复/缺时长）+ 修复建议 + 确定性
// 用法: node tools/test-feasibility.mjs
import {
  DEFAULT_DAY, calendarState, distanceMeters, estimateLeg, evaluateDay, formatMinutes,
  formatMinutesCrossDay, parseDays, parseMinutes, suggestFixes, weekdayKey,
} from '../src/domain/plan/feasibility.js';
import { indexTransitMatrix } from '../src/domain/plan/transit-matrix.js';
import { indexFacts } from '../src/domain/plan/facts.js';
import { buildDayRail } from '../src/domain/plan/timeline.js';

let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad++; };
const ok = (m) => console.log('✅ ' + m);
const assert = (cond, msg) => (cond ? ok(msg) : fail(msg));

// ── 夹具 ──
const P = (id, name, lat, lon, extra = {}) => ({
  id, name, lat, lon, type: '景点', estimatedDuration: 60, openCalendar: 'unknown', ...extra,
});
const places = new Map([
  ['p1', P('p1', '红场', 55.753591, 37.621501, { estimatedDuration: 45 })],
  ['p2', P('p2', '克里姆林宫', 55.751621, 37.618122, { estimatedDuration: 180 })],
  ['p3', P('p3', '某博物馆', 55.760000, 37.630000, {
    estimatedDuration: 120,
    openCalendar: { days: 'Mo-Su', open: '10:00', close: '18:00', lastEntry: '17:00' },
  })],
  ['p4', P('p4', '周一闭馆馆', 55.765000, 37.640000, {
    estimatedDuration: 90,
    openCalendar: { days: 'Tu-Su', open: '10:00', close: '18:00' },
  })],
  ['p5', P('p5', '无坐标点位', null, null, { estimatedDuration: 30 })],
  ['p6', P('p6', '没填时长的点位', 55.770000, 37.650000, { estimatedDuration: undefined })],
]);

const it = (id, refId, extra = {}) => ({
  id, refId, type: 'visit', order: 0, startLocal: '', endLocal: '', flexibility: 'flexible',
  mustVisit: false, estimatedDuration: null, placeNameSnapshot: '', plannedStatus: 'planned', confirm: 'ok', ...extra,
});

// ── 1) 时间与日历基础函数 ──
{
  assert(parseMinutes('09:30') === 570 && parseMinutes('24:00') === null && parseMinutes('9:30') === null,
    'parseMinutes 只接受 HH:MM');
  assert(formatMinutes(570) === '09:30' && formatMinutes(1440) === '00:00', 'formatMinutes 归一化');
  assert(formatMinutesCrossDay(570) === '09:30' && formatMinutesCrossDay(1440) === '00:00（次日）'
    && formatMinutesCrossDay(1548) === '01:48（次日）', 'formatMinutesCrossDay 跨午夜标注次日');
  assert(weekdayKey('2026-11-09') === 'Mo' && weekdayKey('bad') === null, 'weekdayKey 取星期（2026-11-09 = 周一）');
  const days = parseDays('Mo-Fr,Sa');
  assert(days.length === 6 && days.includes('Mo') && days.includes('Sa') && !days.includes('Su'),
    'parseDays 支持区间+逗号');
  const closed = calendarState({ days: 'Tu-Su', open: '10:00', close: '18:00' }, '2026-11-09');
  assert(closed.state === 'closed', '周一对 Tu-Su 的馆判为闭馆');
  const unk = calendarState('unknown', '2026-11-09');
  assert(unk.state === 'unknown', 'unknown 日历保持 unknown（不当成全天开放）');
}

// ── 1.1) 开放日历：周覆盖与例外 ──
{
  const pushkin = {
    days: 'Tu-Su', open: '11:00', close: '20:00', lastEntry: '19:00',
    weekly: {
      Th: { open: '11:00', close: '21:00', lastEntry: '20:00' },
      Sa: { open: '10:00', close: '21:00', lastEntry: '20:00' },
    },
  };
  assert(calendarState(pushkin, '2026-11-10').close === 1200, '周表默认时段（周二 20:00）');
  assert(calendarState(pushkin, '2026-11-12').close === 1260 && calendarState(pushkin, '2026-11-12').lastEntry === 1200,
    'weekly 覆盖星期四 21:00/20:00');
  assert(calendarState(pushkin, '2026-11-14').open === 600 && calendarState(pushkin, '2026-11-14').close === 1260,
    'weekly 覆盖星期六 10:00–21:00');
  assert(calendarState(pushkin, '2026-11-09').state === 'closed', '周表闭馆日（周一）');

  const basil = {
    days: 'Mo-Su', open: '11:00', close: '17:00', lastEntry: '16:00',
    exceptions: [{ type: 'nth-weekday', weekday: 'We', nth: 1, action: 'closed', note: '每月第一个周三闭馆' }],
  };
  assert(calendarState(basil, '2026-11-04').state === 'closed', '每月第一个周三闭馆');
  assert(calendarState(basil, '2026-11-11').state === 'open', '第二个周三正常开放');
  assert(calendarState(basil, '').exceptionsUnresolved === true, '无日期时标记特殊闭馆未校验');

  const holiday = {
    days: 'Mo-Su', open: '10:00', close: '18:00',
    exceptions: [
      { type: 'date', date: '2026-11-04', action: 'closed' },
      { type: 'date-range', from: '2026-12-31', to: '2027-01-02', action: 'closed' },
    ],
  };
  assert(calendarState(holiday, '2026-11-04').state === 'closed' && calendarState(holiday, '2026-11-05').state === 'open',
    '指定日期例外');
  assert(calendarState(holiday, '2027-01-01').state === 'closed' && calendarState(holiday, '2027-01-03').state === 'open',
    '日期区间例外');

  const lastTue = {
    days: 'Mo-Su', open: '12:00', close: '19:00',
    exceptions: [{ type: 'nth-weekday', weekday: 'Tu', nth: 'last', action: 'closed' }],
  };
  assert(calendarState(lastTue, '2026-11-24').state === 'closed' && calendarState(lastTue, '2026-11-17').state === 'open',
    '最后一个星期二例外');

  const specialOpen = {
    days: 'Mo-Su', open: '10:00', close: '18:00',
    exceptions: [{ type: 'date', date: '2026-11-04', action: 'open', open: '12:00', close: '20:00', lastEntry: '19:00' }],
  };
  const ex = calendarState(specialOpen, '2026-11-04');
  assert(ex.state === 'open' && ex.open === 720 && ex.close === 1200 && ex.lastEntry === 1140, '例外可覆盖为特殊开放时段');

  const basilPlace = new Map([['pb', P('pb', '圣瓦西里', 55.752, 37.623, { estimatedDuration: 60, openCalendar: basil })]]);
  const firstWed = evaluateDay({ day: { id: 'd', date: '2026-11-04' }, items: [it('i1', 'pb')], places: basilPlace });
  const secondWed = evaluateDay({ day: { id: 'd', date: '2026-11-11' }, items: [it('i1', 'pb')], places: basilPlace });
  assert(firstWed.conflicts.some((c) => c.kind === 'closed') && secondWed.feasible, '引擎按例外判断闭馆');
  const relative = evaluateDay({ day: { id: 'd', date: '' }, items: [it('i1', 'pb')], places: basilPlace });
  assert(relative.conflicts.some((c) => c.kind === 'calendar-exceptions' && c.severity === 'warn'),
    '无日期时引擎给出特殊闭馆未校验提示');
}

// ── 2) 交通估算：步行/地铁/同点 ──
{
  const a = { id: 'a', lat: 55.7558, lon: 37.6173 };
  const b = { id: 'b', lat: 55.7559, lon: 37.6175 };
  const near = estimateLeg(a, b);
  assert(near.mode === 'walk' && near.minutes >= 1 && near.source === 'estimate', '近距默认步行，标记 estimate');
  assert(estimateLeg(a, { ...a }).minutes === 0, '同一点位通行 0 分钟');
  const far = estimateLeg(a, { id: 'c', lat: 55.7100, lon: 37.5000 });
  assert(far.mode === 'metro' && far.minutes > 10, '远距走地铁估算（含进出站开销）');
  assert(estimateLeg(a, { id: 'x', lat: null, lon: null }) === null, '缺坐标返回 null，不冒充 0 分钟');
  assert(distanceMeters(a, a) === 0, 'haversine 同点距离 0');
}

// ── 3) 正常一天：可行 + 统计自洽 ──
{
  const r = evaluateDay({
    day: { id: 'd1', date: '2026-11-10' },
    items: [it('i1', 'p1'), it('i2', 'p2')],
    places,
  });
  assert(r.feasible && r.timeline.length === 2, '红场+克里姆林宫在 09:00–21:00 内可行');
  assert(r.stats.dwellMinutes === 225 && r.stats.transitMinutes > 0, '停留/通行分钟数被正确累计');
  const t = r.timeline;
  assert(t[0].start <= t[1].start && t[0].end <= t[1].start, '时间线按顺序推进、不重叠');
  assert(r.stats.unknownHours === 2 && r.errors.length === 0, '未知开放时间只是 warn，不阻断可行性');
  assert(r.conflicts.some((c) => c.kind === 'hours-unknown' && /不等于全天开放/.test(c.message)),
    'unknown 明确提示"不等于全天开放"');
  assert(r.structural === 'conditional' && r.evidence.unknownFacts === 2,
    '只有 unknown 的日子输出 conditional，而不是无条件绿色');
  assert(r.evidence.thirdPartyRouteCoverage === 0 && r.evidence.estimatedLegCoverage === 1,
    '证据报告区分第三方路线与模型估算');
}

// ── 3.0.1) 证据报告：已知日历 + 第三方路线 + 第一方停留 → feasible ──
{
  const known = new Map([
    ['k1', P('k1', '实测 A', 55.75, 37.61, {
      estimatedDuration: 60, durationBasis: 'measured',
      openCalendar: { days: 'Mo-Su', open: '09:00', close: '20:00' },
    })],
    ['k2', P('k2', '实测 B', 55.751, 37.611, {
      estimatedDuration: 60, durationBasis: 'measured',
      openCalendar: { days: 'Mo-Su', open: '09:00', close: '20:00' },
    })],
  ]);
  const matrix = indexTransitMatrix({ provider: '2gis', collectedAt: '2026-10-31', entries: [
    { from: 'k1', to: 'k2', mode: 'walking', minutes: 3, meters: 120 },
  ] });
  const r = evaluateDay({
    day: { id: 'd', date: '2026-11-10' }, items: [it('i1', 'k1'), it('i2', 'k2')], places: known,
    options: { matrix },
  });
  assert(r.structural === 'feasible' && r.evidence.unknownFacts === 0 && r.evidence.measuredDurationCoverage === 1
    && r.evidence.thirdPartyRouteCoverage === 1, '证据充分的日子才显示无条件 feasible');
}

// ── 3.0.2) 事实账本接入：过期证据要影响结论 ──
{
  const factDoc = (reviewAfter, status = 'verified') => ({
    city: '莫斯科',
    facts: [{
      pointId: 'p3', field: 'openCalendar', status, sourceType: status === 'verified' ? 'official' : 'estimate',
      value: 'Mo-Su 10:00-18:00', sourceUrl: 'https://example.org/p3',
      collectedAt: '2026-01-01', reviewAfter,
    }],
  });
  const stale = evaluateDay({
    day: { id: 'd', date: '2026-11-10' }, items: [it('i1', 'p3')], places,
    options: { facts: factDoc('2026-06-01') },
  });
  assert(stale.conflicts.some((c) => c.kind === 'hours-stale' && c.severity === 'warn'),
    '开放时间事实过期时给出 hours-stale 提示（warn，不阻断）');
  assert(stale.evidence.factSource === 'ledger' && stale.evidence.staleFacts === 1
    && stale.evidence.factFields.staleHours === 1, '事实账本按字段统计过期证据');
  assert(stale.timeline[0].calendarStale === true && stale.structural === 'conditional',
    '有过期证据的日子判为条件式可排，而不是直接可行');

  const fresh = evaluateDay({
    day: { id: 'd', date: '2026-11-10' }, items: [it('i1', 'p3')], places,
    options: { facts: factDoc('2027-04-01') },
  });
  assert(!fresh.conflicts.some((c) => c.kind === 'hours-stale') && fresh.evidence.staleFacts === 0
    && fresh.evidence.factFields.verified === 1, '未过期事实不产生 stale，并计入 verified');
  assert(fresh.evidence.factFields.missing === 1 && fresh.evidence.factFields.expected === 2,
    '同日消费两个字段时，未记录的 ticket 计入 missing');

  // 无日期行程按今天判断，而不是永远不过期
  const undated = evaluateDay({
    day: { id: 'd', date: '' }, items: [it('i1', 'p3')], places,
    options: { facts: factDoc('2026-06-01') },
  });
  assert(undated.evidence.staleFacts === 1, '无日期行程按今天判断事实是否过期');

  // 账本里没有该点位时，仍用 points.sources 的粗粒度检查兜底
  const legacy = new Map([['s1', P('s1', '有旧来源', 55.75, 37.61, {
    openCalendar: { days: 'Mo-Su', open: '09:00', close: '20:00' },
    sources: [{ type: 'official', collectedAt: '2025-01-01', reviewAfter: '2025-06-01' }],
  })]]);
  const fallback = evaluateDay({
    day: { id: 'd', date: '2026-11-10' }, items: [it('i1', 's1')], places: legacy,
    options: { facts: indexFacts({ facts: [] }) },
  });
  assert(fallback.evidence.staleFacts === 1 && fallback.evidence.factFields.pointsFallbackStale === 1,
    '账本无记录的点位仍用 points.sources 兜底判过期');

  // unknown/pending 不是断言：即使写了 reviewAfter 也不算过期
  const notAsserted = evaluateDay({
    day: { id: 'd', date: '2026-11-10' }, items: [it('i1', 'p3')], places,
    options: { facts: factDoc('2026-06-01', 'unknown') },
  });
  assert(notAsserted.evidence.staleFacts === 0 && notAsserted.evidence.factFields.unknown === 1,
    'unknown 状态永不过期，只计入 unknown');
}

// ── 3.1) 当天钟点窗口（TripDay.startTime/endTime 传入 options）──
{
  const one = [it('i1', 'p1')];
  const base = evaluateDay({ day: { id: 'd', date: '2026-11-10' }, items: one, places });
  const late = evaluateDay({ day: { id: 'd', date: '2026-11-10' }, items: one, places, options: { start: '14:00', end: '18:00' } });
  assert(formatMinutes(base.timeline[0].start) === '09:00' && formatMinutes(late.timeline[0].start) === '14:00',
    'options.start 改变当天起点');
  assert(late.feasible && !late.errors.length, '14:00–18:00 窗口内 45 分钟行程可行');
  const short = evaluateDay({
    day: { id: 'd', date: '2026-11-10' }, items: [it('i1', 'p2')], places,
    options: { start: '17:00', end: '18:00' },
  });
  assert(!short.feasible && short.conflicts.some((c) => c.kind === 'day-overrun'), '窗口放不下 180 分钟 → 报超收工线');
}

// ── 3.2) 编辑器锁定时刻（pinnedStart，软锚点）──
{
  const late = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p1'), it('i2', 'p2', { pinnedStart: '13:00' })],
    places,
  });
  assert(formatMinutes(late.timeline[1].start) === '13:00' && late.stats.waitMinutes > 0,
    'pinnedStart 晚于到达 → 等待到锁定时刻');
  const early = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p2'), it('i2', 'p1', { pinnedStart: '10:00' })],
    places,
  });
  assert(early.conflicts.some((c) => c.kind === 'late-start' && c.severity === 'warn'),
    '软锚点被晚到 → 只提示不阻断');
  const softTime = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p2'), it('i2', 'p1', { startLocal: '10:00' })],
    places,
  });
  assert(softTime.conflicts.some((c) => c.kind === 'late-start' && c.severity === 'warn'),
    '时间型 startLocal 被晚到同样提示（不再静默吞掉）');
  const fixed = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p2'), it('i2', 'p1', { pinnedStart: '10:00', flexibility: 'fixed' })],
    places,
  });
  assert(fixed.conflicts.some((c) => c.kind === 'overlap' && c.severity === 'error'),
    'flexibility=fixed + pinnedStart 被晚到 → 硬冲突');
  const booked = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p2'), it('i2', 'p1', { startLocal: '2026-11-10T19:30', pinnedStart: '10:00' })],
    places,
  });
  assert(formatMinutes(booked.timeline[booked.timeline.length - 1].start) === '19:30',
    '带日期的预订优先于 pinnedStart');

  const crossing = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p2', { pinnedStart: '22:00' })],
    places,
  });
  const over = crossing.conflicts.find((c) => c.kind === 'day-overrun');
  assert(crossing.timeline[0].end === 1500 && /01:00（次日）/.test(over?.message || ''),
    '收工跨午夜 → 冲突消息写「01:00（次日）」');
  const lateNight = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p2', { pinnedStart: '22:00' }), it('i2', 'p1', { pinnedStart: '10:00' })],
    places,
  });
  assert(lateNight.conflicts.some((c) => c.kind === 'late-start' && /（次日）/.test(c.message)),
    '晚到发生在次日 → 提示同样带次日标记');
}

// ── 3.3) 无点位的就餐预留（就地时间块）──
{
  const meal = it('m1', null, { type: 'meal', placeNameSnapshot: '午餐（预留）', estimatedDuration: 60, mustVisit: false });
  const r = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p1'), meal, it('i2', 'p2')],
    places,
  });
  assert(r.errors.length === 0 && r.timeline.length === 3, '无点位餐食块可排程，不报未绑定');
  const m = r.timeline[1];
  assert(m.placeId === null && m.duration === 60 && m.calendar === 'none', '餐食块不参与点位与日历统计');
  assert(formatMinutes(m.start) === formatMinutes(r.timeline[0].end) && m.end === m.start + 60, '餐食块顺接上一站并占用时长');
  const direct = estimateLeg(places.get('p1'), places.get('p2'));
  assert(r.timeline[2].transitMinutes === direct.minutes, '餐食块不切断前后站的通行估算');
  assert(r.stats.places === 2 && r.stats.unknownHours === 2, '点位/未知日历统计不含餐食块');
  const missing = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('m1', null, { type: 'meal', placeNameSnapshot: '午餐（预留）' })],
    places,
  });
  assert(missing.conflicts.some((c) => c.kind === 'missing-duration'), '餐食块缺停留时长仍报错');

  const rest = it('b1', null, { type: 'break', placeNameSnapshot: '休息（预留）', estimatedDuration: 20, mustVisit: false });
  const rr = evaluateDay({ day: { id: 'd', date: '2026-11-10' }, items: [it('i1', 'p1'), rest], places });
  assert(rr.errors.length === 0 && rr.timeline[1].duration === 20 && rr.timeline[1].calendar === 'none',
    '无点位休息块同样可排程');
}

// ── 3.4) 打车优先（交通预算：用费用换时间）──
{
  const A = P('ta', '远 A', 55.75, 37.61, { estimatedDuration: 60 });
  const B = P('tb', '远 B', 55.70, 37.50, { estimatedDuration: 60 });
  const farPlaces = new Map([['ta', A], ['tb', B]]);
  const items = [it('i1', 'ta'), it('i2', 'tb')];
  const metroLeg = estimateLeg(A, B);
  const taxiLeg = estimateLeg(A, B, { mode: 'taxi' });
  assert(taxiLeg.mode === 'taxi' && taxiLeg.minutes === metroLeg.minutes - 5,
    '打车比地铁少 5 分钟进出站');
  assert(taxiLeg.cost >= 300 && taxiLeg.cost % 10 === 0 && taxiLeg.currency === 'RUB' && metroLeg.cost === undefined,
    '打车费用按莫斯科费率估算，地铁不计费用');
  const cnyFare = { currency: 'CNY', base: 10, perKm: 2.5, minimum: 10, roundTo: 1, scoreUnit: 1 };
  const cnyLeg = estimateLeg(A, B, { mode: 'taxi', fare: cnyFare });
  assert(cnyLeg.currency === 'CNY' && cnyLeg.cost >= 10, '打车费用按城市费率与币种计算');
  const opts = { start: '19:00', end: '21:25' };
  const metro = evaluateDay({ day: { id: 'd', date: '2026-11-10' }, items, places: farPlaces, options: opts });
  const taxi = evaluateDay({ day: { id: 'd', date: '2026-11-10' }, items, places: farPlaces, options: { ...opts, transportMode: 'taxi' } });
  assert(!metro.feasible && metro.conflicts.some((c) => c.kind === 'day-overrun'), '公共交通口径下这一天超时');
  assert(taxi.feasible && taxi.timeline[1].mode === 'taxi', '切到打车优先后同一窗口可行');
  assert(taxi.stats.taxiCost === taxiLeg.cost && taxi.stats.taxiCurrency === 'RUB' && metro.stats.taxiCost === 0,
    '打车费用按天累计，公共交通为 0');
}

// ── 4) 闭馆日：报错 + 有修复建议 ──
{
  const r = evaluateDay({ day: { id: 'd', date: '2026-11-09' }, items: [it('i1', 'p4')], places });
  const c = r.conflicts.find((x) => x.kind === 'closed');
  assert(!r.feasible && c && c.severity === 'error', '周一去闭馆馆判为不可行');
  const fixes = suggestFixes(r, { items: [it('i1', 'p4')] });
  assert(fixes.length > 0 && fixes[0].kind === 'reschedule', '闭馆给出"换开放日"的可执行修复');
}

// ── 5) 最后入场 / 关门时间 ──
{
  const late = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p3', { startLocal: '17:30' })],
    places,
  });
  assert(late.conflicts.some((c) => c.kind === 'after-last-entry'), '17:30 到达 17:00 最后入场的馆 → 报错');
  const closing = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p3', { startLocal: '17:00' })],
    places,
  });
  assert(closing.conflicts.some((c) => c.kind === 'after-close'),
    '17:00 入场但停留 120 分钟跨过 18:00 闭馆 → 报错');
  const early = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p3', { startLocal: '08:30' })],
    places,
  });
  assert(early.feasible && early.conflicts.some((c) => c.kind === 'before-open' && c.severity === 'warn'),
    '早到只等待并提示，不算不可行');
}

// ── 5.1) 跨日营业（crossDay）：地铁 05:30–01:00 这类闭馆落在次日的场所 ──
{
  const metroHours = { days: 'Mo-Su', open: '05:30', close: '01:00', crossDay: true };
  const st = calendarState(metroHours, '2026-11-10');
  assert(st.state === 'open' && st.open === 330 && st.close === 1500,
    'crossDay 把闭馆 01:00 记为次日 25:00');
  assert(st.reason.includes('（次日）'), '跨日营业的时段说明标注次日');
  const plain = calendarState({ days: 'Mo-Su', open: '05:30', close: '23:00' }, '2026-11-10');
  assert(plain.close === 1380, '未声明 crossDay 时不改写闭馆时间');

  const night = new Map([['pn', P('pn', '跨日场所', 55.77, 37.59, {
    estimatedDuration: 30,
    openCalendar: metroHours,
  })]]);
  const okLate = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'pn', { startLocal: '23:20' })],
    places: night,
    options: { start: '23:00', end: '23:59' },
  });
  assert(okLate.feasible && !okLate.conflicts.some((c) => c.kind === 'after-close'),
    '23:20 进 05:30–01:00 的跨日场所，30 分钟不误判超时');

  const closingEarly = new Map([['pe', P('pe', '跨日场所', 55.77, 37.59, {
    estimatedDuration: 60,
    openCalendar: { days: 'Mo-Su', open: '18:00', close: '00:30', crossDay: true },
  })]]);
  const badLate = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'pe', { startLocal: '23:40' })],
    places: closingEarly,
    options: { start: '23:00', end: '23:59' },
  });
  const c = badLate.conflicts.find((x) => x.kind === 'after-close');
  assert(Boolean(c) && String(c.message).includes('00:30（次日）'),
    '跨日场所次日 00:30 关门，23:40 入场 60 分钟仍报超时并标注次日');
}

// ── 5.2) 全天开放（alwaysOpen）：开放广场 / 步行街 / 24 小时园区 ──
{
  const st = calendarState({ alwaysOpen: true }, '2026-11-10');
  assert(st.state === 'open' && st.open === 0 && st.close === 1440 && st.reason === '全天开放',
    'alwaysOpen 全天开放，不写 00:00–23:59 假装有边界');

  const holidayShut = calendarState({
    alwaysOpen: true,
    exceptions: [{ type: 'date', date: '2026-11-07', action: 'closed', note: '活动管控' }],
  }, '2026-11-07');
  assert(holidayShut.state === 'closed' && holidayShut.reason === '活动管控',
    'alwaysOpen 仍可被日期例外临时关闭');

  const square = new Map([['po', P('po', '开放广场', 55.753, 37.62, {
    estimatedDuration: 45,
    openCalendar: { alwaysOpen: true },
  })]]);
  const late = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'po', { startLocal: '23:30' })],
    places: square,
    options: { start: '23:00', end: '23:59' },
  });
  assert(!late.conflicts.some((x) => ['after-close', 'before-open', 'hours-unknown'].includes(x.kind)),
    '23:30 逛全天开放场所不误报关门/开门/时间未知');

  const park = new Map([['pa', P('pa', '24 小时园区', 55.83, 37.63, {
    estimatedDuration: 60,
    openCalendar: { alwaysOpen: true },
  })]]);
  const crossMidnight = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'pa', { startLocal: '23:40' })],
    places: park,
    options: { start: '23:00', end: '23:59' },
  });
  assert(!crossMidnight.conflicts.some((x) => x.kind === 'after-close'),
    '23:40 开始 60 分钟停留跨过 24:00 也不报关门');
}

// ── 6) 固定预订重叠 ──
{
  const r = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [
      it('i1', 'p2'), // 09:00 起 180 分钟 → 12:00
      it('i2', 'p3', { flexibility: 'fixed', startLocal: '2026-11-10T10:00' }),
    ],
    places,
  });
  const c = r.conflicts.find((x) => x.kind === 'overlap');
  assert(!r.feasible && c && c.fixedAt === '10:00' && c.earliestArrival, '固定预订与前面行程重叠 → 冲突链带最早到达时间');
  assert(suggestFixes(r, { items: [it('i1', 'p2'), it('i2', 'p3')] }).some((f) => f.kind === 'move-item'),
    '重叠给出"挪到预订之后"的修复');
}

// ── 7) 跨日 / 重复 / 缺时长 / 未绑定 / 缺坐标 ──
{
  const cross = evaluateDay({
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p1', { flexibility: 'fixed', startLocal: '2026-11-11T10:00' })],
    places,
  });
  assert(cross.conflicts.some((c) => c.kind === 'cross-day' && c.itemDate === '2026-11-11'),
    '预订日期不属于当天 → cross-day');

  const dup = evaluateDay({ day: { date: '2026-11-10' }, items: [it('i1', 'p1'), it('i2', 'p1')], places });
  assert(dup.conflicts.some((c) => c.kind === 'duplicate-place'), '同一天重复点位被识别');

  // 环线闭合：最后一步回到起点、且中间去过别处 → 只提示，不判重复
  const loop = evaluateDay({
    day: { date: '2026-11-10' },
    items: [it('i1', 'p1'), it('i2', 'p2'), it('i3', 'p1')],
    places,
  });
  const loopC = loop.conflicts.find((c) => c.kind === 'loop-closure');
  assert(loop.feasible && loopC && loopC.severity === 'warn' && loopC.backMinutes >= 0,
    '回到起点的闭合回路只给提示（计通行、不计停留）');

  const noDur = evaluateDay({ day: { date: '2026-11-10' }, items: [it('i1', 'p6')], places });
  assert(noDur.conflicts.some((c) => c.kind === 'missing-duration'), '没有停留时长 → 报错而不是按 0 分钟排');

  const unbound = evaluateDay({ day: { date: '2026-11-10' }, items: [it('i1', null, { placeNameSnapshot: '某处' })], places });
  assert(unbound.conflicts.some((c) => c.kind === 'unresolved-place'), '未绑定点位 → 报错');

  const noCoord = evaluateDay({ day: { date: '2026-11-10' }, items: [it('i1', 'p1'), it('i2', 'p5')], places });
  assert(noCoord.conflicts.some((c) => c.kind === 'missing-coords'), '上一站/本站缺坐标 → 报错');
}

// ── 8) 超时一天：报错 + 优先删非必去的最长项 ──
{
  const big = new Map([
    ['b1', P('b1', '大馆 1', 55.75, 37.62, { estimatedDuration: 240 })],
    ['b2', P('b2', '大馆 2', 55.76, 37.63, { estimatedDuration: 240 })],
    ['b3', P('b3', '大馆 3', 55.77, 37.64, { estimatedDuration: 240 })],
    ['b4', P('b4', '大馆 4', 55.78, 37.65, { estimatedDuration: 300 })],
  ]);
  const items = [
    it('i1', 'b1', { mustVisit: true }),
    it('i2', 'b2'),
    it('i3', 'b3', { flexibility: 'fixed' }),
    it('i4', 'b4', { pinnedStart: '22:00' }),
  ];
  const r = evaluateDay({ day: { date: '2026-11-10' }, items, places: big });
  const over = r.conflicts.find((c) => c.kind === 'day-overrun');
  assert(!r.feasible && over && over.severity === 'error', '12 小时点位 + 通行超出 09:00–21:00 → day-overrun');
  const fixes = suggestFixes(r, { items });
  const drop = fixes.find((f) => f.kind === 'drop');
  assert(drop && /大馆 2/.test(drop.label), '修复建议跳过必去/固定/已锁定项，优先删最长的自由可删项');
}

// ── 9) 确定性：同输入两次结果一致 ──
{
  const args = {
    day: { id: 'd', date: '2026-11-10' },
    items: [it('i1', 'p1'), it('i2', 'p3', { startLocal: '13:00' })],
    places,
  };
  const a = JSON.stringify(evaluateDay(args));
  const b = JSON.stringify(evaluateDay(args));
  assert(a === b, '同输入两次评估结果完全一致（可复现）');
}

// ── 10) 空天：不冒充成功 ──
{
  const r = evaluateDay({ day: { date: '2026-11-10' }, items: [], places });
  assert(r.empty === true && r.feasible === false, '空行程不算可行（避免"看起来成功"）');
  assert(DEFAULT_DAY.start === '09:00' && DEFAULT_DAY.end === '21:00', '默认时间窗 09:00–21:00');
}

// ── 11) 跨板块长途：标"未建模"、不计时长、结论降权（P1-4） ──
{
  const mk = (id, name, lat, lon, region, extra = {}) => P(id, name, lat, lon, {
    region, estimatedDuration: 60, openCalendar: { alwaysOpen: true }, ...extra,
  });
  const crossPlaces = new Map([
    ['r1', mk('r1', '莫斯科点', 55.75, 37.62, 'ru')],
    ['k1', mk('k1', '阿拉木图点', 43.24, 76.89, 'kz')],
    ['g1', mk('g1', '第比利斯点', 41.69, 44.80, 'ge')],
    ['r2', mk('r2', '莫斯科点 2', 55.76, 37.63, 'ru')],
    ['r3', mk('r3', '莫斯科点 3', 55.77, 37.64, 'ru')],
  ]);
  const leg = estimateLeg(crossPlaces.get('r1'), crossPlaces.get('k1'));
  assert(leg && leg.unmodeled === true && leg.minutes === 0 && leg.sourceKind === 'unmodeled-long-haul'
    && leg.label.includes('长途未建模（需自行安排航班/长距离交通）'), '跨板块段 estimateLeg 返回未建模（0 分钟）');

  const trip = evaluateDay({
    day: { date: '2026-11-10' },
    items: [it('c1', 'r1'), it('c2', 'k1')],
    places: crossPlaces,
  });
  const c = trip.conflicts.find((x) => x.kind === 'cross-region-unmodeled');
  assert(trip.unmodeledLegs.length === 1 && trip.unmodeledLegs[0].fromRegion === 'ru' && trip.unmodeledLegs[0].toRegion === 'kz'
    && trip.unmodeledLegs[0].scope === 'day-leg', '跨板块段被记录为未建模段（无方向误判）');
  assert(c && c.severity === 'warn' && c.message.includes('长途未建模（需自行安排航班/长距离交通）'),
    '跨板块行程必有「长途未建模」标注，且不是硬冲突');
  assert(trip.timeline[1].unmodeled === true && trip.timeline[1].transitMinutes === 0 && trip.timeline[1].mode === 'unmodeled',
    '跨板块段不计时长、时间轴标记未建模');
  assert(trip.stats.transitMinutes === 0 && trip.stats.unmodeledLegs === 1, '未建模分钟不计入通行/总时长');
  assert(trip.structural === 'unmodeled' && trip.feasible === null, '含未建模段时结论降权为"无法自动判定"（不报可行也不报不可行）');
  assert(trip.errors.length === 0, '跨板块本身不产生硬错误');

  const rail = buildDayRail({ result: trip, day: { startTime: '09:00', endTime: '21:00' }, items: [it('c1', 'r1'), it('c2', 'k1')] });
  const ul = rail.legs.find((l) => l.unmodeled);
  assert(ul && ul.label.includes('长途未建模') && ul.detail.includes('航班/长距离交通'), '时间轴轨道显示长途未建模段');

  const cross3 = evaluateDay({
    day: { date: '2026-11-11' },
    items: [it('d1', 'k1'), it('d2', 'g1')],
    places: crossPlaces,
    options: { entryRegion: 'ru' },
  });
  assert(cross3.unmodeledLegs.length === 2 && cross3.unmodeledLegs.some((x) => x.scope === 'day-entry')
    && cross3.timeline[0].unmodeled === true, '跨日进入另一个板块同样标未建模（ru+kz+ge 串联有 2 段）');

  const entrySame = evaluateDay({
    day: { date: '2026-11-12' },
    items: [it('e1', 'r2')],
    places: crossPlaces,
    options: { entryRegion: 'ru' },
  });
  assert(entrySame.unmodeledLegs.length === 0 && entrySame.structural !== 'unmodeled', '同板块进入不产生长途标注');

  const single = evaluateDay({
    day: { date: '2026-11-13' },
    items: [it('s1', 'r2'), it('s2', 'r3')],
    places: crossPlaces,
  });
  assert(single.unmodeledLegs.length === 0 && single.structural !== 'unmodeled'
    && !single.conflicts.some((x) => x.kind === 'cross-region-unmodeled') && single.timeline[1].transitMinutes > 0,
    '单板块行程不受影响：仍按城市交通模型计时');

  const legacy = evaluateDay({
    day: { date: '2026-11-14' },
    items: [it('l1', 'p1'), it('l2', 'p2')],
    places,
  });
  assert(legacy.unmodeledLegs.length === 0, '旧点位无 region 字段 → 不误标跨板块');
}

// ===== D1 个人历史先验 adjustment 层（history-prior + estimateLeg 附加层） =====
{
  const uLeg = (o = {}) => ({ fromPlaceId: 'A', toPlaceId: 'B', mode: 'walk', plannedMinutes: 20, actualMinutes: 24, planBasis: 'model-estimate', userId: 'userA', ...o });
  // 双常量已收敛统一为 [0.6,1.8]
  assert(RATIO_MIN === 0.6 && RATIO_MAX === 1.8, '常量统一收敛为 RATIO_MIN=0.6 / RATIO_MAX=1.8（无双套常量）');

  // 5 条同段：w=5/(5+5)=0.5，ratio 中位数 1.2 → effective = 1.1
  const h5 = buildHistory(Array.from({ length: 5 }, () => uLeg()), { userId: 'userA' });
  const s5 = h5.get('A>B:walk');
  assert(s5 && s5.n === 5 && s5.active && Math.abs(s5.effective - 1.1) < 1e-9, `5 条样本 n=5 effective=1.1：${JSON.stringify(s5)}`);

  // n<3 不生效且 estimateLeg 不附加 adjustment
  const h2 = buildHistory([uLeg(), uLeg()], { userId: 'userA' });
  const pA = { id: 'A', lat: 55.75, lon: 37.62, city: '莫斯科' }, pB = { id: 'B', lat: 55.752, lon: 37.625, city: '莫斯科' };
  const noAdj = estimateLeg(pA, pB, { prior: h2 });
  assert(noAdj.adjustment === undefined && noAdj.minutesAdjusted === undefined, 'n<3 estimateLeg 不附加 adjustment');
  const yesAdj = estimateLeg(pA, pB, { prior: h5 });
  assert(yesAdj && yesAdj.adjustment && yesAdj.adjustment.sampleCount === 5 && yesAdj.minutesAdjusted > yesAdj.minutes, 'n>=3 estimateLeg 附加 minutesAdjusted 与 adjustment');
  assert(yesAdj.source === noAdj.source && yesAdj.sourceKind === noAdj.sourceKind && yesAdj.minutes === noAdj.minutes, 'adjustment 不改原 minutes/source/sourceKind（证据轴不污染）');

  // userId 隔离：B 用户自己的样本再快也不影响 A；未打标旧 leg 默认也不混入严格模式
  const mixed = [
    ...Array.from({ length: 6 }, () => uLeg({ actualMinutes: 10, userId: 'userB' })), // B 走得快（10 分钟 vs 计划 20）
    ...Array.from({ length: 4 }, () => uLeg({ actualMinutes: 24, userId: 'userA' })), // A 走得慢（24 分钟）
    uLeg({ userId: undefined }), // 无 userId 旧 leg
  ];
  const onlyA = buildHistory(mixed, { userId: 'userA' });
  assert(onlyA.get('A>B:walk') && onlyA.get('A>B:walk').n === 4, 'userId=userA 只统计 A 的样本（不含 B 与未打标 leg）');
  const aEval = estimateLeg(pA, pB, { prior: onlyA });
  assert(aEval.adjustment.ratio > 1, 'A 的先验体现 A 走得更慢而不是 B 的速度');

  // 方向保留与 metro/transit 归一：A→B 与 B→A 不同键；estimateLeg mode='metro' 能命中 recorded 'transit'
  assert(legKey({ fromPlaceId: 'A', toPlaceId: 'B', mode: 'metro' }) === legKey({ fromPlaceId: 'A', toPlaceId: 'B', mode: 'transit' }), 'metro/transit 归一到同一桶');
  assert(legKey({ fromPlaceId: 'A', toPlaceId: 'B', mode: 'walk' }) !== legKey({ fromPlaceId: 'B', toPlaceId: 'A', mode: 'walk' }), 'A→B 与 B→A 方向键不同');

  // 极端快慢截断上限 [0.6,1.8]、中位数抗离群、缺字段旧 leg 跳过
  const fast = buildHistory(Array.from({ length: 12 }, () => uLeg({ actualMinutes: 1 })), { userId: 'userA' }).get('A>B:walk');
  assert(fast.effective >= 0.6 && fast.effective <= 1.0, '极快样本 effective 不低于 0.6 且向 1 收缩');
  const slow = buildHistory(Array.from({ length: 20 }, () => uLeg({ actualMinutes: 500 })), { userId: 'userA' }).get('A>B:walk');
  assert(slow.effective <= 1.8 + 1e-9, '极慢样本 effective 封顶 1.8');
  const outlier = buildHistory([uLeg({ actualMinutes: 22 }), uLeg({ actualMinutes: 22 }), uLeg({ actualMinutes: 24 }), uLeg({ actualMinutes: 22 }), uLeg({ actualMinutes: 200 })], { userId: 'userA' }).get('A>B:walk');
  assert(Math.abs(outlier.ratio - 1.1) < 1e-9, '中位数抗离群（ratio=1.1）');
  const legacySkip = buildHistory([uLeg({ fromPlaceId: '' }), uLeg({ planBasis: 'unknown' }), uLeg({ plannedMinutes: null })], { userId: 'userA' });
  assert(legacySkip.size === 0, '缺点位对/planBasis unknown/缺计划分钟的 leg 不聚合');
  assert(adjustLeg({ minutes: 0, source: 'estimate' }, s5).adjustment === undefined, '0 分钟同点不调整');

  // evaluateDay 显式传 prior 时使用 minutesAdjusted 排程且统计包含调整，但不改 evidence source
  const farA = { id: 'A', lat: 55.7500, lon: 37.6000 }, farB = { id: 'B', lat: 55.7600, lon: 37.6100 };
  const legSlow = buildHistory(Array.from({ length: 6 }, () => uLeg({ actualMinutes: 40 })), { userId: 'userA' });
  const baseDay = evaluateDay({ day: { id: 'd1', date: '' }, items: [it('i1', 'A', { estimatedDuration: 60, order: 0 }), it('i2', 'B', { estimatedDuration: 60, order: 1 })], places: new Map([['A', farA], ['B', farB]]) });
  const priorDay = evaluateDay({ day: { id: 'd1', date: '' }, items: [it('i1', 'A', { estimatedDuration: 60, order: 0 }), it('i2', 'B', { estimatedDuration: 60, order: 1 })], places: new Map([['A', farA], ['B', farB]]), options: { prior: legSlow } });
  assert(priorDay.timeline[1].transitMinutes >= baseDay.timeline[1].transitMinutes, 'priorDay 第二站通行分钟使用调整值');
}

if (bad)
if (bad) { console.error(`\n${bad} 项可行性测试失败`); process.exit(1); }
console.log('\n可行性引擎质量门通过');
