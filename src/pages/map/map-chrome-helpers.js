// 地图职责子模块（P3.3b 从 map.js 按职责拆分；所有共享状态与跨模块函数统一经 ctx 访问，工厂内部不重复 import 页面根模块）
import { sortCities, syncRegionBasemap } from './layers.js';
import { showRegionBoundary } from './boundaries.js';

export function createChromeHelpers(ctx) {
  function focusRegion(id) {
    const r = ctx.regionIndex && ctx.regionIndex.byId ? ctx.regionIndex.byId.get(id) : null;
    if (!r || !Array.isArray(r.center) || !ctx.map) return;
    showRegionBoundary(r);            // 边界按需加载；失败在模块内降级为 bbox，不阻塞地图
    syncRegionBasemap(r);             // 板块级底图策略（cn 启用时也只走 WGS，无 GCJ 偏移）
    const [fy, fx] = ctx.mapProjector.toMap(r.center[0], r.center[1]);
    ctx.map.flyTo([fy, fx], r.defaultZoom || 5);
  }

  function closeSidebarMobile() {
    if (window.innerWidth >= 768) return;
    const sb = document.getElementById('sidebar');
    sb.classList.add('closed');
    document.getElementById('sidebar-toggle').textContent = '▶ 展开';
  }

  function stepPoint(step) {
    // 侧栏是四级折叠分组，默认没有可见的 .point-row：直接按分组后的顺序取点位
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
    if (chips.length < 2) return;   // 单板块时不循环，避免误触
    const cur = chips.findIndex(c => c.classList.contains('active'));
    chips[(cur + 1) % chips.length].click();
  }

  function focusSidebarSearch() {
    const sb = document.getElementById('sidebar');
    const focus = () => {
      const el = document.querySelector('.mc-hu-input') || sb.querySelector('.sb-search');
      if (el) el.focus();
    };
    if (sb.classList.contains('closed')) {
      document.getElementById('sidebar-toggle').click();
      setTimeout(focus, 280);   // 等侧栏宽度过渡结束再聚焦，避免焦点被隐藏元素吞掉
    } else focus();
  }

  function renderChrome() {
    const done = ctx.geoPoints().filter(p => ctx.state.checked.has(p.id)).length;
    const statsEl = document.getElementById('sb-stats');
    if (statsEl) statsEl.textContent =
      `${ctx.geoPoints().length} 点位 · ${ctx.routes.length} 条动线 · 已打卡 ${done} · 待核 ${ctx.pendingPoints().length}`;

    // 窄屏下 #sidebar 隐藏（打卡清单/城市胶囊均不在手机上展示）：只同步一行统计文本，不重建城市按钮 DOM
    if (typeof window !== 'undefined' && window.innerWidth < 768) return;
  
    const pills = ['全部', ...sortCities(ctx.meta.cities)];
    document.getElementById('city-pills').innerHTML = pills.map(c => {
      const color = c === '全部' ? 'var(--text-1)' : (ctx.meta.cityColors[c] || ctx.CITY_FALLBACK);
      const active = ctx.state.city === c;
      return `<button data-city="${ctx.esc(c)}" class="${active ? 'active' : ''}" style="border:1.5px solid ${color};background:${active ? color : 'transparent'};color:${active ? 'var(--surface)' : 'var(--text-1)'}">${ctx.esc(c)}</button>`;
    }).join('');
  
    const cp = document.getElementById('city-pills');
    cp.classList.toggle('expanded', !!ctx.state.citiesExpanded);
    const ct = document.getElementById('cities-toggle');
    if (ct) {
      ct.style.display = pills.length > 5 ? 'block' : 'none';
      ct.textContent = ctx.state.citiesExpanded ? '▴ 收起城市' : '▾ 展开全部城市';
    }
  
    document.getElementById('tab-points').classList.toggle('active', ctx.state.tab === 'points');
    document.getElementById('tab-routes').classList.toggle('active', ctx.state.tab === 'routes');
    document.getElementById('tab-life').classList.toggle('active', ctx.state.tab === 'life');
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

