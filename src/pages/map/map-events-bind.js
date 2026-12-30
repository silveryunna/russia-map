// 地图职责子模块（侧栏与目录事件委托；所有影响地图点位集合的操作一律 dispatch applyMapFilter，无私改筛选状态）
import { playRoute, stopPlay } from './player.js';

export function createMapEvents(ctx) {
  function bindEvents() {
    const sidebar = document.getElementById('sidebar');
    const toggleBtn = document.getElementById('sidebar-toggle');
    if (!sidebar || !toggleBtn) return;
    const syncToggle = () => {
      const closed = sidebar.classList.contains('closed');
      toggleBtn.textContent = closed ? '▶ 展开' : '◀';
    };
    toggleBtn.addEventListener('click', () => {
      sidebar.classList.toggle('closed');
      syncToggle();
      setTimeout(() => ctx.map.invalidateSize(), 260);
    });
    if (window.innerWidth < 768) sidebar.classList.add('closed');
    syncToggle();

    const ptsTab = document.getElementById('tab-points');
    const routesTab = document.getElementById('tab-routes');
    const lifeTab = document.getElementById('tab-life');
    if (ptsTab) ptsTab.addEventListener('click', () => {
      ctx.state.sbTab = 'points';
      ctx.selectionStore.select(null);
      ctx.applyMapFilter({ type: 'set-view-mode', view: 'points' });
    });
    if (routesTab) routesTab.addEventListener('click', () => {
      // 只切侧栏内容到动线列表；不进入空 route 模式、不清空地图点位。选中具体路线后才 openRouteById
      ctx.state.sbTab = 'routes';
      ctx.renderSidebar();
      ctx.renderChrome();
    });
    if (lifeTab) lifeTab.addEventListener('click', () => {
      ctx.state.sbTab = 'life';
      ctx.selectionStore.select(null);
      ctx.applyMapFilter({ type: 'set-view-mode', view: 'life' });
    });

    const cityPills = document.getElementById('city-pills');
    if (cityPills) cityPills.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-city]');
      if (!btn) return;
      ctx.state.sbTab = 'points';
      ctx.selectionStore.select(null);
      // 侧栏城市胶囊与波轮城市共享同一 mapFilterState.city，双向同步
      ctx.applyMapFilter({ type: 'set-city-pill', city: btn.dataset.city }, { save: true, fit: true });
    });
    const citiesToggle = document.getElementById('cities-toggle');
    if (citiesToggle) {
      citiesToggle.addEventListener('click', () => {
        ctx.state.citiesExpanded = !ctx.state.citiesExpanded;
        ctx.renderChrome();
      });
    }

    const body = ctx.sbBody();
    if (!body) return;

    // 侧栏搜索框：150ms 防抖；输入法合成期间不触发
    (() => {
      const run = () => {
        clearTimeout(window.__sbQTimer__);
        window.__sbQTimer__ = setTimeout(() => {
          const el = body.querySelector('.sb-search');
          if (!el) return;
          ctx.state.query = el.value;
          const pos = el.selectionStart;
          ctx.renderSidebar();
          const input = body.querySelector('.sb-search');
          if (input) {
            input.focus();
            input.setSelectionRange(pos, pos);
          }
        }, 150);
      };
      body.addEventListener('input', (e) => {
        if (e.target.classList.contains('sb-search')) {
          ctx.state.query = e.target.value;
          if (!e.isComposing) run();
        }
      });
      body.addEventListener('compositionend', (e) => {
        if (e.target.classList.contains('sb-search')) {
          ctx.state.query = e.target.value;
          run();
        }
      });
    })();

    body.addEventListener('change', async (e) => {
      const id = e.target.dataset?.check;
      if (!id) return;
      await ctx.toggleVisitById(id);
    });

    body.addEventListener('click', (e) => {
      if (e.target.closest('[data-sb-add-place]')) {
        if (typeof ctx.openPlaceEditor === 'function') ctx.openPlaceEditor();
        return;
      }
      const viewBtn = e.target.closest('[data-sb-view]');
      if (viewBtn) {
        ctx.sbViewMode = viewBtn.dataset.sbView === 'cards' ? 'cards' : 'tree';
        try { localStorage.setItem('map.sb.view.v1', ctx.sbViewMode); } catch { /* 忽略 */ }
        ctx.renderSidebar();
        return;
      }
      const icBtn = e.target.closest('[data-ic-act]');
      if (icBtn) {
        const pid = icBtn.dataset.pid;
        const p = ctx.pointById.get(pid);
        if (p) {
          if (icBtn.dataset.icAct === 'locate') ctx.flyToPoint(p);
          else {
            ctx.selectMarkerOnMap(p.id);
            ctx.closeSidebarMobile();
            if (ctx.detailPresenter) ctx.detailPresenter.open(p);
          }
        }
        return;
      }
      if (e.target.closest('[data-play]')) {
        e.stopPropagation();
        e.preventDefault();
        playRoute();
        return;
      }
      const focusBtn = e.target.closest('[data-focus-region]');
      if (focusBtn) {
        e.stopPropagation();
        ctx.focusRegionAction(focusBtn.dataset.focusRegion);
        return;
      }
      const regBtn = e.target.closest('[data-region]');
      if (regBtn) {
        // 板块 chip 统一映射到国家 Lens 与区域聚焦，不再私改 state.region 摘聚合组
        ctx.focusRegionAction(regBtn.dataset.region);
        return;
      }
      const catBtn = e.target.closest('[data-cat-chip]');
      if (catBtn) {
        ctx.applyMapFilter({ type: 'toggle-cat', id: catBtn.dataset.catChip });
        return;
      }
      const facBtn = e.target.closest('[data-facet-chip]');
      if (facBtn) {
        ctx.applyMapFilter({ type: 'toggle-facet', key: facBtn.dataset.facetChip });
        return;
      }
      if (e.target.closest('[data-tags-toggle]')) {
        ctx.state.tagsExpanded = !ctx.state.tagsExpanded;
        ctx.renderSidebar();
        return;
      }
      if (e.target.closest('[data-sort]')) {
        ctx.state.sortBy = ctx.state.sortBy === 'distance' ? 'default' : 'distance';
        ctx.renderSidebar();
        return;
      }
      if (e.target.closest('input,button,a') && !e.target.closest('.star-btn,.route-back')) return;
      const star = e.target.closest('.star-btn');
      if (star) {
        e.stopPropagation();
        const type = star.dataset.star;
        const value = star.dataset.value;
        const city = star.dataset.city;
        const cur = ctx.state.highlight;
        const same = cur && cur.type === type && cur.value === value && (type === 'city' || cur.city === city);
        ctx.state.highlight = same ? null : (type === 'city' ? { type, value } : { type, value, city });
        ctx.refreshMarkers();
        ctx.renderSidebar();
        return;
      }
      const head = e.target.closest('[data-toggle]');
      if (head) {
        const key = head.dataset.toggle;
        if (key.indexOf('city:') === 0) {
          if (ctx.state.opened.has(key)) ctx.state.opened.delete(key); else ctx.state.opened.add(key);
        } else if (ctx.state.collapsed.has(key)) ctx.state.collapsed.delete(key); else ctx.state.collapsed.add(key);
        ctx.renderSidebar();
        return;
      }
      const card = e.target.closest('.route-card[data-route]');
      if (card) {
        stopPlay();
        ctx.openRouteById(card.dataset.route);
        return;
      }
      if (e.target.closest('.route-back')) {
        stopPlay();
        ctx.state.sbTab = 'routes';
        ctx.applyMapFilter({ type: 'close-route' });
        return;
      }
      const row = e.target.closest('[data-pid]');
      if (row) {
        const p = ctx.pointById.get(row.dataset.pid);
        if (p) ctx.flyToPoint(p);
      }
    });
  }

  return { bindEvents };
}
