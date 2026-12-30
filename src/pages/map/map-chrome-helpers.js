// 地图职责子模块（顶栏/键盘/板块定位/Toast/侧栏 Chrome；筛选统一走 ctx 的 applyMapFilter）
import { sortCities } from './layers.js';
import { ALL_CITY } from '../../domain/map/lens-filter.js';

export function createChromeHelpers(ctx) {
  function focusRegion(id) {
    if (typeof ctx.focusRegionAction === 'function') ctx.focusRegionAction(id);
  }

  function closeSidebarMobile() {
    if (window.innerWidth >= 768) return;
    const sb = document.getElementById('sidebar');
    if (!sb) return;
    sb.classList.add('closed');
    const btn = document.getElementById('sidebar-toggle');
    if (btn) btn.textContent = '▶ 展开';
  }

  function stepPoint(step) {
    const pts = ctx.groupedByRegion().flatMap(g => g.cities.flatMap(c => c.clusters.flatMap(cl => cl.points)));
    if (!pts.length) return;
    ctx.kbdIdx = (ctx.kbdIdx + step + pts.length) % pts.length;
    const p = pts[ctx.kbdIdx];
    if (!p) return;
    const row = document.querySelector(`#sb-body .point-row[data-pid="${CSS.escape(p.id)}"]`);
    if (row) row.scrollIntoView({ block: 'center' });
    ctx.flyToPoint(p);
  }

  function cycleRegion() {
    const chips = [...document.querySelectorAll('.region-chips .region-chip[data-region]')];
    if (chips.length < 2) return;
    const cur = chips.findIndex(c => c.classList.contains('active'));
    chips[(cur + 1) % chips.length].click();
  }

  function focusSidebarSearch() {
    const sb = document.getElementById('sidebar');
    const focus = () => {
      const el = document.querySelector('.mc-hu-input') || sb.querySelector('.sb-search');
      if (el) el.focus();
    };
    if (sb && sb.classList.contains('closed')) {
      document.getElementById('sidebar-toggle').click();
      setTimeout(focus, 280);
    } else focus();
  }

  function renderChrome() {
    const done = ctx.geoPoints().filter(p => ctx.state.checked.has(p.id)).length;
    const statsEl = document.getElementById('sb-stats');
    if (statsEl) statsEl.textContent =
      `${ctx.geoPoints().length} 点位 · ${ctx.routes.length} 条动线 · 已打卡 ${done} · 待核 ${ctx.pendingPoints().length}`;

    if (typeof window !== 'undefined' && window.innerWidth < 768) return;

    const fCity = (ctx.mapFilterState && ctx.mapFilterState.city) || ALL_CITY;
    const pills = ['全部', ...sortCities(ctx.meta.cities)];
    document.getElementById('city-pills').innerHTML = pills.map(c => {
      const color = c === '全部' ? 'var(--text-1)' : (ctx.meta.cityColors[c] || ctx.CITY_FALLBACK);
      const active = c === '全部' ? fCity === ALL_CITY : fCity === c;
      return `<button data-city="${ctx.esc(c)}" class="${active ? 'active' : ''}" style="border:1.5px solid ${color};background:${active ? color : 'transparent'};color:${active ? 'var(--surface)' : 'var(--text-1)'}">${ctx.esc(c)}</button>`;
    }).join('');

    const cp = document.getElementById('city-pills');
    cp.classList.toggle('expanded', !!ctx.state.citiesExpanded);
    const ct = document.getElementById('cities-toggle');
    if (ct) {
      ct.style.display = pills.length > 5 ? 'block' : 'none';
      ct.textContent = ctx.state.citiesExpanded ? '▴ 收起城市' : '▾ 展开全部城市';
    }

    const sbTab = ctx.state.sbTab || 'points';
    document.getElementById('tab-points').classList.toggle('active', sbTab === 'points');
    document.getElementById('tab-routes').classList.toggle('active', sbTab === 'routes');
    document.getElementById('tab-life').classList.toggle('active', sbTab === 'life');
  }

  function mapToast(text) {
    for (const old of document.querySelectorAll('.map-toast')) old.remove();
    const el = document.createElement('div');
    el.className = 'map-toast';
    el.textContent = text;
    el.title = String(text || '');
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('show'), 30);
    setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, 3600);
  }

  return { focusRegion, closeSidebarMobile, stepPoint, cycleRegion, focusSidebarSearch, renderChrome, mapToast };
}
