// 时间区间并集与差集（纯函数）：彻底替代 PathTracker 的“重叠 80% 跳整段 / 交集时长相加”错误算法
// 输入区间形如 { startMs, endMs }，统一输出按 startMs 升序、互不重叠的新对象数组（不修改入参）。

function cleanRanges(ranges = []) {
  return (ranges || [])
    .filter((r) => r && Number.isFinite(r.startMs) && Number.isFinite(r.endMs) && r.endMs > r.startMs)
    .map((r) => ({ startMs: r.startMs, endMs: r.endMs }))
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
}

export function unionIntervals(ranges = []) {
  const sorted = cleanRanges(ranges);
  const out = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (!last || r.startMs > last.endMs) out.push({ ...r });
    else if (r.endMs > last.endMs) last.endMs = r.endMs;
  }
  return out;
}

export function subtractIntervals(ranges = [], coveredRanges = []) {
  const covered = unionIntervals(coveredRanges);
  const out = [];
  for (const r of cleanRanges(ranges)) {
    let cur = r.startMs;
    for (const c of covered) {
      if (c.endMs <= cur) continue;
      if (c.startMs >= r.endMs) break;
      if (c.startMs > cur) out.push({ startMs: cur, endMs: Math.min(c.startMs, r.endMs) });
      cur = Math.max(cur, c.endMs);
      if (cur >= r.endMs) break;
    }
    if (cur < r.endMs) out.push({ startMs: cur, endMs: r.endMs });
  }
  return out;
}

export function intersectIntervals(aRanges = [], bRanges = []) {
  const a = unionIntervals(aRanges); const b = unionIntervals(bRanges);
  const out = []; let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    const s = Math.max(a[i].startMs, b[j].startMs);
    const e = Math.min(a[i].endMs, b[j].endMs);
    if (e > s) out.push({ startMs: s, endMs: e });
    if (a[i].endMs < b[j].endMs) i++; else j++;
  }
  return out;
}

const sumMs = (arr) => arr.reduce((s, r) => s + (r.endMs - r.startMs), 0);

/** 计算一次导入的真实时间增量：先对已有与新输入各自求并集，再求交/差，绝不重复累加覆盖时长 */
export function computeImportTimeDelta(existingRanges = [], incomingRanges = []) {
  const inc = unionIntervals(incomingRanges);
  const covered = unionIntervals(existingRanges);
  const overlap = intersectIntervals(inc, covered);
  const remainingRanges = subtractIntervals(inc, covered);
  const incomingMs = sumMs(inc);
  const coveredMs = sumMs(overlap);
  const newMs = sumMs(remainingRanges);
  return {
    incomingMs,
    coveredMs,
    newMs,
    skippedCompletely: inc.length > 0 && remainingRanges.length === 0,
    coveredRatio: incomingMs > 0 ? Math.round((coveredMs / incomingMs) * 1000) / 1000 : 0,
    remainingRanges, // 只应导入这些未覆盖子区间；过短碎段由调用方按阈值过滤并展示
  };
}
