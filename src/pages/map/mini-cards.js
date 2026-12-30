// 地图「点位简要小卡」呈现控制器（统一图层与标记引擎的只读消费者）
// 不再自己用 map.hasLayer 猜单针/聚合或按城市算平均重心：点位小卡只对应引擎当前输出的 type==='point' 单针节点；
// 如显式开启簇摘要文字卡，则直接取引擎 type==='cluster' 节点（与地图簇圆盘同位置、同数量、同子项）。
import { categoryBadgeHtml } from '../../shared/category-badge.js';
import { categoryIdForPoint, getCategoryNode } from '../../domain/taxonomy/registry.js';
import { fieldTextForSlot } from '../../domain/place/place-schema.js';
import { resolveSubline, scoreFromRatings } from '../../domain/map/callout.js';
import { buildCalloutScene } from '../../domain/map/scene-engine.js';
import { loadTheme, getMiniCardsEnabled, setMiniCardsEnabled, subscribeMiniCards, subscribePrefs, getClusterSummary as defaultGetClusterSummary } from '../../shared/theme/runtime.js';
import { createLayoutArbiter } from './layout-arbiter.js';
import { getShellProfile } from '../../shared/shell-profile.js';

const CARD_W = 172;
const CARD_H = 52;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function installMiniCards({
  map, getSceneNodes, getSelectedId, getDistanceMeters, onOpenPoint, onSummaryActivate,
  openSettings, getClusterSummary: getClusterSummaryOpt, getClusterRects, getEffectiveCategoryId,
}) {
  const getClusterSummaryFn = typeof getClusterSummaryOpt === 'function' ? getClusterSummaryOpt : defaultGetClusterSummary;
  const mapWrap = map.getContainer().parentElement || map.getContainer();
  const layer = document.createElement('div');
  layer.className = 'ef-mc-layer';
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'ef-mc-svg');
  svg.setAttribute('aria-hidden', 'true');
  const cardsHost = document.createElement('div');
  layer.append(svg, cardsHost);
  mapWrap.appendChild(layer);

  const arbiter = createLayoutArbiter({ mapWrap });
  // 簇圆盘禁压区直接取渲染器当前簇 marker 的真实矩形（零 DOM querySelector 扫描，坐标精确）
  const unregClusters = arbiter.registerZone('cluster-icons', () => (typeof getClusterRects === 'function' ? getClusterRects() : []));

  const cardEls = new Map();
  let lastScene = { nodes: [], stats: { candidateCount: 0, placedCount: 0, droppedCount: 0 } };
  let lastInput = new Map();
  let enabled = getMiniCardsEnabled();
  let modalOpen = false;
  let rafId = 0;

  function renderSceneDom(scene) {
    const keep = new Set(scene.nodes.map((n) => n.id));
    for (const [id, rec] of cardEls) {
      if (!keep.has(id)) { rec.btn.remove(); cardEls.delete(id); }
    }
    const lines = [];
    for (const node of scene.nodes) {
      let rec = cardEls.get(node.id);
      const sig = `${node.kind}|${node.content.title}|${node.content.subline}|${node.content.count}|${node.content.badgeCoat || ''}`;
      if (!rec) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ef-mcard';
        btn.dataset.sid = node.id;
        btn.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          const orig = lastInput.get(node.id);
          if (!orig) return;
          if (node.kind === 'cluster') { if (onSummaryActivate) onSummaryActivate(orig.summaryInfo); }
          else if (onOpenPoint) onOpenPoint(orig.pointId, node);
        });
        cardsHost.appendChild(btn);
        rec = { btn, sig: '' };
        cardEls.set(node.id, rec);
      }
      rec.btn.dataset.pid = node.kind === 'point' ? (lastInput.get(node.id)?.pointId || '') : '';
      rec.btn.classList.toggle('is-sel', node.selected);
      rec.btn.classList.toggle('is-cluster', node.kind === 'cluster');
      rec.btn.setAttribute('aria-label', node.kind === 'cluster' ? `放大地图查看：${node.content.title}` : `查看点位：${node.content.title}`);
      if (rec.sig !== sig) {
        const icHtml = node.kind === 'cluster'
          ? `<span class="ef-mc-count">${node.content.count}</span>`
          : categoryBadgeHtml(node.content.categoryId, 24);
        rec.btn.innerHTML = `<span class="ef-mc-ic">${icHtml}</span><span class="ef-mc-txt"><span class="ef-mc-title">${esc(node.content.title)}</span><span class="ef-mc-sub">${esc(node.content.subline)}</span></span>`;
        rec.sig = sig;
      }
      rec.btn.style.transform = `translate3d(${Math.round(node.box.x)}px, ${Math.round(node.box.y)}px, 0)`;
      lines.push(`<line x1="${node.leader.x1.toFixed(1)}" y1="${node.leader.y1.toFixed(1)}" x2="${node.leader.x2.toFixed(1)}" y2="${node.leader.y2.toFixed(1)}"/><circle cx="${node.leader.x2.toFixed(1)}" cy="${node.leader.y2.toFixed(1)}" r="2.5"/>`);
    }
    svg.innerHTML = lines.join('');
  }

  function computeScene() {
    if (!enabled || modalOpen) {
      layer.style.display = 'none';
      lastScene = { nodes: [], stats: { candidateCount: 0, placedCount: 0, droppedCount: 0 } };
      return lastScene;
    }
    layer.style.display = '';
    const w = mapWrap.clientWidth, h = mapWrap.clientHeight;
    if (!w || !h) return lastScene;

    const allSceneNodes = typeof getSceneNodes === 'function' ? (getSceneNodes() || []) : [];
    const ratings = (window.__ratings__ && window.__ratings__.items) || {};
    const subMode = loadTheme().sublineMode;
    const selectedId = getSelectedId ? getSelectedId() : null;

    const singleItems = [];
    const clusterItems = [];
    for (const n of allSceneNodes) {
      if (!n || n.layerKey !== 'places') continue;
      if (n.type === 'point' && n.point) singleItems.push(n);
      else if (n.type === 'cluster') clusterItems.push(n);
    }

    const obstacles = singleItems.map((n) => ({ id: n.itemId, x: map.latLngToContainerPoint([n.lat, n.lon]).x, y: map.latLngToContainerPoint([n.lat, n.lon]).y, half: 19 }));
    const candidates = [];
    const profile = getShellProfile().get();
    for (const n of singleItems) {
      const p = n.point;
      const pt = map.latLngToContainerPoint([n.lat, n.lon]);
      const catId = typeof getEffectiveCategoryId === 'function' ? getEffectiveCategoryId(p) : (p.categoryId || categoryIdForPoint(p));
      const nodeInfo = getCategoryNode(catId);
      const sub = resolveSubline(p, subMode, { rating: scoreFromRatings(ratings[p.id]), distanceMeters: getDistanceMeters ? getDistanceMeters(p) : null, categoryLabel: nodeInfo ? nodeInfo.label : p.type });
      const titleText = fieldTextForSlot('mini.title', p, { effectiveCategoryId: catId }) || p.name;
      const shortNoteText = fieldTextForSlot('mini.shortNote', p, { effectiveCategoryId: catId });
      candidates.push({
        id: p.id, kind: 'point', pointId: p.id, pointRef: p, anchor: { x: pt.x, y: pt.y },
        title: titleText, subline: sub, categoryId: catId,
        priority: (shortNoteText ? 4 : 0) + (p.highlight ? 1 : 0),
      });
    }

    // 显式开启时才给簇画摘要文字卡：直接消费同一批引擎簇节点，位置与数量与地图簇完全一致
    if (getClusterSummaryFn()) {
      let gi = 0;
      for (const n of clusterItems) {
        gi++;
        const pt = map.latLngToContainerPoint([n.lat, n.lon]);
        const label = n.cityName || (n.point && (n.point.city || n.point.cluster)) || '聚合点位';
        candidates.push({
          id: 'csum:' + n.key, kind: 'cluster', pointId: null, pointRef: null,
          anchor: { x: pt.x, y: pt.y },
          title: String(label),
          subline: `${n.count} 个点位 · 点击放大`,
          count: n.count,
          priority: 6 - gi * 0.01,
          summaryInfo: { lat: n.lat, lng: n.lon, count: n.count },
          meta: { city: label },
        });
      }
    }

    const scene = buildCalloutScene({
      viewport: { width: w, height: h },
      candidates, obstacles, exclusions: arbiter.collect(),
      limits: { cardWidth: CARD_W, cardHeight: CARD_H, maxCount: profile.maxCallouts, gap: 8, padding: 10 },
      selectedId,
    });
    lastInput = new Map(candidates.map((c) => [c.id, c]));
    lastScene = scene;
    renderSceneDom(scene);
    return scene;
  }

  function scheduleFrame() {
    if (rafId) return;
    rafId = window.requestAnimationFrame(() => { rafId = 0; computeScene(); });
  }

  cardsHost.addEventListener('pointerdown', (e) => e.stopPropagation());
  cardsHost.addEventListener('click', (e) => e.stopPropagation());
  map.on('move zoom', scheduleFrame);
  map.on('moveend zoomend resize layeradd layerremove', scheduleFrame);

  const unsubMini = subscribeMiniCards((on) => { enabled = !!on; scheduleFrame(); });
  const unsubPrefs = subscribePrefs(() => { if (enabled) scheduleFrame(); });

  const api = {
    refresh: computeScene,
    registerZone: (name, provider) => arbiter.registerZone(name, provider),
    setModalOpen: (open) => { modalOpen = !!open; computeScene(); },
    destroy() {
      if (rafId) window.cancelAnimationFrame(rafId);
      map.off('move zoom', scheduleFrame);
      map.off('moveend zoomend resize layeradd layerremove', scheduleFrame);
      unsubMini();
      unsubPrefs();
      unregClusters();
      layer.remove();
    },
  };

  window.__miniCardsDebug__ = {
    enabled: () => enabled,
    setEnabled: (on) => setMiniCardsEnabled(on),
    refresh: computeScene,
    placedIds: () => lastScene.nodes.map((n) => n.id),
    scene: () => lastScene,
    setModalOpen: api.setModalOpen,
  };
  if (enabled) scheduleFrame();
  return api;
}
