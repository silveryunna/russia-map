// 轨迹地理纯计算（WGS84，米制单位；零环境依赖、零随机与时钟读取）
export const EARTH_RADIUS_M = 6371008.8;

const toRad = (deg) => (deg * Math.PI) / 180;

export function isValidLatLon(lat, lon) {
  return typeof lat === 'number' && typeof lon === 'number'
    && Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

export function haversineMeters(a, b) {
  if (!a || !b) return 0;
  const phi1 = toRad(a.lat); const phi2 = toRad(b.lat);
  const dPhi = toRad(b.lat - a.lat); const dLam = toRad(b.lon - a.lon);
  const s1 = Math.sin(dPhi / 2); const s2 = Math.sin(dLam / 2);
  const h = s1 * s1 + Math.cos(phi1) * Math.cos(phi2) * s2 * s2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(Math.max(0, h))));
}

export function pathDistanceMeters(points = []) {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += haversineMeters(points[i - 1], points[i]);
  return sum;
}

// 以参考纬度做等距圆柱局部近似，把经纬度点换算成平面米坐标（用于垂距与抽稀，小范围厘米~米级足够精确）
export function toLocalXY(point, refLatDeg) {
  const cosLat = Math.cos(toRad(refLatDeg));
  return { x: toRad(point.lon) * EARTH_RADIUS_M * Math.max(1e-6, cosLat), y: toRad(point.lat) * EARTH_RADIUS_M };
}

export function perpendicularDistanceMeters(point, start, end, refLatDeg) {
  const p = toLocalXY(point, refLatDeg);
  const a = toLocalXY(start, refLatDeg);
  const b = toLocalXY(end, refLatDeg);
  const dx = b.x - a.x; const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  // 垂线投影超出线段端点区间时退化为到最近端点距离（标准 Douglas–Peucker 点到线段距离）
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function segmentsBoundingBox(segments = []) {
  let minLat = Infinity, minLon = Infinity, maxLat = -Infinity, maxLon = -Infinity, count = 0;
  for (const seg of segments) {
    for (const p of (seg && seg.points) || []) {
      if (!isValidLatLon(p.lat, p.lon)) continue;
      count++;
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
    }
  }
  return count ? { minLat, minLon, maxLat, maxLon } : null;
}
