// SharePack 统一只读分享快照服务层（纯数据逻辑，无 Fastify 依赖；唯一数据源表 share_packs）
// 安全不变量：
//  - 快照内容由**服务端从数据库读取来源并经白名单投影/清洗生成**，绝不直接信任客户端塞来的正文/坐标去公开私有数据；
//  - 公开读取响应绝不包含 owner_id、source_ref（来源会话/行程 id）、登录用户名、航点或隐私区坐标；
//  - 轨迹快照几何走纯领域 cleanShareSegments（逐点白名单 lat/lon/ele/timeMs），里程由服务端 metrics 重算；
//  - 撤销即物理 DELETE 立即 404（带 Cache-Control: no-store）；过期 expires_at_ms 到期不可读；删用户 ON DELETE CASCADE 清理。

import { randomBytes } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cleanShareSegments, TRACK_SHARE_LIMITS, SHARE_TOKEN_RE, isValidTimeZone } from '../../src/domain/track/share-clean.js';
import { computeTrackSummary } from '../../src/domain/track/metrics.js';
import { TRACK_ACTIVITIES } from '../../src/domain/track/model.js';
import { projectPublicTrip } from '../../src/domain/trip/public-view.js';

const SESSION_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;
const MAX_SHARES_PER_OWNER = 200;
const MAX_PAYLOAD_BYTES = 4 * 1024 * 1024;

let cachedPointsMap = null;
export function defaultPointsMap() {
  if (cachedPointsMap) return cachedPointsMap;
  const candidates = [
    fileURLToPath(new URL('../../data/points.json', import.meta.url)), // 仓库根 / release 根（git archive 全量解包）的 data/points.json
    fileURLToPath(new URL('../../public/data/points.json', import.meta.url)), // <release>/public/data/points.json
    '/srv/niuma/current/public/data/points.json',
  ];
  const out = {};
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      const raw = JSON.parse(readFileSync(p, 'utf8'));
      const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.points) ? raw.points : []);
      for (const pt of list) {
        if (pt && pt.id) out[pt.id] = pickMinimalPlace(pt);
      }
      break;
    } catch { /* 尝试下一候选 */ }
  }
  cachedPointsMap = out;
  return out;
}

/** 最小点位投影：只有 id/name/lat/lon/city（无来源账本、无开放信息、无私有备注） */
export function pickMinimalPlace(p) {
  const lat = Number.isFinite(p.lat) ? p.lat : null;
  const lon = Number.isFinite(p.lon) ? p.lon : null;
  return { id: String(p.id), name: String(p.name || p.id).slice(0, 80), lat, lon, city: String(p.city || '').slice(0, 40) };
}

function parseJsonSafe(s, fallback) {
  try { return JSON.parse(s); } catch { return fallback; }
}

function resolveExpiry(nowMs, expiresInDays, defaultDays = 30) {
  if (expiresInDays === null) return null; // 显式永久
  const d = expiresInDays === undefined ? defaultDays : Number(expiresInDays);
  if (!Number.isFinite(d) || d < 0 || d > 365) return { error: 'expiresInDays 必须为 null（永久）或 0–365 之间的天数' };
  if (d === 0) return null;
  return Math.round(nowMs + d * 86400000);
}

