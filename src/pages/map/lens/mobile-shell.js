// 地图移动端仪表组装根：一体顶头 + EdgeLatch + 非模态双 3D 机械鼓面 + 紧凑纯图标胶囊 Dock
// 架构纪律：
// - 所有浮层生命周期与 Esc/原生返回统一交 OverlayStack；筛选薄轨为非模态 inPlace（零遮罩、不挡地图手势）。
// - 筛选只持久化本机 map.filter.v1（lens-filter.js 纯模型），绝不进入 Prefs 云同步，也不污染 list.html 筛选。
// - 图针/聚合/小卡共用 map.js visiblePoints() 事实源，本模块不直接改 marker 或图层。
import './mobile-shell.css';
import '../../../shared/ui/mc-shell.css';
import { createOverlayStack } from '../../../shared/ui/overlay-stack.js';
import { openExpandDock } from '../../../shared/ui/expand-dock.js';
import { createMapCapsuleDock } from '../../../shared/ui/shell-nav.js';
import { MAP_TOOLS, MAP_TOOL_GROUPS, MAP_DRAWER_FOOT_ACTIONS, RECENT_POINTS_STORAGE_KEY, sanitizeRecentIds, pushRecentId } from '../../../domain/map/tools-registry.js';
import { iconSvg } from '../../../shared/ui/ui-icons.js';
import { createMapToolRunner } from '../map-tools-runner.js';
import {
  ALL_COUNTRY, ALL_CITY, LENS_STORAGE_KEY,
  reduceLensFilter, lensActiveCount, lensDetailCount,
  loadLensFilter, saveLensFilter, countriesFromPoints, citiesFromPoints,
} from '../../../domain/map/lens-filter.js';
import {
  DRUM_STEP_PX, DRUM_CELL_WIDTH, computeDrumCell, computeSnapDelta, wrapIndex, formatDrumLabel, drumOffsetsForCount,
} from '../../../domain/map/drum-math.js';
import { CATEGORY_GROUPS } from '../../../domain/taxonomy/registry.js';
import {
  getMiniCardsEnabled, setMiniCardsEnabled, subscribeMiniCards, setDialFinish,
} from '../../../shared/prefs/service.js';

const FUNNEL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 5h16l-6 7v6l-4 2v-8z"/></svg>';
const MENU_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="16" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg>';
const CARD_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="5" width="16" height="14" rx="2"/><line x1="8" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="13" y2="14"/></svg>';
const CHEV_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 5 16 12 9 19"/></svg>';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function safeStorage(win) {
  try { return win.localStorage; } catch { return null; }
}

