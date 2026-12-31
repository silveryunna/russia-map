import { buildHistory, formatHint } from '../domain/trip/history-prior.js';
import { readUser } from '../shared/auth-session.js';
import '../shared/base.css';
import './today.css';
import { createMemoryDriver, openTripStore } from '../client/storage/trip-store.js';
import { openLocalDatabase } from '../client/storage/local-db.js';
import { initDataSafety } from '../shared/data-safety.js';
import { completeItem, dayExecution, executionReport, nearestDay, recordArrival, skipItem, verificationTasks } from '../domain/trip/execution.js';
import { pointDigest, tripChecklistMarkdown, tripToGeoJSON, tripToGPX, tripToKML } from '../domain/trip/offline.js';
import { indexTransitMatrix } from '../domain/plan/transit-matrix.js';
import { formatMinutesCrossDay } from '../domain/plan/feasibility.js';
import { loadRegions, isPointVisible } from '../shared/regions.js';
import { loadFactLedger, indexFacts } from '../domain/plan/facts.js';
import { planOfflineTileItems, packingOptionsForPersistence, TRIP_TILE_SOURCE_IDS, TRIP_TILE_SOURCE_LABELS } from '../domain/offline-tiles.js';
import { requestPersistence } from '../shared/storage-health.js';
import { download } from '../shared/download.js';
import { isNativeApp, scheduleTodayReminders, minutesToHHMM } from '../shared/native-bridge.js';
import { getPlaceDirectory } from '../shared/place-directory.js';
import { createTripManager } from './today/trip-manager.js';
import { pickDefaultTodayTrip } from '../domain/trip/today-pick.js';
import { hasNativeOfflineKit, openOfflineMapManager, startOfflinePack } from '../client/offline/native-offline-service.js';
import { getTileStore } from '../client/offline/tile-store.js';
import { makeTileKey } from '../domain/offline/tile-store-port.js';

