// 插件化地图轨迹图层（GPX-1）：独立 layerGroup + 共享 L.canvas 渲染器，实测段实线、推断/合成段虚线，段间断档绝不连线。
// 接口：upsertSession / removeSession / setSessions / clear / focusSession / onSelect —— 可独立插拔到地图页，不依赖业务状态机。
import { simplifyPoints, LOD_TOLERANCES } from '../../../domain/track/simplify.js';
import { segmentsBoundingBox } from '../../../domain/track/geo.js';
import { getMapProjector } from '../../../domain/map/projector.js';

export function readTrackPalette(docObj = document) {
  const styles = getComputedStyle(docObj.documentElement);
  const v = (name) => styles.getPropertyValue(name).trim();
  return {
    observed: v('--track-line'),
    synthetic: v('--track-synthetic'),
  };
}

export function createTrackLayerPlugin({ LRef, map, palette = null } = {}) {
  if (!LRef || !map) throw new Error('track-layer 需要 LRef 与 map 实例');
  const colors = palette || readTrackPalette();
  const canvasRenderer = LRef.canvas({ padding: 0.5 });
  const rootGroup = LRef.layerGroup().addTo(map);

  const bySession = new Map(); // id -> { group, signature, bounds, session }
  const selectListeners = new Set();
  const projector = getMapProjector();
  const toMap = (lat, lon) => projector.toMap(lat, lon);

  function signatureOf(session, simplifyMeters) {
    return `${session.id}|${session.summary ? session.summary.pointCount : 0}|${session.summary ? session.summary.distanceM : 0}|${simplifyMeters}|${projector.getMapDatum()}`;
  }

  function buildSessionGroup(session, simplifyMeters) {
    const group = LRef.layerGroup();
    const layers = [];
    (session.segments || []).forEach((seg) => {
      const rawPts = seg.points || [];
      const pts = simplifyMeters > 0 ? simplifyPoints(rawPts, simplifyMeters) : rawPts;
      if (pts.length < 2) return; // 单点碎段不画线
      const synthetic = seg.synthetic === true || seg.sourceKind === 'inferred';
      const latlngs = pts.map((p) => toMap(p.lat, p.lon));
      const line = LRef.polyline(latlngs, {
        renderer: canvasRenderer,
        color: synthetic ? colors.synthetic : colors.observed,
        weight: synthetic ? 3 : 4,
        opacity: synthetic ? 0.85 : 0.88,
        dashArray: synthetic ? '6 8' : null, // 推断/合成线恒为虚线，绝不与实测同式
        interactive: true,
      });
      line.on('click', (e) => {
        if (e && e.originalEvent) LRef.DomEvent.stopPropagation(e.originalEvent);
        for (const fn of selectListeners) fn(session, seg);
      });
      group.addLayer(line);
      layers.push(line);
    });

    // 轨迹信息弹窗只用 DOM textContent，防轨迹标题 XSS
    for (const layer of layers) {
      const box = document.createElement('div');
      box.style.font = '12px system-ui';
      const title = document.createElement('div');
      title.style.fontWeight = '700';
      title.textContent = session.title || '轨迹';
      const info = document.createElement('div');
      const km = ((session.summary && session.summary.distanceM) || 0) / 1000;
      info.textContent = `里程 ${km.toFixed(2)} km · ${segInfoText(session)}`;
      box.appendChild(title);
      box.appendChild(info);
      layer.bindPopup(box, { closeButton: true, autoPan: false });
    }
    return group;
  }

  function segInfoText(session) {
    const n = (session.segments || []).length;
    return `${n} 段`;
  }

  function upsertSession(session, { simplifyMeters = 0 } = {}) {
    if (!session || !session.id) return false;
    const sig = signatureOf(session, simplifyMeters);
    const old = bySession.get(session.id);
    if (old && old.signature === sig) return false; // 内容未变直接命中缓存不重建图层
    if (old) rootGroup.removeLayer(old.group);
    const group = buildSessionGroup(session, simplifyMeters);
    rootGroup.addLayer(group);
    const bbox = segmentsBoundingBox(session.segments);
    bySession.set(session.id, { group, signature: sig, bbox, session, simplifyMeters, lineCount: group.getLayers().length });
    return true;
  }

  function removeSession(id) {
    const old = bySession.get(id);
    if (!old) return false;
    rootGroup.removeLayer(old.group);
    bySession.delete(id);
    return true;
  }

  function setSessions(sessions = [], opts = {}) {
    const wanted = new Set(sessions.map((s) => s && s.id).filter(Boolean));
    for (const id of [...bySession.keys()]) if (!wanted.has(id)) removeSession(id);
    for (const s of sessions) if (s && s.id) upsertSession(s, opts);
  }

  function clear() {
    for (const id of [...bySession.keys()]) removeSession(id);
  }

  function focusSession(id) {
    const item = bySession.get(id);
    if (!item || !item.bbox) return false;
    const b = item.bbox;
    map.fitBounds([toMap(b.minLat, b.minLon), toMap(b.maxLat, b.maxLon)], { padding: [48, 48], maxZoom: 16 });
    return true;
  }

  const onBasemapChange = () => {
    for (const rec of [...bySession.values()]) {
      rec.signature = '';
      upsertSession(rec.session, { simplifyMeters: rec.simplifyMeters || 0 });
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('niuma-basemap-changed', onBasemapChange);

  return {
    upsertSession,
    removeSession,
    setSessions,
    clear,
    focusSession,
    hasSession: (id) => bySession.has(id),
    activeIds: () => [...bySession.keys()],
    stats: () => ({ sessions: bySession.size, polylines: [...bySession.values()].reduce((sum, v) => sum + (v.lineCount || 0), 0) }),
    onSelect: (fn) => { selectListeners.add(fn); return () => selectListeners.delete(fn); },
    setVisible: (on) => { const want = !!on; if (want && !map.hasLayer(rootGroup)) map.addLayer(rootGroup); else if (!want && map.hasLayer(rootGroup)) map.removeLayer(rootGroup); },
    destroy: () => { if (typeof window !== 'undefined') window.removeEventListener('niuma-basemap-changed', onBasemapChange); clear(); map.removeLayer(rootGroup); selectListeners.clear(); },
    LOD_TOLERANCES,
  };
}
