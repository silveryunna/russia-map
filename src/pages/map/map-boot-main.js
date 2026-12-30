// 地图职责子模块（P3.3b 从 map.js 按职责拆分；所有共享状态与跨模块函数统一经 ctx 访问，工厂内部不重复 import 页面根模块）
import * as L from 'leaflet';
import { installShortcuts } from '../../shared/shortcuts.js';
import { installAppNav } from '../../shared/app-nav.js';
import { createCheckinArmMachine } from '../../domain/map/checkin-arm.js';
import { createCheckinArmView } from './checkin-arm-view.js';
import { createDetailPresenter } from '../../client/ui/detail-presenter.js';
import { mountMapMobileShell } from './lens/mobile-shell.js';
import { loadLensFilter, reduceLensFilter } from '../../domain/map/lens-filter.js';
import { readToken } from '../../shared/auth-session.js';
import { getAppOverlayStack, installAppBackHandlers } from '../../shared/ui/back-manager.js';
import { bootstrapTaxonomySync } from '../../shared/taxonomy/cloud-bootstrap.js';
import { createTaxonomyPersonalSyncController } from '../../client/storage/entity-extensions.js';
import { installGpxToolboxEntry } from './track/entry-control.js';
import { installTrackCalendarEntry } from './track/calendar-entry.js';
import { installMiniCards } from './mini-cards.js';
import { initTheme } from '../../shared/theme/runtime.js';
import { navLinks, navHref } from './nav.js';
import { initPlayer, playRoute } from './player.js';
import { pushRecentId, sanitizeRecentIds, RECENT_POINTS_STORAGE_KEY } from '../../domain/map/tools-registry.js';
import { openVisitRepository } from '../../client/storage/visit-repository.js';
import { showDegradedBanner } from '../../shared/degraded-banner.js';
import { initDataSafety } from '../../shared/data-safety.js';
import { loadRegions, visiblePoints as filterVisiblePoints } from '../../shared/regions.js';
import { getPlaceDirectory } from '../../shared/place-directory.js';

