// 轨迹只读脱敏分享快照路由（GPX-2）：
// - 创建/列表/撤销强制登录成员（游客 401，不参与发布上传）且严格 owner_id 隔离；撤销即物理删快照行，链接立即失效；
// - 公开读取 GET /api/v1/public/track-shares/:token 面向所有互联网游客（知道不可猜 token 即可只读查看），
//   响应绝不包含 owner_id、source_session_id、账号名、航点 waypoints、隐私区坐标或任何原始私有块路径/哈希；
// - 服务端不信任客户端数据：重新校验来源会话归本人且未软删、逐点校验经纬度/高程/时间、剥离一切多余字段后用领域 metrics 重算里程统计。
import { randomBytes } from 'node:crypto';
import { requireUser } from '../plugins/auth.js';
import { isValidLatLon } from '../../src/domain/track/geo.js';
import { computeTrackSummary } from '../../src/domain/track/metrics.js';
import { TRACK_ACTIVITIES } from '../../src/domain/track/model.js';

export const TRACK_SHARE_LIMITS = Object.freeze({
  maxSegments: 500,
  maxPointsTotal: 30000,
  maxPointsPerSegment: 15000,
  maxSharesPerOwner: 200,
  bodyLimitBytes: 4 * 1024 * 1024,
});

const TOKEN_RE = /^[A-Za-z0-9_-]{20,32}$/;
const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;

function isIntTime(v) {
  return v === null || (Number.isInteger(v) && Math.abs(v) <= 8640000000000000);
}

function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}

/** 清洗客户端送来的脱敏几何段：只保留 lat/lon/ele/timeMs/kind/synthetic，丢弃 waypoints/acc/flags/自定义扩展字段 */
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

function metaDto(row) {
  return {
    token: row.token,
    sourceSessionId: row.source_session_id,
    title: row.title,
    activity: row.activity,
    timeZone: row.time_zone,
    distanceM: row.distance_m,
    pointCount: row.point_count,
    segmentCount: row.segment_count,
    createdAtMs: row.created_at_ms,
  };
}

export function registerTrackShareRoutes(app, { db }) {
  app.post('/api/v1/me/track-shares', { bodyLimit: TRACK_SHARE_LIMITS.bodyLimitBytes }, async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const body = req.body || {};
    if (typeof body.sourceSessionId !== 'string' || !SESSION_ID_RE.test(body.sourceSessionId)) {
      return reply.code(400).send({ error: 'sourceSessionId 格式非法' });
    }
    const src = db.prepare('SELECT id, title, activity, time_zone FROM track_sessions WHERE owner_id = ? AND id = ? AND deleted_at IS NULL')
      .get(req.user.id, body.sourceSessionId);
    if (!src) return reply.code(404).send({ error: '来源轨迹不存在或尚未同步到云端私有库，请先同步后再分享' });

    const cleaned = cleanShareSegments(body.segments);
    if (cleaned.error) return reply.code(400).send({ error: cleaned.error });

    const title = (typeof body.title === 'string' ? body.title.trim() : '').slice(0, 160) || src.title || '轨迹快照';
    const activity = TRACK_ACTIVITIES.includes(body.activity) ? body.activity : (TRACK_ACTIVITIES.includes(src.activity) ? src.activity : 'unknown');
    const timeZone = body.timeZone !== undefined ? (isValidTimeZone(body.timeZone) ? body.timeZone : null) : (src.time_zone || 'UTC');
    if (!timeZone) return reply.code(400).send({ error: '非法 IANA 时区' });

    const summary = computeTrackSummary(cleaned.segments);
    if (!summary.segmentCount) return reply.code(400).send({ error: '裁剪后没有可分享的轨迹段' });

    const countRow = db.prepare('SELECT COUNT(*) AS c FROM track_share_snapshots WHERE owner_id = ?').get(req.user.id);
    if (countRow.c >= TRACK_SHARE_LIMITS.maxSharesPerOwner) return reply.code(400).send({ error: `每个账号最多同时保留 ${TRACK_SHARE_LIMITS.maxSharesPerOwner} 个有效分享快照，请先撤销不再使用的链接` });

    const token = randomBytes(18).toString('base64url'); // 24 字符、144 位熵，公开链接不可枚举
    const now = Date.now();
    const payloadJson = JSON.stringify({ segments: cleaned.segments });
    db.prepare(`INSERT INTO track_share_snapshots(token, owner_id, source_session_id, title, activity, time_zone, distance_m, point_count, segment_count, payload_json, created_at_ms)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
      .run(token, req.user.id, src.id, title, activity, timeZone, summary.distanceM, summary.pointCount, summary.segmentCount, payloadJson, now);

    return reply.code(201).send({
      share: { token, title, activity, timeZone, distanceM: summary.distanceM, pointCount: summary.pointCount, segmentCount: summary.segmentCount, createdAtMs: now },
      urlPath: `/map.html?trackShare=${encodeURIComponent(token)}`,
    });
  });

  app.get('/api/v1/me/track-shares', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const rows = db.prepare('SELECT token, source_session_id, title, activity, time_zone, distance_m, point_count, segment_count, created_at_ms FROM track_share_snapshots WHERE owner_id = ? ORDER BY created_at_ms DESC LIMIT 500')
      .all(req.user.id);
    return { shares: rows.map(metaDto) };
  });

  app.delete('/api/v1/me/track-shares/:token', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const token = req.params.token || '';
    if (!TOKEN_RE.test(token)) return reply.code(404).send({ error: '分享链接不存在或已被撤销' });
    const info = db.prepare('DELETE FROM track_share_snapshots WHERE token = ? AND owner_id = ?').run(token, req.user.id);
    if (!info.changes) return reply.code(404).send({ error: '分享链接不存在或已被撤销' });
    return { ok: true };
  });

  // 公开只读：游客无需登录即可凭链接查看；不返回任何所有者身份或私有来源信息；no-store 保证撤销立即全网生效
  app.get('/api/v1/public/track-shares/:token', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const token = req.params.token || '';
    if (!TOKEN_RE.test(token)) return reply.code(404).send({ error: '分享链接不存在或已被撤销' });
    const row = db.prepare('SELECT token, title, activity, time_zone, distance_m, point_count, segment_count, payload_json, created_at_ms FROM track_share_snapshots WHERE token = ?')
      .get(token);
    if (!row) return reply.code(404).send({ error: '分享链接不存在或已被撤销' });
    let segments = [];
    try { segments = JSON.parse(row.payload_json).segments || []; } catch { return reply.code(404).send({ error: '分享内容暂不可用' }); }
    return {
      share: {
        title: row.title,
        activity: row.activity,
        timeZone: row.time_zone,
        distanceM: row.distance_m,
        pointCount: row.point_count,
        segmentCount: row.segment_count,
        createdAtMs: row.created_at_ms,
        segments,
      },
    };
  });
}
