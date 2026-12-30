// 私人米其林维度与成员公开评分汇总（纯函数，前后端共用）
// 维度口径与 AGENTS 一致（全部正向，5=最好）：
// 餐饮：口味/性价比/等位/环境；酒店：位置/景观/服务/性价比；景点与其它：出片/清净/可达/票价。

import { ratingGroupForPoint } from './taxonomy/registry.js';

export const MICHELIN_DIMS_BY_GROUP = Object.freeze({
  food: Object.freeze(['口味', '性价比', '等位', '环境']),
  hotel: Object.freeze(['位置', '景观', '服务', '性价比']),
  sight: Object.freeze(['出片', '清净', '可达', '票价']),
});

// 评分维度按「生效主分类的 ratingGroup」路由（不再用正则猜 type+tags）：
// 个人/公共把点位主分类改成餐饮后，评分维度同步变为餐饮维度。
export function michelinDimsForPoint(point = {}, effectiveCategoryId = '') {
  const group = ratingGroupForPoint(point || {}, effectiveCategoryId);
  return [...(MICHELIN_DIMS_BY_GROUP[group] || MICHELIN_DIMS_BY_GROUP.sight)];
}

/** 保护历史已打分的维度：若本人既有评分含默认集之外的维度 key，合并保留在末尾，绝不因改分类丢分 */
export function mergeDimsWithExisting(defaultDims = [], existingDims = null) {
  const out = [];
  for (const d of defaultDims || []) if (d && !out.includes(d)) out.push(d);
  if (existingDims && typeof existingDims === 'object' && !Array.isArray(existingDims)) {
    for (const k of Object.keys(existingDims)) {
      if (k && !out.includes(k) && out.length < 12) {
        const v = Number(existingDims[k]);
        if (Number.isFinite(v) && v > 0) out.push(k);
      }
    }
  }
  return out;
}

const round1 = (n) => Math.round(n * 10) / 10;

/** 从一组公开心得的 rating（数值总分或维度分字典）聚合成员评分。只应传 visibility='public' 的 rating。 */
export function summarizeMemberRatings(ratings = []) {
  const valid = [];
  const dimSums = new Map(); // dim -> { sum, n }

  for (const r of Array.isArray(ratings) ? ratings : []) {
    if (typeof r === 'number' && Number.isFinite(r) && r >= 0 && r <= 5) {
      valid.push(r);
      continue;
    }
    if (r && typeof r === 'object' && !Array.isArray(r)) {
      const vals = [];
      for (const [k, v] of Object.entries(r)) {
        const num = Number(v);
        if (typeof v === 'number' && Number.isFinite(num) && num >= 0 && num <= 5) {
          vals.push(num);
          const cur = dimSums.get(k) || { sum: 0, n: 0 };
          cur.sum += num;
          cur.n += 1;
          dimSums.set(k, cur);
        }
      }
      if (vals.length) valid.push(vals.reduce((a, b) => a + b, 0) / vals.length);
    }
  }

  if (!valid.length) return { count: 0, overall: null, dims: {} };
  const overall = round1(valid.reduce((a, b) => a + b, 0) / valid.length);
  const dims = {};
  for (const [k, v] of [...dimSums.entries()].sort()) dims[k] = round1(v.sum / v.n);
  return { count: valid.length, overall, dims };
}
