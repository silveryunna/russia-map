// 第一方个人评分只读聚合路由（P2.1 评分三分离）：
//  - 写/改/删/同步**唯一**走 SyncCore `/api/v1/sync/v2/*` 的 `place_rating` 实体（一人一点位一行，天然防刷票），本模块**不提供任何独立写接口**；
//  - 可见性 SQL 白名单硬规则：private 绝不进入 publicSummary/teamSummary 聚合，绝不向他人输出；游客不可见任何 team/private 数据；
//  - 输出绝不包含 `owner_id`（明细只给昵称 author 与 `isMine` 标志），聚合只输出人数/均分/维度均值。
import { summarizePlaceRatings } from '../../src/domain/place-rating.js';

const PID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function parseRow(r) {
  let base = {};
  try { base = JSON.parse(r.data_json || '{}') || {}; } catch { base = {}; }
  let dims = base.dims;
  if (!dims || typeof dims !== 'object') {
    try { dims = JSON.parse(r.dims_json || '{}') || {}; } catch { dims = {}; }
  }
  return {
    overall: base.overall !== undefined ? base.overall : r.overall,
    dims: dims || {},
    note: typeof base.note === 'string' ? base.note : (r.note || ''),
  };
}

export function registerPlaceRatingRoutes(app, { db }) {
  const selOnePoint = db.prepare(`
    SELECT pr.*, u.display AS author_display, u.username AS author_username
    FROM place_ratings pr JOIN users u ON u.id = pr.owner_id
    WHERE pr.place_id = ? AND pr.deleted_at IS NULL
    ORDER BY pr.updated_at_ms DESC, pr.id ASC
  `);

  function buildPointPayload(placeId, viewer) {
    const rows = selOnePoint.all(placeId);
    const publicList = [];
    const teamList = [];
    const friends = [];
    let mine = null;

    for (const r of rows) {
      const p = parseRow(r);
      const item = { overall: p.overall, dims: p.dims, note: p.note };
      const isCustomPid = String(r.place_id || '').startsWith('cp_');
      if (r.visibility === 'public' && !isCustomPid) {
        publicList.push(item);
        teamList.push(item);
        friends.push({ ...item, author: r.author_display || r.author_username || '成员', visibility: 'public', isMine: !!(viewer && r.owner_id === viewer.id) });
      } else if (r.visibility === 'team' && !isCustomPid) {
        teamList.push(item);
        if (viewer) friends.push({ ...item, author: r.author_display || r.author_username || '成员', visibility: 'team', isMine: r.owner_id === viewer.id });
      } else if (r.visibility === 'private') {
        if (viewer && r.owner_id === viewer.id) {
          friends.push({ ...item, author: r.author_display || r.author_username || '我', visibility: 'private', isMine: true });
        }
      }
      if (viewer && r.owner_id === viewer.id) {
        mine = {
          id: r.id,
          placeId: r.place_id,
          overall: p.overall,
          dims: p.dims,
          note: p.note,
          visibility: r.visibility,
          serverRevision: r.revision,
          updatedAt: r.updated_at_ms,
        };
      }
    }

    return {
      placeId,
      mine,
      publicSummary: summarizePlaceRatings(publicList),
      teamSummary: viewer ? summarizePlaceRatings(teamList) : null, // teamList 是 public + team 去重行集
      friends: friends.map((f) => ({ author: f.author, overall: f.overall, dims: f.dims, note: f.note, visibility: f.visibility, isMine: f.isMine })),
    };
  }

  // 单点位三级权重评分聚合（页 1 平台+朋友均分 / 页 2 我的维度卡 共用此接口）
  app.get('/api/v1/places/:placeId/ratings', async (req, reply) => {
    const pid = String(req.params.placeId || '');
    if (!PID_RE.test(pid)) return reply.code(400).send({ error: 'placeId 格式非法' });
    reply.header('Cache-Control', 'private, no-store'); // 含本人 private 评分与团队数据，禁止共享缓存/浏览器缓存串号
    return buildPointPayload(pid, req.user || null);
  });

  // 批量摘要（列表/小卡徽章一次查多个点位，避免每针一个请求）：只返回 mine/publicSummary/teamSummary，不含明细昵称
  app.get('/api/v1/place-ratings/summary', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const raw = String(req.query?.placeIds || '').trim();
    if (!raw) return { items: {} };
    const ids = [...new Set(raw.split(',').map((s) => s.trim()).filter((s) => PID_RE.test(s)))].slice(0, 100);
    const out = {};
    for (const id of ids) out[id] = null; // 保证请求过的 key 都有响应（null 表示未计算前占位，下方覆写）
    if (!ids.length) return { items: {} };

    const placeholders = ids.map(() => '?').join(',');
    const rows = db.prepare(`SELECT owner_id, place_id, visibility, overall, dims_json, note, data_json, updated_at_ms FROM place_ratings WHERE place_id IN (${placeholders}) AND deleted_at IS NULL`).all(...ids);
    const byPlace = new Map(ids.map((id) => [id, { mineRow: null, pub: [], team: [] }]));
    for (const r of rows) {
      const b = byPlace.get(r.place_id);
      if (!b) continue;
      const item = { overall: parseRow(r).overall, dims: parseRow(r).dims };
      if (!String(r.place_id || '').startsWith('cp_')) {
        if (r.visibility === 'public') { b.pub.push(item); b.team.push(item); }
        else if (r.visibility === 'team') b.team.push(item);
      }
      if (req.user && r.owner_id === req.user.id) {
        b.mineRow = { id: r.place_id, placeId: r.place_id, overall: item.overall, dims: item.dims, note: r.note || '', visibility: r.visibility, updatedAt: r.updated_at_ms };
      }
    }
    for (const [id, b] of byPlace) {
      out[id] = {
        mine: b.mineRow,
        publicSummary: summarizePlaceRatings(b.pub),
        teamSummary: req.user ? summarizePlaceRatings(b.team) : null,
      };
    }
    return { items: out };
  });
}
