// 地图职责子模块（P3.3b 从 map.js 按职责拆分；所有共享状态与跨模块函数统一经 ctx 访问，工厂内部不重复 import 页面根模块）
import * as L from 'leaflet';
import { categoryIdForPoint, getCategoryNode } from '../../domain/taxonomy/registry.js';
import { resolveSubline, scoreFromRatings } from '../../domain/map/callout.js';
import { categoryBadgeForPoint, filterChipsHtml } from '../../shared/category-badge.js';
import { matchCategoryAndFacets } from '../../domain/taxonomy/facets.js';
import { taxonomyEditorMountHtml } from '../../shared/taxonomy/editor-view.js';
import { ratingTabs, ratingBadges, validRatings } from './ratings.js';
import { cardFeedHtml } from './index-card-view.js';
import { formatOpenCalendarBrief } from '../../domain/map/place-card-model.js';
import { loadTheme } from '../../shared/theme/runtime.js';
import { navLinks, navHref } from './nav.js';
import { countryOf, sortCities, COUNTRY_STYLE } from './layers.js';
import { regionOf } from '../../shared/regions.js';

export function createDisplayFns(ctx) {
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function numberIcon(color, num, selected) {
    const size = selected ? 30 : 24;
    return L.divIcon({
      className: '',
      html: `<div style="width:${size}px;height:${size}px;border-radius:50%;` +
        `background:${color};color:var(--surface);font:700 ${Math.round(size * 0.52)}px/1 system-ui;` +
        `display:flex;align-items:center;justify-content:center;` +
        `border:${selected ? 3 : 2}px solid ${selected ? 'var(--text-1)' : 'var(--surface)'};` +
        `box-shadow:0 1px 5px rgba(0,0,0,.5)">${num}</div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
  }

  function myDist(p) {
    return ctx.state.myLoc ? ctx.map.distance(ctx.state.myLoc, [p.lat, p.lon]) : null;
  }

  function fmtDist(m) {
    return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
  }

  function confBadge(p) {
    const c = p.confidence ?? 100;
    if (c === 75) return `<span style="color:#E65100;font-weight:700">⚠ 中置信</span>`;
    if (c === 0) return `<span style="color:#B71C1C;font-weight:700">✗ 未通过</span>`;
    return `<span style="color:#2E7D32;font-weight:700">✓ 已核实</span>`;
  }

  function matchPoints(q) {
    q = (q || '').trim().toLowerCase();
    const out = [];
    if (!q) return out;
    for (const p of ctx.geoPoints()) {
      const name = p.name.toLowerCase();
      const nameEn = (p.name_en || '').toLowerCase();
      let score = 0;
      if (name.startsWith(q) || nameEn.startsWith(q)) score = 1;
      else if (name.includes(q) || nameEn.includes(q)) score = 2;
      else if ((p.type || '').toLowerCase().includes(q) || p.cluster.toLowerCase().includes(q) ||
        (p.tags || []).some((t) => t.toLowerCase().includes(q))) score = 3;
      else if ((p.highlight || '').toLowerCase().includes(q) || (p.note || '').toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q)) score = 4;
      if (score) out.push({ p, score });
    }
    return out.sort((a, b) => a.score - b.score || a.p.name.localeCompare(b.p.name));
  }

  function matchIds(q) {
    return new Set(ctx.matchPoints(q).map((x) => x.p.id));
  }

  function hlRaw(escaped, q) {
    escaped = (escaped || '').toString();
    const n = (q || '').trim().toLowerCase();
    if (!n) return escaped;
    const i = escaped.toLowerCase().indexOf(n);
    if (i < 0) return escaped;
    return escaped.slice(0, i) + '<b class="hl">' + escaped.slice(i, i + n.length) + '</b>' + escaped.slice(i + n.length);
  }

  function lifeCat(p) {
    const tags = p.tags || [];
    for (const [c, keys] of ctx.LIFE_CATS) if (keys.some((k) => tags.includes(k))) return c;
    return null;
  }

  function popupHtml(p) {
    const nav = navLinks(p);
    const d = ctx.myDist(p);
    const nv = navHref(p, nav);
    const r0 = window.__ratings__ && window.__ratings__.items ? window.__ratings__.items[p.id] : null;
    const rl = validRatings(r0);
    return `
      <div class="ef-pop">
        <div class="ef-pop-title">${ctx.esc(p.name)}</div>${p.name_en ? `<div class="ef-pop-en"><span>${ctx.esc(p.name_en)}</span><button type="button" class="ef-pop-copy" data-copy-en="${ctx.esc(p.name_en)}">复制</button></div>` : ''}
        <div class="ef-pop-meta">${ctx.esc(p.cluster)} · ${ctx.esc(p.type)}</div>
        ${ctx.taxRuntime && ctx.taxCloud ? taxonomyEditorMountHtml(p.id, { personalDraft: ctx.taxRuntime.formDraftFor(p.id, 'personal'), publicDraft: ctx.taxRuntime.formDraftFor(p.id, 'public'), hasPersonalDraft: ctx.taxRuntime.hasPersonalDraft(p.id), hasPublicDraft: ctx.taxRuntime.hasPublicDraft(p.id), mode: ctx.taxCloud.mode, isAdmin: ctx.taxCloud.isAdmin, showImportGuest: ctx.taxCloud.mode === 'member' && ctx.taxCloud.guestDraftCount() > 0, syncStatusText: ctx.taxCloud.personalStatusText() }) : ''}
        ${(p.tags && p.tags.length) ? `<div class="ef-pop-tags">${p.tags.map(t =>
          `<span class="ef-pop-tag">#${ctx.esc(t)}</span>`).join('')}</div>` : ''}
        <div class="ef-pop-hl">${ctx.esc(p.highlight)}</div>
        ${p.note ? `<div class="ef-pop-note">${ctx.esc(p.note)}</div>` : ''}
        <div class="ef-pop-coord">${p.lat.toFixed(5)}, ${p.lon.toFixed(5)} · ${ctx.confBadge(p)}${d != null ? ` · 距我 ${ctx.fmtDist(d)}` : ''}</div>${popupInfoHtml(p)}${ratingTabs(p, rl)}${ctx.fieldBlock(p)}${p.url ? `<div><a class="ef-pop-site" href="${ctx.esc(p.url)}" target="_blank" rel="noopener">官方网站 →</a></div>` : ''}
        <a href="${nv.href}" ${nv.blank ? `target="_blank" rel="noopener"` : ''} class="popup-nav ef-pop-go">${ctx.esc(nv.label)} →</a>
        <div class="ef-pop-grid">
          ${nav.amapPin
            ? `<a class="ef-pop-link" href="${nav.amapPin}" target="_blank" rel="noopener">跳转高德</a>
          <a class="ef-pop-link" href="${nav.amapNav}" target="_blank" rel="noopener">高德导航</a>`
            : `<a class="ef-pop-link" href="${nav.yandexPin}" target="_blank" rel="noopener">跳转Yandex</a>
          <a class="ef-pop-link" href="${nav.yandexNav}" target="_blank" rel="noopener">Yandex导航</a>
          <a class="ef-pop-link" href="${nav.googlePin}" target="_blank" rel="noopener">跳转Google</a>
          <a class="ef-pop-link" href="${nav.googleNav}" target="_blank" rel="noopener">Google导航</a>`}
        </div>
      </div>`;
  }

  function popupInfoHtml(p) {
    const hoursTxt = (typeof p.hours === 'string' && p.hours) ? p.hours : formatOpenCalendarBrief(p.openCalendar);
    const parts = [];
    if (hoursTxt) parts.push('开放 ' + hoursTxt);
    else if (p.openCalendar === 'unknown') parts.push('开放时段未核实（出行前建议查官网）');
    if (p.ticket && p.ticket !== 'unknown') parts.push('票价 ' + p.ticket);
    if (p.mustOrder) parts.push('必点 ' + p.mustOrder);
    if (Number.isInteger(p.estimatedDuration) && p.estimatedDuration > 0) parts.push(`建议停留约 ${p.estimatedDuration} 分钟`);
    return parts.length ? `<div class="ef-pop-info">${parts.map((s) => ctx.esc(s)).join(' · ')}</div>` : '';
  }

  function fieldBlock(p) {
    return `<div data-moment-box="${ctx.esc(p.id)}"></div>`;
  }

  function matchTags(p) {
    return ctx.taxRuntime ? ctx.taxRuntime.matches(p, ctx.state.catFilter, ctx.state.facetFilter) : matchCategoryAndFacets(p, ctx.state.catFilter, ctx.state.facetFilter);
  }

  function resolveStep(s) {
    if (!s) return null;
    return (s.pointId && ctx.pointById.get(s.pointId)) || (s.point ? ctx.pointByName.get(s.point) : null) || null;
  }

  function routePoints(route) {
    const out = [];
    let n = 0;
    for (const s of route.steps) {
      const p = ctx.resolveStep(s);
      if (p) out.push({ p, n: ++n, note: s.note });
    }
    return out;
  }

  function groupedByRegion() {
    const q = ctx.state.query.trim().toLowerCase();
    let list = q ? ctx.matchPoints(q).map(x => x.p).filter(ctx.matchTags) : ctx.geoPoints().filter(ctx.matchTags);
    list = list.filter(p => ctx.state.city === '全部' || p.city === ctx.state.city);
    if (ctx.state.region) list = list.filter(p => regionOf(p, ctx.regionIndex) === ctx.state.region);
    const byCity = new Map();
    for (const p of list) {
      if (!byCity.has(p.city)) byCity.set(p.city, new Map());
      const clusters = byCity.get(p.city);
      if (!clusters.has(p.cluster)) clusters.set(p.cluster, []);
      clusters.get(p.cluster).push(p);
    }
    const groups = new Map();
    for (const [city, clusters] of byCity) {
      const rid = regionOf(list.find(p => p.city === city) || {}, ctx.regionIndex);
      if (!groups.has(rid)) groups.set(rid, []);
      groups.get(rid).push([city, clusters]);
    }
    const order = (ctx.regionIndex && ctx.regionIndex.regions ? ctx.regionIndex.regions : []).map(r => r.id);
    const nameOf = (rid) => {
      const r = ctx.regionIndex && ctx.regionIndex.byId ? ctx.regionIndex.byId.get(rid) : null;
      return (r && r.name) || (rid === ctx.regionIndex?.fallback ? '其他' : rid || '未分区');
    };
    return [...groups.entries()]
      .sort((a, b) => {
        const ai = order.indexOf(a[0]); const bi = order.indexOf(b[0]);
        return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
      })
      .map(([id, cities]) => ({
        id,
        name: nameOf(id),
        cities: cities
          .sort((a, b) =>
            (ctx.meta.cities.indexOf(a[0]) < 0 ? 99 : ctx.meta.cities.indexOf(a[0])) -
            (ctx.meta.cities.indexOf(b[0]) < 0 ? 99 : ctx.meta.cities.indexOf(b[0])))
          .map(([city, clusters]) => ({
            city,
            clusters: [...clusters.entries()].map(([cluster, pts]) => ({ cluster, points: pts })),
          })),
      }));
  }

  function filteredPending() {
    const q = ctx.state.query.trim().toLowerCase();
    const list = ctx.pendingPoints()
      .filter(ctx.matchTags)
      .filter(p => ctx.state.city === '全部' || p.city === ctx.state.city)
      .filter(p => !ctx.state.region || regionOf(p, ctx.regionIndex) === ctx.state.region);
    return q ? list.filter(p => ctx.matchIds(q).has(p.id)) : list;
  }

  function isHighlighted(p) {
    const h = ctx.state.highlight;
    if (!h) return false;
    if (h.type === 'city') return p.city === h.value;
    return p.cluster === h.value && p.city === h.city;
  }

  function renderSidebar() {
    const body = ctx.sbBody();
    if (!body) return;
    // 窄屏纯工具抽屉模式：#sidebar 已由 CSS 彻底隐藏，跳过全量目录树 HTML 拼接与 innerHTML 写入，杜绝隐藏空转
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      if (!body.dataset.mobileSkipped) { body.innerHTML = ''; body.dataset.mobileSkipped = '1'; }
      return;
    }
    if (body.dataset.mobileSkipped) delete body.dataset.mobileSkipped;
    if (ctx.state.tab === 'routes') {
      body.innerHTML = ctx.currentRoute() ? ctx.routeDetailHtml(ctx.currentRoute()) : ctx.routeListHtml();
    } else if (ctx.state.tab === 'life') {
      body.innerHTML = ctx.lifeTabHtml();
    } else {
      body.innerHTML = ctx.pointsTabHtml();
    }
  }

  function pointRowHtml(p, loc, withBadges = false) {
    const done = ctx.state.checked.has(p.id);
    const d = loc ? ctx.fmtDist(ctx.map.distance(loc, [p.lat, p.lon])) : null;
    return `
      <div class="point-row${ctx.state.selected === p.id ? ' selected' : ''}" data-pid="${ctx.esc(p.id)}">
        <input type="checkbox" data-check="${ctx.esc(p.id)}" style="accent-color:${ctx.meta.cityColors[p.city] || ctx.CITY_FALLBACK}" ${done ? 'checked' : ''} title="标记已打卡">
        <div class="pr-main">
          <div class="pr-name${done ? ' done' : ''}">${categoryBadgeForPoint(p, 20, ctx.taxRuntime ? ctx.taxRuntime.categoryIdOfPoint(p) : null)}${ctx.hlRaw(ctx.esc(p.name), ctx.state.query)}${withBadges ? ratingBadges(p.id) : ''}</div>
          <div class="pr-sub">${p.confidence != null && p.confidence < 100 ? '待核 · ' : ''}${ctx.esc(p.type)} · ${ctx.esc(p.highlight)}${d ? ` · 距我 ${d}` : ''}</div>
        </div>
      </div>`;
  }

  function pointsTabHtml() {
    let html = '';
  
    // 分类 + 受控 Facet 两级筛选：退役 type/日历 tag 不再以原始 tag 平铺展示
    html += `<div class="sb-tags${ctx.state.tagsExpanded ? ' expanded' : ''}">${filterChipsHtml({ catFilter: ctx.state.catFilter, facetFilter: ctx.state.facetFilter, expanded: ctx.state.tagsExpanded, places: ctx.geoPoints(), getCategoryId: ctx.taxRuntime ? (p) => ctx.taxRuntime.categoryIdOfPoint(p) : null })}</div>${
      `<button class="tags-toggle" data-tags-toggle title="展开/收起分类与标签筛选">${ctx.state.tagsExpanded ? '▴ 收起筛选' : '▾ 展开分类与标签筛选'}</button>`}`;
  
    // 搜索行 + 树表/卡片视图切换 + 排序切换
    html += `
      <div class="sb-tools">
        <input class="sb-search" type="text" placeholder="搜索打卡点 / 类别 / 区域..." value="${ctx.esc(ctx.state.query)}">
        <span class="sb-view-sw"><button type="button" class="${ctx.sbViewMode === 'tree' ? 'active' : ''}" data-sb-view="tree">树表</button><button type="button" class="${ctx.sbViewMode === 'cards' ? 'active' : ''}" data-sb-view="cards">卡片</button></span>
        ${ctx.state.myLoc ? `<button class="sb-sort${ctx.state.sortBy === 'distance' ? ' active' : ''}" data-sort title="按离我距离排序">⇅ 距离</button>` : ''}
      </div>`;
  
    if (ctx.sbViewMode === 'cards') {
      const q = ctx.state.query.trim().toLowerCase();
      const list = ctx.geoPoints().filter(ctx.matchTags)
        .filter(p => ctx.state.city === '全部' || p.city === ctx.state.city)
        .filter(p => !q || ctx.matchIds(q).has(p.id));
      return html + cardFeedHtml(list, ctx.state.selected, {
        badgeFor: (p) => categoryBadgeForPoint(p, 26, ctx.taxRuntime ? ctx.taxRuntime.categoryIdOfPoint(p) : null),
        sublineFor: (p) => {
          const entry = (window.__ratings__ && window.__ratings__.items) ? window.__ratings__.items[p.id] : null;
          const cat = getCategoryNode(categoryIdForPoint(p));
          return resolveSubline(p, loadTheme().sublineMode, { rating: scoreFromRatings(entry), distanceMeters: ctx.myDist(p), categoryLabel: cat ? cat.label : p.type });
        },
      });
    }
  
    // 按距离排序：扁平列表，不再按城市/点位群分组
    if (ctx.state.sortBy === 'distance' && ctx.state.myLoc) {
      const q = ctx.state.query.trim().toLowerCase();
      const list = ctx.geoPoints()
        .filter(ctx.matchTags)
        .filter(p => ctx.state.city === '全部' || p.city === ctx.state.city)
        .filter(p => !q || ctx.matchIds(q).has(p.id))
        .map(p => ({ p, d: ctx.map.distance(ctx.state.myLoc, [p.lat, p.lon]) }))
        .sort((a, b) => a.d - b.d);
      for (const { p, d } of list) html += ctx.pointRowHtml(p, ctx.state.myLoc ? d : null);
      if (!list.length) html += `<div style="padding:16px;font-size:12px;color:#999;text-align:center">无匹配点位</div>`;
      return html;
    }
  
    const filterActive = ctx.state.catFilter.size > 0 || ctx.state.facetFilter.size > 0 || Boolean(ctx.state.query.trim());
    // 板块层：切换板块只改变侧栏分组与地图视野，不动已有的筛选/打卡状态
    const boards = (ctx.regionIndex && ctx.regionIndex.regions ? ctx.regionIndex.regions : [])
      .filter(r => r.enabled !== false && ctx.points.some(p => regionOf(p, ctx.regionIndex) === r.id));
    if (boards.length > 1) {
      html += `<div class="region-chips">${[''].concat(boards.map(b => b.id)).map(id => {
        const b = id ? ctx.regionIndex.byId.get(id) : null;
        const n = id ? ctx.points.filter(p => regionOf(p, ctx.regionIndex) === id).length : ctx.points.length;
        return `<button class="region-chip${ctx.state.region === id ? ' active' : ''}" data-region="${ctx.esc(id)}">
          <b>${id ? ctx.esc(b.name) : '全部'}</b><span>${n}</span></button>`;
      }).join('')}</div>`;
    }
  
    for (const { id, name, cities } of ctx.groupedByRegion()) {
      const rs = ctx.REGION_STYLE[id] || ctx.REGION_STYLE.other;
      const rk = 'region:' + id;
      const ropen = filterActive || !ctx.state.collapsed.has(rk);
      const rcount = cities.reduce((n, c) => n + c.clusters.reduce((m, cl) => m + cl.points.length, 0), 0);
      html += `
        <div class="country-head region-head" data-toggle="${ctx.esc(rk)}" style="--cc:${rs.color}">
          <span class="ch-flag">${rs.flag}</span><span class="ch-name">${ctx.esc(name)}</span>
          <span class="head-pill">${rcount}</span>
          <button class="star-btn" data-focus-region="${ctx.esc(id)}" aria-label="定位到${ctx.esc(name)}" title="定位到该板块">◎</button>
          <span class="ch-arrow">${ropen ? '▼' : '▶'}</span>
        </div>`;
      if (!ropen) continue;
      html += `<div class="country-children" style="--cc:${rs.color}">`;
      for (const { city, clusters } of cities) {
        const color = ctx.meta.cityColors[city] || ctx.CITY_FALLBACK;
        const key = 'city:' + city;
        const isCollapsed = filterActive ? false : !ctx.state.opened.has(key);
        const count = clusters.reduce((n, c) => n + c.points.length, 0);
        const hl = ctx.state.highlight?.type === 'city' && ctx.state.highlight.value === city;
        html += `
        <div class="city-head${hl ? ' hl' : ''}" data-toggle="${ctx.esc(key)}">
          <span class="head-arrow">${isCollapsed ? '▶' : '▼'}</span>
          <span class="head-dot" style="background:${color}"></span>${ctx.esc(city)}
          <span class="head-count">（${count}）</span>
          <button class="star-btn" data-star="city" data-value="${ctx.esc(city)}" aria-label="${hl ? '取消高亮该城市点位' : '在地图上高亮该城市点位'}" title="${hl ? '取消高亮' : '在地图上高亮该城市点位'}">${hl ? '⭐' : '☆'}</button>
        </div>`;
        if (!isCollapsed) {
          for (const { cluster, points: pts } of clusters) {
            const ckey = city + '||' + cluster;
            const cCollapsed = filterActive ? false : ctx.state.collapsed.has(ckey);
            const chl = ctx.state.highlight?.type === 'cluster' && ctx.state.highlight.value === cluster && ctx.state.highlight.city === city;
            html += `
          <div class="cluster-wrap">
            <div class="cluster-head${chl ? ' hl' : ''}" style="color:${color}" data-toggle="${ctx.esc(ckey)}">
              <span class="head-arrow">${cCollapsed ? '▶' : '▼'}</span>
              <span class="head-dot" style="background:${color}"></span>${ctx.esc(cluster)}
              <span class="head-count">（${pts.length}）</span>
              <button class="star-btn" data-star="cluster" data-city="${ctx.esc(city)}" data-value="${ctx.esc(cluster)}" aria-label="${chl ? '取消高亮该点位群' : '在地图上高亮该点位群'}" title="${chl ? '取消高亮' : '在地图上高亮该点位群'}">${chl ? '⭐' : '☆'}</button>
            </div>`;
            if (!cCollapsed) {
              for (const p of pts) html += ctx.pointRowHtml(p, ctx.state.myLoc);
            }
            html += `</div>`;
          }
        }
      }
      html += `</div>`;
    }
    // 待核实坐标单独挂在末尾（无坐标，不上图）
    const pend = ctx.filteredPending();
    if (pend.length) {
      const isCollapsed = ctx.state.collapsed.has('__pending');
      html += `
        <div class="city-head pending-head" data-toggle="__pending">
          <span class="head-arrow">${isCollapsed ? '▶' : '▼'}</span>
          <span class="head-dot"></span>📌 待核实坐标
          <span class="head-count">（${pend.length}）</span>
        </div>`;
      if (!isCollapsed) {
        for (const p of pend) {
          html += `
          <div class="point-row pending">
            <span class="pr-badge">待核</span>
            <div class="pr-main">
              <div class="pr-name">${ctx.esc(p.name)}</div>
              <div class="pr-sub">${ctx.esc(p.city)} · ${ctx.esc(p.type)} · ${ctx.esc(p.highlight)}</div>
            </div>
          </div>`;
        }
      }
    }
    return html;
  }

  function lifeTabHtml() {
    let html = `<div class="sb-tools"><input class="sb-search" type="text" placeholder="搜索美食 / 住宿 / 交通..." value="${ctx.esc(ctx.state.query)}"></div>`;
    const q = ctx.state.query.trim().toLowerCase();
    let list = ctx.geoPoints()
      .filter(ctx.lifeCat)
      .filter(p => ctx.state.city === '全部' || p.city === ctx.state.city);
    if (q) list = list.filter(p => ctx.matchIds(q).has(p.id));
    const byCity = new Map();
    for (const p of list) {
      if (!byCity.has(p.city)) byCity.set(p.city, []);
      byCity.get(p.city).push(p);
    }
    for (const city of sortCities([...byCity.keys()])) {
      const pts = byCity.get(city);
      const cn = countryOf(city);
      const cf = (COUNTRY_STYLE[cn] || COUNTRY_STYLE['其他']).flag;
      const key = 'life:' + city;
      const coll = ctx.state.collapsed.has(key);
      html += `
      <div class="city-head" data-toggle="${ctx.esc(key)}">
        <span class="head-arrow">${coll ? '▶' : '▼'}</span>
        <span class="head-dot" style="background:${ctx.meta.cityColors[city] || ctx.CITY_FALLBACK}"></span>${cf} 【${ctx.esc(cn)}-${ctx.esc(city)}】
        <span class="head-count">（${pts.length}）</span>
      </div>`;
      if (!coll) for (const p of pts) html += ctx.pointRowHtml(p, ctx.state.myLoc, true);
    }
    if (!list.length) html += `<div style="padding:16px;font-size:12px;color:#999;text-align:center">无匹配条目</div>`;
    return html;
  }

  function routeListHtml() {
    const list = ctx.state.city === '全部' ? ctx.routes : ctx.routes.filter(r => r.city === ctx.state.city);
    if (!list.length) return `<div style="padding:20px 16px;font-size:12px;color:#999">该城市暂无动线</div>`;
    const byCity = new Map();
    for (const r of list) {
      if (!byCity.has(r.city)) byCity.set(r.city, []);
      byCity.get(r.city).push(r);
    }
    let html = '';
    for (const city of sortCities([...byCity.keys()])) {
      const rs = byCity.get(city);
      const cn = countryOf(city);
      const cf = (COUNTRY_STYLE[cn] || COUNTRY_STYLE['其他']).flag;
      const col = ctx.meta.cityColors[city] || ctx.CITY_FALLBACK;
      const key = 'rg:' + city;
      const coll = ctx.state.collapsed.has(key);
      html += `
      <div class="city-head" data-toggle="${ctx.esc(key)}">
        <span class="head-arrow">${coll ? '▶' : '▼'}</span>
        <span class="head-dot" style="background:${col}"></span>${cf} 【${ctx.esc(cn)}-${ctx.esc(city)}】
        <span class="head-count">（${rs.length} 条）</span>
      </div>`;
      if (!coll) {
        for (const r of rs) {
          const color = ctx.meta.cityColors[r.city] || ctx.CITY_FALLBACK;
          html += `
      <div class="route-card" data-route="${ctx.esc(r.id)}" style="border-color:${color}33;border-left-color:${color}">
        <div class="rc-title"><span style="color:${color}">${ctx.esc(r.day)}</span> · ${ctx.esc(r.name)}</div>
        <div class="rc-summary">${ctx.esc(r.summary)}</div>
        <div class="rc-meta">${ctx.esc(r.city)} · ${ctx.esc(r.duration)} · ${ctx.routePoints(r).length} 个落点</div>
      </div>`;
        }
      }
    }
    return html;
  }

  function routeDetailHtml(r) {
    const color = ctx.meta.cityColors[r.city] || ctx.CITY_FALLBACK;
    const numbered = ctx.routePoints(r);
    let html = `<button class="route-back">← 返回动线列表</button>
      <div style="padding:0 12px">
        <div class="route-card" style="border-color:${color}44;border-left-color:${color};cursor:default;margin:0 0 8px">
          <div class="rc-title"><span style="color:${color}">${ctx.esc(r.day)}</span> · ${ctx.esc(r.name)}</div>
          <div class="rc-summary">${ctx.esc(r.summary)}</div>
          <div style="font-size:11px;margin-top:8px;line-height:1.7;background:#F6F4EE;border-radius:6px;padding:6px 8px">
            <div>🚇 <b>交通</b>：${ctx.esc(r.transport)}</div>
            <div>⏱ <b>时长</b>：${ctx.esc(r.duration)}</div>
            <div>💡 <b>贴士</b>：${ctx.esc(r.tip)}</div>
          </div>
        </div><button class="route-play" data-play>${window.__playTimer__ ? '⏸ 停止播放' : '▶ 播放动线（镜头跟随）'}</button>`;
    r.steps.forEach((s) => {
      const p = ctx.resolveStep(s);
      const idx = p ? numbered.findIndex(x => x.p.id === p.id) + 1 : 0;
      html += `
        <div class="route-step" ${p ? `data-pid="${ctx.esc(p.id)}"` : ''} style="cursor:${p ? 'pointer' : 'default'}${ctx.state.selected && p && ctx.state.selected === p.id ? ';background:#F0EBE0' : ''}">
          ${p
            ? `<span class="rs-num" style="background:${color}">${idx}</span>`
            : `<span class="rs-num" style="background:transparent;color:#BBB">…</span>`}
          <div style="flex:1;min-width:0">
            <div class="rs-name">${ctx.esc(s.label || s.point || '')}</div>
            ${s.note ? `<div class="rs-note">${ctx.esc(s.note)}</div>` : ''}
          </div>
        </div>`;
    });
    return html + '</div>';
  }

  return { esc, numberIcon, myDist, fmtDist, confBadge, matchPoints, matchIds, hlRaw, lifeCat, popupHtml, fieldBlock, matchTags, resolveStep, routePoints, groupedByRegion, filteredPending, isHighlighted, renderSidebar, pointRowHtml, pointsTabHtml, lifeTabHtml, routeListHtml, routeDetailHtml };
}

