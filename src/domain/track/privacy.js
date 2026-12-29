// 隐私区纯函数裁剪（原轨迹不动，只作用于导出/分享/公开快照视图）：
// 圆形隐私区内的点从展示段中移除并打断线段；裁剪后不足 2 点的残余碎片丢弃并计数；落入隐私区的路点同样剔除。
import { haversineMeters, isValidLatLon } from './geo.js';
import { computeSegmentMetrics, computeTrackSummary } from './metrics.js';

export function pointInPrivacyZone(p, zone) {
  if (!p || !zone || !isValidLatLon(zone.lat, zone.lon) || !(zone.radiusM > 0)) return false;
  return haversineMeters(p, zone) <= zone.radiusM;
}

export function pointInAnyPrivacyZone(p, zones = []) {
  return (zones || []).some((z) => pointInPrivacyZone(p, z));
}

export function applyPrivacyZones(input = {}, zones = []) {
  const cleanZones = (zones || []).filter((z) => z && isValidLatLon(z.lat, z.lon) && Number.isFinite(z.radiusM) && z.radiusM > 0);
  const srcSegments = input.segments || [];
  const srcWaypoints = input.waypoints || [];
  if (!cleanZones.length) {
    return { segments: srcSegments.slice(), waypoints: srcWaypoints.slice(), stats: { removedPoints: 0, droppedFragments: 0, removedWaypoints: 0 } };
  }

  const outSegments = [];
  let removedPoints = 0, droppedFragments = 0;

  for (const seg of srcSegments) {
    let run = [];
    const flushRun = () => {
      if (!run.length) return;
      if (run.length < 2) droppedFragments++;
      else outSegments.push({ ...seg, timeKind: computeSegmentMetrics(run).timeKind, points: run });
      run = [];
    };
    for (const p of seg.points || []) {
      if (pointInAnyPrivacyZone(p, cleanZones)) {
        removedPoints++;
        flushRun();
      } else {
        run.push(p);
      }
    }
    flushRun();
  }

  const keptWaypoints = [];
  let removedWaypoints = 0;
  for (const w of srcWaypoints) {
    if (pointInAnyPrivacyZone(w, cleanZones)) removedWaypoints++;
    else keptWaypoints.push(w);
  }

  return { segments: outSegments, waypoints: keptWaypoints, stats: { removedPoints, droppedFragments, removedWaypoints } };
}

export const PRIVACY_ZONE_LIMITS = Object.freeze({ minRadiusM: 20, maxRadiusM: 20000, maxZones: 50 });

/** 隐私区参数批量清洗（纯函数）：去非法坐标/半径、去重 id、截断名称与数量上限；不修改输入 */
export function sanitizePrivacyZones(rawList, { maxZones = PRIVACY_ZONE_LIMITS.maxZones } = {}) {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set();
  const out = [];
  for (const z of rawList) {
    if (!z || typeof z !== 'object') continue;
    if (!isValidLatLon(z.lat, z.lon)) continue;
    const radiusM = Number(z.radiusM);
    if (!Number.isFinite(radiusM) || radiusM < PRIVACY_ZONE_LIMITS.minRadiusM || radiusM > PRIVACY_ZONE_LIMITS.maxRadiusM) continue;
    const id = typeof z.id === 'string' && z.id.trim() ? z.id.trim().slice(0, 80) : `pz_${out.length}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name: typeof z.name === 'string' && z.name.trim() ? z.name.trim().slice(0, 40) : '隐私区',
      lat: Number(z.lat),
      lon: Number(z.lon),
      radiusM: Math.round(radiusM),
    });
    if (out.length >= maxZones) break;
  }
  return out;
}

/** 生成「应用隐私区后的会话视图」供地图预览使用：原始 session 不动，summary 同步按裁剪后段重算 */
export function sessionWithPrivacyView(session, zones = []) {
  if (!session || !Array.isArray(session.segments)) return session;
  const clipped = applyPrivacyZones({ segments: session.segments, waypoints: session.waypoints || [] }, zones);
  return {
    ...session,
    segments: clipped.segments,
    waypoints: clipped.waypoints,
    summary: computeTrackSummary(clipped.segments),
  };
}
