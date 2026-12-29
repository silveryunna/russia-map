// GPX 文本 → TrackSession 的纯导入流水线（零环境时钟与随机依赖；id 与 createdAtMs 由调用方注入，可直接放进 Web Worker）
// 对 <trk> 段执行保守清洗与断段；对无时间的 <rte> 几何路线只做精度过滤、不套用运动针尖规则；
// 导出透明报告并保证点数守恒：输入段点数 = 入库段点数 + 精度剔除 + 漂移剔除 + 短碎片丢弃。
import { parseGpx } from './gpx.js';
import { cleanPoints, splitTrackPoints } from './cleaner.js';
import { createTrackSession } from './model.js';
import { DEFAULT_GAP_MS } from './metrics.js';

export function sessionFromGpxText(xmlText, {
  id,
  createdAtMs = null,
  activity = 'run',
  profile = 'standard',
  clean = true,
  maxGapMs = DEFAULT_GAP_MS,
  maxGroundSpeedMps = 25,
  title = '',
} = {}) {
  const parsed = parseGpx(xmlText);
  const allSegments = [];
  const gaps = [];
  let inputSegmentPoints = 0, droppedAccuracyPoints = 0, droppedSpikePoints = 0, droppedShortPoints = 0;

  for (const group of parsed.groups) {
    for (const rawSeg of group.segments) {
      inputSegmentPoints += rawSeg.points.length;
      let kept = rawSeg.points;
      if (clean) {
        // 路线几何（尤其无时间 rte）不做运动针尖剔除，仅做明确坏精度过滤
        const c = segClean(rawSeg, profile);
        kept = c.kept;
        droppedAccuracyPoints += c.report.droppedAccuracyCount;
        droppedSpikePoints += c.report.droppedSpikeCount;
      }
      const sp = splitTrackPoints(kept, { maxGapMs, maxGroundSpeedMps, minPoints: 2 });
      for (const b of sp.breaks) gaps.push({ type: b.type, fromMs: b.fromMs, toMs: b.toMs, gapMs: b.gapMs });
      droppedShortPoints += sp.droppedShortPoints;
      for (const part of sp.parts) {
        allSegments.push({ kind: rawSeg.kind, sourceKind: 'observed', synthetic: false, points: part });
      }
    }
  }

  const session = createTrackSession({
    id,
    title: title || parsed.title,
    activity,
    source: 'gpx',
    visibility: 'private', // GPX 工具箱导入一律私有
    segments: allSegments,
    waypoints: parsed.waypoints,
    createdAtMs,
  });

  const keptSegmentPoints = session.summary.pointCount;
  const conserved = keptSegmentPoints + droppedAccuracyPoints + droppedSpikePoints + droppedShortPoints === inputSegmentPoints;

  return {
    session,
    report: {
      gpx: parsed.report,
      inputSegmentPoints,
      keptSegmentPoints,
      droppedAccuracyPoints,
      droppedSpikePoints,
      droppedShortPoints,
      breakCount: gaps.length,
      gaps,
      waypointCount: session.waypoints.length,
      pointConservationOk: conserved,
      skippedInvalidCoordPoints: parsed.report.skippedInvalidCoordPoints,
    },
  };
}

function segClean(rawSeg, profile) {
  if (rawSeg.kind === 'route' || rawSeg.timeKind === 'geometry-only') {
    // 几何段无可靠时间间隔时保守只按明确精度阈值过滤（针尖几何规则留给有时间戳的实测段）
    return cleanPoints(rawSeg.points, profile, { spikeRadiusM: 1e12 });
  }
  return cleanPoints(rawSeg.points, profile);
}
