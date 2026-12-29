// 帖子（笔记 note / 实况心得 moment）：即发即见，可见性三态 private（默认）/ team / public。
// 读权限硬规则（SQL 层过滤，不靠前端隐藏）：
//   - public：任何人（含游客）可读；
//   - team：登录团队成员可读（游客不可读，也不进免登录 /public/moments 与公开评分聚合）；
//   - private：仅作者本人可读，**admin 也不读他人 private 正文**（不出现在 admin 的列表/详情里）。
// 写权限：创建需登录（不传 visibility 默认 private，公开须显式指定）；修改（PATCH）仅限作者本人；删除（DELETE）允许本人或 admin（admin 只有删除处置权、不读正文）。
import { randomUUID } from 'node:crypto';
import { PostCreateBodySchema, PostPatchBodySchema, PublicMomentSchema } from '../../src/domain/contracts/api.js';
import { summarizeMemberRatings } from '../../src/domain/rating-summary.js';
import { requireUser } from '../plugins/auth.js';
import { parseZod } from './auth.js';

const SELECT_BASE = `
  SELECT p.*, u.username AS author_username, u.display AS author_display
  FROM posts p JOIN users u ON u.id = p.owner_id
`;

function parseJsonSafe(s, fallback = null) {
  if (s === null || s === undefined || s === '') return fallback;
  try { return JSON.parse(s); } catch { return fallback; }
}