export function createShareStore({ db, pointsMap = null }) {
  const places = pointsMap || defaultPointsMap();
  const placeList = () => Object.values(places);

  const countOwner = (ownerId) => Number(db.prepare('SELECT COUNT(*) AS c FROM share_packs WHERE owner_id = ?').get(ownerId).c || 0);

  function insertPack({ ownerId, kind, title, sourceRef = '', payloadObj, createdAtMs, expiresAtMs }) {
    if (countOwner(ownerId) >= MAX_SHARES_PER_OWNER) return { status: 400, body: { error: `每个账号最多同时保留 ${MAX_SHARES_PER_OWNER} 个有效分享快照，请先撤销不再使用的链接` } };
    const payloadJson = JSON.stringify(payloadObj);
    if (Buffer.byteLength(payloadJson, 'utf8') > MAX_PAYLOAD_BYTES) return { status: 413, body: { error: '分享快照内容过大' } };
    const token = randomBytes(18).toString('base64url');
    db.prepare(`INSERT INTO share_packs(token, owner_id, kind, title, source_ref, payload_json, created_at_ms, expires_at_ms) VALUES (?,?,?,?,?,?,?,?)`)
      .run(token, ownerId, kind, title, sourceRef, payloadJson, createdAtMs, expiresAtMs);
    return { token, createdAtMs, expiresAtMs };
  }

  // ── 轨迹脱敏快照（与旧 track-shares 语义一致：默认永久直至显式撤销） ──
  function createTrackPack(ownerId, body = {}, { defaultExpiresDays = 0 } = {}) {
    if (typeof body.sourceSessionId !== 'string' || !SESSION_ID_RE.test(body.sourceSessionId)) {
      return { status: 400, body: { error: 'sourceSessionId 格式非法' } };
    }
    const src = db.prepare('SELECT id, title, activity, time_zone FROM track_sessions WHERE owner_id = ? AND id = ? AND deleted_at IS NULL')
      .get(ownerId, body.sourceSessionId);
    if (!src) return { status: 404, body: { error: '来源轨迹不存在或尚未同步到云端私有库，请先同步后再分享' } };

    const cleaned = cleanShareSegments(body.segments);
    if (cleaned.error) return { status: 400, body: { error: cleaned.error } };
    const title = (typeof body.title === 'string' ? body.title.trim() : '').slice(0, 160) || src.title || '轨迹快照';
    const activity = TRACK_ACTIVITIES.includes(body.activity) ? body.activity : (TRACK_ACTIVITIES.includes(src.activity) ? src.activity : 'unknown');
    const timeZone = body.timeZone !== undefined ? (isValidTimeZone(body.timeZone) ? body.timeZone : null) : (src.time_zone || 'UTC');
    if (!timeZone) return { status: 400, body: { error: '非法 IANA 时区' } };

    const summary = computeTrackSummary(cleaned.segments);
    if (!summary.segmentCount) return { status: 400, body: { error: '裁剪后没有可分享的轨迹段' } };
    const now = Date.now();
    const exp = defaultExpiresDays === 0 && body.expiresInDays === undefined ? null : resolveExpiry(now, body.expiresInDays, defaultExpiresDays || 30);
    if (exp && typeof exp === 'object' && exp.error) return { status: 400, body: { error: exp.error } };

    const payloadObj = {
      segments: cleaned.segments,
      activity, timeZone,
      distanceM: summary.distanceM, pointCount: summary.pointCount, segmentCount: summary.segmentCount,
    };
    const ins = insertPack({ ownerId, kind: 'track', title, sourceRef: src.id, payloadObj, createdAtMs: now, expiresAtMs: exp });
    if (ins.status) return ins;
    return {
      status: 201,
      body: {
        share: { token: ins.token, title, activity, timeZone, distanceM: summary.distanceM, pointCount: summary.pointCount, segmentCount: summary.segmentCount, createdAtMs: ins.createdAtMs, expiresAtMs: ins.expiresAtMs },
        urlPath: `/s/${encodeURIComponent(ins.token)}`,
      },
    };
  }

  // ── 行程白名单快照 + 内嵌最小点位几何与名称（ROADMAP P1 硬要求） ──
  function createTripPack(ownerId, body = {}) {
    const tripId = String(body.tripId || body.refId || '');
    if (!tripId || tripId.length > 120) return { status: 400, body: { error: '缺少合法 tripId' } };
    const row = db.prepare('SELECT data_json FROM trips WHERE owner_id = ? AND id = ? AND deleted_at IS NULL').get(ownerId, tripId);
    if (!row) return { status: 404, body: { error: '来源行程不存在（或尚未同步到云端，请稍后再试）' } };
    const tripRaw = parseJsonSafe(row.data_json, null);
    if (!tripRaw || typeof tripRaw !== 'object') return { status: 400, body: { error: '来源行程数据不可解析' } };

    const full = projectPublicTrip(tripRaw, ''); // 白名单骨架：无 notes/origin/currency/actualVisitId
    const { id: _dropSourceId, ...pubTrip } = full; // 不暴露内部行程 id
    const placeIds = new Set();
    for (const d of pubTrip.days || []) {
      for (const it of d.items || []) if (it && it.type === 'visit' && it.refId) placeIds.add(String(it.refId));
    }
    const minimalPlaces = {};
    for (const pid of placeIds) if (places[pid]) minimalPlaces[pid] = places[pid];

    const title = (typeof body.title === 'string' && body.title.trim() ? body.title.trim() : pubTrip.title).slice(0, 160) || '行程快照';
    const now = Date.now();
    const exp = resolveExpiry(now, body.expiresInDays, 30);
    if (exp && typeof exp === 'object' && exp.error) return { status: 400, body: { error: exp.error } };

    const ins = insertPack({ ownerId, kind: 'trip', title, sourceRef: tripId, payloadObj: { trip: pubTrip, places: minimalPlaces }, createdAtMs: now, expiresAtMs: exp });
    if (ins.status) return ins;
    return {
      status: 201,
      body: { share: { token: ins.token, kind: 'trip', title, createdAtMs: ins.createdAtMs, expiresAtMs: ins.expiresAtMs, placeCount: Object.keys(minimalPlaces).length }, urlPath: `/s/${encodeURIComponent(ins.token)}` },
    };
  }

  function createNotePack(ownerId, body = {}) {
    const noteId = String(body.noteId || body.refId || '');
    if (!noteId || noteId.length > 80) return { status: 400, body: { error: '缺少合法 noteId' } };
    const row = db.prepare('SELECT * FROM posts WHERE id = ? AND owner_id = ?').get(noteId, ownerId); // 强制本人来源
    if (!row) return { status: 404, body: { error: '来源笔记/心得不存在' } };
    const pointId = row.point_id || '';
    const title = (typeof body.title === 'string' && body.title.trim() ? body.title.trim() : (row.title || '心得快照')).slice(0, 160);
    const now = Date.now();
    const exp = resolveExpiry(now, body.expiresInDays, 30);
    if (exp && typeof exp === 'object' && exp.error) return { status: 400, body: { error: exp.error } };

    const payloadObj = {
      note: {
        title: row.title || '', body: row.body || '', pointId,
        rating: parseJsonSafe(row.rating_json, null), tags: parseJsonSafe(row.tags_json, []), createdAt: row.created_at,
      },
      place: pointId && places[pointId] ? places[pointId] : null,
    };
    const ins = insertPack({ ownerId, kind: 'note', title, sourceRef: noteId, payloadObj, createdAtMs: now, expiresAtMs: exp });
    if (ins.status) return ins;
    return {
      status: 201,
      body: { share: { token: ins.token, kind: 'note', title, createdAtMs: ins.createdAtMs, expiresAtMs: ins.expiresAtMs }, urlPath: `/s/${encodeURIComponent(ins.token)}` },
    };
  }

  function createPack(ownerId, body = {}) {
    if (body.kind === 'trip') return createTripPack(ownerId, body);
    if (body.kind === 'note') return createNotePack(ownerId, body);
    if (body.kind === 'track') return createTrackPack(ownerId, body, { defaultExpiresDays: body.expiresInDays === null ? 0 : (body.expiresInDays || 30) });
    return { status: 400, body: { error: "kind 必须是 'trip'、'track' 或 'note'" } };
  }

  function listPacks(ownerId, { kind = null, limit = 200 } = {}) {
    const lim = Math.max(1, Math.min(500, Number(limit) || 200));
    const rows = kind
      ? db.prepare('SELECT token, kind, title, source_ref, payload_json, created_at_ms, expires_at_ms FROM share_packs WHERE owner_id = ? AND kind = ? ORDER BY created_at_ms DESC LIMIT ?').all(ownerId, kind, lim)
      : db.prepare('SELECT token, kind, title, source_ref, payload_json, created_at_ms, expires_at_ms FROM share_packs WHERE owner_id = ? ORDER BY created_at_ms DESC LIMIT ?').all(ownerId, lim);
    return rows.map((r) => ({
      token: r.token, kind: r.kind, title: r.title, createdAtMs: r.created_at_ms, expiresAtMs: r.expires_at_ms, sourceRef: r.source_ref,
    }));
  }

  function revokePack(ownerId, token, { kind = null } = {}) {
    const tok = String(token || '');
    if (!SHARE_TOKEN_RE.test(tok)) return false;
    let changes = 0;
    if (kind) {
      changes = Number(db.prepare('DELETE FROM share_packs WHERE token = ? AND owner_id = ? AND kind = ?').run(tok, ownerId, kind).changes || 0);
    } else {
      changes = Number(db.prepare('DELETE FROM share_packs WHERE token = ? AND owner_id = ?').run(tok, ownerId).changes || 0);
    }
    // 顺手清掉 007 旧表可能存在的同 token 残留（正常仅作兜底；公开读取只读 share_packs）
    try { db.prepare('DELETE FROM track_share_snapshots WHERE token = ? AND owner_id = ?').run(tok, ownerId); } catch { /* 忽略 */ }
    return changes > 0;
  }

  const publicKindAvailable = (row, nowMs) => row && (!row.expires_at_ms || row.expires_at_ms > nowMs);

  function getPublicPack(token) {
    const tok = String(token || '');
    if (!SHARE_TOKEN_RE.test(tok)) return { status: 404, body: { error: '分享链接不存在、已撤销或已过期' } };
    const row = db.prepare('SELECT token, kind, title, payload_json, created_at_ms, expires_at_ms FROM share_packs WHERE token = ?').get(tok);
    if (!publicKindAvailable(row, Date.now())) return { status: 404, body: { error: '分享链接不存在、已撤销或已过期' } };
    const data = parseJsonSafe(row.payload_json, null);
    if (!data) return { status: 404, body: { error: '分享内容暂不可用' } };
    return {
      status: 200,
      body: { share: { kind: row.kind, title: row.title, createdAtMs: row.created_at_ms, expiresAtMs: row.expires_at_ms, data } },
    };
  }

  // 旧轨迹公开接口兼容投影：严格与原字段白名单一致（不含 kind/expiresAtMs 也无妨，但绝不带 owner/source_ref/sourceSessionId）
  function getPublicTrackLegacy(token) {
    const r = getPublicPack(token);
    if (r.status !== 200) return { status: 404, body: { error: '分享链接不存在或已被撤销' } };
    const s = r.body.share;
    const d = s.data || {};
    if (s.kind !== 'track' || !Array.isArray(d.segments)) return { status: 404, body: { error: '分享链接不存在或已被撤销' } };
    return {
      status: 200,
      body: {
        share: {
          title: s.title,
          activity: d.activity || 'unknown',
          timeZone: d.timeZone || 'UTC',
          distanceM: Number(d.distanceM) || 0,
          pointCount: Number(d.pointCount) || 0,
          segmentCount: Number(d.segmentCount) || 0,
          createdAtMs: s.createdAtMs,
          segments: d.segments,
        },
      },
    };
  }

  function listLegacyTrackShares(ownerId) {
    return listPacks(ownerId, { kind: 'track', limit: 500 }).map((p) => {
      const row = db.prepare('SELECT payload_json FROM share_packs WHERE token = ?').get(p.token);
      const d = parseJsonSafe(row?.payload_json, {}) || {};
      return {
        token: p.token,
        sourceSessionId: p.sourceRef,
        title: p.title,
        activity: d.activity || 'unknown',
        timeZone: d.timeZone || 'UTC',
        distanceM: Number(d.distanceM) || 0,
        pointCount: Number(d.pointCount) || 0,
        segmentCount: Number(d.segmentCount) || 0,
        createdAtMs: p.createdAtMs,
      };
    });
  }

  return {
    createPack, createTrackPack, createTripPack, createNotePack,
    listPacks, listLegacyTrackShares, revokePack, getPublicPack, getPublicTrackLegacy,
  };
}
