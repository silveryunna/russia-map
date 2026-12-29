// 轨迹只读分享快照纯领域草稿（GPX-2）：在客户端本地先按当前隐私区裁剪，再产出将要上传的纯几何草稿
// 铁律：草稿绝不携带 waypoints（即使未被隐私区覆盖的航点也可能是酒店/车站）、绝不携带隐私区中心/半径本身、绝不携带账号信息。
import { sessionWithPrivacyView } from './privacy.js';
import { computeTrackSummary } from './metrics.js';

export function buildShareDraft(session, zones = []) {
  if (!session || !Array.isArray(session.segments)) throw new Error('轨迹会话结构无效');
  const view = sessionWithPrivacyView(session, zones);
  const segments = (view.segments || []).filter((s) => s && Array.isArray(s.points) && s.points.length >= 2).map((s) => ({
    kind: s.kind === 'route' ? 'route' : 'track',
    synthetic: s.synthetic === true || s.sourceKind === 'inferred',
    points: s.points.map((p) => ({
      lat: p.lat,
      lon: p.lon,
      ele: Number.isFinite(p.ele) ? p.ele : null,
      timeMs: Number.isFinite(p.timeMs) ? p.timeMs : null,
    })),
  }));
  const summary = computeTrackSummary(segments);
  return {
    sourceSessionId: session.id,
    title: session.title || '轨迹快照',
    activity: session.activity || 'unknown',
    timeZone: session.timeZone || 'UTC',
    segments,
    sourcePointCount: session.summary?.pointCount || 0,
    clippedPointCount: summary.pointCount,
    removedByPrivacyCount: Math.max(0, (session.summary?.pointCount || 0) - summary.pointCount),
    shareable: segments.length > 0,
  };
}
