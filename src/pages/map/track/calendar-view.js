// 跑步日历与每日轨迹回顾面板（懒加载分包；游客纯本机，成员本机优先 + 后台从云端补拉缺失轨迹）
// 视觉与可访问性约束：全部颜色走 CSS 变量与 color-mix（JS 内零 hex），图标/按钮纯中文文字，DOM 文本一律 textContent。
import { dailyActivitySummary, computeStreak, dayKeyFromMs } from '../../../domain/track/daily.js';
import { buildMonthCalendar, monthTotals, sessionsForDayKey, shiftMonth } from '../../../domain/track/calendar.js';
import { segmentsBoundingBox } from '../../../domain/track/geo.js';
import { sessionWithPrivacyView } from '../../../domain/track/privacy.js';
import { openLocalTrackStore, privacyZonesStorageKey } from '../../../client/storage/track-store.js';
import { createMemberTrackSync } from '../../../client/storage/track-sync-coordinator.js';
import { createTrackApi } from '../../../client/api/modules/tracks.js';
import { readUser } from '../../../shared/auth-session.js';
import { createTrackLayerPlugin } from './track-layer.js';
import { mountReplayBar } from './replay-bar.js';

const BTN = 'font-size:12px;padding:4px 8px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text-1);cursor:pointer;';
const ACCENT_BG = ['var(--surface-sunken)', 'color-mix(in srgb, var(--accent) 16%, var(--surface-sunken))', 'color-mix(in srgb, var(--accent) 28%, var(--surface-sunken))', 'color-mix(in srgb, var(--accent) 42%, var(--surface-sunken))', 'color-mix(in srgb, var(--accent) 56%, var(--surface-sunken))'];

function el(tag, css = '', text = undefined) {
  const n = document.createElement(tag);
  if (css) n.style.cssText = css;
  if (text !== undefined) n.textContent = text;
  return n;
}

function fmtDuration(ms) {
  const sec = Math.max(0, Math.round((ms || 0) / 1000));
  const m = Math.floor(sec / 60), h = Math.floor(m / 60);
  return h > 0 ? `${h} 小时 ${m % 60} 分` : `${m} 分 ${sec % 60} 秒`;
}

