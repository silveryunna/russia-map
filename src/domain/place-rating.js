// 第一方个人评分（私人米其林 / 朋友结构化评分）纯领域模型（无 DOM / storage / 时钟，前后端共用）
// 概念三分离铁律：
//  - Visit 只管到访事实；Post 只存心得文字；评分独立成 place_rating（一人一点位一行：owner_id + place_id 唯一）。
//  - 实体 id 恒等于 place_id；维度词表与 michelinDimsForPoint 一致（全部正向，5=最好）：
//    餐饮 口味/性价比/等位/环境；酒店 位置/景观/服务/性价比；景点与其它 出片/清净/可达/票价。
//  - 三级权重口径：我的私人米其林 > 朋友结构化评分（按人一行去重均分）> 第三方平台分。
import { michelinDimsForPoint } from './rating-summary.js';

import { mergeDimsWithExisting } from './rating-summary.js';
export { michelinDimsForPoint, mergeDimsWithExisting };

export const PLACE_RATING_VISIBILITIES = ['private', 'team', 'public'];
const RESERVED_DIM_KEYS = new Set(['overall', 'total', 'score', 'count', 'note', 'dims']);
const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const round1 = (n) => Math.round(n * 10) / 10;

export function normRatingOverall(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 1 || n > 5) return null;
  return Math.round(n * 2) / 2; // 0.5 步进
}

export function cleanRatingDims(dims) {
  if (!dims || typeof dims !== 'object' || Array.isArray(dims)) return {};
  const out = {};
  for (const k of Object.keys(dims).sort()) {
    const key = String(k).trim();
    if (!key || key.length > 20 || RESERVED_DIM_KEYS.has(key)) continue;
    if (/[<>"'`\\]/.test(key)) continue;
    const val = dims[k];
    if (typeof val !== 'number' && !(typeof val === 'string' && val.trim() !== '')) continue;
    const n = Number(val);
    if (!Number.isFinite(n) || n < 1 || n > 5) continue;
    out[key] = Math.round(n * 2) / 2;
    if (Object.keys(out).length >= 12) break;
  }
  return out;
}

export function normalizePlaceRatingVisibility(v, fallback = 'private') {
  return PLACE_RATING_VISIBILITIES.includes(v) ? v : fallback;
}

export function normalizePlaceRatingFields(input = {}, existing = null) {
  const overall = ('overall' in input) ? normRatingOverall(input.overall) : normRatingOverall(existing?.overall);
  const dims = ('dims' in input) ? cleanRatingDims(input.dims) : cleanRatingDims(existing?.dims || {});
  const note = ('note' in input)
    ? (typeof input.note === 'string' ? input.note.slice(0, 200) : '')
    : (typeof existing?.note === 'string' ? existing.note.slice(0, 200) : '');
  return { overall, dims, note };
}

/** 业务写入校验：至少一项有效分（overall 或 dims），placeId 与实体 id 一致 */
export function validatePlaceRatingData(data, id) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return '评分数据必须是对象';
  const sid = String(id || '');
  if (!PLACE_ID_RE.test(sid)) return 'placeId 格式非法（仅字母数字下划线短横线，≤64 字符）';
  if (data.id !== undefined && String(data.id) !== sid) return '评分 id 必须与变更 id 一致';
  if (data.placeId !== undefined && String(data.placeId) !== sid) return 'placeId 必须与变更 id 一致';
  if (data.visibility !== undefined && !PLACE_RATING_VISIBILITIES.includes(data.visibility)) return '评分可见性须为 private / team / public';
  if (data.note !== undefined && (typeof data.note !== 'string' || data.note.length > 200)) return '评分备注最长 200 字';
  const f = normalizePlaceRatingFields(data);
  if (f.overall === null && Object.keys(f.dims).length === 0) return '请至少填写一项综合分或维度分（1–5）';
  return '';
}

/** 构造本地主库 placeRatings 标准记录（扁平结构，与 visits/legs 同风格；时间戳由调用方 now 注入，纯函数不读时钟） */
export function buildPlaceRatingRecord(input = {}, { now, existing = null } = {}) {
  const ts = Number.isFinite(now) ? now : 0;
  const placeId = String(input.placeId || input.id || existing?.placeId || existing?.id || '');
  const f = normalizePlaceRatingFields(input, existing);
  const rec = {
    id: placeId,
    placeId,
    overall: f.overall,
    dims: f.dims,
    note: f.note,
    visibility: normalizePlaceRatingVisibility(input.visibility, normalizePlaceRatingVisibility(existing?.visibility, 'private')),
    createdAt: Number.isFinite(existing?.createdAt) ? existing.createdAt : (Number.isFinite(input.createdAt) ? input.createdAt : ts),
    updatedAt: ts,
  };
  const srvRev = Number.isInteger(input.serverRevision) && input.serverRevision >= 0 ? input.serverRevision : existing?.serverRevision;
  if (Number.isInteger(srvRev) && srvRev >= 0) rec.serverRevision = srvRev;
  const delAt = Number.isFinite(input.deletedAt) && input.deletedAt > 0 ? input.deletedAt : null;
  if (delAt) rec.deletedAt = delAt;
  return rec;
}

/** 发给 SyncCore 的 upsert data（干净业务字段，不含本地 serverRevision/deletedAt/updatedAt） */
export function placeRatingSyncData(rec = {}) {
  const placeId = String(rec.placeId || rec.id || '');
  const f = normalizePlaceRatingFields(rec);
  return {
    id: placeId,
    placeId,
    overall: f.overall,
    dims: f.dims,
    note: f.note,
    visibility: normalizePlaceRatingVisibility(rec.visibility),
  };
}

/** 旧格式（数值总分 或 维度分字典/含 dims 字段对象）→ 新 place_rating 字段（迁移专用纯函数） */
export function legacyRatingToPlaceFields(raw) {
  if (typeof raw === 'number') return { overall: normRatingOverall(raw), dims: {} };
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const overall = normRatingOverall(raw.overall !== undefined ? raw.overall : (raw.score !== undefined ? raw.score : raw.total));
    const dims = cleanRatingDims(raw.dims && typeof raw.dims === 'object' ? raw.dims : raw);
    return { overall, dims };
  }
  return { overall: null, dims: {} };
}