export function createMapBoot(ctx) {
  async function main() {
    L.Marker.mergeOptions({ autoPanOnFocus: false }); // 关闭 Leaflet 默认聚焦平移（否则点击图针先触发 _panOnFocus -> panInside 移地图）
    if (typeof window === 'undefined' || !document.getElementById('map')) {
      throw new Error('当前页面不存在 #map 容器，拒绝启动地图模块');
    }
    window.L = L;
    try { ctx.mapLensState = loadLensFilter(localStorage); } catch { ctx.mapLensState = loadLensFilter(null); }
    try { ctx.sbViewMode = localStorage.getItem('map.sb.view.v1') === 'cards' ? 'cards' : 'tree'; } catch { ctx.sbViewMode = 'tree'; }
    ctx.selectionStore.subscribe(ctx.onSelectionStoreChange);
    // 旧轨迹分享链接 ?trackShare=<token> 统一重定向到 SharePack 只读页 /s/<token>（token 同一，旧查看器已退役）
    const legacyTrackShareToken = new URLSearchParams(location.search).get('trackShare');
    if (legacyTrackShareToken) {
      window.location.replace('./s/' + encodeURIComponent(legacyTrackShareToken));
      return;
    }
    // markercluster 的 UMD 引用全局 L，须在设置 window.L 后动态加载
    await import('leaflet.markercluster');
    initTheme(); // 先应用本机保存的信号黄/纯黄主题变量，再渲染地图壳
  
    // Visit repository 启动时会通过 legacy-import 做一次性迁移；之后打卡只读 IndexedDB 分区库内存投影
    let overlays = [];
    // 全命名解构（不用跳逗号，避免漏项错位白屏）；所有页面离线预缓存由 SW 负责
    const placeDir = getPlaceDirectory();
    const [rVisitRepo, rPoints, rRoutes, rMeta, rOverlays, chinaBoundaryData, ratingsData, rRegionIndex, rGitCategoryOverrides] = await Promise.all([
      openVisitRepository({
        onChange: (checkins) => {
          ctx.state.checked = new Set(Object.keys(checkins));
          if (ctx.map) { ctx.refreshMarkers(); ctx.renderSidebar(); ctx.renderChrome(); }
        },
      }),
      placeDir.getAll(),
      placeDir.getRoutes(),
      placeDir.getMeta(),
      placeDir.getOverlays(),
      fetch('./data/china-boundary.json').then(r => r.json()).catch(() => null),
      placeDir.getRatings(),
      loadRegions(),
      placeDir.getCategoryOverrides().catch(() => ({})),
    ]);
    ctx.visitRepo = rVisitRepo; ctx.points = rPoints; ctx.routes = rRoutes; ctx.meta = rMeta; overlays = rOverlays;
    ctx.regionIndex = rRegionIndex;
    window.__chinaBoundary__ = chinaBoundaryData;
    window.__ratings__ = ratingsData;
    // 关闭板块（enabled=false）的点位不进地图、不计入统计；数据文件本身保留（当前全部板块含中国 cn 均已启用）
    ctx.points = filterVisiblePoints(ctx.points, ctx.regionIndex);
    ctx.taxCloud = bootstrapTaxonomySync({
      points: ctx.points,
      gitCategoryOverrides: rGitCategoryOverrides || {},
      personalSyncFactory: ({ index }) => createTaxonomyPersonalSyncController({
        index,
        engineProvider: () => import('../../client/storage/runtime-sync.js').then((m) => m.getUserSyncEngine()).then((r) => (r && r.engine) || null),
      }),
    }); ctx.taxRuntime = ctx.taxCloud.index;
    if (placeDir && placeDir.attachTaxonomy) placeDir.attachTaxonomy(ctx.taxCloud.index);
    if (ctx.meta && Array.isArray(ctx.meta.cities)) ctx.meta.cities = ctx.meta.cities.filter(c => ctx.points.some(p => p.city === c));
    ctx.state.checked = new Set(Object.keys(ctx.visitRepo.getCheckins()));
    if (ctx.visitRepo.degraded) showDegradedBanner('IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限');
    else void initDataSafety({ store: ctx.visitRepo.store }).catch(() => {});
    window.__overlaysData__ = overlays || [];
    ctx.pointByName = new Map(ctx.points.map(p => [p.name, p]));
    ctx.pointById = new Map(ctx.points.map(p => [p.id, p]));
  
    installAppNav({ variant: 'sidebar' });
    await ctx.initMap();
    ctx.map.on('popupopen', ctx.onPopupOpenMoments);
    ctx.map.on('popupopen', ctx.bindPopupButtons);
    ctx.map.on('popupopen', ctx.bindTaxonomyEditor);
    // 个人云端拉取或公共覆盖刷新时：只原地换受影响 marker 图标并刷新一次侧栏，不重建 marker、不关弹窗
    ctx.taxRuntime.onChange((ids) => {
      for (const id of ids || []) {
        const m = ctx.markerById.get(id);
        const maker = ctx.iconMakerById.get(id);
        if (m && maker) m.setIcon(maker(ctx.state.selected === id));
      }
      ctx.renderSidebar();
    });
    // 信标配色切换控件（Leaflet 原生角落控件，DOM 事件绑定符合 CSP；切换不触发 fitBounds 拉回视野）
  {
    const modes = [
      ['category', '信标：多彩分类'],
      ['titanium', '信标：深钛黑'],
      ['city', '信标：按城市色'],
    ];
    const PinModeControl = L.Control.extend({
      onAdd() {
        const btn = L.DomUtil.create('button', 'pin-mode-legacy-btn');
        btn.type = 'button';
        btn.style.cssText = 'background:var(--surface);color:var(--text-1);border:1px solid var(--border);border-radius:8px;padding:6px 10px;cursor:pointer;box-shadow:var(--e2);font:12px system-ui';
        let idx = 0;
        btn.textContent = modes[idx][1];
        L.DomEvent.on(btn, 'click', L.DomEvent.stop);
        btn.addEventListener('click', () => {
          idx = (idx + 1) % modes.length;
          ctx.pinCoatingMode = modes[idx][0];
          btn.textContent = modes[idx][1];
          ctx.refreshMarkers();
        });
        return btn;
      },
    });
    new PinModeControl({ position: 'topright' }).addTo(ctx.map);
    installGpxToolboxEntry({ map: ctx.map, LRef: L }); // GPX 工具箱：懒加载分包，本地解析零上传
    installTrackCalendarEntry({ map: ctx.map, LRef: L }); // 跑步日历：独立懒加载分包，游客纯本机、成员后台云端补拉
  
    initPlayer({ map: ctx.map, state: ctx.state, markerById: ctx.markerById, routePoints: ctx.routePoints, currentRoute: ctx.currentRoute, renderSidebar: ctx.renderSidebar });
    let allowLegacyPopup = false; // 仅「完整档案」显式请求时放行旧弹窗（autoPan:false 也不移地图）；其余统一进悬浮 BottomSheet
    // 地图页唯一共享 OverlayStack：详情、Lens、工具栈全部进同一栈，Esc 与安卓返回由这一处 installBackHandlers 统一按 LIFO 消费
    ctx.mapOverlayStack = getAppOverlayStack(document);
    installAppBackHandlers({
      doc: document,
      onBeforeClose: (reason) => {
        if (ctx.mapOverlayStack.count() > 0) return false; // 有浮层在栈内时优先关栈顶浮层（closeTop）
        if (ctx.checkinArm && ctx.checkinArm.isArmed()) { ctx.checkinArm.disarm(reason === 'escape' ? 'escape' : 'back'); return true; }
        return false;
      },
    });
    ctx.detailPresenter = createDetailPresenter({
      map: ctx.map,
      overlayStack: ctx.mapOverlayStack,
      getNavTarget: (p) => navHref(p, navLinks(p)),
      onOpenLegacyPopup: (p) => {
        const m = ctx.markerById.get(p.id);
        if (!m || !ctx.map.hasLayer(m)) return;
        if (ctx.detailPresenter) ctx.detailPresenter.close();
        allowLegacyPopup = true;
        const pop = m.getPopup && m.getPopup();
        if (pop) pop.options.autoPan = false; // 铁律：打开任何详情/弹窗都不自动平移地图
        try { ctx.selectMarkerOnMap(p.id, m); m.openPopup(); } finally { allowLegacyPopup = false; }
      },
      onModalChange: (open) => { if (ctx.miniCards) ctx.miniCards.setModalOpen(open); },
      onLayoutChange: () => { if (ctx.miniCards) ctx.miniCards.refresh(); },
      isVisited: (p) => ctx.state.checked.has(p.id),
      onToggleVisit: (id) => ctx.toggleVisitById(id),
      getStore: () => (ctx.visitRepo ? ctx.visitRepo.store : null),
      getPlatformEntry: (p) => ((window.__ratings__ && window.__ratings__.items) ? window.__ratings__.items[p.id] : null),
      getLoggedIn: () => !!readToken(),
      onAfterSave: async () => {
        const b = await import('../../client/storage/runtime-sync.js').then((m) => m.getUserSyncEngine()).catch(() => null);
        if (b && b.engine && typeof b.engine.syncNow === 'function') await b.engine.syncNow().catch(() => {});
      },
      onDetailClosed: () => {
        if (ctx.selectionStore && typeof ctx.selectionStore.getSelectedId === 'function' && ctx.selectionStore.getSelectedId()) ctx.selectionStore.select(null);
        // ?pid= 深链临时豁免在详情关闭时解除，恢复本机 Lens 过滤视野（绝不改写 map.filter.v1）
        if (ctx.focusExemptPid) {
          ctx.focusExemptPid = null;
          ctx.refreshMarkers();
        }
      },
    });
    // 一次选点打卡模式：纯状态机 + 底部悬浮提示；Esc 与返回键统一由上方共享 OverlayStack 的 onBeforeClose 处理
    ctx.checkinArm = createCheckinArmMachine();
    ctx.checkinArmView = createCheckinArmView({ map: ctx.map, mapWrap: document.querySelector('.map-wrap'), onCancel: () => ctx.checkinArm.disarm('cancel-btn') });
    ctx.checkinArm.subscribe((armed) => ctx.checkinArmView.sync(armed));
  
    ctx.map.on('popupopen', (e) => {
      if (ctx.checkinArm && ctx.checkinArm.isArmed()) {
        const src = e.popup && e.popup._source;
        let pid = null;
        for (const [id, mk] of ctx.markerById) { if (mk === src) { pid = id; break; } }
        if (ctx.map) ctx.map.closePopup(e.popup);
        if (pid) void ctx.runArmedPick(pid);
        return;
      }
      if (!ctx.detailPresenter) return;
      if (allowLegacyPopup) { ctx.detailPresenter.close(); return; }
      const src = e.popup && e.popup._source;
      let pid = null;
      for (const [id, mk] of ctx.markerById) { if (mk === src) { pid = id; break; } }
      const p = pid && ctx.pointById.get(pid);
      if (!p) { if (ctx.map) ctx.map.closePopup(e.popup); return; }
      if (ctx.map) ctx.map.closePopup(e.popup); // 立即关掉旧 popup，只展示悬浮 BottomSheet（旧 popup autoPan:false 从未平移地图）
      ctx.selectionStore.select(pid);
      ctx.detailPresenter.open(p);
    });
    ctx.miniCards = installMiniCards({
      map: ctx.map, L,
      getMarkers: () => Array.from(ctx.markerById.entries()).map(([id, m]) => ({ p: ctx.pointById.get(id), m })).filter((x) => x.p),
      getSelectedId: () => ctx.selectionStore.getSelectedId(),
      getDistanceMeters: (p) => ctx.myDist(p),
      onOpenPoint: (pid) => { if (ctx.checkinArm && ctx.checkinArm.isArmed()) { void ctx.runArmedPick(pid); return; } const p = ctx.pointById.get(pid); if (p && ctx.detailPresenter) ctx.detailPresenter.open(p); },
      onSummaryActivate: (info) => { // 用户显式点击聚合摘要卡才主动放大到该群组中心
        if (info && Number.isFinite(info.lat) && Number.isFinite(info.lng)) ctx.map.flyTo([info.lat, info.lng], Math.min(ctx.map.getZoom() + 2, 13));
      },
      onToggleToast: (on) => ctx.mapToast(on ? '点位简要小卡已开启（仅本机记忆）' : '点位简要小卡已关闭'),
      openSettings: async () => {
        const { openThemeDialog } = await import('../../shared/theme/dialog.js');
        ctx.miniCards?.setModalOpen(true);
        openThemeDialog({ onClose: () => ctx.miniCards?.setModalOpen(false) });
      },
      getClusterGroups: () => Array.from(ctx.regionGroups.values()),
    });
    // 详情 BottomSheet 挂在外部 OverlayStack host 下（不在 mapWrap 内），通过 LayoutArbiter registerZone 注册保留区让小卡避让
    if (ctx.miniCards && typeof ctx.miniCards.registerZone === 'function') {
      ctx.miniCards.registerZone('place-detail-sheet', () => {
        const el = document.querySelector('[data-place-detail]');
        if (!el || !el.isConnected) return null;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 ? r : null;
      });
    }
    ctx.rebuildLensPred();
    ctx.mapMobileShell = mountMapMobileShell({
      overlayStack: ctx.mapOverlayStack,
      map: ctx.map,
      mapWrap: document.querySelector('.map-wrap'),
      points: ctx.points,
      isMember: () => !!readToken(),
      getVisibleCount: () => ctx.visiblePoints().length,
      onFilterApplied: (lens, lensMeta) => {
        ctx.mapLensState = lens;
        ctx.rebuildLensPred();
        ctx.refreshMarkers();
        if (lensMeta && lensMeta.fitView) ctx.fitLensBounds();
      },
      onSearch: (q) => ctx.matchPoints(q).map((x) => x.p),
      onPickPoint: (p) => {
        // 搜索命中 Lens 之外的点位时先放开地图筛选（applyLens 内部统一刷新一次），再飞行，避免多重刷新抖动
        const reset = reduceLensFilter(ctx.mapLensState, { type: 'reset' });
        if (ctx.mapMobileShell) { ctx.mapMobileShell.applyLens(reset, { save: true, fit: false }); ctx.mapMobileShell.closeLens('pick'); }
        else { ctx.mapLensState = reset; ctx.rebuildLensPred(); ctx.refreshMarkers(); }
        ctx.flyToPoint(p);
      },
      onOpenTheme: async () => {
        const { openThemeDialog } = await import('../../shared/theme/dialog.js');
        ctx.miniCards?.setModalOpen(true);
        openThemeDialog({ onClose: () => ctx.miniCards?.setModalOpen(false) });
      },
      onToast: (s) => ctx.mapToast(s),
      getRoutes: () => ctx.routes || [],
      onSelectRoute: (rid) => {
        const r = (ctx.routes || []).find((x) => x.id === rid);
        if (!r || !ctx.map) return;
        ctx.state.tab = 'routes'; ctx.state.routeId = r.id; ctx.selectionStore.select(null);
        ctx.suppressFit = true;
        ctx.refreshMarkers(); ctx.renderSidebar(); ctx.renderChrome();
        const pts = ctx.routePoints(r).map((x) => ctx.mapProjector.toMap(x.p.lat, x.p.lon));
        if (pts.length) ctx.map.flyToBounds(L.latLngBounds(pts), { padding: [56, 56], maxZoom: 13, duration: 0.6 });
      },
      onPlayRoute: (rid) => {
        const r = (ctx.routes || []).find((x) => x.id === rid);
        if (!r || !ctx.map) return;
        ctx.state.tab = 'routes'; ctx.state.routeId = r.id;
        ctx.refreshMarkers(); ctx.renderSidebar(); ctx.renderChrome();
        setTimeout(() => { try { playRoute(); } catch { /* 播放异常不阻塞浏览 */ } }, 250);
      },
      onArmCheckin: () => { if (ctx.detailPresenter) ctx.detailPresenter.close(); if (ctx.checkinArm) ctx.checkinArm.arm(); },
      isCheckinArmed: () => !!(ctx.checkinArm && ctx.checkinArm.isArmed()),
      onDisarmCheckin: (reason) => { if (ctx.checkinArm) ctx.checkinArm.disarm(reason || 'back'); },
      isDetailOpen: () => !!(ctx.detailPresenter && ctx.detailPresenter.isOpen()),
      onDetailClose: () => { if (ctx.detailPresenter) ctx.detailPresenter.close(); },
    });
    // 非地图页展开式工具栈「GPX 与跑步」跨页直达：消费一次 ?tool=gpx 参数
    if (new URLSearchParams(location.search).get('tool') === 'gpx') {
      try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
      setTimeout(() => {
        const b = document.querySelector('[data-gpx-entry]');
        if (b && !b.textContent.startsWith('收起')) b.click();
      }, 450);
    }
  }
  
    ctx.bindEvents();
    if (typeof ctx.mountDeskRail === 'function') ctx.mountDeskRail();
    ctx.refreshMarkers();
    ctx.renderSidebar();
    ctx.renderChrome();
    // ?pid= 深链：只消费显式点位 id 定位一次，不改写用户 map.filter.v1；临时豁免穿透当前 Lens，关闭详情恢复
    try {
      const deepPid = new URLSearchParams(location.search).get('pid');
      if (deepPid) {
        const clean = new URL(location.href);
        clean.searchParams.delete('pid');
        try { history.replaceState(null, '', clean.pathname + clean.search + clean.hash); } catch { /* ignore */ }
        const target = ctx.pointById.get(deepPid);
        if (target && !target.pending) {
          ctx.focusExemptPid = target.id;
          if (ctx.state.tab !== 'points') { ctx.state.tab = 'points'; ctx.state.routeId = null; }
          if (ctx.state.city !== '全部' && target.city !== ctx.state.city) ctx.state.city = '全部';
          ctx.state.region = '';
          if (typeof ctx.syncRegionVisibility === 'function') ctx.syncRegionVisibility();
          ctx.refreshMarkers();
          ctx.renderSidebar();
          ctx.renderChrome();
          if (ctx.map) ctx.map.flyTo(ctx.mapProjector.toMap(target.lat, target.lon), Math.max(ctx.map.getZoom(), 14), { duration: 0.5 });
          ctx.selectionStore.select(target.id);
          if (ctx.detailPresenter) ctx.detailPresenter.open(target);
          try { localStorage.setItem(RECENT_POINTS_STORAGE_KEY, JSON.stringify(pushRecentId(sanitizeRecentIds(JSON.parse(localStorage.getItem(RECENT_POINTS_STORAGE_KEY) || '[]')), target.id))); } catch { /* ignore */ }
          ctx.mapToast('已定位「' + target.name + '」（地图双波轮未改，关闭详情即恢复）');
        } else {
          ctx.mapToast('未找到该点位（可能已合并或移除）');
        }
      }
    } catch (e) { console.warn('deep-link pid handle failed', e); }
    installShortcuts({
      search: ctx.focusSidebarSearch,
      region: ctx.cycleRegion,
      nextPoint: () => ctx.stepPoint(1),
      prevPoint: () => ctx.stepPoint(-1),
      sidebar: () => document.getElementById('sidebar-toggle').click(),
      today: () => { location.href = './today.html'; },
      plan: () => { location.href = './plan.html'; },
    });
  }

  return { main };
}

