// Projector：坐标基准（datum）统一投影出口（纯逻辑模块，不读写 window/document/localStorage）
// 规则：
//  - 图层/业务数据声明 datum（默认 'wgs84'），当前底图 datum 由引擎/底图层通过 setMapDatum 显式维护（不再用 window.__amapActive__）；
//  - toMap(lat, lon, sourceDatum) 把任意 datum 数据投影到当前底图坐标系；fromMap(lat, lon, targetDatum) 把地图坐标转回目标 datum（如 WGS 存储）。
import { wgs2gcj, gcj2wgs } from '../geo/coords.js';

export const SUPPORTED_DATUMS = ['wgs84', 'gcj02'];

export function normalizeDatum(d) {
  return d === 'gcj02' ? 'gcj02' : 'wgs84';
}

export function projectBetween(lat, lon, sourceDatum = 'wgs84', targetDatum = 'wgs84') {
  const s = normalizeDatum(sourceDatum);
  const t = normalizeDatum(targetDatum);
  if (s === t) return [lat, lon];
  return t === 'gcj02' ? wgs2gcj(lat, lon) : gcj2wgs(lat, lon);
}

export function createProjector({ initialDatum = 'wgs84' } = {}) {
  let mapDatum = normalizeDatum(initialDatum);
  return {
    getMapDatum: () => mapDatum,
    isGcjMap: () => mapDatum === 'gcj02',
    /** 切换底图坐标基准；返回 datum 是否真的发生了变化（供引擎决定是否需重投影图层） */
    setMapDatum(d) {
      const next = normalizeDatum(d);
      if (next === mapDatum) return false;
      mapDatum = next;
      return true;
    },
    /** 业务/图层 datum → 当前地图 datum */
    toMap(lat, lon, sourceDatum = 'wgs84') {
      return projectBetween(lat, lon, sourceDatum, mapDatum);
    },
    /** 当前地图 datum → 目标 datum（如把地图点选坐标转回 WGS84 落库） */
    fromMap(lat, lon, targetDatum = 'wgs84') {
      return projectBetween(lat, lon, mapDatum, targetDatum);
    },
  };
}

let sharedProjector = null;
export function getMapProjector() {
  if (!sharedProjector) sharedProjector = createProjector({ initialDatum: 'wgs84' });
  return sharedProjector;
}
