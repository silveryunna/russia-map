// 桌面 64px 工具轨（与手机纯工具抽屉共享 tools-registry 定义与 map-tools-runner 分发）
// 目录列收窄为可折叠（宽度变量 --map-sb-w），详情继续悬浮在地图上不固定右栏，避免三栏挤压地图。
import './desk-rail.css';
import { MAP_TOOLS } from '../../domain/map/tools-registry.js';
import { iconSvg } from '../../shared/ui/ui-icons.js';
import { getMiniCardsEnabled, setMiniCardsEnabled, subscribeMiniCards } from '../../shared/prefs/service.js';
import { openExpandDock } from '../../shared/ui/expand-dock.js';
import { createMapToolRunner } from './map-tools-runner.js';

export function createDeskRail(ctx) {
  let nav = null;
  let fanHandle = null;
  let unsubMini = null;
  let bound = false;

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

  function ensureDirOpen() {
    const sb = document.getElementById('sidebar');
    if (sb && sb.classList.contains('closed')) setDirClosed(false);
  }

  function openLegacyGpx(selector = null) {
    const b = document.querySelector('[data-gpx-entry]');
    if (!b) { ctx.mapToast && ctx.mapToast('GPX 工具尚未就绪'); return; }
    if (!b.textContent.startsWith('收起')) b.click();
    if (selector) setTimeout(() => { const el = document.querySelector(selector); if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 150);
  }

  function openTheme() {
    if (ctx.miniCards) ctx.miniCards.setModalOpen(true);
    import('../../shared/theme/dialog.js').then((m) => {
      m.openThemeDialog({ onClose: () => { if (ctx.miniCards) ctx.miniCards.setModalOpen(false); } });
    }).catch(() => { if (ctx.miniCards) ctx.miniCards.setModalOpen(false); });
  }

  const runTool = createMapToolRunner({
    'mini-cards': () => { setMiniCardsEnabled(!getMiniCardsEnabled()); },
    'lens': () => { ensureDirOpen(); const el = document.querySelector('#sidebar .sb-tags') || document.getElementById('city-pills'); if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); ctx.mapToast && ctx.mapToast('桌面端分类筛选在左侧目录（手机端为双波轮）'); },
    'routes': () => { ensureDirOpen(); const t = document.getElementById('tab-routes'); if (t) t.click(); },
    'gpx': () => openLegacyGpx(),
    'calendar': () => { const b = document.querySelector('[data-track-cal-entry]'); if (b && !b.textContent.startsWith('收起')) b.click(); },
    'offline': () => { window.location.href = './today.html#offline-pack'; },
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
        if (id === 'gpx') openLegacyGpx();
        else if (id === 'note') window.location.href = './notes.html';
        else if (id === 'photo') window.location.href = './album.html';
        else if (id === 'checkin' && ctx.onArmCheckin) ctx.onArmCheckin();
      },
    });
  }

  function mountDeskRail() {
    if (bound) return;
    const layout = document.querySelector('.map-layout');
    if (!layout) return;
    bound = true;
    if (document.getElementById('map-desk-rail')) return;
    nav = document.createElement('nav');
    nav.className = 'map-desk-rail';
    nav.id = 'map-desk-rail';
    nav.setAttribute('aria-label', '地图工具轨');
    nav.innerHTML = `
      <button type="button" class="dr-btn" data-dr-dir title="展开或收起左侧目录列" aria-label="展开或收起左侧目录列">${iconSvg('sidebar')}</button>
      <div class="dr-sep"></div>
      ${MAP_TOOLS.map((t) => { const tip = t.id === 'lens' ? '分类筛选（展开左侧目录分类标签）' : t.title; return `<button type="button" class="dr-btn${t.id === 'mini-cards' && getMiniCardsEnabled() ? ' is-on' : ''}" data-desk-tool="${t.id}" title="${tip}" aria-label="${tip}">${iconSvg(t.icon)}</button>`; }).join('')}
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
  }

  return { mountDeskRail, disposeDeskRail: () => { if (unsubMini) unsubMini(); if (nav) nav.remove(); bound = false; } };
}
