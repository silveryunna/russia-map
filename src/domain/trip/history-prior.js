// D1 个人节奏先验（history-prior）· 正式纯领域模块（由 handoff/history-prototype.mjs 收敛入库）
// 裁决口径统一（2026-12-28，消除原型 RATIO 0.5–2.5 与 EFFECTIVE 0.6–2.5 双常量矛盾）：
// - 主键 `${fromPlaceId}>${toPlaceId}:${mode}` 保留方向（A→B 与 B→A 分开），交通方式归一（metro/transit 同桶）；
// - 个人样本严格按 userId 隔离（你的步行速度绝不套给朋友）；
// - 缺点位对 / 缺计划分钟 / planBasis 为 unknown 的旧 leg 一律跳过不聚合（不回填、不报错）；
// - 单样本比值先截到 [0.6,1.8] 再取中位数抗离群；样本收缩 w = n/(n+5)；n >= 3 才生效；
//   effective = clamp(1 + w*(ratio-1), 0.6, 1.8)；
// - 证据轴纪律：adjustLeg 不改原 minutes、source、sourceKind、unmodeled，只附加 adjustment 与 minutesAdjusted。

export const HISTORY_MIN_SAMPLES = 3;
export const SHRINK_K = 5;
export const RATIO_MIN = 0.6;
export const RATIO_MAX = 1.8;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function normalizeLegMode(m) {
  const s = String(m || '').trim();
  if (s === 'walk' || s === 'walking') return 'walk';
  if (s === 'taxi' || s === 'car') return 'taxi';
  if (s === 'transit' || s === 'metro' || s === 'public') return 'transit';
  return 'other';
}

export function legKey(leg) {
  if (!leg || !leg.fromPlaceId || !leg.toPlaceId || !leg.mode) return null;
  return `${leg.fromPlaceId}>${leg.toPlaceId}:${normalizeLegMode(leg.mode)}`;
}

export function isEligibleLeg(leg, { userId = '', allowUntaggedUser = false } = {}) {
  if (!legKey(leg)) return false;
  if (!(Number.isFinite(leg.plannedMinutes) && leg.plannedMinutes > 0)) return false;
  if (!(Number.isFinite(leg.actualMinutes) && leg.actualMinutes >= 0)) return false;
  if (typeof leg.planBasis !== 'string' || leg.planBasis === '' || leg.planBasis === 'unknown') return false;
  if (userId) {
    // 指定了当前用户：只收该 userId 的 leg；未带 userId 的旧本机 leg 仅在显式允许时纳入
    if (leg.userId) return leg.userId === userId;
    return allowUntaggedUser;
  }
  return true;
}

/** legs → Map<key, { key, n, ratio, effective, active }> */
export function buildHistory(legs = [], { userId = '', allowUntaggedUser = false } = {}) {
  const buckets = new Map();
  for (const leg of Array.isArray(legs) ? legs : []) {
    if (!isEligibleLeg(leg, { userId, allowUntaggedUser })) continue;
    const key = legKey(leg);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(clamp(leg.actualMinutes / leg.plannedMinutes, RATIO_MIN, RATIO_MAX));
  }
  const out = new Map();
  for (const [key, ratios] of buckets) {
    const n = ratios.length;
    const ratio = median(ratios);
    const w = n / (n + SHRINK_K);
    const active = n >= HISTORY_MIN_SAMPLES;
    out.set(key, {
      key, n, ratio,
      effective: active ? clamp(1 + w * (ratio - 1), RATIO_MIN, RATIO_MAX) : 1,
      active,
    });
  }
  return out;
}

export function lookupPriorSample(prior, fromPlaceId, toPlaceId, mode) {
  if (!prior || !fromPlaceId || !toPlaceId) return undefined;
  const key = `${fromPlaceId}>${toPlaceId}:${normalizeLegMode(mode)}`;
  if (typeof prior.get === 'function') return prior.get(key);
  return prior[key];
}

export function canAdjust(legResult, sample) {
  return Boolean(legResult) && !legResult.unmodeled
    && Number.isFinite(legResult.minutes) && legResult.minutes > 0
    && Boolean(sample && sample.active);
}

export function adjustLeg(legResult, sample) {
  if (!canAdjust(legResult, sample)) return { ...legResult };
  const minutesAdjusted = Math.max(1, Math.round(legResult.minutes * sample.effective));
  return {
    ...legResult,
    adjustment: { kind: 'personal-history', ratio: sample.effective, sampleCount: sample.n },
    minutesAdjusted,
  };
}

export function formatHint(sample) {
  if (!sample || !sample.active) return '';
  const pct = Math.round((sample.effective - 1) * 100);
  if (pct === 0) return '';
  return `按你的历史，这段预计${pct > 0 ? '慢' : '快'} ${Math.abs(pct)}%（n=${sample.n}）`;
}
