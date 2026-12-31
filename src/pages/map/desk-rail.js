// 桌面 64px 工具轨（与手机纯工具抽屉共享 tools-registry 定义与 map-tools-runner 分发）
// 目录列收窄为可折叠（宽度变量 --map-sb-w），详情继续悬浮在地图上不固定右栏，避免三栏挤压地图。
// 波轮工具点击直接展开真「双机械波轮」端无关面板（lens-panel.js），不再假动作滚侧栏。
import './desk-rail.css';
import { MAP_TOOLS } from '../../domain/map/tools-registry.js';
import { iconSvg } from '../../shared/ui/ui-icons.js';
import { getMiniCardsEnabled, setMiniCardsEnabled, subscribeMiniCards } from '../../shared/prefs/service.js';
import { openExpandDock } from '../../shared/ui/expand-dock.js';
import { createMapToolRunner } from './map-tools-runner.js';
import { LENS_DECK_INNER_HTML, createLensPanelController } from './lens/lens-panel.js';
import { openOfflineMapManager } from '../../client/offline/native-offline-service.js';

const DESK_LENS_ID = 'desk-lens-panel';

export function createDeskRail(ctx) {
  let nav = null;
  let fanHandle = null;
  let unsubMini = null;
  let bound = false;
  let deskLensPanel = null, deskLensCtl = null;
  let onResize = null;

  function setDirClosed(closed) {
    const sb = document.getElementById('sidebar');
    const btn = nav && nav.querySelector('[data-dr-dir]');
    if (sb) sb.classList.toggle('closed', !!closed);
    const legacyToggle = document.getElementById('sidebar-toggle');
    if (legacyToggle) legacyToggle.textContent = closed ? '▶ 展开' : '◀ 收起';
    if (btn) { btn.classList.toggle('is-on', !closed); btn.setAttribute('aria-expanded', String(!closed)); }
    setTimeout(() => { if (ctx.map && typeof ctx.map.invalidateSize === 'function') ctx.map.invalidateSize(); }, 280);
  }

  function toggleDir() {
    const sb = document.getElementById('sidebar');
    if (!sb) return;
    setDirClosed(!sb.classList.contains('closed'));
  }

  function syncDeskLensBtn(open) {
    if (!nav) return;
    const b = nav.querySelector('[data-desk-tool="lens"]');
    if (b) b.classList.toggle('is-on', !!open);
  }

  function closeDeskLens(reason = 'close') {
    if (ctx.mapOverlayStack && ctx.mapOverlayStack.isOpen(DESK_LENS_ID)) {
      ctx.mapOverlayStack.close(DESK_LENS_ID, reason);
      return;
    }
    if (deskLensPanel) deskLensPanel.remove();
    deskLensPanel = null;
    if (deskLensCtl) { deskLensCtl.resetCellCache(); deskLensCtl = null; }
    syncDeskLensBtn(false);
  }

  function toggleDeskLens() {
    if (window.innerWidth < 768) { closeDeskLens('narrow'); return; }
    if (deskLensPanel) { closeDeskLens('toggle'); return; }
    // 3A 互斥：打开桌面波轮前自动收起底图切换弹层（两者永不同时出现）
    try { if (ctx.layersApi && typeof ctx.layersApi.closeBasemapPop === 'function') ctx.layersApi.closeBasemapPop('lens-open'); } catch { /* ignore */ }
    const host = document.querySelector('.map-wrap');
    if (!host || !ctx.mapOverlayStack) return;
    deskLensPanel = document.createElement('div');
    deskLensPanel.className = 'mc-lens-wrap mc-desk-lens-panel';
    deskLensPanel.setAttribute('data-desk-lens-panel', '1');
    deskLensPanel.innerHTML = LENS_DECK_INNER_HTML;
    host.appendChild(deskLensPanel);
    deskLensCtl = createLensPanelController({
      doc: document, win: window,
      getLensWrap: () => deskLensPanel,
      getLensState: () => ctx.mapLensState || { country: '全部', city: '全部城市' },
      points: ctx.points || [],
      onCommit: (next, o) => {
        if (ctx.commitLensFilter) ctx.commitLensFilter(next, { save: true, fit: !!(o && o.fit) });
        if (deskLensCtl) deskLensCtl.renderDrums();
      },
      onMore: null,
      onResetToast: () => { if (ctx.mapToast) ctx.mapToast('已重置地图筛选'); },
    });
    deskLensCtl.bindCommon({ withMore: false });
    deskLensCtl.renderDrums();
    ctx.mapOverlayStack.open({
      id: DESK_LENS_ID, modal: false, inPlace: true, el: deskLensPanel,
      onClose: () => {
        const p = deskLensPanel;
        deskLensPanel = null;
        if (p) p.remove();
        if (deskLensCtl) { deskLensCtl.resetCellCache(); deskLensCtl = null; }
        syncDeskLensBtn(false);
      },
    });
    syncDeskLensBtn(true);
  }

  function openTheme() {
    if (ctx.miniCards) ctx.miniCards.setModalOpen(true);
    import('../../shared/theme/dialog.js').then((m) => {
      m.openThemeDialog({ onClose: () => { if (ctx.miniCards) ctx.miniCards.setModalOpen(false); } });
    }).catch(() => { if (ctx.miniCards) ctx.miniCards.setModalOpen(false); });
  }

  const runTool = createMapToolRunner({
    'mini-cards': () => { setMiniCardsEnabled(!getMiniCardsEnabled()); },
    'lens': () => toggleDeskLens(),
    'routes': () => { setDirClosed(false); const t = document.getElementById('tab-routes'); if (t) t.click(); },
    'gpx': () => { if (ctx.gpxToolbox) void ctx.gpxToolbox.toggle(); else if (ctx.mapToast) ctx.mapToast('GPX 工具尚未就绪'); },
    'calendar': () => { if (ctx.trackCalendar) void ctx.trackCalendar.toggle(); else if (ctx.mapToast) ctx.mapToast('跑步日历尚未就绪'); },
    'offline': () => { void openOfflineMapManager({ map: ctx.map, points: ctx.points, onToast: ctx.mapToast }); },
    'theme': () => openTheme(),
    'data-settings': () => { window.location.href = './account.html?view=settings'; },
  });

  function toggleFan() {
    if (!ctx.mapOverlayStack) return;
    if (fanHandle) { fanHandle.close('toggle'); fanHandle = null; return; }
    fanHandle = openExpandDock({
      stack: ctx.mapOverlayStack,
      doc: document,
      isMember: false,
      capsule: true,
      onClose: () => { fanHandle = null; },
      onAction: (id) => {
        if (id === 'gpx') { if (ctx.gpxToolbox) void ctx.gpxToolbox.toggle(); }
        else if (id === 'note') window.location.href = './notes.html';
        else if (id === 'photo') window.location.href = './album.html';
        else if (id === 'checkin' && ctx.checkinArm) ctx.checkinArm.arm();
      },
    });
  }

  function mountDeskRail() {
    if (bound) return;
    const layout = document.querySelector('.map-layout');
    if (!layout) return;
    bound = true;
    if (document.getElementById('map-desk-rail')) { nav = document.getElementById('map-desk-rail'); return; }
    nav = document.createElement('nav');
    nav.className = 'map-desk-rail';
    nav.id = 'map-desk-rail';
    nav.setAttribute('aria-label', '地图工具轨');
    nav.innerHTML = `
      <button type="button" class="dr-btn" data-dr-dir title="展开或收起左侧目录列" aria-label="展开或收起左侧目录列">${iconSvg('sidebar')}</button>
      <div class="dr-sep"></div>
      ${MAP_TOOLS.map((t) => { const tip = t.id === 'lens' ? '国家与城市双波轮筛选' : t.title; return `<button type="button" class="dr-btn${t.id === 'mini-cards' && getMiniCardsEnabled() ? ' is-on' : ''}" data-desk-tool="${t.id}" title="${tip}" aria-label="${tip}">${iconSvg(t.icon)}</button>`; }).join('')}
      <div class="dr-spacer"></div>
      <button type="button" class="dr-btn is-plus" data-dr-fan title="展开工具栏" aria-label="展开工具栏">+</button>
      <button type="button" class="dr-btn" data-dr-me title="我的" aria-label="我的">${iconSvg('user')}</button>`;
    layout.prepend(nav);

    const syncMini = (on) => {
      if (!nav) return;
      const b = nav.querySelector('[data-desk-tool="mini-cards"]');
      if (b) b.classList.toggle('is-on', !!on);
    };
    unsubMini = subscribeMiniCards(syncMini);

    nav.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-dr-dir]')) { toggleDir(); return; }
      if (t.closest('[data-dr-fan]')) { toggleFan(); return; }
      if (t.closest('[data-dr-me]')) { window.location.href = './account.html'; return; }
      const tb = t.closest('[data-desk-tool]');
      if (tb) runTool(tb.dataset.deskTool);
    });

    onResize = () => { if (window.innerWidth < 768 && deskLensPanel) closeDeskLens('resize'); };
    window.addEventListener('resize', onResize);
  }

  return {
    mountDeskRail,
    disposeDeskRail: () => {
      closeDeskLens('dispose');
      if (onResize) { window.removeEventListener('resize', onResize); onResize = null; }
      if (unsubMini) unsubMini();
      if (nav) nav.remove();
      nav = null;
      bound = false;
    },
  };
}
