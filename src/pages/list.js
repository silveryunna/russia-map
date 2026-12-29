import '../shared/base.css';
import './list.css';
import '../shared/layout-wide.css';
import { openVisitRepository } from './visits/repository.js';
import { showDegradedBanner } from '../shared/degraded-banner.js';
import { initDataSafety } from '../shared/data-safety.js';
import { showUndoToast } from '../shared/undo-toast.js';
import { loadRegions, visiblePoints, regionOf, regionStats } from '../shared/regions.js';
import { categoryBadgeForPoint, filterChipsHtml } from '../shared/category-badge.js';
import { matchCategoryAndFacets } from '../domain/taxonomy/facets.js';
import { bootstrapTaxonomySync } from '../shared/taxonomy/cloud-bootstrap.js';
import { createTaxonomyPersonalSyncController } from '../client/storage/entity-extensions.js';
import { getPlaceDirectory } from '../shared/place-directory.js';
import { installShortcuts } from '../shared/shortcuts.js';
import { mountShareButton } from '../shared/share.js';

export function mountListPage(el = null, ctx = {}) {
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


  /* 设计门 L1 · 例外 · Leaflet 的 color/fillColor 会写进 SVG 属性，CSS 变量不解析 · 与 --city-other 同值，改令牌要同步这里 */
  const CITY_FALLBACK = '#546570';

  // ===== 打卡清单页：与地图/笔记共享同一个 Visit repository =====

  const app = el || document.getElementById('list-app');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let points = [], meta = { cityColors: {}, cities: [] }, regionIndex = null;
  let visitRepo = null;
  const state = {
    query: '',
    collapsed: new Set(),
    catFilter: new Set(),   // 分类筛选（多选 = 并集）
    facetFilter: new Set(), // 受控 Facet 筛选
    tagsExpanded: false,
    checked: new Set(),
    region: '',             // 板块筛选：'' = 全部启用板块
  };

  let taxRuntime = null;
  const geoPoints = () => points.filter(p => !p.pending);
  const pendingPoints = () => points.filter(p => p.pending);

  // 分类 + 受控 Facet 联合筛选（与地图页同一纯函数口径）
  function matchTags(p) {
    return taxRuntime ? taxRuntime.matches(p, state.catFilter, state.facetFilter) : matchCategoryAndFacets(p, state.catFilter, state.facetFilter);
  }

  function filteredGeo() {
    const q = state.query.trim().toLowerCase();
    let list = geoPoints().filter(matchTags);
    if (state.region) list = list.filter(p => regionOf(p, regionIndex) === state.region);
    if (q) {
      list = list.filter(p =>
        p.name.toLowerCase().includes(q) || p.cluster.toLowerCase().includes(q) ||
        p.type.toLowerCase().includes(q) || (p.highlight || '').toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        (p.tags || []).some(t => t.toLowerCase().includes(q)));
    }
    return list;
  }

  // 板块 → 城市 → 点位群 → 点位
  function groupedByRegion() {
    const groups = new Map();
    for (const p of filteredGeo()) {
      const rid = regionOf(p, regionIndex);
      if (!groups.has(rid)) groups.set(rid, new Map());
      const cities = groups.get(rid);
      if (!cities.has(p.city)) cities.set(p.city, new Map());
      const clusters = cities.get(p.city);
      if (!clusters.has(p.cluster)) clusters.set(p.cluster, []);
      clusters.get(p.cluster).push(p);
    }
    const order = (regionIndex && regionIndex.regions ? regionIndex.regions : []).map(r => r.id);
    const nameOf = (rid) => {
      const r = regionIndex && regionIndex.byId ? regionIndex.byId.get(rid) : null;
      return (r && r.name) || (rid === regionIndex?.fallback ? '其他' : rid || '未分区');
    };
    return [...groups.entries()]
      .sort((a, b) => {
        const ai = order.indexOf(a[0]); const bi = order.indexOf(b[0]);
        return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
      })
      .map(([id, cities]) => ({
        id,
        name: nameOf(id),
        cities: [...cities.entries()].map(([city, clusters]) => ({
          city,
          clusters: [...clusters.entries()].map(([cluster, pts]) => ({ cluster, points: pts })),
        })),
      }));
  }

  function filteredPending() {
    const q = state.query.trim().toLowerCase();
    let list = pendingPoints().filter(matchTags);
    if (state.region) list = list.filter(p => regionOf(p, regionIndex) === state.region);
    if (!q) return list;
    return list.filter(p =>
      p.name.toLowerCase().includes(q) || p.type.toLowerCase().includes(q) ||
      (p.highlight || '').toLowerCase().includes(q) || p.city.toLowerCase().includes(q) ||
      (p.tags || []).some(t => t.toLowerCase().includes(q)));
  }

  function render() {
    const done = geoPoints().filter(p => state.checked.has(p.id)).length;
    const pct = geoPoints().length ? Math.round(done / geoPoints().length * 100) : 0;
    // 侧栏只放总进度与口径说明：大屏作为右栏，窄屏仍在列表上方（搜索/标签/板块统计位置不变）
    const asideHtml = `
      <div class="list-summary">
        共 ${geoPoints().length} 个点位 · 已打卡 <b>${done}</b> 个 · 完成度 ${pct}%
        <span class="ls-bar"><span class="ls-fill" style="width:${pct}%"></span></span>
      </div>`;
    let html = `<input class="list-search" type="text" placeholder="搜索点位 / 类别 / 城市 / 标签…" value="${esc(state.query)}">`;

    // 分类 + 受控 Facet 两级筛选（替代旧 36 个原始 tag 平铺，退役 tag 不再出现）
    html += `<div class="l-tags" style="flex-wrap:wrap;overflow-x:visible">${filterChipsHtml({ catFilter: state.catFilter, facetFilter: state.facetFilter, expanded: state.tagsExpanded, places: geoPoints(), getCategoryId: taxRuntime ? (p) => taxRuntime.categoryIdOfPoint(p) : null })}</div>
      <button type="button" class="tags-toggle" data-tags-toggle style="font:inherit;font-size:12px;border:1px solid var(--line);background:var(--card);border-radius:12px;padding:4px 10px;cursor:pointer;margin-bottom:10px">${state.tagsExpanded ? '▴ 收起筛选' : '▾ 展开全部分类与标签筛选'}</button>`;

    // 板块统计：与首页共用 regionStats 的口径（点位数 / 已打卡 / 覆盖率）
    const stats = regionStats(points, regionIndex, id => state.checked.has(id));
    if (stats.length > 1) {
      html += `<div class="l-region-stats">${stats.map(s => `
        <button class="region-chip${state.region === s.id ? ' active' : ''}" data-region="${esc(s.id)}" title="只看该板块">
          <b>${esc(s.name)}</b><span>${s.total} 个 · 已打卡 ${s.checked} · ${s.coverage}%</span>
        </button>`).join('')}${state.region ? '<button class="region-chip clear" data-region="">显示全部</button>' : ''}</div>`;
    }
    const asideNote = '<p class="aside-note">板块统计与首页同一口径：点位数含待核坐标，已打卡按当前设备记录。</p>';

    for (const { id, name, cities } of groupedByRegion()) {
      const rkey = 'region:' + id;
      const rCollapsed = state.collapsed.has(rkey);
      const rTotal = cities.reduce((n, c) => n + c.clusters.reduce((m, cl) => m + cl.points.length, 0), 0);
      const rDone = cities.reduce((n, c) => n + c.clusters.reduce((m, cl) => m + cl.points.filter(p => state.checked.has(p.id)).length, 0), 0);
      html += `
        <div class="l-region" data-toggle="${esc(rkey)}">
          <span class="head-arrow">${rCollapsed ? '▶' : '▼'}</span>${esc(name)}
          <span class="head-count">（${rDone}/${rTotal} · ${rTotal ? Math.round(rDone / rTotal * 100) : 0}%）</span>
        </div>`;
      if (rCollapsed) continue;
      for (const { city, clusters } of cities) {
      const color = meta.cityColors[city] || CITY_FALLBACK;
      const key = 'city:' + city;
      const isCollapsed = state.collapsed.has(key);
      const count = clusters.reduce((n, c) => n + c.points.length, 0);
      const cityDone = clusters.reduce((n, c) => n + c.points.filter(p => state.checked.has(p.id)).length, 0);
      html += `
        <div class="l-city" data-toggle="${esc(key)}">
          <span class="head-arrow">${isCollapsed ? '▶' : '▼'}</span>
          <span class="head-dot" style="background:${color}"></span>${esc(city)}
          <span class="head-count">（${cityDone}/${count}）</span>
        </div>`;
      if (isCollapsed) continue;
      for (const { cluster, points: pts } of clusters) {
        const ckey = city + '||' + cluster;
        const cCollapsed = state.collapsed.has(ckey);
        const cDone = pts.filter(p => state.checked.has(p.id)).length;
        html += `
          <div class="l-cluster" data-toggle="${esc(ckey)}">
            <span class="head-arrow">${cCollapsed ? '▶' : '▼'}</span>${esc(cluster)}
            <span class="head-count">（${cDone}/${pts.length}）</span>
          </div>`;
        if (cCollapsed) continue;
        html += pts.map(p => {
          const doneP = state.checked.has(p.id);
          return `
          <label class="l-point${doneP ? ' done' : ''}">
            <input type="checkbox" data-check="${esc(p.id)}" ${doneP ? 'checked' : ''}>
            <span class="lp-main">
              <span class="lp-name">${categoryBadgeForPoint(p, 20, taxRuntime ? taxRuntime.categoryIdOfPoint(p) : null)}${esc(p.name)}</span>
              <span class="lp-sub">${p.confidence != null && p.confidence < 100 ? '⚠ ' : ''}${esc(p.type)} · ${esc(p.highlight || '')}${(p.tags && p.tags.length) ? ' · ' + p.tags.map(t => '#' + esc(t)).join(' ') : ''}</span>
            </span>
            <a class="lp-map" href="./map.html" title="打开地图页查看">🗺</a>
          </label>`;
        }).join('');
      }
      }
    }

    const pend = filteredPending();
    if (pend.length) {
      const isCollapsed = state.collapsed.has('__pending');
      html += `
        <div class="l-city pending" data-toggle="__pending">
          <span class="head-arrow">${isCollapsed ? '▶' : '▼'}</span>
          <span class="head-dot"></span>📌 待核实坐标
          <span class="head-count">（${pend.length}）</span>
        </div>`;
      if (!isCollapsed) {
        html += pend.map(p => `
          <div class="l-point pending">
            <span class="pr-badge">待核</span>
            <span class="lp-main">
              <span class="lp-name">${categoryBadgeForPoint(p, 20, taxRuntime ? taxRuntime.categoryIdOfPoint(p) : null)}${esc(p.name)}</span>
              <span class="lp-sub">${esc(p.city)} · ${esc(p.type)}${p.highlight ? ' · ' + esc(p.highlight) : ''}</span>
            </span>
          </div>`).join('');
      }
    }

    app.innerHTML = `<div class="list-shell">
      <aside class="list-aside">${asideHtml}${asideNote}</aside>
      <main class="list-main">${html}</main>
    </div>`;
  }

  _listen(app, 'input', (e) => {
    if (!e.target.classList.contains('list-search')) return;
    state.query = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const input = app.querySelector('.list-search');
    input.focus();
    input.setSelectionRange(pos, pos);
  });

  _listen(app, 'change', async (e) => {
    const id = e.target.dataset?.check;
    if (!id || !visitRepo) return;
    let added = false;
    try { added = await visitRepo.toggle(id); } catch { /* 存储层已广播配额横幅，这里只回读事实状态 */ }
    state.checked = new Set(Object.keys(visitRepo.getCheckins()));
    render();
    if (!added && visitRepo.undoable()) showUndoToast('已取消该点位打卡', () => visitRepo.undoDelete());
  });

  _listen(app, 'click', (e) => {
    // 标签筛选 chips——须放在 input 提前返回之前（chips 是 button）
    const catBtn = e.target.closest('[data-cat-chip]');
    if (catBtn) {
      const id = catBtn.dataset.catChip;
      if (state.catFilter.has(id)) state.catFilter.delete(id);
      else state.catFilter.add(id);
      render();
      return;
    }
    const facBtn = e.target.closest('[data-facet-chip]');
    if (facBtn) {
      const key = facBtn.dataset.facetChip;
      if (state.facetFilter.has(key)) state.facetFilter.delete(key);
      else state.facetFilter.add(key);
      render();
      return;
    }
    if (e.target.closest('[data-tags-toggle]')) {
      state.tagsExpanded = !state.tagsExpanded;
      render();
      return;
    }
    const regBtn = e.target.closest('[data-region]');
    if (regBtn) {
      const id = regBtn.dataset.region;
      state.region = state.region === id ? '' : id;
      render();
      return;
    }
    if (e.target.closest('input,a')) return;
    const head = e.target.closest('[data-toggle]');
    if (!head) return;
    const key = head.dataset.toggle;
    if (state.collapsed.has(key)) state.collapsed.delete(key);
    else state.collapsed.add(key);
    render();
  });

  async function main() {
    [visitRepo, points, meta, regionIndex] = await Promise.all([
      openVisitRepository({
        onChange: (checkins) => {
          state.checked = new Set(Object.keys(checkins));
          if (points.length) render();
        },
      }),
      getPlaceDirectory().getAll(),
      getPlaceDirectory().getMeta(),
      loadRegions(),
    ]);
    // 关闭板块（enabled=false）的点位不进列表、不计入统计；数据本身保留
    points = visiblePoints(points, regionIndex);
      taxRuntime = bootstrapTaxonomySync({
        points,
        personalSyncFactory: ({ index }) => createTaxonomyPersonalSyncController({
          index,
          engineProvider: () => import('../client/storage/runtime-sync.js').then((m) => m.getUserSyncEngine()).then((r) => (r && r.engine) || null),
        }),
      }).index;
    _trackSub(taxRuntime, 'onChange', () => render());
    state.checked = new Set(Object.keys(visitRepo.getCheckins()));
    if (visitRepo.degraded) showDegradedBanner('IndexedDB 不可用，打卡改动只会留在内存、刷新即丢；请关闭隐私模式或检查浏览器存储权限');
    else void initDataSafety({ store: visitRepo.store }).catch(() => {});
    render();
  }

  // 键盘：j/k 在列表内逐条移动（只高亮+滚动，不抢输入焦点，保证连续按仍生效）
  let kbdPoint = -1;
  function moveKbdPoint(step) {
    const rows = [...app.querySelectorAll('.l-point:not(.pending)')];
    if (!rows.length) return;
    kbdPoint = (kbdPoint + step + rows.length) % rows.length;
    rows.forEach(r => r.classList.remove('is-kbd'));
    const row = rows[kbdPoint];
    row.classList.add('is-kbd');
    row.scrollIntoView({ block: 'center' });
  }

  _trackedShortcuts({
    search: () => app.querySelector('.list-search')?.focus(),
    region: () => {
      const chips = [...app.querySelectorAll('.l-region-stats .region-chip[data-region]')];
      if (!chips.length) return;
      const cur = chips.findIndex(c => c.classList.contains('active'));
      chips[(cur + 1) % chips.length].click();
    },
    nextPoint: () => moveKbdPoint(1),
    prevPoint: () => moveKbdPoint(-1),
    today: () => { location.href = './today.html'; },
    plan: () => { location.href = './plan.html'; },
  });

  const ready = main().catch(err => {
    console.error(err);
    app.textContent = '⚠️ 加载失败，请刷新重试';
  });
  _trackedShareBtn({ title: '旅行打卡清单 · 牛马打工人的旅行笔记', text: '想去的地方，一个个勾掉' });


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