function toDto(row, viewer) {
  const isOwner = !!viewer && viewer.id === row.owner_id;
  const dto = {
    id: row.id,
    kind: row.kind,
    visibility: row.visibility,
    title: row.title,
    body: row.body,
    pointId: row.point_id,
    rating: parseJsonSafe(row.rating_json, null),
    tags: parseJsonSafe(row.tags_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    author: row.author_display || row.author_username,
  };
  // ownerId 只对本人或公开帖可见返回（本人方便「我的帖子」判断；公开帖含 ownerId 便于展示归属）
  if (isOwner || row.visibility === 'public') dto.ownerId = row.owner_id;
  return dto;
}

export function registerPostRoutes(app, { db }) {
  app.get('/api/v1/posts', async (req, reply) => {
    const q = req.query || {};
    const where = [];
    const params = [];
    if (req.user) {
      // 本人可见自己的全部 + 所有人的 public/team；admin 对 private 也无额外读权限
      where.push("(p.visibility = 'public' OR p.visibility = 'team' OR p.owner_id = ?)");
      params.push(req.user.id);
    } else {
      // 游客只见 public（team 必须登录后才可读）
      where.push("p.visibility = 'public'");
    }

    if (q.mine === '1' || q.mine === 'true') {
      if (!req.user) return reply.code(401).send({ error: '未登录或登录已过期' });
      where.push('p.owner_id = ?');
      params.push(req.user.id);
    }
    if (q.pointId) {
      where.push('p.point_id = ?');
      params.push(String(q.pointId).slice(0, 40));
    }
    if (q.kind === 'note' || q.kind === 'moment') {
      where.push('p.kind = ?');
      params.push(q.kind);
    }
    if (q.visibility === 'public' || q.visibility === 'team' || q.visibility === 'private') {
      where.push('p.visibility = ?');
      params.push(q.visibility);
    }

    const limit = Math.max(1, Math.min(100, Number(q.limit) || 50));
    const offset = Math.max(0, Math.min(100000, Number(q.offset) || 0));
    const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

    const total = db.prepare(`SELECT COUNT(*) AS c FROM posts p ${whereSql}`).get(...params).c;
    const rows = db.prepare(`${SELECT_BASE} ${whereSql} ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);

    return { posts: rows.map((r) => toDto(r, req.user)), total, limit, offset };
  });

  app.get('/api/v1/posts/:id', async (req, reply) => {
    const row = db.prepare(`${SELECT_BASE} WHERE p.id = ?`).get(req.params.id);
    if (!row) return reply.code(404).send({ error: '帖子不存在' });
    const canRead = row.visibility === 'public' || (req.user && (row.visibility === 'team' || row.owner_id === req.user.id));
    if (!canRead) return reply.code(404).send({ error: '帖子不存在' }); // 对他人 private 统一 404，不泄露存在性
    return { post: toDto(row, req.user) };
  });

  app.post('/api/v1/posts', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const body = parseZod(PostCreateBodySchema, req.body, reply);
    if (!body) return;
    const id = body.id || randomUUID();
    const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(id);
    if (existing) {
      // 客户端 UUID 主键幂等：同一作者重发同 id（弱网/Outbox 重试）直接返回已存在帖子，不重复建帖
      if (existing.owner_id === req.user.id) {
        const row = db.prepare(`${SELECT_BASE} WHERE p.id = ?`).get(id);
        return { post: toDto(row, req.user), duplicate: true };
      }
      return reply.code(409).send({ error: '帖子 id 冲突，请重试' });
    }
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO posts(id, owner_id, kind, visibility, title, body, point_id, rating_json, tags_json, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, req.user.id, body.kind, body.visibility, body.title.trim(), body.body.trim(),
      body.pointId, body.rating === null || body.rating === undefined ? null : JSON.stringify(body.rating),
      JSON.stringify(body.tags), now, now,
    );
    const row = db.prepare(`${SELECT_BASE} WHERE p.id = ?`).get(id);
    return reply.code(201).send({ post: toDto(row, req.user) });
  });

  app.patch('/api/v1/posts/:id', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const body = parseZod(PostPatchBodySchema, req.body, reply);
    if (!body) return;
    const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(req.params.id);
    // 修改仅限本人；他人（含 admin）一律 404，避免 admin 借 PATCH 读/改 private 正文
    if (!existing || existing.owner_id !== req.user.id) {
      return reply.code(404).send({ error: '帖子不存在或无修改权限' });
    }
    const merged = {
      kind: existing.kind,
      visibility: body.visibility ?? existing.visibility,
      title: body.title !== undefined ? body.title : existing.title,
      body: body.body !== undefined ? body.body : existing.body,
      pointId: body.pointId !== undefined ? body.pointId : existing.point_id,
      rating: body.rating !== undefined ? body.rating : parseJsonSafe(existing.rating_json, null),
      tags: body.tags !== undefined ? body.tags : parseJsonSafe(existing.tags_json, []),
    };
    const check = PostCreateBodySchema.safeParse(merged);
    if (!check.success) {
      return reply.code(400).send({ error: check.error.issues?.[0]?.message || '内容不合法' });
    }
    const v = check.data;
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE posts SET visibility=?, title=?, body=?, point_id=?, rating_json=?, tags_json=?, updated_at=? WHERE id=? AND owner_id=?
    `).run(
      v.visibility, v.title.trim(), v.body.trim(), v.pointId,
      v.rating === null || v.rating === undefined ? null : JSON.stringify(v.rating),
      JSON.stringify(v.tags), now, existing.id, req.user.id,
    );
    const row = db.prepare(`${SELECT_BASE} WHERE p.id = ?`).get(existing.id);
    return { post: toDto(row, req.user) };
  });

  app.delete('/api/v1/posts/:id', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    // admin 可删除任意帖子做内容处置，但 SQL 直接 DELETE 不 SELECT 正文，不读取 private 内容
    const r = req.user.role === 'admin'
      ? db.prepare('DELETE FROM posts WHERE id = ?').run(req.params.id)
      : db.prepare('DELETE FROM posts WHERE id = ? AND owner_id = ?').run(req.params.id, req.user.id);
    if (Number(r.changes) === 0) return reply.code(404).send({ error: '帖子不存在或无权限' });
    return { ok: true };
  });

  // 免登录公开实况（地图点位卡片「私人米其林/朋友心得」块专用）：只回 public moment 的 5 个白名单字段
  app.get('/api/v1/public/moments', async (req) => {
    const pointId = String(req.query?.pointId || '').slice(0, 40);
    const limit = Math.max(1, Math.min(50, Number(req.query?.limit) || 20));
    const params = [];
    let where = "WHERE p.kind = 'moment' AND p.visibility = 'public'";
    if (pointId) { where += ' AND p.point_id = ?'; params.push(pointId); }
    const rows = db.prepare(`
      SELECT p.id, p.body, p.rating_json, p.created_at, u.display AS author_display, u.username AS author_username
      FROM posts p JOIN users u ON u.id = p.owner_id
      ${where}
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT ?
    `).all(...params, limit);
    const moments = rows.map((r) => PublicMomentSchema.parse({
      id: r.id,
      author: r.author_display || r.author_username,
      body: r.body,
      rating: parseJsonSafe(r.rating_json, null),
      createdAt: r.created_at,
    }));
    // 成员评分聚合：全量公开 moment 的评分（不受分页 limit 截断影响；仅统计 visibility='public'）
    const ratingRows = db.prepare(`
      SELECT p.rating_json FROM posts p
      WHERE p.kind = 'moment' AND p.visibility = 'public' AND p.rating_json IS NOT NULL
      ${pointId ? 'AND p.point_id = ?' : ''}
      LIMIT 10000
    `).all(...(pointId ? [pointId] : []));
    const memberRating = summarizeMemberRatings(ratingRows.map((r) => parseJsonSafe(r.rating_json, null)));
    return { moments, memberRating };
  });
}
