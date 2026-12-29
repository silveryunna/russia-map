// 迭代版 Douglas–Peucker 抽稀（纯函数、栈内存实现避免深递归爆栈）+ 三档 LOD 容差
import { perpendicularDistanceMeters } from './geo.js';

export const LOD_TOLERANCES = Object.freeze({ street: 8, city: 70, country: 900 });

export function simplifyPoints(points = [], toleranceMeters = 0) {
  if (!Array.isArray(points)) return [];
  if (points.length <= 2 || !(toleranceMeters > 0)) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1; keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const pair = stack.pop();
    const s = pair[0]; const e = pair[1];
    if (e - s <= 1) continue;
    const a = points[s]; const b = points[e];
    const refLat = (a.lat + b.lat) / 2;
    let maxD = -1; let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = perpendicularDistanceMeters(points[i], a, b, refLat);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > toleranceMeters && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  const out = [];
  for (let i = 0; i < points.length; i++) if (keep[i]) out.push(points[i]);
  return out;
}
