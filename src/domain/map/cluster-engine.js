// 地图聚合与场景节点计算引擎（纯数据输入输出，零 DOM/storage 全局，同步原子完成）
// 底层距离聚合使用 Mapbox/MapLibre 同款 supercluster（KD 树按整数 zoom 预计算，索引不可变）：
//  - 平移地图不重算成员关系（同级 zoom 分簇确定），只按 bbox 同步查询 getClusters；
//  - 关闭聚合 / 超过 maxZoom 走 Noop（单针节点），城市汇总走显式低缩放策略；
//  - representative 锚点策略把簇锚定在「离重心最近的真实子点位投影坐标」上，绝不漂到海上/国境线外。
import Supercluster from 'supercluster';
import { sanitizeMarkerParams } from './layer-registry.js';
import { countryOfPoint } from './lens-filter.js';

const INDEX_MAX_ZOOM = 16; // supercluster 索引预建的最大级别（与「关闭聚合级别」解耦，调 maxZoom 不需重建索引）
export const CITY_SUMMARY_MAX_ZOOM = 5; // lowZoomMode === 'city' 时 zoom < 5 显示城市汇总球，>=5 回普通聚合

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

function dist2(aLat, aLon, bLat, bLon) {
  const cosLat = Math.max(0.15, Math.cos(((aLat + bLat) * 0.5) * Math.PI / 180));
  const dx = (aLon - bLon) * cosLat;
  const dy = aLat - bLat;
  return dx * dx + dy * dy;
}

function pickNearest(items, mLat, mLon) {
  let best = null;
  let bestD = Infinity;
  for (const entry of items) {
    const d = dist2(entry.mLat, entry.mLon, mLat, mLon);
    if (d < bestD - 1e-12 || (Math.abs(d - bestD) <= 1e-12 && best && String(entry.item.id) < String(best.item.id))) {
      bestD = d;
      best = entry;
    }
  }
  return best;
}

