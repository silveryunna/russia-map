// Visit 只读投影纯函数（无 DOM / storage）：供地图、清单、笔记页共享打卡展示状态。
// 规则：deletedAt（软删墓碑）与 status='skipped'（行中跳过）只留痕、不计入打卡。
import { isDateString } from './schema.js';

export function projectVisits(visits) {
  const byPlace = new Map();
  for (const visit of Array.isArray(visits) ? visits : []) {
    if (!visit || typeof visit.placeId !== 'string' || !visit.placeId) continue;
    if (visit.deletedAt) continue;
    if (visit.status === 'skipped') continue;
    if (!byPlace.has(visit.placeId)) byPlace.set(visit.placeId, []);
    byPlace.get(visit.placeId).push(visit);
  }
  const out = {};
  for (const [placeId, list] of byPlace) {
    list.sort((a, b) => (a.countIndex || 0) - (b.countIndex || 0) || (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id)));
    const n = Math.max(...list.map((v) => (Number.isInteger(v.countIndex) && v.countIndex > 0 ? v.countIndex : 1)), list.length);
    const dated = [...list].reverse().find((v) => isDateString(v.date));
    const noted = [...list].reverse().find((v) => typeof v.note === 'string' && v.note);
    const rated = [...list].reverse().find((v) => v.rating !== undefined && v.rating !== null);
    out[placeId] = {
      n,
      last: dated ? dated.date : '',
      note: noted ? noted.note : '',
      ...(rated ? { rating: rated.rating } : {}),
    };
  }
  return out;
}

export function hasCheckin(o, id) {
  return !!(o && o[id]);
}

export function totalVisits(o) {
  if (!o || typeof o !== 'object') return 0;
  return Object.values(o).reduce((s, v) => s + (v && v.n ? Number(v.n) || 1 : 1), 0);
}
