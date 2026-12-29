// 成员管理（全部仅 admin）：建号、列表、改角色/显示名/重置密码/停用、删除。
// 红线：禁止删除自己、禁止封禁自己、禁止移除/降级/停用/删除「最后一名可用管理员」。
import { randomUUID } from 'node:crypto';
import { UserCreateBodySchema, UserPatchBodySchema } from '../../src/domain/contracts/api.js';
import { hashPassword, publicUser, requireAdmin } from '../plugins/auth.js';
import { parseZod } from './auth.js';
import { unlinkIfUnreferenced } from './media-store.js';
import { reclaimUnreferencedTrackBlobs } from './track-store.js';

export function registerUserRoutes(app, { db, auth, tx, mediaDir, trackDir }) {
  const getUser = (id) => db.prepare('SELECT id, username, display, role, disabled, created_at FROM users WHERE id = ?').get(id);
  const activeAdminCount = () => db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND disabled = 0").get().c;

  app.get('/api/v1/users', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const rows = db.prepare(`
      SELECT u.id, u.username, u.display, u.role, u.disabled, u.created_at,
             (SELECT COUNT(*) FROM posts p WHERE p.owner_id = u.id) AS post_count
      FROM users u ORDER BY u.created_at ASC
    `).all();
    return {
      users: rows.map((r) => ({ ...publicUser(r), postCount: Number(r.post_count || 0) })),
    };
  });

  app.post('/api/v1/users', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const body = parseZod(UserCreateBodySchema, req.body, reply);
    if (!body) return;
    const now = new Date().toISOString();
    const id = randomUUID();
    try {
      db.prepare('INSERT INTO users(id, username, pass_hash, display, role, disabled, created_at, updated_at) VALUES(?,?,?,?,?,0,?,?)')
        .run(id, body.username, hashPassword(body.password), body.display || body.username, body.role, now, now);
    } catch (e) {
      if (String(e.message || '').includes('UNIQUE')) return reply.code(409).send({ error: '账号已存在' });
      throw e;
    }
    return reply.code(201).send({ user: publicUser(getUser(id)) });
  });

  app.patch('/api/v1/users/:id', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const body = parseZod(UserPatchBodySchema, req.body, reply);
    if (!body) return;
    const target = getUser(req.params.id);
    if (!target) return reply.code(404).send({ error: '用户不存在' });

    const nextRole = body.role ?? target.role;
    const nextDisabled = body.disabled === undefined ? !!target.disabled : body.disabled;
    const losesAdmin = target.role === 'admin' && !target.disabled && (nextRole !== 'admin' || nextDisabled);
    if (losesAdmin && activeAdminCount() <= 1) {
      return reply.code(400).send({ error: '至少需要保留一名可用管理员' });
    }
    if (target.id === req.user.id && nextDisabled) {
      return reply.code(400).send({ error: '不能停用自己' });
    }

    tx(() => {
      const now = new Date().toISOString();
      const display = body.display !== undefined ? (body.display || target.username) : target.display;
      const passHash = body.password ? hashPassword(body.password) : target.pass_hash || undefined;
      db.prepare('UPDATE users SET display = ?, role = ?, disabled = ?, updated_at = ?' + (passHash ? ', pass_hash = ?' : '') + ' WHERE id = ?')
        .run(...(passHash ? [display, nextRole, nextDisabled ? 1 : 0, now, passHash, target.id] : [display, nextRole, nextDisabled ? 1 : 0, now, target.id]));
      if (body.password) {
        // 重置密码后强制重新登录（保留当前 admin 自己的会话不影响，被改的是 target）
        auth.revokeUserSessions(target.id);
      } else if (nextDisabled) {
        auth.revokeUserSessions(target.id);
      }
    });

    return { user: publicUser(getUser(target.id)) };
  });

  app.delete('/api/v1/users/:id', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const target = getUser(req.params.id);
    if (!target) return reply.code(404).send({ error: '用户不存在' });
    if (target.id === req.user.id) return reply.code(400).send({ error: '不能删除当前登录账号' });
    if (target.role === 'admin' && activeAdminCount() <= 1) {
      return reply.code(400).send({ error: '不能删除最后一名可用管理员' });
    }
    const mediaPaths = mediaDir
      ? db.prepare('SELECT thumb_path, full_path FROM media WHERE owner_id = ?').all(target.id).flatMap((r) => [r.thumb_path, r.full_path])
      : [];
    const trackBlobs = trackDir
      ? db.prepare('SELECT DISTINCT blob_path FROM track_chunks WHERE owner_id = ?').all(target.id).map((r) => r.blob_path)
      : [];
    db.prepare('DELETE FROM users WHERE id = ?').run(target.id); // ON DELETE CASCADE 清 sessions/posts/trips/visits/albums/media/track_* 行
    if (mediaDir && mediaPaths.length) unlinkIfUnreferenced(db, mediaDir, mediaPaths); // 回收不再被任何记录引用的磁盘图片
    if (trackDir && trackBlobs.length) reclaimUnreferencedTrackBlobs(db, trackDir, trackBlobs); // 回收不再被引用的轨迹压缩块
    return { ok: true };
  });
}
