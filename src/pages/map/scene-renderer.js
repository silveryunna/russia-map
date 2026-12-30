// 场景渲染协调器（Leaflet 适配器）：全站点位/簇/路线站标/码头小标的唯一 marker 写入口
// 架构铁律：
//  - 所有 marker 放进一个常驻普通 L.layerGroup（rootGroup 一旦挂图，生命周期内绝不摘上摘下）；
//  - 输入是引擎同步算好的 RenderNode[] 与 Path[]，按稳定 node.key 增量 diff（0 setTimeout、0 动画队列、0 __parent 树）；
//  - 坐标变化（含 datum 翻转）只原地 setLatLng；iconSig 不变绝不 setIcon（DOM 节点复用）；点击时从 byKey 读最新 node（无闭包陈旧引用）。

export function createSceneRenderer({ map, L, iconForNode, onNodeClick }) {
  const rootGroup = L.layerGroup().addTo(map);
  const pathGroup = L.layerGroup().addTo(map);
  const myLocGroup = L.layerGroup().addTo(map);

  const byKey = new Map();       // key -> { marker, node, iconSig, zOffset }
  const pathByKey = new Map();   // key -> { layer, sig }
  let myLocSig = '';
  let lastStats = { added: 0, removed: 0, moved: 0, iconSet: 0, total: 0 };

  function zOffsetFor(node, selectedId) {
    if (node.type === 'cluster') return 40;
    if (node.type === 'route-stop') return 30;
    if (node.type === 'overlay-stop') return -10;
    return node.itemId && node.itemId === selectedId ? 150 : 0;
  }

  function pathSig(p) {
    const coords = p.latlngs.map((ll) => ll[0].toFixed(6) + ',' + ll[1].toFixed(6)).join(';');
    return [coords, p.color, p.weight, p.opacity, p.dashArray || ''].join('|');
  }

  function render(nodes = [], paths = [], opts = {}) {
    const selectedId = opts.selectedId || null;
    let added = 0, removed = 0, moved = 0, iconSet = 0;
    const wanted = new Set();

    for (const node of nodes) {
      if (!node || !node.key || wanted.has(node.key)) continue;
      wanted.add(node.key);
      const zOffset = zOffsetFor(node, selectedId);
      const existing = byKey.get(node.key);
      if (existing) {
        existing.node = node;
        const cur = existing.marker.getLatLng();
        if (Math.abs(cur.lat - node.lat) > 1e-9 || Math.abs(cur.lng - node.lon) > 1e-9) {
          existing.marker.setLatLng([node.lat, node.lon]);
          moved += 1;
        }
        if (existing.zOffset !== zOffset) {
          existing.marker.setZIndexOffset(zOffset);
          existing.zOffset = zOffset;
        }
        if (existing.iconSig !== node.iconSig) {
          existing.marker.setIcon(iconForNode(node));
          existing.iconSig = node.iconSig;
          iconSet += 1;
        }
      } else {
        const marker = L.marker([node.lat, node.lon], {
          icon: iconForNode(node),
          autoPanOnFocus: false,
          interactive: true,
          zIndexOffset: zOffset,
        });
        marker.on('click', () => {
          const curRec = byKey.get(node.key);
          if (curRec && onNodeClick) onNodeClick(curRec.node, marker);
        });
        rootGroup.addLayer(marker);
        byKey.set(node.key, { marker, node, iconSig: node.iconSig, zOffset });
        added += 1;
      }
    }

    for (const [key, rec] of Array.from(byKey.entries())) {
      if (!wanted.has(key)) {
        rootGroup.removeLayer(rec.marker);
        byKey.delete(key);
        removed += 1;
      }
    }

    // 矢量路径（仅线路，全部 interactive:false 不挡图针与地图空白点击）
    const wantedPaths = new Set();
    let pathAdded = 0, pathRemoved = 0, pathSet = 0;
    for (const p of paths) {
      if (!p || !p.key || wantedPaths.has(p.key)) continue;
      wantedPaths.add(p.key);
      const sig = pathSig(p);
      const prev = pathByKey.get(p.key);
      if (prev && prev.sig === sig) continue;
      if (prev) { pathGroup.removeLayer(prev.layer); pathByKey.delete(p.key); pathRemoved += 1; }
      const layer = L.polyline(p.latlngs, {
        color: p.color, weight: p.weight, opacity: p.opacity,
        dashArray: p.dashArray || undefined, interactive: false,
      });
      pathGroup.addLayer(layer);
      pathByKey.set(p.key, { layer, sig });
      pathAdded += 1;
    }
    for (const [key, rec] of Array.from(pathByKey.entries())) {
      if (!wantedPaths.has(key)) {
        pathGroup.removeLayer(rec.layer);
        pathByKey.delete(key);
        pathRemoved += 1;
      }
    }

    lastStats = { added, removed, moved, iconSet, pathAdded, pathRemoved, pathSet, total: byKey.size };
    return lastStats;
  }

  function renderMyLocation(loc, enabled) {
    const visible = enabled !== false && loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon);
    if (!visible) {
      if (myLocSig !== '') { myLocGroup.clearLayers(); myLocSig = ''; }
      return;
    }
    const sig = [loc.lat.toFixed(6), loc.lon.toFixed(6), Math.round(loc.accuracy || 0)].join(':');
    if (sig === myLocSig) return;
    myLocGroup.clearLayers();
    if (loc.accuracy) {
      /* 设计门 L1 · 例外 · Leaflet SVG stroke/fill 属性不解析 CSS var · 沿用原定位精度圈色值 */
      L.circle([loc.lat, loc.lon], {
        radius: loc.accuracy, color: '#2A7AE2', weight: 1, opacity: 0.5,
        fillColor: '#2A7AE2', fillOpacity: 0.12, interactive: false,
      }).addTo(myLocGroup);
    }
    /* 设计门 L1 · 例外 · Leaflet SVG stroke/fill 属性不解析 CSS var · 沿用原定位蓝点色值 */
    L.circleMarker([loc.lat, loc.lon], { radius: 7, color: '#fff', weight: 2.5, fillColor: '#2A7AE2', fillOpacity: 1, interactive: false }).addTo(myLocGroup);
    myLocSig = sig;
  }

  function getClusterRects() {
    const rects = [];
    for (const rec of byKey.values()) {
      if (!rec.node || rec.node.type !== 'cluster') continue;
      const el = rec.marker.getElement();
      if (el && el.isConnected) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) rects.push(r);
      }
    }
    return rects;
  }

  function getMarkerForPoint(pointId) {
    for (const rec of byKey.values()) {
      if (rec.node && rec.node.type === 'point' && rec.node.itemId === pointId) return rec.marker;
    }
    return null;
  }

  return {
    render,
    renderMyLocation,
    getClusterRects,
    getMarkerForPoint,
    getMarkerByKey: (key) => (byKey.get(key) ? byKey.get(key).marker : null),
    getMarkerElements: () => Array.from(byKey.values()).map((r) => r.marker.getElement()).filter(Boolean),
    getRenderedNodes: () => Array.from(byKey.values()).map((r) => r.node),
    getStats: () => ({ ...lastStats }),
    getRootGroup: () => rootGroup,
    destroy() {
      try { map.removeLayer(rootGroup); } catch { /* ignore */ }
      try { map.removeLayer(pathGroup); } catch { /* ignore */ }
      try { map.removeLayer(myLocGroup); } catch { /* ignore */ }
      byKey.clear();
      pathByKey.clear();
    },
  };
}