export function createClusterEngine() {
  // 投影缓存：对象引用 + datum + 原始 lat/lon 三者一致才命中，坐标原地编辑也能自动重投影
  const projCache = new WeakMap();
  const indexCache = new Map(); // key -> { index, byId, entries }

  function projectOf(p, lat, lon, project, datum) {
    const hit = projCache.get(p);
    // 除对象引用与 datum 外同时核对原始 lat/lon：原地编辑点位坐标时缓存立即失效重算
    if (hit && hit.datum === datum && hit.lat === lat && hit.lon === lon) return hit;
    const [mLat, mLon] = project(lat, lon);
    const val = { datum, lat, lon, mLat, mLon };
    projCache.set(p, val);
    return val;
  }

  function getGroupIndex(entries, groupKey, params, datum) {
    const sorted = entries.slice().sort((a, b) => String(a.item.id).localeCompare(String(b.item.id)));
    // 指纹只含 id + 地图 datum 投影坐标（精确到 1e-5 度）+ radius/minPoints
    let sig = '';
    for (const e of sorted) sig += e.item.id + ':' + e.mLat.toFixed(5) + ',' + e.mLon.toFixed(5) + ';';
    const key = [datum, groupKey, params.radius, params.minPoints, sorted.length, fnv1a(sig)].join('|');
    const hit = indexCache.get(key);
    if (hit) return hit;

    const features = sorted.map((e) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [e.mLon, e.mLat] },
      properties: { pid: e.item.id },
    }));
    const index = new Supercluster({
      radius: params.radius,
      extent: 256, // 与 Leaflet 256px 瓦片像素 1:1，radius 直接就是屏幕像素
      nodeSize: 64,
      minPoints: params.minPoints,
      maxZoom: INDEX_MAX_ZOOM,
    });
    index.load(features);
    const byId = new Map(sorted.map((e) => [e.item.id, e]));
    const rec = { index, byId };
    if (indexCache.size >= 6) {
      const firstKey = indexCache.keys().next().value;
      indexCache.delete(firstKey);
    }
    indexCache.set(key, rec);
    return rec;
  }

  function expandedBbox(boundsMap) {
    if (!boundsMap || ![boundsMap.minLat, boundsMap.maxLat, boundsMap.minLon, boundsMap.maxLon].every(Number.isFinite)) {
      return { minLat: -85, maxLat: 85, minLon: -180, maxLon: 180 };
    }
    let { minLat, maxLat, minLon, maxLon } = boundsMap;
    if (minLat > maxLat) [minLat, maxLat] = [maxLat, minLat];
    if (minLon > maxLon) [minLon, maxLon] = [maxLon, minLon];
    const dLat = Math.max(maxLat - minLat, 0.5) * 0.35;
    const dLon = Math.max(maxLon - minLon, 0.5) * 0.35;
    return {
      minLat: Math.max(-89, minLat - dLat),
      maxLat: Math.min(89, maxLat + dLat),
      minLon: minLon - dLon,
      maxLon: maxLon + dLon,
    };
  }

  function computePlaceNodes(entries, params, datum, zoom, bbox) {
    const nodes = [];
    const inBox = (lat, lon) => lat >= bbox.minLat && lat <= bbox.maxLat && lon >= bbox.minLon && lon <= bbox.maxLon;
    const canCluster = params.enabled && zoom < params.maxZoom;
    const zQuery = Math.max(0, Math.min(INDEX_MAX_ZOOM - 1, Math.floor(zoom)));

    if (!canCluster) {
      for (const e of entries) {
        if (!inBox(e.mLat, e.mLon)) continue;
        nodes.push({
          key: 'pt:' + e.item.id, type: 'point', layerKey: 'places',
          itemId: e.item.id, pointId: e.item.id, point: e.item.p,
          lat: e.mLat, lon: e.mLon, count: 1, itemIds: [e.item.id], anchorItemId: e.item.id, expansionZoom: null,
        });
      }
      return { placeNodes: nodes, clusterCount: 0, pointCount: nodes.length };
    }

    // 低缩放城市汇总模式（显式可选策略）
    if (params.lowZoomMode === 'city' && zoom < CITY_SUMMARY_MAX_ZOOM) {
      const groups = new Map();
      for (const e of entries) {
        const city = e.item.city || e.item.p.cluster || '周边点位';
        if (!groups.has(city)) groups.set(city, []);
        groups.get(city).push(e);
      }
      for (const [city, list] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        const avgLat = list.reduce((s, e) => s + e.mLat, 0) / list.length;
        const avgLon = list.reduce((s, e) => s + e.mLon, 0) / list.length;
        const rep = pickNearest(list, avgLat, avgLon);
        if (!rep || !inBox(rep.mLat, rep.mLon)) continue;
        const itemIds = list.map((e) => e.item.id).sort();
        nodes.push({
          key: 'city:' + city, type: 'cluster', clusterKind: 'city', layerKey: 'places',
          lat: rep.mLat, lon: rep.mLon,
          count: list.length, itemIds, anchorItemId: rep.item.id, point: rep.item.p,
          cityName: city, targetZoom: 9, expansionZoom: null,
        });
      }
      return { placeNodes: nodes, clusterCount: nodes.length, pointCount: 0 };
    }

    // 标准 supercluster 距离聚合
    const groupBuckets = new Map();
    for (const e of entries) {
      const gKey = params.groupIsolation === 'country' ? (e.item.country || countryOfPoint(e.item.p)) : '__all';
      if (!groupBuckets.has(gKey)) groupBuckets.set(gKey, []);
      groupBuckets.get(gKey).push(e);
    }
    const bboxArr = [bbox.minLon, bbox.minLat, bbox.maxLon, bbox.maxLat];
    for (const [gKey, list] of [...groupBuckets.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const { index, byId } = getGroupIndex(list, gKey, params, datum);
      let features = [];
      try { features = index.getClusters(bboxArr, zQuery); } catch { features = []; }
      for (const f of features) {
        const props = (f && f.properties) || {};
        const coords = (f && f.geometry && f.geometry.coordinates) || [0, 0];
        if (props.cluster) {
          const clusterId = props.cluster_id;
          let leaves = [];
          try { leaves = index.getLeaves(clusterId, Infinity, 0); } catch { leaves = []; }
          const itemIds = leaves.map((l) => l && l.properties && l.properties.pid).filter((id) => id != null && byId.has(id)).sort();
          if (!itemIds.length) continue;
          // 找离簇重心最近的代表真实点位（同时用于 representative 锚点与稳定 anchorItemId）
          const entriesOfCluster = itemIds.map((id) => byId.get(id)).filter(Boolean);
          const rep = pickNearest(entriesOfCluster, coords[1], coords[0]);
          const useRepAnchor = params.anchorMode !== 'centroid';
          const lat = useRepAnchor && rep ? rep.mLat : coords[1];
          const lon = useRepAnchor && rep ? rep.mLon : coords[0];
          let expansionZoom = null;
          try { expansionZoom = index.getClusterExpansionZoom(clusterId); } catch { expansionZoom = null; }
          nodes.push({
            key: 'cl:' + itemIds[0], type: 'cluster', clusterKind: 'cluster', layerKey: 'places',
            lat, lon,
            count: Number(props.point_count) || itemIds.length, itemIds,
            anchorItemId: rep ? rep.item.id : itemIds[0],
            expansionZoom: Number.isFinite(expansionZoom) ? expansionZoom : null,
          });
        } else {
          const pid = props.pid;
          const e = byId.get(pid);
          if (!e) continue; // 索引外的叶子绝不画（防幽灵针）
          nodes.push({
            key: 'pt:' + e.item.id, type: 'point', layerKey: 'places',
            itemId: e.item.id, pointId: e.item.id, point: e.item.p,
            lat: e.mLat, lon: e.mLon, count: 1, itemIds: [e.item.id], anchorItemId: e.item.id, expansionZoom: null,
          });
        }
      }
    }

    const clusterCount = nodes.filter((n) => n.type === 'cluster').length;
    return { placeNodes: nodes, clusterCount, pointCount: nodes.length - clusterCount };
  }

  /**
   * 主入口：给定统一筛选视图 view + 参数/图层开关/投影/视野，同步算出全部 marker 节点与矢量路径。
   * 返回新对象（节点数组内引用原业务 point 便于读字段，但绝不修改 point 本身）。
   */
  function compute(view, opts = {}) {
    const params = sanitizeMarkerParams(opts.params);
    const layerEnabled = opts.layerEnabled || {};
    const project = typeof opts.project === 'function' ? opts.project : (lat, lon) => [lat, lon];
    const datum = opts.datum || 'wgs84';
    const zoom = Number.isFinite(opts.zoom) ? opts.zoom : 5;
    const bbox = expandedBbox(opts.boundsMap);

    const nodes = [];
    const paths = [];
    let placeNodeStats = { placeNodes: [], clusterCount: 0, pointCount: 0 };

    // 1) 点位主层（动线预览态 placeItems 为空，点位球自然不重复叠画）
    if (layerEnabled.places !== false && view && Array.isArray(view.placeItems)) {
      const entries = view.placeItems.map((item) => {
        const pr = projectOf(item.p, item.lat, item.lon, project, datum);
        return { item, mLat: pr.mLat, mLon: pr.mLon };
      });
      placeNodeStats = computePlaceNodes(entries, params, datum, zoom, bbox);
      for (const n of placeNodeStats.placeNodes) nodes.push(n);
    }

    // 2) 动线路径与顺序站标（独立 routes 图层开关）
    if (view && view.routeFeatures && layerEnabled.routes !== false) {
      const rf = view.routeFeatures;
      const lineMap = rf.lineWgs.map(([la, lo]) => {
        const [y, x] = project(la, lo);
        return [y, x];
      });
      if (lineMap.length >= 2) {
        paths.push({
          key: 'routeline:' + rf.routeId, layerKey: 'routes', latlngs: lineMap,
          /* 设计门 L1 · 例外 · Leaflet SVG stroke 属性不解析 CSS var · 动线兜底色 */
          color: opts.routeColor || '#B71C1C', weight: 3, opacity: 0.8, dashArray: '8 6',
        });
      }
      for (const st of rf.stops) {
        const [y, x] = project(st.lat, st.lon);
        nodes.push({
          key: st.uid, type: 'route-stop', layerKey: 'routes',
          pointId: st.pointId, itemId: st.pointId, point: st.p,
          lat: y, lon: x, count: 1, label: st.label, n: st.n,
          itemIds: [st.pointId], anchorItemId: st.pointId, expansionZoom: null,
        });
      }
    }

    // 3) 特色覆盖层（航线 polyline + 码头小圆标，独立 overlays 图层开关；筛选已在 computeMapView 完成）
    if (view && view.overlayFeatures && layerEnabled.overlays !== false) {
      for (const ol of view.overlayFeatures.polylines) {
        const lineMap = ol.latlngsWgs.map(([la, lo]) => {
          const [y, x] = project(la, lo);
          return [y, x];
        });
        if (lineMap.length < 2) continue;
        paths.push({
          key: ol.key, layerKey: 'overlays', latlngs: lineMap,
          color: ol.color, weight: ol.weight, opacity: ol.opacity, dashArray: ol.dashArray,
        });
      }
      for (const st of view.overlayFeatures.stops) {
        const [y, x] = project(st.lat, st.lon);
        nodes.push({
          key: st.uid, type: 'overlay-stop', layerKey: 'overlays',
          pointId: null, itemId: null, overlayId: st.overlayId,
          lat: y, lon: x, count: 1, color: st.color, label: st.label, lineTitle: st.lineTitle,
          itemIds: [], anchorItemId: null, expansionZoom: null,
        });
      }
    }

    return {
      nodes,
      paths,
      stats: {
        visiblePlaceItems: view && view.placeItems ? view.placeItems.length : 0,
        placeNodes: placeNodeStats.placeNodes.length,
        clusterCount: placeNodeStats.clusterCount,
        pointCount: placeNodeStats.pointCount,
        totalNodes: nodes.length,
        totalPaths: paths.length,
      },
    };
  }

  return {
    compute,
    clearCache() { indexCache.clear(); },
  };
}