/** 单条评分的有效综合分：优先显式 overall，否则取已填维度均值 */
export function effectivePlaceRatingOverall(r) {
  if (!r) return null;
  const o = normRatingOverall(r.overall);
  if (o !== null) return o;
  const vals = Object.values(r.dims || {}).filter((v) => Number.isFinite(Number(v)) && Number(v) >= 1 && Number(v) <= 5).map(Number);
  if (!vals.length) return null;
  return round1(vals.reduce((a, b) => a + b, 0) / vals.length);
}

/** 聚合一批已按权限过滤的 place_rating（一人一点位一行已去重，绝不读取/输出 ownerId） */
export function summarizePlaceRatings(list = []) {
  const overalls = [];
  const dimBuckets = new Map();
  for (const r of Array.isArray(list) ? list : []) {
    if (!r || r.deletedAt || r.deleted_at) continue;
    const eff = effectivePlaceRatingOverall(r);
    if (eff !== null) overalls.push(eff);
    for (const [k, v] of Object.entries(r.dims || {})) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 1 || n > 5) continue;
      if (!dimBuckets.has(k)) dimBuckets.set(k, []);
      dimBuckets.get(k).push(n);
    }
  }
  const dims = {};
  for (const k of [...dimBuckets.keys()].sort()) {
    const arr = dimBuckets.get(k);
    dims[k] = round1(arr.reduce((a, b) => a + b, 0) / arr.length);
  }
  if (!overalls.length) return { count: 0, overall: null, dims };
  return { count: overalls.length, overall: round1(overalls.reduce((a, b) => a + b, 0) / overalls.length), dims };
}

/**
 * 三级权重参考分（用户拍板：我的私人米其林 > 朋友结构化评分[按人一行去重] > 第三方平台分）。
 * 登录成员传 teamSummary（public+team 聚合）；游客 teamSummary=null 自动回退 publicSummary。
 */
export function resolveWeightedPlaceScore({ mine = null, teamSummary = null, publicSummary = null, platformScore = null } = {}) {
  if (mine && !mine.deletedAt && !mine.deleted_at) {
    const ms = effectivePlaceRatingOverall(mine);
    if (ms !== null) return { score: ms, tier: 1, source: 'mine', label: '我的米其林' };
  }
  for (const [sum, source, label] of [
    [teamSummary, 'team', '朋友评分'],
    [publicSummary, 'public', '公开评分'],
  ]) {
    if (sum && Number(sum.count) > 0 && Number.isFinite(Number(sum.overall)) && Number(sum.overall) > 0) {
      return { score: round1(Number(sum.overall)), tier: 2, source, label };
    }
  }
  const ps = Number(platformScore);
  if (Number.isFinite(ps) && ps > 0 && ps <= 5) {
    return { score: round1(ps), tier: 3, source: 'platform', label: '平台参考分' };
  }
  return { score: null, tier: 0, source: null, label: '暂无评分' };
}