export function mountTodayPage(el = null, ctx = {}) {
  let disposed = false;
  const _cleanups = [];
  const _timers = new Set();
  const _listen = (t, type, fn, opts) => {
    if (t && typeof t.addEventListener === 'function') {
      t.addEventListener(type, fn, opts);
      _cleanups.push(() => { try { t.removeEventListener(type, fn, opts); } catch { /* ignore */ } });
    }
  };
  const _setInterval = (fn, ms) => { const id = setInterval(fn, ms); _timers.add(id); return id; };
  const _trackSub = (obj, method, ...args) => {
    if (!obj || typeof obj[method] !== 'function') return null;
    const u = obj[method](...args);
    if (typeof u === 'function') _cleanups.push(u);
    return u;
  };
  const _trackedShortcuts = (actions) => { const stop = installShortcuts(actions); if (typeof stop === 'function') _cleanups.push(stop); return stop; };
  const _trackedShareBtn = (opts) => { const b = mountShareButton(opts); if (b) _cleanups.push(() => { if (b.parentNode) b.parentNode.removeChild(b); }); return b; };

  // 今日执行（M1）：行中看今天——当前/下一项、缓冲、到达/完成/跳过、核验任务、变更日志、离线包。
  // 全部读写走 Trip store（IndexedDB），天然离线可用；跨标签页变更经 BroadcastChannel 自动刷新。

  const $app = el || document.getElementById('today-app');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pad = n => String(n).padStart(2, '0');
  const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const localNowMinutes = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const localNowHHMM = () => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fmtClock = ts => { const d = new Date(ts); return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const fmtBuffer = m => {
    const sign = m < 0 ? '−' : '';
    const abs = Math.abs(m);
    return abs >= 60 ? `${sign}${Math.floor(abs / 60)}h${abs % 60 ? pad(abs % 60) : ''}` : `${sign}${abs}m`;
  };

  const STRUCT_LABEL = {
    empty: '今天没有排程条目',
    feasible: '✅ 结构可行，证据充分',
    conditional: '⚠️ 条件式可排（仍有待核事实或估算段）',
    unmodeled: '⚠️ 含长途未建模段（需自行安排航班/长距离交通）',
    infeasible: '⛔ 存在硬冲突，建议回编辑器调整',
  };
  const KIND_ICON = {
    generate: '🛠', edit: '✏️', reorder: '🔀', move: '📦', resize: '⏱', trim: '✂️', repair: '🧰',
    replace: '🔁', complete: '✅', skip: '⏭', arrive: '📍', undo: '↶', import: '📥', note: '📝',
  };

  let store = null;
  let routes = [];
  let tripManager = null;
  let storeWarn = '';
  let pointsById = new Map();
  let regionIndex = null;  // 板块开关：已存在行程条目保留，只做提示；不允许新增隐藏板块点位
  let matrix = null;
  let trips = [];
  let current = null;
  let dayIndex = 0;
  let visits = [];
  let events = [];
  let legs = [];
  let clockTimer = null;

  function toast(msg) {
    let el = document.querySelector('.td-toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'td-toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // 跨日跨板块：今天从别的板块进入时，只标"长途未建模"，不编造时长（与计划页同一口径）
  function dayRegionOf(d) {
    if (!d) return '';
    for (const it of d.items) {
      if (it.type === 'note' || it.type === 'task' || it.plannedStatus === 'skipped') continue;
      const p = it.refId ? pointsById.get(it.refId) : null;
      if (p && typeof p.region === 'string' && p.region) return p.region;
    }
    return '';
  }
  function entryRegionFor(i) {
    const cur = dayRegionOf(current.days[i]);
    if (!cur) return '';
    for (let k = i - 1; k >= 0; k -= 1) {
      const prev = dayRegionOf(current.days[k]);
      if (prev) return prev === cur ? '' : prev;
    }
    return '';
  }

  let factIndex = new Map();
  let historyPrior = new Map();
  async function refreshHistoryPrior() {
    if (!store) { historyPrior = new Map(); return; }
    const allLegs = await store.listLegs().catch(() => []);
    historyPrior = buildHistory(allLegs, { userId: (readUser() || {}).id || 'guest', allowUntaggedUser: true });
  }
  function evalOptions(day) {
    return {
      start: day.startTime, end: day.endTime, transportMode: day.transportMode || 'transit', matrix, prior: historyPrior,
      entryRegion: entryRegionFor(dayIndex), regionNames: regionNamesMap(),
    };
  }
  function regionNamesMap() {
    const out = {};
    if (regionIndex && regionIndex.byId) for (const [id, r] of regionIndex.byId) out[id] = r.name || id;
    return out;
  }

  function executionState() {
    const day = current.days[dayIndex];
    return {
      day,
      state: dayExecution({
        trip: current, day, visits, places: pointsById,
        options: evalOptions(day), nowMinutes: localNowMinutes(),
      }),
    };
  }

  function pointOf(row) {
    return row.item && row.item.refId ? pointsById.get(row.item.refId) : null;
  }

  function navUrl(point) {
    if (!point || !Number.isFinite(point.lat)) return '';
    return `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lon}#map=18/${point.lat}/${point.lon}`;
  }

  const rowName = row => (pointOf(row)?.name) || row.item?.placeNameSnapshot || row.name || '未命名';

  function rowFlags(row) {
    const flags = [];
    if (row.calendar === 'unknown' && row.placeId) flags.push('<span class="td-flag unknown">开放时间待核</span>');
    if (row.unmodeled) flags.push('<span class="td-flag estimate">✈️ 长途未建模（需自行安排航班/长距离交通）</span>');
    if (row.transitSourceKind === 'model-estimate' && row.transitMinutes > 0) flags.push('<span class="td-flag estimate">交通为估算</span>');
    if (row.transitSourceKind === 'third-party-route') flags.push('<span class="td-flag">第三方路线</span>');
    if (row.legAdjustment) flags.push(`<span class="td-flag">${esc(formatHint({ active: true, effective: row.legAdjustment.ratio, n: row.legAdjustment.sampleCount }))}</span>`);
    const pt = row.placeId ? pointsById.get(row.placeId) : null;
    if (pt && !isPointVisible(pt, regionIndex)) flags.push('<span class="td-flag">⛔ 该点位所在板块已隐藏</span>');
    return flags.join('');
  }

  /* ---------- 渲染 ---------- */
  function render() {
    if (!current) { renderPicker(); return; }
    const { day, state } = executionState();
    const { rows, current: cur, next, bufferMinutes, progress, result } = state;
    const structural = result.structural;
    const verdictCls = structural === 'infeasible' ? 'is-bad' : structural === 'conditional' || structural === 'unmodeled' ? 'is-warn' : '';

    const nowRow = cur || next || (progress.pending > 0 ? rows.find(r => r.status === 'pending') : null);
    const bufferHtml = Number.isFinite(bufferMinutes)
      ? `<span class="td-buffer ${bufferMinutes < 10 ? 'tight' : 'ok'}">${bufferMinutes < 0 ? `已吃紧 ${fmtBuffer(bufferMinutes)}` : `还可缓冲 ${fmtBuffer(bufferMinutes)}`}</span>`
      : '';

    $app.innerHTML = `
      ${storeWarn ? `<div class="td-card td-emergency">⚠️ ${esc(storeWarn)}</div>` : ''}
      <div class="td-toolbar">
        <select id="td-trip">${trips.map(t => `<option value="${esc(t.id)}" ${t.id === current.id ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select>
        <select id="td-day">${current.days.map((d, i) => `<option value="${i}" ${i === dayIndex ? 'selected' : ''}>第 ${i + 1} 天${d.date ? ` ${d.date}` : ''}</option>`).join('')}</select>
        <button type="button" class="td-btn" id="td-new-trip">新建</button>
        <button type="button" class="td-btn" id="td-manage-trip">管理</button>
      </div>

      <div class="td-card">
        <div class="td-progress">
          <span>✅ 完成 ${progress.done}</span>
          <span>⏭ 跳过 ${progress.skipped}</span>
          <span>⏳ 待办 ${progress.pending}</span>
          ${bufferHtml}
        </div>
        <div class="td-verdict ${verdictCls}">${esc(STRUCT_LABEL[structural] || structural)}</div>
        ${result.stats && result.stats.unknownHours ? `<div class="td-muted">${result.stats.unknownHours} 处开放时间待核</div>` : ''}
      </div>

      ${nowRow ? `
      <div class="td-card td-now">
        <div class="td-label">${cur ? '正在进行' : (next ? '下一项' : '计划时间已过 · 可补完成')}</div>
        <div class="td-name">${esc(rowName(nowRow))}</div>
        <div class="td-time">${Number.isFinite(nowRow.arrive) ? `${formatMinutesCrossDay(nowRow.arrive)}–${formatMinutesCrossDay(nowRow.end)}` : '时间待定'} · 停留 ${nowRow.duration ?? '—'} 分钟${nowRow.transitMinutes ? ` · 路上约 ${nowRow.transitMinutes} 分钟` : ''}</div>
        <div>${rowFlags(nowRow)}</div>
        <div class="td-actions">
          <button class="td-btn primary" data-act="done" data-id="${esc(nowRow.itemId)}">✅ 完成</button>
          ${!cur ? `<button class="td-btn" data-act="arrive" data-id="${esc(nowRow.itemId)}">📍 到达打卡</button>` : ''}
          <button class="td-btn warn" data-act="skip" data-id="${esc(nowRow.itemId)}">⏭ 跳过</button>
          ${navUrl(pointOf(nowRow)) ? `<a class="td-btn" href="${navUrl(pointOf(nowRow))}" target="_blank" rel="noopener">🧭 导航</a>` : ''}
        </div>
      </div>` : `
      <div class="td-card"><h2>今天全部完成</h2><div class="td-muted">没有待办项了，好好休息。</div></div>`}

      <div class="td-card">
        <h2>📋 今天的时间表</h2>
        ${rows.length ? rows.map(row => renderRow(row, cur)).join('') : '<div class="td-muted">（空）</div>'}
      </div>

      ${day.note ? `<div class="td-card td-emergency">💡 ${esc(day.note)}</div>` : ''}
      ${current.notes ? `<div class="td-card td-emergency">🚨 ${esc(current.notes)}</div>` : ''}

      ${renderTasks()}
      ${renderEvents()}
      ${renderReport()}
      ${renderOffline()}
    `;
    bind();
  }

  function renderRow(row, cur) {
    const statusCls = row.status === 'done' ? 'is-done' : row.status === 'skipped' ? 'is-skipped' : '';
    const currentCls = cur && cur.itemId === row.itemId ? 'is-current' : '';
    const unscheduled = row.unscheduled ? 'is-unscheduled' : '';
    const time = Number.isFinite(row.arrive) ? `${formatMinutesCrossDay(row.arrive)}<br>${formatMinutesCrossDay(row.end)}` : '待定';
    const icon = row.status === 'done' ? '✅' : row.status === 'skipped' ? '⏭' : row.item?.type === 'meal' ? '🍽' : row.item?.type === 'break' ? '☕' : '📍';
    const p = pointOf(row);
    const canAct = row.status === 'pending' && row.item && (row.item.type === 'visit' || row.item.type === 'reservation' || row.item.type === 'meal' || row.item.type === 'break');
    return `
      <div class="td-row ${statusCls} ${currentCls} ${unscheduled}">
        <div class="td-time">${time}</div>
        <div class="td-body">
          <div class="td-name">${icon} ${esc(rowName(row))}</div>
          <div class="td-sub">${row.transitMinutes ? `路上约 ${row.transitMinutes} 分钟 · ` : ''}停留 ${row.duration ?? '—'} 分钟 ${rowFlags(row)}</div>
        </div>
        <div class="td-row-actions">
          ${canAct ? `<button class="td-btn" data-act="done" data-id="${esc(row.itemId)}">✅</button>
          <button class="td-btn" data-act="skip" data-id="${esc(row.itemId)}">⏭</button>` : ''}
          ${navUrl(p) ? `<a class="td-btn" href="${navUrl(p)}" target="_blank" rel="noopener">🧭</a>` : ''}
        </div>
      </div>`;
  }

  function renderTasks() {
    const tasks = verificationTasks(current, pointsById, { today: localToday(), facts: factIndex });
    if (!tasks.length) return '';
    const label = { high: '🔴', medium: '🟡', low: '⚪' };
    return `
      <div class="td-card">
        <h2>🧾 出发前核验（${tasks.length}）</h2>
        ${tasks.slice(0, 12).map(t => `<div class="td-task"><span class="td-impact">${label[t.impact] || ''}</span>${esc(t.question)}</div>`).join('')}
        ${tasks.length > 12 ? `<div class="td-muted">…共 ${tasks.length} 条，完整清单见离线包</div>` : ''}
      </div>`;
  }

  function renderEvents() {
    if (!events.length) return '';
    return `
      <div class="td-card">
        <h2>🕘 变更日志（最近 ${Math.min(events.length, 20)} 条）</h2>
        ${events.slice(0, 20).map(ev => `
          <div class="td-event"><span class="td-event-time">${fmtClock(ev.at)}</span>${KIND_ICON[ev.kind] || '•'} ${esc(ev.summary || ev.kind)}</div>`).join('')}
      </div>`;
  }

  function renderReport() {
    const report = executionReport(current, { visits, legs });
    const doneRows = report.visits.filter(r => r.status === 'visited');
    const legRows = report.legs.filter(l => Number.isFinite(l.errorMinutes));
    if (!doneRows.length && !legRows.length) return '';
    const row = r => {
      const planned = Number.isFinite(r.plannedDuration) ? r.plannedDuration : null;
      return `<div class="td-event"><span class="td-event-time">${esc(r.actualStart || '—')}–${esc(r.actualEnd || '—')}</span>✅ ${esc(r.name)}${planned !== null ? ` · 计划停留 ${planned} 分钟` : ''}</div>`;
    };
    const itemNameById = id => {
      for (const d of current.days) {
        const it = (d.items || []).find(x => x.id === id);
        if (it) return it.placeNameSnapshot || it.type || '条目';
      }
      return '';
    };
    const leg = l => {
      const e = l.errorMinutes;
      const cls = e > 5 ? 'is-bad' : '';
      const target = itemNameById(l.toItemId);
      return `<div class="td-event ${cls}"><span class="td-event-time">${e > 0 ? '+' : ''}${e} 分钟</span>🧭 ${target ? `去「${esc(target)}」` : '路上'}实际 ${l.actualMinutes} 分钟（计划 ${l.plannedMinutes ?? '—'}）${l.mode ? ` · ${esc(l.mode)}` : ''}</div>`;
    };
    return `
      <div class="td-card">
        <h2>📊 实际 vs 计划</h2>
        ${doneRows.length ? doneRows.map(row).join('') : '<div class="td-muted">（还没有完成记录）</div>'}
        ${legRows.length ? `<div class="td-muted" style="margin-top:6px">通行偏差</div>${legRows.map(leg).join('')}` : ''}
        <div class="td-muted" style="margin-top:6px">只报告、不改写原始记录；这些偏差将来会用于校准通行估算。</div>
      </div>`;
  }

  function renderOffline() {
    return `
      <div class="td-card" id="td-offline-pack">
        <h2>📦 离线包</h2>
        <div class="td-muted" style="margin-bottom:8px">全部在本机生成，飞行模式可用；数据不出这台设备。</div>
        <div class="td-actions">
          <button class="td-btn" data-dl="json">行程 JSON</button>
          <button class="td-btn" data-dl="gpx">GPX 轨迹</button>
          <button class="td-btn" data-dl="kml">KML</button>
          <button class="td-btn" data-dl="geojson">GeoJSON</button>
          <button class="td-btn" data-dl="checklist">核验清单 MD</button>
          <button class="td-btn" data-dl="digest">点位摘要 MD</button>
          ${isNativeApp() ? '<button class="td-btn" id="td-native-remind">开启今日本地提醒</button>' : ''}
        </div>
        ${isNativeApp() ? '<div id="td-remind-status" class="td-muted" style="margin-top:6px">App 内排程提醒直接存在本机系统通知，无需联网推送服务。</div>' : ''}
        ${hasNativeOfflineKit() ? `
          <div class="td-muted" style="margin-top:10px">App 离线地图（原生统一瓦片库，支持高德/腾讯/天地图/OSM/Esri 自选范围离线缓存，锁屏继续下载）：</div>
          <div class="td-actions" style="margin-top:6px">
            <button class="td-btn primary" type="button" id="td-open-native-tiles">打开离线地图与缓存表盘</button>
          </div>
          <div class="td-muted" style="margin-top:10px">一键把当前行程走廊打包进同一个原生离线库（含底图与注记，可在上方表盘查看进度与暂停）：</div>
          <div class="td-actions" style="margin-top:6px">
            <select id="td-native-tile-src" class="td-btn" aria-label="行程离线瓦片来源">${TRIP_TILE_SOURCE_IDS.map(id => `<option value="${id}"${id === defaultTileSource() ? ' selected' : ''}>${esc(TRIP_TILE_SOURCE_LABELS[id])}</option>`).join('')}</select>
            <button class="td-btn" id="td-native-pack-tiles" type="button">打包当前行程瓦片</button>
          </div>
        ` : `
          <div class="td-muted" style="margin-top:10px">行程离线地图瓦片（写入本机统一离线瓦片库 IndexedDB，天地图含中文注记层，断网后地图图层直接读取）：</div>
          <div class="td-actions" style="margin-top:6px">
            <select id="td-tile-src" class="td-btn" aria-label="离线瓦片来源">${TRIP_TILE_SOURCE_IDS.map(id => `<option value="${id}"${id === defaultTileSource() ? ' selected' : ''}>${esc(TRIP_TILE_SOURCE_LABELS[id])}</option>`).join('')}</select>
            <button class="td-btn" id="td-pack-tiles" type="button">打包行程离线地图</button>
          </div>
          <div id="td-tile-status" class="td-muted" style="margin-top:6px">点位周边与当日行程走廊一并打包入本机离线库；断网后在地图页切到对应底图即可离线查看。</div>`}
      </div>`;
  }

  // 国内点位占多数默认天地图，否则默认 OSM DE（避免国内坐标去拉境外慢源）
  function defaultTileSource() {
    const coords = tripTileCoords();
    if (!coords.length) return 'tdt';
    const cn = coords.filter(c => c.lon >= 73 && c.lon <= 135 && c.lat >= 18 && c.lat <= 54).length;
    return cn * 2 >= coords.length ? 'tdt' : 'osm-de';
  }

  function tripTileCoords() {
    if (!current || !Array.isArray(current.days)) return [];
    const out = [];
    for (const day of current.days) {
      const group = day.id || day.date || String(day.index || '');
      for (const it of day.items || []) {
        if (it.type !== 'visit' || !it.refId || it.plannedStatus === 'skipped') continue;
        const p = pointsById.get(it.refId);
        if (p && Number.isFinite(p.lat) && Number.isFinite(p.lon)) out.push({ lat: p.lat, lon: p.lon, group });
      }
    }
    return out;
  }

  let tilePacking = false;
  // 网页版：直接下载写入统一 IndexedDbTileStore（不再依赖 SW tn-trip-tiles，天地图含 cva_w 注记）
  async function doPackTiles() {
    if (tilePacking) return;
    const statusEl = document.getElementById('td-tile-status');
    const btn = document.getElementById('td-pack-tiles');
    const sel = document.getElementById('td-tile-src');
    const say = (msg) => { if (statusEl) statusEl.textContent = msg; };
    if (!current) { say('请先打开一份行程再打包。'); return; }
    const coords = tripTileCoords();
    if (!coords.length) { say('当前行程没有带坐标的点位，无法打包离线地图。'); return; }
    const store = getTileStore();
    if (!store || store.backendKind === 'memory') { say('当前环境不支持持久化离线存储（IndexedDB 不可用）。'); return; }
    tilePacking = true;
    if (btn) btn.disabled = true;
    try {
      const source = (sel && TRIP_TILE_SOURCE_IDS.includes(sel.value)) ? sel.value : defaultTileSource();
      say('正在申请持久化存储并计算瓦片清单（含注记层）…');
      const persistRes = await requestPersistence().catch(() => null);
      const opts = packingOptionsForPersistence(persistRes);
      const plan = planOfflineTileItems(coords, { source, budget: opts.budget * 2, minZoom: 6, maxZoom: opts.maxZoom });
      if (!plan.items.length) { say('未计算出可打包的瓦片。'); return; }
      const total = plan.items.length;
      let done = 0, failed = 0, idx = 0;
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const worker = async () => {
        while (idx < total) {
          if (disposed) return;
          const it = plan.items[idx++];
          try {
            const r = await fetch(it.url, { mode: 'cors' });
            if (r && r.ok) {
              const bytes = new Uint8Array(await r.arrayBuffer());
              const ok = await store.saveTileBytes(makeTileKey(it.layerKey, it.z, it.x, it.y), bytes);
              if (!ok) failed += 1;
            } else failed += 1;
          } catch { failed += 1; }
          done += 1;
          if (done % 6 === 0 || done === total) say(`正在打包离线瓦片：已完成 ${done}/${total} 张${failed ? `（失败 ${failed} 张，重打包可补缺口）` : ''}…`);
          await sleep(60);
        }
      };
      await Promise.all(Array.from({ length: Math.min(4, total) || 1 }, () => worker()));
      const tail = failed ? `其中 ${failed} 张失败，联网后再次打包会自动补齐（已入库的会跳过）。` : '全部成功或已命中本地缓存。';
      say(`离线瓦片打包完成：共 ${total} 张（${plan.cells} 个网格含注记层，最高 z${plan.maxZoomIncluded}）已写入本机离线库。${tail}${plan.truncated ? ' 已达预算上限部分低级别已覆盖。' : ''}`);
      toast('行程离线地图已打包入本机瓦片库');
    } catch (err) {
      say('打包中断：' + ((err && err.message) || '网络或服务不可用') + '（已下载部分保留，可重试续传）');
    } finally {
      tilePacking = false;
      if (btn) btn.disabled = false;
    }
  }

  // App 原生版：按 F1 统一清单交原生后台下载执行器入原生 SQLite 库（锁屏续下、统一离线表盘管理）
  async function doPackNativeTripTiles() {
    if (!current) { toast('请先打开一份行程再打包'); return; }
    const coords = tripTileCoords();
    if (!coords.length) { toast('当前行程没有带坐标的点位，无法打包离线地图'); return; }
    const sel = document.getElementById('td-native-tile-src');
    const source = (sel && TRIP_TILE_SOURCE_IDS.includes(sel.value)) ? sel.value : defaultTileSource();
    const plan = planOfflineTileItems(coords, { source, budget: 12000, minZoom: 6, maxZoom: 16 });
    if (!plan.runs.length || plan.error) { toast('未计算出可打包的行程瓦片'); return; }
    const lons = coords.map((c) => c.lon), lats = coords.map((c) => c.lat);
    const spec = {
      name: `行程离线·${(current.title || '当前行程').slice(0, 20)}`,
      provider: plan.providerId, kind: 'trip',
      minZ: plan.minZ, maxZ: plan.maxZ,
      minLon: Math.min(...lons), minLat: Math.min(...lats), maxLon: Math.max(...lons), maxLat: Math.max(...lats),
      runs: plan.runs, layers: plan.packLayers,
    };
    try {
      await startOfflinePack(spec);
      toast(`已创建行程离线瓦片包（${plan.totalTiles} 张含注记），后台开始下载`);
      void openOfflineMapManager({ map: null, points: [...pointsById.values()], onToast: toast });
    } catch (e) {
      toast('创建行程离线包失败：' + ((e && e.message) || ''));
    }
  }

  function renderPicker() {
    $app.innerHTML = `
      ${storeWarn ? `<div class="td-card td-emergency">⚠️ ${esc(storeWarn)}</div>` : ''}
      <div class="td-card">
        <h2>选择要执行的行程</h2>
        ${trips.length ? `
          <div class="td-toolbar"><select id="td-trip">${trips.map(t => `<option value="${esc(t.id)}">${esc(t.title)}（${t.days.length} 天）</option>`).join('')}</select>
          <button class="td-btn primary" id="td-open">打开</button></div>
          <div class="td-actions td-picker-actions">
            <button type="button" class="td-btn" data-td-new-trip>新建行程</button>
            <button type="button" class="td-btn" data-td-manage-trip>管理行程</button>
            <a class="td-btn" href="./plan.html">时间轴高级编辑</a>
          </div>`
        : `<div class="td-muted">还没有行程。可以直接在本页一键生成第一份行程，不用跳走。</div>
          <div class="td-actions td-picker-actions">
            <button type="button" class="td-btn primary" data-td-new-trip>新建行程（可选动线自动排天）</button>
            <a class="td-btn" href="./plan.html">去时间轴高级编辑</a>
          </div>`}
      </div>`;
    const openBtn = document.getElementById('td-open');
    if (openBtn) {
      openBtn.onclick = () => {
        const sel = document.getElementById('td-trip');
        const t = trips.find(x => x.id === sel.value);
        if (t) openTrip(t.id);
      };
    }
    $app.querySelectorAll('[data-td-new-trip]').forEach((b) => { b.onclick = () => tripManager && tripManager.openCreate(); });
    $app.querySelectorAll('[data-td-manage-trip]').forEach((b) => { b.onclick = () => tripManager && tripManager.openManage(); });
  }

  /* ---------- 数据与动作 ---------- */
  async function refreshTrips() {
    trips = await store.listTrips();
  }

  async function openTrip(id) {
    const t = await store.getTrip(id);
    if (!t) { toast('行程不存在'); await refreshTrips(); current = null; render(); return; }
    current = t;
    if (store && typeof store.setMeta === 'function') void store.setMeta('today.activeTripId', id).catch(() => {});
    const near = nearestDay(t, localToday());
    dayIndex = near ? near.dayIndex : 0;
    await reloadFacts();
    render();
  }

  async function reloadFacts() {
    if (!current) { visits = []; events = []; legs = []; return; }
    [visits, events, legs] = await Promise.all([
      store.listVisits({ tripId: current.id }),
      store.listEvents({ tripId: current.id }),
      store.listLegs({ tripId: current.id }),
    ]);
    await refreshHistoryPrior();
  }

  async function reloadTrip() {
    if (!current) return;
    const fresh = await store.getTrip(current.id);
    if (fresh) current = fresh;
    await reloadFacts();
    render();
  }

  async function applyExecution(result, okMessage) {
    if (!result.ok) { toast(result.error || '操作失败'); return false; }
    let r;
    try {
      r = await store.applyExecution({ trip: result.trip, visit: result.visit || null, event: result.event || null, leg: result.leg || null });
    } catch (err) {
      toast('保存失败：' + ((err && err.message) || '浏览器存储不可用'));
      return false;
    }
    if (!r.ok) {
      if (r.code === 'revision-conflict') { toast('行程已在别处更新，已刷新'); await reloadTrip(); }
      else toast('保存失败：' + ((r.errors && r.errors[0] && r.errors[0].message) || '未知错误'));
      return false;
    }
    if (r.trip) current = r.trip;
    await reloadFacts();
    render();
    if (okMessage) toast(okMessage);
    return true;
  }

  async function doComplete(itemId) {
    const row = executionState().state.rows.find(r => r.itemId === itemId);
    const result = completeItem(current, itemId, {
      at: Date.now(), actualEnd: localNowHHMM(), existingVisits: visits,
    });
    await applyExecution(result, `已完成「${row ? rowName(row) : ''}」`);
  }

  async function doSkip(itemId) {
    const reason = prompt('跳过原因（可留空）：', '');
    if (reason === null) return;
    const row = executionState().state.rows.find(r => r.itemId === itemId);
    const result = skipItem(current, itemId, { reason, at: Date.now(), existingVisits: visits });
    await applyExecution(result, `已跳过「${row ? rowName(row) : ''}」`);
  }

  async function doArrive(itemId) {
    const { day, state } = executionState();
    const row = state.rows.find(r => r.itemId === itemId);
    if (!row) return;
    const planned = Number.isFinite(row.transitMinutes) ? row.transitMinutes : null;
    const input = prompt(`到达「${rowName(row)}」。这段路实际走了几分钟？`, planned !== null ? String(planned) : '15');
    if (input === null) return;
    const actual = Number(input);
    if (!Number.isFinite(actual) || actual < 0) { toast('分钟数无效'); return; }
    const stateRows = state.rows || [];
    const rIdx = stateRows.findIndex((r) => r.itemId === row.itemId);
    const prevRow = rIdx > 0 ? [...stateRows.slice(0, rIdx)].reverse().find((r) => r.placeId) : null;
    const result = recordArrival(current, day, row.item, {
      plannedMinutes: planned, mode: row.mode, actualMinutes: actual, at: Date.now(),
      fromPlaceId: prevRow ? prevRow.placeId : '', toPlaceId: row.placeId || '', fromItemId: prevRow ? prevRow.itemId : '',
      planBasis: row.transitSourceKind === 'third-party-route' ? 'third-party-route' : 'model-estimate',
      userId: (readUser() || {}).id || 'guest',
    });
    await applyExecution({ ok: true, trip: null, leg: result.leg, event: result.event }, `已记录：路上 ${Math.round(actual)} 分钟`);
    await refreshHistoryPrior();
    render();
  }

  async function doDownload(kind) {
    if (!current) return;
    const stamp = localToday();
    const opts = { options: evalOptions(current.days[dayIndex] || {}) };
    // 板块开关策略：导出保留行程中已存在的条目（即使其板块已隐藏），不静默删除；隐藏状态只在 UI 标注
    const tasks = verificationTasks(current, pointsById, { today: stamp, facts: factIndex });
    if (kind === 'json') {
      const payload = await store.exportAll();
      download(`trip-backup-${stamp}.json`, JSON.stringify(payload, null, 2), 'application/json');
    } else if (kind === 'gpx') {
      download(`trip-${stamp}.gpx`, tripToGPX(current, pointsById, opts), 'application/gpx+xml');
    } else if (kind === 'kml') {
      download(`trip-${stamp}.kml`, tripToKML(current, pointsById, opts), 'application/vnd.google-earth.kml+xml');
    } else if (kind === 'geojson') {
      download(`trip-${stamp}.geojson`, JSON.stringify(tripToGeoJSON(current, pointsById, opts), null, 2), 'application/geo+json');
    } else if (kind === 'checklist') {
      download(`checklist-${stamp}.md`, tripChecklistMarkdown(current, pointsById, { ...opts, tasks }), 'text/markdown;charset=utf-8');
    } else if (kind === 'digest') {
      download(`digest-${stamp}.md`, pointDigest(current, pointsById, opts), 'text/markdown;charset=utf-8');
    }
    toast('已导出');
  }

  function bind() {
    const tripSel = document.getElementById('td-trip');
    if (tripSel) tripSel.onchange = () => openTrip(tripSel.value);
    const daySel = document.getElementById('td-day');
    if (daySel) daySel.onchange = () => { dayIndex = Number(daySel.value) || 0; render(); };
    const newBtn = document.getElementById('td-new-trip');
    if (newBtn) newBtn.onclick = () => tripManager && tripManager.openCreate();
    const mgrBtn = document.getElementById('td-manage-trip');
    if (mgrBtn) mgrBtn.onclick = () => tripManager && tripManager.openManage();
    $app.querySelectorAll('[data-act]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-id');
        const act = btn.getAttribute('data-act');
        if (act === 'done') doComplete(id);
        else if (act === 'skip') doSkip(id);
        else if (act === 'arrive') doArrive(id);
      };
    });
    $app.querySelectorAll('[data-dl]').forEach(btn => {
      btn.onclick = () => doDownload(btn.getAttribute('data-dl'));
    });
    const packBtn = document.getElementById('td-pack-tiles');
    if (packBtn) packBtn.onclick = () => { void doPackTiles(); };
    const nativePackBtn = document.getElementById('td-native-pack-tiles');
    if (nativePackBtn) nativePackBtn.onclick = () => { void doPackNativeTripTiles(); };
    const nativeTilesBtn = document.getElementById('td-open-native-tiles');
    if (nativeTilesBtn) nativeTilesBtn.onclick = () => { void openOfflineMapManager({ map: null, points: [...pointsById.values()], onToast: toast }); };
    const remindBtn = document.getElementById('td-native-remind');
    if (remindBtn) remindBtn.onclick = () => { void doNativeRemind(); };
  }

  async function doNativeRemind() {
    const el = document.getElementById('td-remind-status');
    if (!current) { toast('请先打开一份行程'); return; }
    const { day, state } = executionState();
    const rows = (state.rows || []).filter(r => r.status !== 'skipped' && Number.isFinite(r.start));
    const items = rows.map(r => ({
      itemId: r.itemId,
      title: rowName(r),
      timeHHMM: minutesToHHMM(r.start),
      body: `${day.date || localToday()} ${minutesToHHMM(r.start)} · ${current.title || '今日行程'}`,
    }));
    const res = await scheduleTodayReminders(items, { dateISO: (day && day.date) || localToday() });
    if (el) el.textContent = res.message;
    toast(res.message);
  }

  /* ---------- 启动 ---------- */
  async function openDefault() {
    await refreshTrips();
    if (!trips.length) { current = null; render(); return; }
    const savedId = (store && typeof store.getMeta === 'function') ? await store.getMeta('today.activeTripId').catch(() => null) : null;
    const pick = pickDefaultTodayTrip(trips, savedId, localToday());
    if (pick) await openTrip(pick.id);
  }

  const ready = (async () => {
    const [pts, trs, regions, rts] = await Promise.all([
      getPlaceDirectory().getAll(),
      fetch('./data/transit-matrix.json').then(r => (r.ok ? r.json() : null)).catch(() => null),
      loadRegions(),
      getPlaceDirectory().getRoutes().catch(() => []),
    ]);
    routes = Array.isArray(rts) ? rts : ((rts && rts.routes) || []);
    regionIndex = regions;
    const list = Array.isArray(pts) ? pts : (pts.points || []);
    pointsById = new Map(list.map(p => [p.id, p]));
    matrix = indexTransitMatrix(trs);
    try {
      store = await openLocalDatabase();
      await store.getMeta('__probe');
    } catch {
      store = await openTripStore({ driver: createMemoryDriver() });
      storeWarn = 'IndexedDB 不可用，本次会话的改动不会被保存';
    }
    if (!storeWarn) void initDataSafety({ store }).catch(() => {});
    tripManager = createTripManager({
      store,
      points: list,
      routes,
      getCurrent: () => current,
      onPickTrip: async (id) => {
        await refreshTrips();
        if (!id) {
          current = null;
          if (store && typeof store.setMeta === 'function') void store.setMeta('today.activeTripId', null).catch(() => {});
          render();
          return;
        }
        await openTrip(id);
      },
      onRefreshCurrent: async () => {
        await refreshTrips();
        if (!current) { render(); return; }
        const exists = trips.some((t) => t.id === current.id);
        if (!exists) { current = null; render(); return; }
        await reloadTrip();
      },
      getMatrix: () => matrix,
      getFacts: () => factIndex,
      onToast: toast,
    });
    _cleanups.push(() => { if (tripManager) { tripManager.dispose(); tripManager = null; } });
    _trackSub(store, 'subscribe', change => {
      if (change.origin === store.clientId) return;
      if (change.area === 'trips' || change.area === 'visits' || change.area === 'events' || change.area === 'legs' || change.area === 'execution' || change.area === 'import') {
        reloadTrip();
      }
    });
    loadFactLedger().then(doc => { if (doc) { factIndex = indexFacts(doc); render(); } }).catch(() => {});
    await openDefault();
    if (location.hash === '#offline-pack' || new URLSearchParams(location.search).get('focus') === 'offline') {
      document.getElementById('td-offline-pack')?.scrollIntoView({ block: 'start' });
    }
    clockTimer = _setInterval(() => { if (current) render(); }, 30000);
  })().catch(err => {
    $app.innerHTML = `<div class="td-card">⚠️ 加载失败：${esc(err.message)}</div>`;
  });

  _listen(window, 'beforeunload', () => { if (clockTimer) clearInterval(clockTimer); });



  return {
    ready: Promise.resolve(typeof ready !== 'undefined' ? ready : undefined),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const id of _timers) { try { clearInterval(id); } catch { /* ignore */ } }
      _timers.clear();
      for (const fn of _cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    },
  };
}
