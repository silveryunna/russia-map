// 轨迹脱敏分享清洗（服务端分享快照清洗纯函数，仅 server/share 消费）：只保留 lat/lon/ele/timeMs 与 kind/synthetic，丢弃航点/隐私区/flags/扩展字段
import { isValidLatLon } from '../../src/domain/track/geo.js';

export const TRACK_SHARE_LIMITS = Object.freeze({
  maxSegments: 500,
  maxPointsTotal: 30000,
  maxPointsPerSegment: 15000,
  maxSharesPerOwner: 200,
  bodyLimitBytes: 4 * 1024 * 1024,
});

export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{20,32}$/;

function isIntTime(v) {
  return v === null || (Number.isInteger(v) && Math.abs(v) <= 8640000000000000);
}

export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

export function cleanShareSegments(rawSegments) {
  if (!Array.isArray(rawSegments) || !rawSegments.length || rawSegments.length > TRACK_SHARE_LIMITS.maxSegments) {
    return { error: `segments 必须为 1–${TRACK_SHARE_LIMITS.maxSegments} 段的非空数组` };
  }
  let total = 0;
  const out = [];
  for (let si = 0; si < rawSegments.length; si++) {
    const seg = rawSegments[si];
    if (!seg || !Array.isArray(seg.points) || seg.points.length < 2 || seg.points.length > TRACK_SHARE_LIMITS.maxPointsPerSegment) {
      return { error: `segments[${si}].points 长度必须在 2–${TRACK_SHARE_LIMITS.maxPointsPerSegment} 之间` };
    }
    total += seg.points.length;
    if (total > TRACK_SHARE_LIMITS.maxPointsTotal) return { error: `分享快照总点数不能超过 ${TRACK_SHARE_LIMITS.maxPointsTotal}` };
    const pts = [];
    for (const p of seg.points) {
      if (!p || !isValidLatLon(p.lat, p.lon)) return { error: '轨迹点含非法 WGS84 坐标' };
      if (p.ele !== undefined && p.ele !== null && (typeof p.ele !== 'number' || !Number.isFinite(p.ele) || Math.abs(p.ele) > 100000)) {
        return { error: '轨迹点海拔数值非法' };
      }
      if (!isIntTime(p.timeMs)) return { error: '轨迹点时间戳必须是整数毫秒或 null' };
      pts.push({
        lat: p.lat, lon: p.lon,
        ele: p.ele === undefined ? null : p.ele,
        timeMs: p.timeMs === undefined ? null : p.timeMs,
      });
    }
    out.push({
      kind: seg.kind === 'route' ? 'route' : 'track',
      synthetic: seg.synthetic === true || seg.sourceKind === 'inferred',
      points: pts,
    });
  }
  return { segments: out };
}
