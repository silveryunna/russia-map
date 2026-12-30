// 点位字段通用格式化（纯函数，零 DOM/storage/时钟；详情卡、列表与测试共用）
// 铁律：unknown / 空值绝不伪装成「全天开放」或「免费」；无法解析时返回 ''。
const WEEKDAY_CN = { Mo: '周一', Tu: '周二', We: '周三', Th: '周四', Fr: '周五', Sa: '周六', Su: '周日' };

function parseDaySet(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const out = new Set();
  const keys = Object.keys(WEEKDAY_CN);
  for (const part of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (part.includes('-')) {
      const [a, b] = part.split('-').map((s) => s.trim());
      const i1 = keys.indexOf(a), i2 = keys.indexOf(b);
      if (i1 >= 0 && i2 >= 0) for (let i = i1; i <= i2; i++) out.add(keys[i]);
    } else if (WEEKDAY_CN[part]) out.add(part);
  }
  return out;
}

function daysBriefLabel(daysSet) {
  if (!daysSet || !daysSet.size) return '';
  const keys = Object.keys(WEEKDAY_CN);
  if (daysSet.size === 7) return '';
  const ordered = keys.filter((k) => daysSet.has(k));
  if (ordered.length >= 3) {
    const firstIdx = keys.indexOf(ordered[0]), lastIdx = keys.indexOf(ordered[ordered.length - 1]);
    if (lastIdx - firstIdx + 1 === ordered.length) return WEEKDAY_CN[ordered[0]] + '至' + WEEKDAY_CN[ordered[ordered.length - 1]];
  }
  return ordered.map((k) => WEEKDAY_CN[k]).join('、');
}

function hhmm(v) { return typeof v === 'string' && /^\d{1,2}:\d{2}$/.test(v) ? v : ''; }

export function formatOpenCalendarBrief(cal) {
  if (!cal || typeof cal !== 'object' || Array.isArray(cal)) return '';
  if (cal.alwaysOpen === true) return '全天开放';
  const open = hhmm(cal.open), close = hhmm(cal.close);
  if (!open || !close) return '';
  const cross = cal.crossDay === true ? '（次日）' : '';
  const s = open + '–' + close + cross;
  const closedSet = parseDaySet(cal.closed);
  const openSet = parseDaySet(cal.days || 'Mo-Su');
  const effectiveDays = openSet ? new Set(openSet) : null;
  if (closedSet && effectiveDays) for (const d of closedSet) effectiveDays.delete(d);
  const dLabel = daysBriefLabel(effectiveDays);
  let weeklyExtra = '';
  if (cal.weekly && typeof cal.weekly === 'object') {
    const shortList = [];
    for (const [wd, w] of Object.entries(cal.weekly).slice(0, 2)) {
      if (!WEEKDAY_CN[wd] || !w || typeof w !== 'object') continue;
      const wo = hhmm(w.open) || open, wc = hhmm(w.close) || close;
      if (wo !== open || wc !== close) shortList.push(WEEKDAY_CN[wd] + ' ' + wo + '–' + wc + (cal.crossDay && wc < wo ? '（次日）' : ''));
    }
    if (shortList.length) weeklyExtra = '；' + shortList.join('，');
  }
  return (dLabel ? dLabel + ' ' : '每日 ') + s + weeklyExtra;
}

/** 开放时段展示文本与是否未核实：p.hours 字符串优先，其次结构化 openCalendar，再次显式 unknown 提示 */
export function formatHoursText(point = {}) {
  if (typeof point.hours === 'string' && point.hours.trim()) return { text: point.hours.trim(), unknown: false };
  const b = formatOpenCalendarBrief(point.openCalendar);
  if (b) return { text: b, unknown: false };
  return { text: '未核实（建议查官网）', unknown: true };
}

export function formatTicketText(point = {}) {
  const t = typeof point.ticket === 'string' ? point.ticket.trim() : '';
  if (!t || t === 'unknown') return { text: '', known: false };
  return { text: t, known: true };
}

export function formatDurationText(point = {}) {
  const d = point.estimatedDuration;
  if (Number.isInteger(d) && d > 0) return `建议停留约 ${d} 分钟`;
  return '';
}

export function formatCoordsConfidence(point = {}) {
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return { text: '待核坐标', pending: true };
  const c = point.confidence === undefined || point.confidence === null ? 100 : Number(point.confidence);
  const label = c === 75 ? '坐标待核' : (c === 0 ? '坐标未通过' : '坐标已核实');
  return { text: `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}（${label}）`, pending: c !== 100, shortCoord: `${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}` };
}