export function mountTrackCalendarPanel({ map, LRef, host, onClose }) {
  const user = readUser();
  const userId = user && user.id ? user.id : null;
  const isMember = !!userId;
  const offsetMin = -new Date().getTimezoneOffset(); // 与工具箱每日摘要同口径：本机时区偏移分钟
  let disposed = false;
  let store = null;
  let sessions = [];
  let zones = [];

  try {
    const raw = JSON.parse(localStorage.getItem(privacyZonesStorageKey(userId)) || 'null');
    zones = Array.isArray(raw?.zones) ? raw.zones : [];
  } catch { zones = []; }

  const nowDate = new Date();
  const todayKey = dayKeyFromMs(nowDate.getTime(), offsetMin) || nowDate.toISOString().slice(0, 10);
  let viewYear = Number(todayKey.slice(0, 4));
  let viewMonth = Number(todayKey.slice(5, 7));
  let selectedKey = todayKey;

  const layer = createTrackLayerPlugin({ LRef, map });
  let activeReplay = null;

  const root = el('div', 'font:12px system-ui;background:var(--surface);color:var(--text-1);border:1px solid var(--border);border-radius:10px;box-shadow:var(--e2);padding:10px;display:flex;flex-direction:column;gap:7px;');
  root.setAttribute('data-cal-root', '1');
  root.setAttribute('data-cal-drawn-sessions', '0');
  root.setAttribute('data-cal-drawn-lines', '0');

  const head = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:8px;');
  head.appendChild(el('div', 'font-weight:700;font-size:13px;', '跑步日历与每日回顾'));
  const closeBtn = el('button', BTN, '收起');
  closeBtn.type = 'button';
  closeBtn.setAttribute('data-cal-close', '1');
  closeBtn.addEventListener('click', () => { if (typeof onClose === 'function') onClose(); });
  head.appendChild(closeBtn);
  root.appendChild(head);

  const subEl = el('div', 'font-size:11px;color:var(--text-2);line-height:1.45;', isMember ? '成员模式：本机轨迹即时展示，后台自动从云端补拉缺失轨迹。' : '游客模式：仅读取本机浏览器里的轨迹数据，全程零上传。');
  root.appendChild(subEl);

  const streakEl = el('div', 'font-size:11px;color:var(--text-2);background:var(--surface-sunken);border-radius:6px;padding:5px 7px;line-height:1.45;');
  streakEl.setAttribute('data-cal-streak', '1');
  root.appendChild(streakEl);

  // 月份切换条
  const navRow = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:4px;');
  const prevBtn = el('button', BTN, '上月'); prevBtn.type = 'button'; prevBtn.setAttribute('data-cal-prev', '1');
  const nextBtn = el('button', BTN, '下月'); nextBtn.type = 'button'; nextBtn.setAttribute('data-cal-next', '1');
  const monthLabel = el('div', 'font-weight:700;font-size:12px;', '');
  monthLabel.setAttribute('data-cal-month-label', '1');
  const midWrap = el('div', 'display:flex;flex-direction:column;align-items:center;gap:2px;');
  midWrap.appendChild(monthLabel);
  const curMonthBtn = el('button', 'font-size:11px;padding:1px 6px;border:1px solid var(--border);border-radius:5px;background:var(--surface);color:var(--text-2);cursor:pointer;', '回到本月');
  curMonthBtn.type = 'button'; curMonthBtn.setAttribute('data-cal-today-btn', '1');
  midWrap.appendChild(curMonthBtn);
  navRow.appendChild(prevBtn); navRow.appendChild(midWrap); navRow.appendChild(nextBtn);
  root.appendChild(navRow);

  const monthSumEl = el('div', 'font-size:11px;color:var(--text-2);', '');
  monthSumEl.setAttribute('data-cal-month-sum', '1');
  root.appendChild(monthSumEl);

  // 星期表头
  const grid = el('div', 'display:flex;flex-direction:column;gap:3px;');
  grid.setAttribute('data-cal-grid', '1');
  const wkRow = el('div', 'display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px;text-align:center;font-size:11px;color:var(--text-3);');
  for (const w of ['一', '二', '三', '四', '五', '六', '日']) wkRow.appendChild(el('div', '', w));
  grid.appendChild(wkRow);
  root.appendChild(grid);

  // 图例行
  const legend = el('div', 'display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--text-3);');
  const lgLeft = el('div', 'display:flex;align-items:center;gap:4px;', '日里程热力');
  const lgRight = el('div', 'display:flex;align-items:center;gap:3px;');
  lgRight.appendChild(el('span', '', '少'));
  for (let lv = 0; lv < 5; lv++) lgRight.appendChild(el('span', `display:inline-block;width:10px;height:10px;border-radius:2px;background:${ACCENT_BG[lv]};border:1px solid var(--border);`));
  lgRight.appendChild(el('span', '', '多'));
  legend.appendChild(lgLeft); legend.appendChild(lgRight);
  root.appendChild(legend);

  const detailEl = el('div', 'border-top:1px solid var(--border);padding-top:7px;display:flex;flex-direction:column;gap:6px;');
  detailEl.setAttribute('data-cal-detail', '1');
  root.appendChild(detailEl);

  const footEl = el('div', 'font-size:11px;color:var(--text-3);line-height:1.4;', '');
  root.appendChild(footEl);

  host.innerHTML = '';
  host.appendChild(root);

  const viewOf = (s) => (zones.length ? sessionWithPrivacyView(s, zones) : s);

  function stopReplay() {
    if (activeReplay) { try { activeReplay.destroy(); } catch { /* 已销毁 */ } activeReplay = null; }
  }

  function startReplayOf(s) {
    stopReplay();
    mapViewUpsert(s);
    activeReplay = mountReplayBar({ map, LRef, session: viewOf(s), onClose: () => { activeReplay = null; } });
  }

  function mapViewUpsert(s) {
    layer.upsertSession(viewOf(s));
  }

  function showDayOnMap(daySessions) {
    layer.clear();
    for (const s of daySessions) mapViewUpsert(s);
    if (daySessions.length) {
      const bbox = segmentsBoundingBox(daySessions.flatMap((s) => s.segments || []));
      if (bbox) map.fitBounds([[bbox.minLat, bbox.minLon], [bbox.maxLat, bbox.maxLon]], { padding: [48, 48], maxZoom: 16 });
    }

    root.setAttribute('data-cal-drawn-sessions', String(daySessions.length));
    root.setAttribute('data-cal-drawn-lines', String(layer.stats().polylines));
  }

  function selectDay(k, { moveMap = true } = {}) {
    selectedKey = k;
    if (moveMap) showDayOnMap(sessionsForDayKey(sessions, k, offsetMin));
    renderAll();
  }

  function renderAll() {
    const ds = dailyActivitySummary(sessions, { utcOffsetMinutes: offsetMin });
    const streak = computeStreak(ds.activeDateKeys, { todayKey });
    streakEl.textContent = `当前连续 ${streak.currentStreakDays} 天 · 最长 ${streak.longestStreakDays} 天 · 累计运动 ${streak.totalActiveDays} 天`
      + (ds.undatedDistanceM > 1 ? `（另有 ${(ds.undatedDistanceM / 1000).toFixed(2)} km 无时间路线未归入日历日）` : '');
    monthLabel.textContent = `${viewYear} 年 ${viewMonth} 月`;
    const mt = monthTotals(ds.days, viewYear, viewMonth);
    monthSumEl.textContent = `本月跑量 ${(mt.distanceM / 1000).toFixed(2)} km · 运动 ${mt.activeDays} 天 · 移动 ${fmtDuration(mt.movingMs)}`;

    // 重绘日历格（保留星期表头）
    while (grid.children.length > 1) grid.removeChild(grid.lastChild);
    const cal = buildMonthCalendar({ year: viewYear, month: viewMonth, days: ds.days, todayKey, selectedKey });
    for (const week of cal.weeks) {
      const wrow = el('div', 'display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px;');
      for (const c of week) {
        const border = c.isSelected ? '2px solid var(--accent)' : (c.isToday ? '1px dashed var(--accent)' : '1px solid var(--border)');
        const cell = el('button', `min-width:0;height:42px;padding:2px 1px;border:${border};border-radius:6px;background:${ACCENT_BG[c.level]};color:var(--text-1);display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.15;cursor:${c.inMonth ? 'pointer' : 'default'};${c.inMonth ? '' : 'opacity:0.32;'}`);
        cell.type = 'button';
        cell.disabled = !c.inMonth;
        cell.setAttribute('data-cal-day', c.dateKey);
        cell.setAttribute('data-cal-level', String(c.level));
        if (c.isToday) cell.setAttribute('data-cal-is-today', '1');
        cell.title = `${c.dateKey} · ${c.inMonth && c.distanceM > 0 ? `${(c.distanceM / 1000).toFixed(2)} km` : '无跑步记录'}`;
        cell.appendChild(el('span', `font-size:12px;${c.isSelected || c.isToday ? 'font-weight:700;' : ''}`, String(c.dayOfMonth)));
        cell.appendChild(el('span', 'font-size:11px;color:var(--text-2);', c.inMonth && c.distanceM >= 50 ? (c.distanceM / 1000).toFixed(1) : ''));
        if (c.inMonth) cell.addEventListener('click', (ev) => { ev.stopPropagation(); selectDay(c.dateKey); });
        wrow.appendChild(cell);
      }
      grid.appendChild(wrow);
    }

    // 选中日详情
    detailEl.innerHTML = '';
    const dayInfo = ds.days[selectedKey];
    const daySessions = sessionsForDayKey(sessions, selectedKey, offsetMin);
    const topRow = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:6px;');
    topRow.appendChild(el('div', 'font-weight:700;font-size:12px;', selectedKey));
    topRow.appendChild(el('div', 'font-size:11px;color:var(--text-2);', dayInfo ? `${(dayInfo.distanceM / 1000).toFixed(2)} km · ${fmtDuration(dayInfo.movingMs)}` : '无跑步'));
    detailEl.appendChild(topRow);

    if (!daySessions.length) {
      detailEl.appendChild(el('div', 'font-size:11px;color:var(--text-3);', '这一天没有计时跑步记录。点击色块日期可在地图上查看当天全部轨迹并回放。'));
    } else {
      detailEl.appendChild(el('div', 'font-size:11px;color:var(--text-3);', `已在地图显示当天 ${daySessions.length} 条相关轨迹（已按本机隐私区预览规则裁剪）：`));
      for (const s of daySessions.slice(0, 5)) {
        const row = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:5px;border:1px solid var(--border);border-radius:6px;padding:4px 6px;');
        const name = el('span', 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;', s.title || '轨迹');
        name.title = s.title || '';
        const btns = el('div', 'display:flex;gap:4px;flex-shrink:0;');
        const bFocus = el('button', 'font-size:11px;padding:2px 6px;border:1px solid var(--border);border-radius:5px;background:var(--surface);color:var(--text-1);cursor:pointer;', '定位');
        bFocus.type = 'button';
        bFocus.addEventListener('click', (ev) => { ev.stopPropagation(); layer.focusSession(s.id); });
        const bReplay = el('button', 'font-size:11px;padding:2px 6px;border:0;border-radius:5px;background:var(--accent);color:var(--surface);cursor:pointer;', '回放');
        bReplay.type = 'button';
        bReplay.setAttribute('data-cal-replay', s.id);
        bReplay.addEventListener('click', (ev) => { ev.stopPropagation(); startReplayOf(s); });
        btns.appendChild(bFocus); btns.appendChild(bReplay);
        row.appendChild(name); row.appendChild(btns);
        detailEl.appendChild(row);
      }
      if (daySessions.length > 5) detailEl.appendChild(el('div', 'font-size:11px;color:var(--text-3);', `另有 ${daySessions.length - 5} 条当天轨迹已一并在地图上显示。`));
    }

    const tzSign = offsetMin >= 0 ? '+' : '-';
    footEl.textContent = `按本机时区 UTC${tzSign}${Math.abs(offsetMin) / 60} 切分跨午夜跑量；里程按相邻有效时间点连线计算。当前本机共 ${sessions.length} 条轨迹。`;
  }

  prevBtn.addEventListener('click', (ev) => { ev.stopPropagation(); const n = shiftMonth(viewYear, viewMonth, -1); viewYear = n.year; viewMonth = n.month; renderAll(); });
  nextBtn.addEventListener('click', (ev) => { ev.stopPropagation(); const n = shiftMonth(viewYear, viewMonth, 1); viewYear = n.year; viewMonth = n.month; renderAll(); });
  curMonthBtn.addEventListener('click', (ev) => { ev.stopPropagation(); viewYear = Number(todayKey.slice(0, 4)); viewMonth = Number(todayKey.slice(5, 7)); selectDay(todayKey); });

  renderAll();
  openLocalTrackStore({ userId }).then(async (st) => {
    if (disposed) return;
    store = st;
    sessions = (await st.listSessions()).filter((s) => s && s.schemaVersion);
    // 若当前月无记录但最近有活跃日，自动跳转到最近运动所在月并选中，让首次打开就有内容可看
    const ds = dailyActivitySummary(sessions, { utcOffsetMinutes: offsetMin });
    const lastKey = ds.activeDateKeys[ds.activeDateKeys.length - 1];
    if (lastKey && !ds.days[todayKey]) {
      viewYear = Number(lastKey.slice(0, 4)); viewMonth = Number(lastKey.slice(5, 7)); selectedKey = lastKey;
      showDayOnMap(sessionsForDayKey(sessions, selectedKey, offsetMin));
    } else if (ds.days[todayKey]) {
      showDayOnMap(sessionsForDayKey(sessions, selectedKey, offsetMin));
    }
    renderAll();

    if (isMember && !st.degraded) {
      const sync = createMemberTrackSync({ userId, localStore: store, api: createTrackApi() });
      subEl.textContent = '成员模式：正在后台从云端私有库核对并补拉缺失轨迹…';
      try {
        const r = await sync.pullFromCloud();
        if (disposed) return;
        if (r.pulled > 0) {
          sessions = (await store.listSessions()).filter((s) => s && s.schemaVersion);
          renderAll();
          subEl.textContent = `成员模式：已从云端补拉 ${r.pulled} 条轨迹并更新日历（数据仅存你的私有库）。`;
        } else {
          subEl.textContent = r.offline ? '成员模式：云端暂不可达，当前展示本机已保存轨迹（联网后可再打开补拉）。' : '成员模式：本机与云端私有轨迹库已核对一致。';
        }
      } catch {
        if (!disposed) subEl.textContent = '成员模式：云端核对暂未完成，当前展示本机已保存轨迹。';
      }
    }
  }).catch(() => { subEl.textContent = '本机轨迹库读取失败，请稍后重试。'; });

  return {
    getStats: () => ({ sessions: sessions.length, selectedKey, viewYear, viewMonth }),
    destroy: () => {
      disposed = true;
      stopReplay();
      try { layer.destroy(); } catch { /* 图层已清理 */ }
      root.remove();
    },
  };
}
