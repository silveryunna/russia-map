// 保守轨迹清洗与断段（纯函数、参数化 profile；所有被剔除点都放进返回报告，绝不不可解释地静默删点）
// 原始点数组不被修改；清洗结果只作为“派生视图”使用。
import { haversineMeters } from './geo.js';
import { DEFAULT_GAP_MS } from './metrics.js';

export const CLEAN_PROFILES = Object.freeze({
  strict: {
    maxAccM: 65,
    spikeRadiusM: 150,
    returnRadiusM: 50,
    spikeWindowMs: 180000,
    maxSpikeClusterPoints: 5,
  },
  standard: {
    maxAccM: 100,
    spikeRadiusM: 200,
    returnRadiusM: 60,
    spikeWindowMs: 300000,
    maxSpikeClusterPoints: 6,
  },
  relaxed: {
    maxAccM: 150,
    spikeRadiusM: 320,
    returnRadiusM: 90,
    spikeWindowMs: 420000,
    maxSpikeClusterPoints: 8,
  },
});

export function resolveCleanProfile(profile = 'standard', overrides = {}) {
  const base = typeof profile === 'string' ? CLEAN_PROFILES[profile] : null;
  const baseObj = base || (profile && typeof profile === 'object' ? profile : CLEAN_PROFILES.standard);
  return { ...baseObj, ...(overrides || {}) };
}

/** 两步保守清洗：1) 明确差精度（acc<0 或 acc>阈值）剔除；2) “跳出去一小簇又马上回到原点附近”的针尖/基站漂移剔除 */
export function cleanPoints(points = [], profile = 'standard', overrides = {}) {
  if (!Array.isArray(points)) return { kept: [], droppedAccuracy: [], droppedSpikes: [], report: { inputCount: 0, keptCount: 0, droppedAccuracyCount: 0, droppedSpikeCount: 0 } };
  const cfg = resolveCleanProfile(profile, overrides);

  const stage1 = [];
  const droppedAccuracy = [];
  for (const p of points) {
    if (Number.isFinite(p.acc) && (p.acc < 0 || p.acc > cfg.maxAccM)) droppedAccuracy.push(p);
    else stage1.push(p);
  }

  // 针尖往返检测：锚点 i 之后的 1..N 个点全部偏离锚点超过 spikeRadiusM，而 j+1 处又回到锚点 returnRadiusM 内
  const droppedSpikes = [];
  const kept = [];
  let i = 0;
  while (i < stage1.length) {
    const anchor = stage1[i];
    if (i + 1 >= stage1.length) { kept.push(anchor); break; }
    let clusterEnd = -1;
    const maxJ = Math.min(stage1.length - 2, i + cfg.maxSpikeClusterPoints); // 至少还要给“回到锚点附近”的点留位置
    for (let j = i + 1; j <= maxJ; j++) {
      // 候选簇 [i+1 .. j] 必须全部远离锚点
      let allFar = true;
      for (let k = i + 1; k <= j; k++) {
        if (haversineMeters(anchor, stage1[k]) < cfg.spikeRadiusM) { allFar = false; break; }
      }
      if (!allFar) break;
      const back = stage1[j + 1];
      const distBack = haversineMeters(anchor, back);
      const tA = anchor.timeMs; const tB = back.timeMs;
      const timeOk = Number.isFinite(tA) && Number.isFinite(tB)
        ? (tB >= tA && tB - tA <= cfg.spikeWindowMs)
        : true; // 无时间点时只按严格几何往返判定（簇长上限已经很短）
      if (distBack <= cfg.returnRadiusM && timeOk) clusterEnd = j; // 取满足条件的最长簇，覆盖连续多点漂移
    }
    if (clusterEnd > i) {
      kept.push(anchor);
      for (let k = i + 1; k <= clusterEnd; k++) droppedSpikes.push(stage1[k]);
      i = clusterEnd + 1; // 从锚点跳到回程点继续处理（回程点不丢，下轮作为候选锚点）
      continue;
    }
    kept.push(anchor);
    i++;
  }

  return {
    kept,
    droppedAccuracy,
    droppedSpikes,
    report: {
      inputCount: points.length,
      keptCount: kept.length,
      droppedAccuracyCount: droppedAccuracy.length,
      droppedSpikeCount: droppedSpikes.length,
    },
  };
}

/** 断段切分：尊重时间静默（默认 >10 分钟）与非合理地面速度瞬移；断点两侧绝不连线，跨断档只返回 breaks 元数据 */
export function splitTrackPoints(points = [], options = {}) {
  const maxGapMs = options.maxGapMs || DEFAULT_GAP_MS;
  const maxGroundSpeedMps = options.maxGroundSpeedMps || 25;
  const minPoints = options.minPoints ?? 2;
  const parts = [];
  const breaks = [];
  let cur = [];

  const flush = (nextFirstIndex) => {
    if (!cur.length) return;
    if (cur.length >= minPoints) parts.push(cur);
    cur = [];
  };

  for (let i = 0; i < points.length; i++) {
    if (i > 0 && cur.length) {
      const a = points[i - 1]; const b = points[i];
      let breakType = '';
      if (Number.isFinite(a.timeMs) && Number.isFinite(b.timeMs)) {
        const dt = b.timeMs - a.timeMs;
        if (dt > maxGapMs) breakType = 'time-gap';
        else if (dt > 0 && haversineMeters(a, b) / (dt / 1000) > maxGroundSpeedMps) breakType = 'speed-jump';
      }
      if (breakType) {
        const prevLen = cur.length;
        flush();
        breaks.push({
          afterKeptIndex: prevLen,
          nextInputIndex: i,
          type: breakType,
          fromMs: a.timeMs,
          toMs: b.timeMs,
          gapMs: Number.isFinite(b.timeMs) && Number.isFinite(a.timeMs) ? Math.max(0, b.timeMs - a.timeMs) : null,
          droppedShortPoints: cur.length === 0 && prevLen < minPoints ? prevLen : 0,
        });
      }
    }
    cur.push(points[i]);
  }
  if (cur.length >= minPoints) parts.push(cur);
  // 计算因过短（少于 minPoints）被丢弃的碎段点数，便于导入报告透明展示
  let keptPointTotal = 0;
  for (const p of parts) keptPointTotal += p.length;
  const droppedShortPoints = Math.max(0, points.length - keptPointTotal);

  return { parts, breaks, droppedShortPoints };
}
