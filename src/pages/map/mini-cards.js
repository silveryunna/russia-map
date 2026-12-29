// 地图「点位简要小卡」场景呈现控制器（消费 CalloutSceneEngine 场景图，未来可整体替换为 Canvas/SVG 渲染器）
// 事件驱动同步：只订阅 map 视口事件与聚合组原生 animationend/spiderfied/unspiderfied，零 setTimeout 补刷。
// 点击行为通过回调交给 map.js 的 SelectionStore / DetailPresenter：控制器自身绝不碰 marker 重建或视野。
import { categoryBadgeHtml } from '../../shared/category-badge.js';
import { categoryIdForPoint, getCategoryNode } from '../../domain/taxonomy/registry.js';
import { resolveSubline, scoreFromRatings } from '../../domain/map/callout.js';
import { buildCalloutScene } from '../../domain/map/scene-engine.js';
import { loadTheme, getMiniCardsEnabled, setMiniCardsEnabled, subscribeMiniCards, subscribePrefs, getClusterSummary } from '../../shared/theme/runtime.js';
import { createLayoutArbiter } from './layout-arbiter.js';
import { getShellProfile } from '../../shared/shell-profile.js';

const CARD_W = 172;
const CARD_H = 52;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function installMiniCards({
  map, L, getMarkers, getSelectedId, getDistanceMeters, onOpenPoint, onSummaryActivate, onToggleToast, openSettings, getClusterGroups,
}) {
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
  // 把当前可见的聚合圆盘位置也声明为保留区，摘要卡不会压住聚合图标本身
  const unregClusters = arbiter.registerZone('cluster-icons', () =>
    Array.from(mapWrap.querySelectorAll('.marker-cluster')).map((el) => el.getBoundingClientRect()));

  const cardEls = new Map(); // node.id -> { btn, sig }
  let lastScene = { nodes: [], stats: { candidateCount: 0, placedCount: 0, droppedCount: 0 } };
  let lastInput = new Map(); // node.id -> 原始候选（供点击回查）
  let enabled = getMiniCardsEnabled();
  let modalOpen = false;
  let rafId = 0;
  const boundGroups = new Map(); // clusterGroup -> handler（精确退订，零延迟猜时器）

  let hudEl = null;
  const HudControl = L.Control.extend({
    onAdd() {
      const box = L.DomUtil.create('div', 'ef-map-hud');
      const toggle = L.DomUtil.create('button', 'ef-hud-btn', box);
      toggle.type = 'button';
      toggle.id = 'ef-mc-toggle';
      toggle.setAttribute('aria-pressed', String(enabled));
      const gear = L.DomUtil.create('button', 'ef-hud-btn is-plain', box);
      gear.type = 'button';
      gear.id = 'ef-theme-open';
      gear.textContent = '配色与小卡设置';
      L.DomEvent.disableClickPropagation(box);
      L.DomEvent.disableScrollPropagation(box);
      L.DomEvent.on(toggle, 'click', (e) => {
        L.DomEvent.preventDefault(e);
        const next = setMiniCardsEnabled(!getMiniCardsEnabled());
        if (onToggleToast) onToggleToast(next);
      });
      L.DomEvent.on(gear, 'click', (e) => {
        L.DomEvent.preventDefault(e);
        if (openSettings) openSettings();
      });
      hudEl = box;
      syncHud();
      return box;
    },
  });
  const hudCtl = new HudControl({ position: 'topright' });
  hudCtl.addTo(map);

  function syncHud() {
    const btn = document.getElementById('ef-mc-toggle');
    if (!btn) return;
    btn.classList.toggle('is-on', enabled);
    btn.setAttribute('aria-pressed', String(enabled));
    btn.textContent = enabled ? '点位小卡 · 开' : '点位小卡 · 关';
  }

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
    syncClusterSubscriptions();

    const ratings = (window.__ratings__ && window.__ratings__.items) || {};
    const subMode = loadTheme().sublineMode;
    const selectedId = getSelectedId ? getSelectedId() : null;
    const onMap = [];
    const clusteredOrOff = [];
    for (const item of getMarkers() || []) {
      if (!item || !item.p || !item.m) continue;
      const p = item.p;
      const ll = item.m.getLatLng();
      const pt = map.latLngToContainerPoint(ll);
      const rec = { p, m: item.m, pt, ll };
      if (map.hasLayer(item.m)) onMap.push(rec);
      else clusteredOrOff.push(rec);
    }

    const obstacles = onMap.map((r) => ({ id: r.p.id, x: r.pt.x, y: r.pt.y, half: 19 }));
    const candidates = [];
    const profile = getShellProfile().get();
    for (const r of onMap) {
      const catId = categoryIdForPoint(r.p);
      const node = getCategoryNode(catId);
      const sub = resolveSubline(r.p, subMode, { rating: scoreFromRatings(ratings[r.p.id]), distanceMeters: getDistanceMeters ? getDistanceMeters(r.p) : null, categoryLabel: node ? node.label : r.p.type });
      candidates.push({
        id: r.p.id, kind: 'point', pointId: r.p.id, pointRef: r.p, anchor: { x: r.pt.x, y: r.pt.y },
        title: r.p.shortLabel || r.p.name, subline: sub, categoryId: catId,
        priority: (r.p.shortNote ? 4 : 0) + (r.p.highlight ? 1 : 0),
      });
    }

    // 低缩放/聚合占主导时：按城市聚合可见未展开点位生成摘要卡候选（可在设置关闭）
    if (getClusterSummary() && (map.getZoom() <= 6 || onMap.length < 3) && clusteredOrOff.length > 0) {
      const groups = new Map();
      for (const r of clusteredOrOff) {
        if (!map.getBounds().contains(r.ll)) continue;
        const key = r.p.city || r.p.cluster || '周边点位';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(r);
      }
      let gi = 0;
      for (const [city, list] of groups) {
        gi++;
        const avgLat = list.reduce((s, r) => s + r.ll.lat, 0) / list.length;
        const avgLng = list.reduce((s, r) => s + r.ll.lng, 0) / list.length;
        const pt = map.latLngToContainerPoint([avgLat, avgLng]);
        const obstacleId = 'sum:' + city;
        // 摘要卡自己的锚点不作为邻针禁压（占位障碍用唯一 id 区分，且不进 point 障碍表）
        candidates.push({
          id: obstacleId, kind: 'cluster', pointId: null, pointRef: null,
          anchor: { x: pt.x, y: pt.y },
          title: `${city}`,
          subline: `${list.length} 个信标聚合 · 点击放大`,
          count: list.length,
          priority: 8 - gi * 0.05,
          summaryInfo: { lat: avgLat, lng: avgLng, count: list.length },
          meta: { city },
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

  function syncClusterSubscriptions() {
    if (!getClusterGroups) return;
    const current = new Set(getClusterGroups());
    for (const g of current) {
      if (boundGroups.has(g)) continue;
      const fn = () => scheduleFrame();
      g.on('animationend', fn);
      g.on('spiderfied', fn);
      g.on('unspiderfied', fn);
      boundGroups.set(g, fn);
    }
  }

  function scheduleFrame() {
    if (rafId) return;
    rafId = window.requestAnimationFrame(() => { rafId = 0; computeScene(); });
  }

  cardsHost.addEventListener('pointerdown', (e) => e.stopPropagation());
  cardsHost.addEventListener('click', (e) => e.stopPropagation());
  map.on('move zoom', scheduleFrame);
  map.on('moveend zoomend resize layeradd layerremove', scheduleFrame);
  map.on('popupopen popupclose', scheduleFrame);

  const unsubMini = subscribeMiniCards((on) => { enabled = !!on; syncHud(); scheduleFrame(); });
  const unsubPrefs = subscribePrefs(() => { if (enabled) scheduleFrame(); });

  const api = {
    refresh: computeScene,
    registerZone: (name, provider) => arbiter.registerZone(name, provider),
    setModalOpen: (open) => { modalOpen = !!open; computeScene(); },
    destroy() {
      if (rafId) window.cancelAnimationFrame(rafId);
      map.off('move zoom', scheduleFrame);
      map.off('moveend zoomend resize layeradd layerremove', scheduleFrame);
      map.off('popupopen popupclose', scheduleFrame);
      for (const [g, fn] of boundGroups) { g.off('animationend', fn); g.off('spiderfied', fn); g.off('unspiderfied', fn); }
      boundGroups.clear();
      unsubMini();
      unsubPrefs();
      unregClusters();
      hudCtl.remove();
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
  syncHud();
  if (enabled) scheduleFrame();
  return api;
}
