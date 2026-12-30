// 轨迹会话 → 云端 track_meta 元数据映射（纯函数零依赖、不引 chunk-codec，供主库 trip-store 与服务端/传输层共用）
export const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export function sessionToCloudMeta(session, { fingerprintSha256, baseRevision } = {}) {
  const s = (session && session.summary) || {};
  const body = {
    title: (session && session.title) || '轨迹',
    activity: (session && session.activity) || 'unknown',
    source: (session && session.source) || 'gpx',
    visibility: 'private',
    timeZone: (session && session.timeZone) || 'UTC',
    startMs: Number.isInteger(session && session.startMs) ? session.startMs : null,
    endMs: Number.isInteger(session && session.endMs) ? session.endMs : null,
    distanceM: Number.isFinite(s.distanceM) ? s.distanceM : 0,
    movingMs: Number.isFinite(s.movingMs) ? Math.round(s.movingMs) : 0,
    elevationGainM: Number.isFinite(s.elevationGainM) ? s.elevationGainM : 0,
    bbox: session && session.bbox && Number.isFinite(session.bbox.minLat) ? session.bbox : null,
  };
  if (SHA256_HEX_RE.test(fingerprintSha256 || '')) body.fingerprintSha256 = fingerprintSha256;
  if (Number.isInteger(baseRevision) && baseRevision >= 1) body.baseRevision = baseRevision;
  return body;
}
