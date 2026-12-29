// 地图职责子模块（P3.3b 从 map.js 按职责拆分；所有共享状态与跨模块函数统一经 ctx 访问，工厂内部不重复 import 页面根模块）
import { playRoute, stopPlay } from './player.js';
import { syncRegionBasemap } from './layers.js';
import { clearRegionBoundary } from './boundaries.js';

export function createMapEvents(ctx) {
  function bindEvents() {
    const sidebar = document.getElementById('sidebar');
    const toggleBtn = document.getElementById('sidebar-toggle');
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
  
    document.getElementById('tab-points').addEventListener('click', () => {
      if (ctx.state.tab === 'points') return;
      ctx.state.tab = 'points'; ctx.state.routeId = null; ctx.selectionStore.select(null);
      ctx.renderSidebar(); ctx.refreshMarkers(); ctx.renderChrome();
    });
    document.getElementById('tab-routes').addEventListener('click', () => {
      if (ctx.state.tab === 'routes') return;
      ctx.state.tab = 'routes'; ctx.selectionStore.select(null);
      ctx.renderSidebar(); ctx.refreshMarkers(); ctx.renderChrome();
    });
    document.getElementById('tab-life').addEventListener('click', () => {
      if (ctx.state.tab === 'life') return;
      ctx.state.tab = 'life'; ctx.state.routeId = null; ctx.selectionStore.select(null);
      ctx.renderSidebar(); ctx.refreshMarkers(); ctx.renderChrome();
    });
    document.getElementById('city-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-city]');
      if (!btn) return;
      ctx.state.city = btn.dataset.city;
      ctx.state.routeId = null; ctx.selectionStore.select(null);
      ctx.refreshMarkers(); ctx.renderSidebar(); ctx.renderChrome();
    });
    const citiesToggle = document.getElementById('cities-toggle');
    if (citiesToggle) {
      citiesToggle.addEventListener('click', () => {
        ctx.state.citiesExpanded = !ctx.state.citiesExpanded;
        ctx.renderChrome();
      });
    }
  
    // 侧栏内容：事件委托
    const body = ctx.sbBody();
    // 搜索框：150ms 防抖；中文输入法合成期间不触发（compositionend 兜底）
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
            ctx.selectMarkerOnMap(p.id, ctx.markerById.get(pid));
            ctx.closeSidebarMobile();
            if (ctx.detailPresenter) ctx.detailPresenter.open(p);
          }
        }
        return;
      }
      // 动线播放
      if (e.target.closest('[data-play]')) {
        e.stopPropagation();
        e.preventDefault();
        playRoute();
        return;
      }
      // 板块 chips / 定位按钮：只改视野与分组，不动已有筛选与打卡状态
      const focusBtn = e.target.closest('[data-focus-region]');
      if (focusBtn) {
        e.stopPropagation();
        ctx.focusRegion(focusBtn.dataset.focusRegion);
        return;
      }
      const regBtn = e.target.closest('[data-region]');
      if (regBtn) {
        const id = regBtn.dataset.region;
        ctx.state.region = ctx.state.region === id ? '' : id;
        ctx.syncRegionVisibility();          // 只显隐板块图层，不重建标记
        if (ctx.state.region) {
          ctx.focusRegion(ctx.state.region);     // flyTo 中心/缩放 + 换边界 + 底图策略
        } else {
          clearRegionBoundary();
          syncRegionBasemap(null);       // 全部板块 → 回世界底图
        }
        ctx.renderSidebar();
        ctx.reopenSelectedPopup();
        return;
      }
      // 标签筛选 chips——须放在 input/button 提前返回之前（chips 是 button）
      const catBtn = e.target.closest('[data-cat-chip]');
      if (catBtn) {
        const id = catBtn.dataset.catChip;
        if (ctx.state.catFilter.has(id)) ctx.state.catFilter.delete(id);
        else ctx.state.catFilter.add(id);
        ctx.refreshMarkers(); ctx.renderSidebar();
        return;
      }
      const facBtn = e.target.closest('[data-facet-chip]');
      if (facBtn) {
        const key = facBtn.dataset.facetChip;
        if (ctx.state.facetFilter.has(key)) ctx.state.facetFilter.delete(key);
        else ctx.state.facetFilter.add(key);
        ctx.refreshMarkers(); ctx.renderSidebar();
        return;
      }
      // 标签展开/收起
      if (e.target.closest('[data-tags-toggle]')) {
        ctx.state.tagsExpanded = !ctx.state.tagsExpanded;
        ctx.refreshMarkers(); ctx.renderSidebar();
        return;
      }
      // 排序切换（按距离）——须放在 input/button 提前返回之前
      if (e.target.closest('[data-sort]')) {
        ctx.state.sortBy = ctx.state.sortBy === 'distance' ? 'default' : 'distance';
        ctx.renderSidebar();
        return;
      }
      // 复选框等控件：不触发飞向点位（避免 change 前侧栏重渲染导致打卡丢失）
      if (e.target.closest('input,button,a') && !e.target.closest('.star-btn,.route-back')) return;
      // ⭐ 高亮按钮（阻止冒泡到标题的折叠）
      const star = e.target.closest('.star-btn');
      if (star) {
        e.stopPropagation();
        const type = star.dataset.star;
        const value = star.dataset.value;
        const city = star.dataset.city;
        const cur = ctx.state.highlight;
        const same = cur && cur.type === type && cur.value === value && (type === 'city' || cur.city === city);
        ctx.state.highlight = same ? null : (type === 'city' ? { type, value } : { type, value, city });
        ctx.refreshMarkers(); ctx.renderSidebar();
        return;
      }
      // 国家/点位群标题：折叠切换；城市标题：默认折叠，点开后进 opened
      const head = e.target.closest('[data-toggle]');
      if (head) {
        const key = head.dataset.toggle;
        if (key.indexOf('city:') === 0) {
          if (ctx.state.opened.has(key)) ctx.state.opened.delete(key);
          else ctx.state.opened.add(key);
        } else {
          if (ctx.state.collapsed.has(key)) ctx.state.collapsed.delete(key);
          else ctx.state.collapsed.add(key);
        }
        ctx.renderSidebar();
        return;
      }
      // 动线卡片 / 返回（先停播放）
      const card = e.target.closest('.route-card[data-route]');
      if (card) {
        stopPlay();
        ctx.state.routeId = card.dataset.route;
        ctx.selectionStore.select(null);
        ctx.refreshMarkers(); ctx.renderSidebar();
        return;
      }
      if (e.target.closest('.route-back')) {
        stopPlay();
        ctx.state.routeId = null; ctx.selectionStore.select(null);
        ctx.refreshMarkers(); ctx.renderSidebar();
        return;
      }
      // 点位行 / 动线步骤：飞向点位
      const row = e.target.closest('[data-pid]');
      if (row) {
        const p = ctx.pointById.get(row.dataset.pid);
        if (p) ctx.flyToPoint(p);
      }
    });
  }

  return { bindEvents };
}