export function mountMapMobileShell(opts) {
  const doc = opts.doc || document;
  const win = opts.win || window;
  const mapWrap = opts.mapWrap || doc.querySelector('.map-wrap');
  if (!mapWrap) return null;

  const storage = safeStorage(win);
  let lensState = loadLensFilter(storage);
  let active = false;
  let root = null, stackEl = null, latchEl = null, lensWrap = null;
  let stack = null, disposeBack = null, disposeMiniSub = null;
  let dock = null;
  let collapsed = false, lensOpen = false, fanOpen = false, fanHandle = null;
  let snapLock = { country: false, city: false };
  let cellCache = { country: [], city: [] };

  const isMember = typeof opts.isMember === 'function' ? opts.isMember() : !!opts.isMember;
  const groupList = CATEGORY_GROUPS.filter((g) => g.id !== 'meta');
  const countryItems = () => countriesFromPoints(opts.points || []);
  const cityItems = () => [ALL_CITY, ...citiesFromPoints(opts.points || [], lensState.country)];

  function commitLens(next, { save = true, fit = false } = {}) {
    lensState = save ? saveLensFilter(storage, next) : next;
    if (opts.onFilterApplied) opts.onFilterApplied(lensState, { fitView: fit });
    renderHud();
    renderLensBadge();
    if (lensOpen) renderDrums();
  }

  function renderHud() {
    if (!stackEl) return;
    const scope = lensState.city !== ALL_CITY ? `${lensState.country} · ${lensState.city}`
      : lensState.country !== ALL_COUNTRY ? lensState.country : '全部范围';
    const scopeEl = stackEl.querySelector('[data-hud-scope]');
    if (scopeEl) { scopeEl.textContent = scope; scopeEl.title = scope; }
    const cntEl = stackEl.querySelector('[data-hud-count]');
    if (cntEl && opts.getVisibleCount) cntEl.textContent = `${opts.getVisibleCount()} 枚`;
  }
  function renderLensBadge() {
    if (!stackEl) return;
    const badge = stackEl.querySelector('.mc-lens-badge');
    const n = lensActiveCount(lensState);
    badge.hidden = n === 0;
    badge.textContent = String(n);
    const moreBtn = stackEl.querySelector('[data-mc-more]');
    if (moreBtn) { const dn = lensDetailCount(lensState); moreBtn.textContent = dn ? `更多筛选 (${dn})` : '更多筛选'; }
  }

  // ===== 鼓面渲染（只在状态变化时重建格 DOM；拖动中只改 transform 与 class） =====
  function renderDrum(kind, list, selected) {
    const winEl = stackEl && stackEl.querySelector(`[data-dm-win="${kind}"]`);
    if (!winEl) return;
    winEl.querySelectorAll('.mc-cell').forEach((c) => c.remove());
    const n = list.length || 1;
    const idx = Math.max(0, list.indexOf(selected));
    const w = DRUM_CELL_WIDTH[kind] || DRUM_CELL_WIDTH.city;
    cellCache[kind] = [];
    for (const off of drumOffsetsForCount(n)) {
      const div = doc.createElement('div');
      div.className = 'mc-cell';
      div.dataset.off = String(off);
      div.textContent = formatDrumLabel(list[wrapIndex(idx + off, n)], kind);
      div.style.width = `${w}px`;
      div.style.marginLeft = `${-w / 2}px`;
      winEl.appendChild(div);
      cellCache[kind].push({ el: div, off });
    }
    const valEl = winEl.closest('.mc-drum')?.querySelector('[data-dm-val]');
    if (valEl) valEl.textContent = formatDrumLabel(selected, kind);
    updateDrumShift(kind, 0);
  }
  function renderDrums() {
    renderDrum('country', countryItems(), lensState.country);
    renderDrum('city', cityItems(), lensState.city);
  }
  function updateDrumShift(kind, shift) {
    for (const c of cellCache[kind] || []) {
      const pos = c.off + shift;
      const p = computeDrumCell(kind, pos);
      c.el.classList.toggle('is-center', p.isCenter);
      c.el.style.transform = `translate3d(${p.x.toFixed(2)}px,0,${p.z.toFixed(2)}px) rotateY(${p.rotate.toFixed(2)}deg)`;
      c.el.style.opacity = p.opacity.toFixed(3);
      c.el.style.zIndex = String(Math.round(20 - Math.abs(pos) * 2));
    }
  }
  function playCityMorph() {
    if (!lensWrap) return;
    const cityDrum = lensWrap.querySelector('.mc-drum.city');
    if (!cityDrum) return;
    cityDrum.classList.remove('morphing');
    void cityDrum.offsetWidth;
    cityDrum.classList.add('morphing');
  }

  function bindDrumGesture(winEl, kind) {
    let drag = null;
    winEl.addEventListener('pointerdown', (e) => {
      if (snapLock[kind] || (e.button !== undefined && e.button !== 0)) return;
      drag = { id: e.pointerId, startX: e.clientX, dx: 0, moved: false, tick: 0 };
      winEl.closest('.mc-drum').classList.add('dragging');
      try { winEl.setPointerCapture(e.pointerId); } catch { /* 合成事件无捕获 */ }
    });
    winEl.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      drag.dx = e.clientX - drag.startX;
      if (Math.abs(drag.dx) > 3) drag.moved = true;
      const shift = drag.dx / (DRUM_STEP_PX[kind] || 40);
      const tick = Math.round(shift);
      if (tick !== drag.tick) {
        drag.tick = tick;
        if (navigator.vibrate) { try { navigator.vibrate(4); } catch { /* ignore */ } }
      }
      updateDrumShift(kind, shift);
    });
    const finish = (e, cancelled) => {
      if (!drag || (e.pointerId !== undefined && drag.id !== e.pointerId)) return;
      const d = drag; drag = null;
      winEl.closest('.mc-drum').classList.remove('dragging');
      try { winEl.releasePointerCapture(d.id); } catch { /* ignore */ }
      if (cancelled) { updateDrumShift(kind, 0); return; }
      let delta = computeSnapDelta(d.dx, kind);
      if (!d.moved) {
        const hit = doc.elementFromPoint(e.clientX, e.clientY);
        const cell = hit && hit.closest ? hit.closest('.mc-cell') : null;
        delta = cell && winEl.contains(cell) ? Number(cell.dataset.off) || 0 : 0;
      }
      if (delta === 0) { updateDrumShift(kind, 0); return; }
      snapLock[kind] = true;
      updateDrumShift(kind, -delta); // 弹簧过档动画（CSS transition 生效）
      win.setTimeout(() => {
        const list = kind === 'country' ? countryItems() : cityItems();
        const cur = kind === 'country' ? lensState.country : lensState.city;
        const nextVal = list[wrapIndex(Math.max(0, list.indexOf(cur)) + delta, list.length)];
        const next = kind === 'country'
          ? reduceLensFilter(lensState, { type: 'set-country', country: nextVal })
          : reduceLensFilter(lensState, { type: 'set-city', city: nextVal });
        const prevCountry = lensState.country;
        commitLens(next, { fit: true });
        snapLock[kind] = false;
        if (next.country !== prevCountry) playCityMorph();
      }, 210);
    };
    winEl.addEventListener('pointerup', (e) => finish(e, false));
    winEl.addEventListener('pointercancel', (e) => finish(e, true));
  }

  // ===== 薄轨（非模态） =====
  function buildLensWrap() {
    lensWrap = doc.createElement('div');
    lensWrap.className = 'mc-lens-wrap';
    lensWrap.innerHTML = `
      <div class="mc-bridge" aria-hidden="true"><i class="pin"></i><i class="pin"></i></div>
      <div class="mc-deck" data-testid="lens-deck">
        <div class="mc-deck-plate">
          <span><span class="mc-plate-b">LENS·M2</span><span class="mc-scope">仅地图</span></span>
          <span class="mc-plate-r">
            <button type="button" class="mc-finish-sw" data-mc-finish aria-label="切换鼓面涂装" title="切换曜石黑/银灰钛涂装"></button>
            <button type="button" class="mc-plate-btn mc-plate-reset" data-mc-reset>重置</button>
            <button type="button" class="mc-plate-btn" data-mc-more>更多筛选</button>
          </span>
        </div>
        <div class="mc-bays">
          ${['country', 'city'].map((kind) => `
            <div class="mc-drum ${kind}">
              <div class="mc-dm-top"><span>${kind === 'country' ? '国家' : '城市'}</span><span class="mc-dm-cnt"><i></i><b data-dm-val>—</b></span></div>
              <div class="mc-dm-win" data-dm-win="${kind}">
                <div class="mc-frame"></div><div class="mc-pin"></div>
              </div>
              <div class="mc-ruler">${'<i></i>'.repeat(24)}</div>
            </div>${kind === 'country' ? '<div class="mc-bay-bridge"><i class="rib"></i><i class="rib"></i><i class="rib"></i><span class="mc-rivet top"></span><span class="mc-rivet bot"></span></div>' : ''}`).join('')}
        </div>
      </div>`;
    syncFinishSw();
    lensWrap.querySelector('[data-mc-finish]').addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = doc.documentElement.dataset.dialFinish === 'silver' ? 'silver' : 'black';
      setDialFinish(cur === 'silver' ? 'black' : 'silver');
      syncFinishSw();
    });
    lensWrap.querySelector('[data-mc-reset]').addEventListener('click', (e) => {
      e.stopPropagation();
      commitLens(reduceLensFilter(lensState, { type: 'reset' }), { fit: true });
      opts.onToast && opts.onToast('已重置本机地图筛选');
    });
    lensWrap.querySelector('[data-mc-more]').addEventListener('click', (e) => { e.stopPropagation(); openMoreSheet(); });
    lensWrap.querySelectorAll('[data-dm-win]').forEach((w) => bindDrumGesture(w, w.dataset.dmWin));
  }
  function syncFinishSw() {
    const btn = lensWrap && lensWrap.querySelector('[data-mc-finish]');
    if (!btn) return;
    const silver = doc.documentElement.dataset.dialFinish === 'silver';
    btn.style.color = silver ? 'var(--mc-silver-bezel)' : 'var(--ef-signal)';
    btn.innerHTML = `<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="currentColor" stroke="var(--mc-black-rim)" stroke-width="1.5"/></svg>`;
    btn.title = silver ? '当前涂装：银灰钛（点击切曜石黑）' : '当前涂装：曜石黑（点击切银灰钛）';
  }

  function openLens() {
    if (lensOpen || collapsed) return;
    buildLensWrap();
    stackEl.appendChild(lensWrap);
    lensOpen = true;
    stackEl.classList.add('lens-open');
    stack.open({
      id: 'mc-lens', modal: false, inPlace: true, el: lensWrap,
      onClose: () => {
        lensOpen = false;
        if (stackEl) stackEl.classList.remove('lens-open');
        syncLensBtn();
      },
    });
    renderDrums();
    renderLensBadge();
    syncLensBtn();
  }
  function closeLens(reason = 'close') { if (stack.isOpen('mc-lens')) stack.close('mc-lens', reason); }
  function syncLensBtn() {
    const b = stackEl && stackEl.querySelector('.mc-hu-lens');
    if (b) b.classList.toggle('is-on', lensOpen);
  }

  // ===== 更多筛选（模态底部 Sheet） =====
  function openMoreSheet() {
    const box = doc.createElement('div');
    box.className = 'mc-sheet-box';
    box.setAttribute('data-testid', 'lens-more-sheet');
    const render = () => {
      box.innerHTML = `
        <div class="mc-sheet-band"><span>精细筛选 · 只作用于地图</span><button type="button" data-mc-x aria-label="关闭">×</button></div>
        <div class="mc-sheet-body">
          <div class="mc-sec-label">打卡状态</div>
          <div class="mc-chips">${[['all', '全部'], ['todo', '未打卡'], ['done', '已打卡']].map(([v, l]) =>
            `<button type="button" class="mc-chip ${lensState.done === v ? 'is-on' : ''}" data-done="${v}">${l}</button>`).join('')}</div>
          <div class="mc-sec-label">分类分组（可多选）</div>
          <div class="mc-chips">${groupList.map((g) =>
            `<button type="button" class="mc-chip ${lensState.groups.includes(g.id) ? 'is-on' : ''}" data-group-id="${esc(g.id)}">${esc(g.label)}</button>`).join('')}</div>
        </div>
        <div class="mc-dual">
          <button type="button" class="sec" data-mc-reset2>重置</button>
          <button type="button" class="pri" data-mc-done2>完成 · 当前地图可见 ${opts.getVisibleCount ? opts.getVisibleCount() : ''} 枚信标</button>
        </div>`;
      box.querySelector('[data-mc-x]').onclick = () => stack.close('mc-lens-more', 'x');
      box.querySelectorAll('[data-done]').forEach((b) => { b.onclick = () => { commitLens(reduceLensFilter(lensState, { type: 'set-done', done: b.dataset.done })); render(); }; });
      box.querySelectorAll('[data-group-id]').forEach((b) => { b.onclick = () => { commitLens(reduceLensFilter(lensState, { type: 'toggle-group', group: b.dataset.groupId })); render(); }; });
      box.querySelector('[data-mc-reset2]').onclick = () => { commitLens(reduceLensFilter(lensState, { type: 'reset' }), { fit: true }); render(); };
      box.querySelector('[data-mc-done2]').onclick = () => stack.close('mc-lens-more', 'done');
    };
    render();
    stack.open({ id: 'mc-lens-more', modal: true, el: box });
  }

  // ===== 每日动线浏览 Sheet（替代旧版打开侧栏目录的套娃；直接浏览与绘制路线，不开 #sidebar） =====
  function openRoutesSheet() {
    if (stack.isOpen('mc-routes-sheet')) return;
    const box = doc.createElement('div');
    box.className = 'mc-sheet-box';
    box.setAttribute('data-testid', 'routes-sheet');
    let selId = null;
    const allRoutes = () => (typeof opts.getRoutes === 'function' ? (opts.getRoutes() || []) : []);
    const render = () => {
      const routes = allRoutes();
      const cur = routes.find((r) => r.id === selId) || null;
      if (!cur) {
        box.innerHTML = `<div class="mc-sheet-band"><span>每日动线 · 共 ${routes.length} 条</span><button type="button" data-r-close aria-label="关闭">×</button></div>
          <div class="mc-sheet-body">${routes.length ? routes.map((r) => `<button type="button" class="mc-route-item" data-rid="${esc(r.id)}">
            <b>${esc(r.day || '')} · ${esc(r.name)}</b>
            <small>${esc(r.city)} · ${esc(r.duration || '')} · ${(r.steps || []).length} 站</small>
            <p>${esc(r.summary || '')}</p>
          </button>`).join('') : '<div class="mc-sec-label">动线数据尚未就绪</div>'}</div>`;
      } else {
        box.innerHTML = `<div class="mc-sheet-band"><span>${esc(cur.city)} · ${esc(cur.day || '')}</span><button type="button" data-r-close aria-label="关闭">×</button></div>
          <div class="mc-sheet-body">
            <button type="button" class="mc-route-back" data-r-back>返回动线列表</button>
            <div style="font-size:16px;font-weight:800">${esc(cur.name)}</div>
            <div class="mc-sec-label">${esc(cur.duration || '')}</div>
            <p style="font-size:13px;margin:0">${esc(cur.summary || '')}</p>
            <div class="mc-sec-label">站点顺序（${(cur.steps || []).length} 站）</div>
            <div class="mc-tool-group" style="margin-bottom:0">${(cur.steps || []).map((s, i) => `<div class="mc-tool-btn" style="cursor:default"><span>${i + 1}. ${esc(s.label || s.point || s.pointId)}</span></div>`).join('')}</div>
          </div>
          <div class="mc-dual">
            <button type="button" class="sec" data-r-play>播放路线</button>
            <button type="button" class="pri" data-r-view>在地图查看这条线</button>
          </div>`;
      }
      box.querySelectorAll('[data-r-close]').forEach((b) => { b.onclick = () => stack.close('mc-routes-sheet', 'x'); });
      box.querySelectorAll('[data-rid]').forEach((b) => { b.onclick = () => { selId = b.dataset.rid; render(); }; });
      const back = box.querySelector('[data-r-back]');
      if (back) back.onclick = () => { selId = null; render(); };
      const view = box.querySelector('[data-r-view]');
      if (view) view.onclick = () => { stack.close('mc-routes-sheet', 'view'); if (selId && opts.onSelectRoute) opts.onSelectRoute(selId); };
      const play = box.querySelector('[data-r-play]');
      if (play) play.onclick = () => { stack.close('mc-routes-sheet', 'play'); if (selId && opts.onPlayRoute) opts.onPlayRoute(selId); };
    };
    render();
    stack.open({ id: 'mc-routes-sheet', modal: true, el: box });
  }

  let focusTimer = null, focusDeadline = 0;
  function focusToolboxAnchor(selector) {
    if (focusTimer) win.clearInterval(focusTimer);
    if (!selector) return;
    focusDeadline = Date.now() + 6000;
    focusTimer = win.setInterval(() => {
      const target = doc.querySelector(selector);
      if (target) {
        win.clearInterval(focusTimer); focusTimer = null;
        try { target.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { target.scrollIntoView(); }
        target.classList.add('mc-anchor-flash');
        win.setTimeout(() => target.classList.remove('mc-anchor-flash'), 1300);
      } else if (Date.now() > focusDeadline) {
        win.clearInterval(focusTimer); focusTimer = null;
      }
    }, 120);
  }
  function openGpx({ focusSelector = null } = {}) {
    closeLens('gpx-tool'); // 让出顶部视野给工具箱
    const b = doc.querySelector('[data-gpx-entry]');
    if (b && !b.textContent.startsWith('收起')) b.click();
    else if (!b) { opts.onToast && opts.onToast('GPX 工具尚未就绪，请稍后重试'); return; }
    if (focusSelector) focusToolboxAnchor(focusSelector);
  }
  function openCalendar() {
    closeLens('calendar-tool'); // 日历面板固定在 top:92px，收起波轮避免遮挡
    const b = doc.querySelector('[data-track-cal-entry]');
    if (b && !b.textContent.startsWith('收起')) b.click();
  }

  // GPX 三选一短动作面板（走 OverlayStack 模态壳，返回键/Esc 回到地图）
  function openGpxActions() {
    const box = doc.createElement('div');
    box.className = 'mc-sheet-box';
    box.setAttribute('data-testid', 'gpx-actions-sheet');
    const isNative = !!(globalThis.Capacitor && typeof globalThis.Capacitor.isNativePlatform === 'function' && globalThis.Capacitor.isNativePlatform());
    const recSub = isNative ? '前台服务持续采点 · 锁屏可用' : '需在 App 内使用 · 查看当前环境状态';
    box.innerHTML = `
      <div class="mc-sheet-band"><span>GPX 与跑步 · 选择入口</span><button type="button" data-g-close aria-label="关闭">×</button></div>
      <div class="mc-sheet-body">
        <div class="mc-tool-group" style="margin-bottom:0">
          <button type="button" class="mc-tool-btn" data-gpx-act="import"><span>导入 / 导出 GPX</span><span>解析 · 清洗 · 隐私导出 ›</span></button>
          <button type="button" class="mc-tool-btn" data-gpx-act="record"><span>原生跑步记录</span><span>${recSub} ›</span></button>
          <button type="button" class="mc-tool-btn" data-gpx-act="calendar"><span>跑步日历</span><span>每日里程与轨迹回放 ›</span></button>
        </div>
      </div>`;
    box.querySelector('[data-g-close]').onclick = () => stack.close('mc-gpx-actions', 'x');
    box.querySelectorAll('[data-gpx-act]').forEach((btn) => {
      btn.onclick = () => {
        const act = btn.dataset.gpxAct;
        stack.close('mc-gpx-actions', 'pick');
        if (act === 'import') openGpx({ focusSelector: '[data-gpx-file]' });
        else if (act === 'record') openGpx({ focusSelector: '[data-gpx-native-recorder]' });
        else if (act === 'calendar') openCalendar();
      };
    });
    stack.open({ id: 'mc-gpx-actions', modal: true, el: box });
  }

  // ===== 纯工具抽屉（严格只放工具，不放点位目录树、不重复底部 Dock 页面跳转；与桌面工具轨同源 registry） =====
  function openTools() {
    const box = doc.createElement('div');
    box.className = 'mc-drawer-box';
    const runTool = createMapToolRunner({
      'mini-cards': () => { setMiniCardsEnabled(!getMiniCardsEnabled()); render(); },
      'lens': () => { stack.close('mc-tools', 'pick'); setCollapsed(false); openLens(); },
      'routes': () => { stack.close('mc-tools', 'pick'); openRoutesSheet(); },
      'gpx': () => { stack.close('mc-tools', 'pick'); openGpxActions(); },
      'calendar': () => { stack.close('mc-tools', 'pick'); openCalendar(); },
      'offline': () => { stack.close('mc-tools', 'pick'); win.location.href = './today.html'; },
      'theme': () => { stack.close('mc-tools', 'pick'); opts.onOpenTheme && opts.onOpenTheme(); },
      'data-settings': () => { stack.close('mc-tools', 'pick'); win.location.href = './account.html?view=settings'; },
    });
    const render = () => {
      const groupsHtml = MAP_TOOL_GROUPS.map((g) => {
        const items = MAP_TOOLS.filter((t) => t.group === g.id);
        return `<div class="mc-tool-group">
          <div class="mc-tool-gtitle">${esc(g.label)}</div>
          ${items.map((t) => {
            const isToggle = !!t.toggle;
            const on = t.id === 'mini-cards' ? getMiniCardsEnabled() : false;
            const right = isToggle
              ? `<span class="mc-t-sw ${on ? 'is-on' : ''}" aria-hidden="true"></span>`
              : `<span class="mc-t-chev">${iconSvg('chevR', 'mc-ic-sm')}</span>`;
            const sub = t.id === 'mini-cards' ? (on ? '已开启 · 仅本机记忆' : '已关闭 · 仅本机记忆') : t.sub;
            return `<button type="button" class="mc-tool-row" data-tool="${esc(t.id)}"${isToggle ? ` aria-pressed="${on}"` : ''}>
              <span class="mc-t-ico">${iconSvg(t.icon)}</span>
              <span class="mc-t-txt"><b>${esc(t.title)}</b><small>${esc(sub)}</small></span>
              ${right}
            </button>`;
          }).join('')}
        </div>`;
      }).join('');
      box.innerHTML = `
        <div class="mc-tool-head"><div><b>地图工具舱</b><small>MAP TOOLS // 纯工具菜单</small></div><button type="button" class="mc-t-close" data-t-close aria-label="关闭工具抽屉">${iconSvg('x')}</button></div>
        <div class="mc-sheet-body mc-tool-body">${groupsHtml}<div class="mc-tool-tip">点位目录请点底部「点位」Tab；找单个点可直接用上方搜索。</div></div>
        <div class="mc-tool-foot">
          ${MAP_DRAWER_FOOT_ACTIONS.map((f) => `<button type="button" class="mc-t-fab" data-t-foot="${esc(f.id)}" aria-label="${esc(f.label)}">${iconSvg(f.icon)}<span>${esc(f.label)}</span></button>`).join('')}
        </div>`;
      box.querySelector('[data-t-close]').onclick = () => stack.close('mc-tools', 'x');
      box.querySelectorAll('[data-t-foot]').forEach((b) => {
        b.onclick = () => {
          const f = MAP_DRAWER_FOOT_ACTIONS.find((x) => x.id === b.dataset.tFoot);
          if (f) win.location.href = f.href;
        };
      });
      box.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => runTool(b.dataset.tool); });
    };
    render();
    stack.open({ id: 'mc-tools', modal: true, el: box });
  }

  // ===== EdgeLatch =====
  function setCollapsed(v) {
    collapsed = !!v;
    if (!stackEl) return;
    stackEl.classList.toggle('is-collapsed', collapsed);
    latchEl.classList.toggle('open-ready', collapsed);
    latchEl.setAttribute('aria-expanded', String(!collapsed));
    if (collapsed) {
      closeLens('latch');
      if (fanHandle) fanHandle.close('latch');
      stack.close('mc-lens-more', 'latch');
      stack.close('mc-tools', 'latch');
      stack.close('mc-gpx-actions', 'latch');
      stack.close('mc-routes-sheet', 'latch');
    }
  }
  function bindLatch() {
    let startX = 0, pointerId = null, moved = false;
    latchEl.addEventListener('pointerdown', (e) => {
      startX = e.clientX; pointerId = e.pointerId; moved = false;
      try { latchEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    });
    latchEl.addEventListener('pointermove', (e) => { if (e.pointerId === pointerId && Math.abs(e.clientX - startX) > 5) moved = true; });
    latchEl.addEventListener('pointerup', (e) => {
      if (e.pointerId !== pointerId) return;
      const dx = e.clientX - startX; pointerId = null;
      if (dx > 14) setCollapsed(false);
      else if (dx < -10) setCollapsed(true);
      else if (!moved) setCollapsed(!collapsed);
    });
    latchEl.addEventListener('click', (e) => { if (e.detail === 0) setCollapsed(!collapsed); });
  }

  // ===== 搜索（含「最近查看点位」快捷兜底） =====
  function readRecentIds() {
    try { return sanitizeRecentIds(JSON.parse(safeStorage(win)?.getItem(RECENT_POINTS_STORAGE_KEY) || '[]')); } catch { return []; }
  }
  function writeRecentIds(ids) {
    try { safeStorage(win)?.setItem(RECENT_POINTS_STORAGE_KEY, JSON.stringify(ids)); } catch { /* ignore */ }
  }
  function bindSearch() {
    const input = stackEl.querySelector('.mc-hu-input');
    const drop = stackEl.querySelector('.mc-search-drop');
    const hide = () => { drop.hidden = true; drop.innerHTML = ''; };
    const showRecent = () => {
      if (input.value.trim()) return;
      const byId = new Map((opts.points || []).map((p) => [p.id, p]));
      const recent = readRecentIds().map((id) => byId.get(id)).filter(Boolean).slice(0, 6);
      if (!recent.length) { hide(); return; }
      drop.innerHTML = '<div class="mc-search-sub" style="padding:var(--sp-2)">最近查看</div>' + recent.map((p) => `<button type="button" data-pid="${esc(p.id)}">${esc(p.name)}<span class="mc-search-sub">${esc(p.city)} · ${esc(p.type || '')}</span></button>`).join('');
      drop._items = recent;
      drop.hidden = false;
      bindDropClicks(recent);
    };
    const bindDropClicks = (list) => {
      drop.querySelectorAll('button[data-pid]').forEach((b) => {
        b.addEventListener('pointerdown', (e) => e.preventDefault());
        b.addEventListener('click', () => {
          const p = list.find((x) => x.id === b.dataset.pid);
          hide(); input.value = ''; input.blur();
          if (p) { writeRecentIds(pushRecentId(readRecentIds(), p.id)); if (opts.onPickPoint) opts.onPickPoint(p); }
        });
      });
    };
    const renderResults = () => {
      const q = input.value.trim();
      if (!q || !opts.onSearch) { showRecent(); return; }
      const list = (opts.onSearch(q) || []).slice(0, 6);
      if (!list.length) { drop.innerHTML = `<div class="mc-search-sub" style="padding:var(--sp-2)">无匹配点位</div>`; drop._items = []; drop.hidden = false; return; }
      drop.innerHTML = list.map((p) => `<button type="button" data-pid="${esc(p.id)}">${esc(p.name)}<span class="mc-search-sub">${esc(p.city)} · ${esc(p.type || '')}</span></button>`).join('');
      drop.hidden = false;
      drop._items = list;
      bindDropClicks(list);
    };
    input.addEventListener('focus', showRecent);
    input.addEventListener('input', renderResults);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && drop._items && drop._items[0] && !drop.hidden) {
        const p = drop._items[0]; hide(); input.value = ''; input.blur();
        if (p) { writeRecentIds(pushRecentId(readRecentIds(), p.id)); opts.onPickPoint && opts.onPickPoint(p); }
      } else if (e.key === 'Escape') { hide(); input.blur(); }
    });
    input.addEventListener('blur', () => win.setTimeout(hide, 180));
    if (opts.map && opts.map.on) opts.map.on('click', hide);
  }

  function handleFanAction(id) {
    if (id === 'checkin') { if (opts.onArmCheckin) opts.onArmCheckin(); else if (opts.onToast) opts.onToast('点选地图图针即可打卡'); }
    else if (id === 'note') win.location.href = './notes.html';
    else if (id === 'gpx') openGpxActions();
    else if (id === 'photo') {
      if (isMember) win.location.href = './album.html';
      else opts.onToast && opts.onToast('相册上传仅对团队账号开放；游客可浏览，不开放匿名上传');
    }
  }
  function toggleFan() {
    if (fanOpen) { fanHandle && fanHandle.close('toggle'); return; }
    fanOpen = true;
    dock.setFanOpen(true);
    fanHandle = openExpandDock({
      stack, doc, isMember, capsule: true,
      onClose: () => { fanOpen = false; if (dock) dock.setFanOpen(false); },
      onAction: handleFanAction,
    });
  }

  function buildAndMount() {
    const externalStack = opts.overlayStack || null;
    stack = externalStack || createOverlayStack();
    // 外部注入共享 OverlayStack 时：backButton/Esc 处理器由宿主统一安装一次，本组件绝不重复注册（防一次按键触发多个栈监听器）
    disposeBack = externalStack ? null : stack.installBackHandlers({
      onBeforeClose: () => {
        if (stack.count() > 0) return false; // 交给 closeTop 走标准 LIFO
        if (opts.isCheckinArmed && opts.isCheckinArmed()) { opts.onDisarmCheckin && opts.onDisarmCheckin('back'); return true; }
        if (opts.isDetailOpen && opts.isDetailOpen()) { opts.onDetailClose && opts.onDetailClose(); return true; }
        return false;
      },
    });

    root = doc.createElement('div');
    root.className = 'mc-top-root';
    root.setAttribute('data-testid', 'map-mobile-top');
    root.innerHTML = `
      <button type="button" class="mc-latch" aria-label="收起或展开地图仪表" aria-expanded="true" title="点按或横拉收放仪表">
        <span class="mc-latch-bar"></span><span class="mc-latch-ribs"><i></i><i></i><i></i><i></i></span><span class="mc-latch-arrow">${CHEV_SVG}</span>
      </button>
      <div class="mc-stack">
        <div class="mc-head">
          <div class="mc-hu-row">
            <button type="button" class="mc-hu-btn" data-mc-menu aria-label="打开工具舱">${MENU_SVG}</button>
            <input type="search" class="mc-hu-input" placeholder="搜索点位 / 城市…" aria-label="搜索地图点位" enterkeyhint="search" />
            <button type="button" class="mc-hu-btn" data-mc-cards aria-label="切换点位简要小卡">${CARD_SVG}</button>
          </div>
          <div class="mc-search-drop" hidden></div>
          <div class="mc-hud">
            <div class="mc-hud-l"><i class="mc-hud-dot"></i><span data-hud-scope>全部范围</span><span class="mc-hud-mut" data-hud-count></span></div>
            <div class="mc-hud-r">
              <span class="mc-hud-cap">筛选</span>
              <button type="button" class="mc-hu-lens" aria-label="展开地图双波轮筛选" title="国家与城市机械波轮">${FUNNEL_SVG}<span class="mc-lens-badge" hidden></span></button>
            </div>
          </div>
        </div>
      </div>`;
    mapWrap.appendChild(root);
    stackEl = root.querySelector('.mc-stack');
    latchEl = root.querySelector('.mc-latch');
    const syncCardsBtn = (on) => { const b = stackEl.querySelector('[data-mc-cards]'); if (b) b.classList.toggle('is-on', !!on); };
    syncCardsBtn(getMiniCardsEnabled());
    disposeMiniSub = subscribeMiniCards(syncCardsBtn);
    stackEl.querySelector('[data-mc-cards]').addEventListener('click', () => setMiniCardsEnabled(!getMiniCardsEnabled()));
    stackEl.querySelector('[data-mc-menu]').addEventListener('click', openTools);
    stackEl.querySelector('.mc-hu-lens').addEventListener('click', () => (lensOpen ? closeLens('toggle') : openLens()));

    dock = createMapCapsuleDock({
      doc,
      onTab: (k) => {
        if (k === 'map') { closeLens('tab'); return; }
        win.location.href = k === 'feed' ? './list.html' : k === 'plan' ? './today.html' : './account.html';
      },
      onToggleFan: toggleFan,
    });
    mapWrap.appendChild(dock.el);

    bindLatch();
    bindSearch();
    // 手机端不再挂载或监听 #sidebar 目录抽屉（纯工具抽屉与点位 Tab 分工）

    // 初始即把本机记忆的 Lens 筛选应用到图针层
    if (opts.onFilterApplied) opts.onFilterApplied(lensState, { fitView: false });
    renderHud();
    renderLensBadge();
    active = true;
  }

  function teardown() {
    if (!active) return;
    if (fanHandle) fanHandle.close('teardown');
    if (focusTimer) { win.clearInterval(focusTimer); focusTimer = null; }
    // 只关闭本组件自有的浮层（共享栈里可能有详情卡等非本组件浮层，严禁 closeAll 误伤）
    for (const id of ['mc-lens', 'mc-lens-more', 'mc-tools', 'mc-gpx-actions', 'mc-routes-sheet']) {
      if (stack.isOpen(id)) stack.close(id, 'teardown');
    }
    if (disposeBack) { disposeBack(); disposeBack = null; }
    if (disposeMiniSub) disposeMiniSub();
    // catalogObserver 已随套娃抽屉一并移除
    if (root) root.remove();
    if (dock) dock.el.remove();
    doc.documentElement.classList.remove('mc-mobile-on');
    lensOpen = false; fanOpen = false; lensWrap = null; cellCache = { country: [], city: [] };
    active = false;
  }

  function syncViewport() {
    const narrow = win.innerWidth < 768;
    if (narrow && !active) { doc.documentElement.classList.add('mc-mobile-on'); buildAndMount(); }
    else if (!narrow && active) teardown();
  }
  win.addEventListener('resize', syncViewport);
  syncViewport();

  return {
    get lensState() { return lensState; },
    get isActive() { return active; },
    openLens, closeLens, setCollapsed,
    applyLens: (next, o) => commitLens(next, o),
    refresh: () => { renderHud(); },
    resetStorageKey: LENS_STORAGE_KEY,
  };
}
