// 认证原语与守卫：scrypt 密码哈希、256-bit Bearer token（库里只存 sha256）、角色守卫、登录限流。
import { scryptSync, randomBytes, timingSafeEqual, createHash, randomUUID } from 'node:crypto';

const KEY_LEN = 64;

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(String(password), salt, KEY_LEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !/^[a-f0-9]{128}$/i.test(expectedHex)) return false;
  try {
    const actual = scryptSync(String(password), salt, KEY_LEN);
    const expected = Buffer.from(expectedHex, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export const sha256 = (s) => createHash('sha256').update(String(s)).digest('hex');

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    try { out[k] = decodeURIComponent(v); } catch { out[k] = v; }
  }
  return out;
}

export const SESSION_COOKIE = 'niuma_session';

export function createAuthService({ db, config }) {
  const sessionMs = config.sessionDays * 86400 * 1000;

  function createSession(userId) {
    const token = randomBytes(32).toString('hex');
    const tokenHash = sha256(token);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + sessionMs).toISOString();
    db.prepare('INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES(?, ?, ?, ?)')
      .run(tokenHash, userId, now.toISOString(), expiresAt);
    return { token, tokenHash, expiresAt };
  }

  function getSessionUser(token) {
    if (!token || typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
    const th = sha256(token);
    const row = db.prepare(`
      SELECT s.token_hash, s.expires_at, u.id, u.username, u.display, u.role, u.disabled
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `).get(th);
    if (!row) return null;
    if (row.expires_at <= new Date().toISOString() || row.disabled) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(th);
      return null;
    }
    return {
      tokenHash: th,
      expiresAt: row.expires_at,
      id: row.id,
      username: row.username,
      display: row.display || row.username,
      role: row.role,
    };
  }

  function revokeTokenHash(tokenHash) {
    if (tokenHash) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
  }

  function revokeUserSessions(userId, exceptTokenHash = null) {
    if (exceptTokenHash) {
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, exceptTokenHash);
    } else {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    }
  }

  function gcSessions() {
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
  }

  return { createSession, getSessionUser, revokeTokenHash, revokeUserSessions, gcSessions, sessionMs };
}

export function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    display: u.display || u.username,
    role: u.role,
    disabled: !!u.disabled,
    ...(u.created_at ? { createdAt: u.created_at } : {}),
  };
}

export function requireUser(req, reply) {
  if (!req.user) {
    reply.code(401).send({ error: '未登录或登录已过期' });
    return false;
  }
  return true;
}

export function requireAdmin(req, reply) {
  if (!req.user) {
    reply.code(401).send({ error: '未登录或登录已过期' });
    return false;
  }
  if (req.user.role !== 'admin') {
    reply.code(403).send({ error: '需要管理员权限' });
    return false;
  }
  return true;
}

/** 失败计数限流器（内存滑动窗口）：只记失败，成功清零——与 PHP rate_limit 语义一致，不误伤正常用户。 */
export function createFailureLimiter({ windowMs = 15 * 60 * 1000 } = {}) {
  const buckets = new Map();
  function prune(now) {
    if (buckets.size < 5000) return;
    for (const [k, v] of buckets) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }
  return {
    retryAfterSec(key) {
      const now = Date.now();
      const b = buckets.get(key);
      if (!b || b.resetAt <= now) return 0;
      return Math.max(1, Math.ceil((b.resetAt - now) / 1000));
    },
    isBlocked(key, max) {
      const now = Date.now();
      const b = buckets.get(key);
      if (!b || b.resetAt <= now) return false;
      return b.count >= max;
    },
    recordFailure(key, max) {
      const now = Date.now();
      prune(now);
      let b = buckets.get(key);
      if (!b || b.resetAt <= now) {
        b = { count: 0, resetAt: now + windowMs };
        buckets.set(key, b);
      }
      b.count += 1;
    },
    clear(key) { buckets.delete(key); },
  };
}

export function upsertUserForBootstrap(db, { username, password, role = 'admin', display = '' }) {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO users(id, username, pass_hash, display, role, created_at, updated_at) VALUES(?,?,?,?,?,?,?)')
    .run(id, username, hashPassword(password), display || username, role, now, now);
  return id;
}
