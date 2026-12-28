// 认证路由：登录（双阈值失败限流）、登出、当前用户、改密（改密后吊销其他设备会话）。
import { LoginBodySchema, PasswordChangeBodySchema, ProfilePatchBodySchema } from '../../src/domain/contracts/api.js';
import { hashPassword, verifyPassword, publicUser, requireUser, createFailureLimiter, SESSION_COOKIE } from '../plugins/auth.js';
import { isAllowedOrigin, SAFE_METHODS } from '../plugins/security.js';

export function parseZod(schema, data, reply) {
  const r = schema.safeParse(data ?? {});
  if (!r.success) {
    const first = r.error.issues?.[0];
    const msg = first ? (first.path?.length ? `${first.message}` : first.message) : '参数不合法';
    reply.code(400).send({ error: msg });
    return null;
  }
  return r.data;
}

export function registerAuthRoutes(app, { db, config, auth, cookieSecure }) {
  const limiter = createFailureLimiter({ windowMs: 15 * 60 * 1000 });

  const setSessionCookie = (reply, req, token, maxAgeSec) => {
    const secure = cookieSecure || req.headers['x-forwarded-proto'] === 'https';
    reply.header('Set-Cookie', `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`);
  };

  // Cookie 会话下的非安全方法做 Origin 校验；Bearer 请求天然免疫 CSRF
  app.addHook('preHandler', async (req, reply) => {
    if (req.authViaCookie && !SAFE_METHODS.has(req.method) && !isAllowedOrigin(req, config)) {
      return reply.code(403).send({ error: '跨站请求被拒绝（Origin 校验失败）' });
    }
  });

  app.post('/api/v1/auth/login', async (req, reply) => {
    const body = parseZod(LoginBodySchema, req.body, reply);
    if (!body) return;
    const ip = req.ip || 'unknown';
    const uname = body.username.toLowerCase();
    const ipKey = `login:ip:${ip}`;
    const userKey = `login:ipuser:${ip}:${uname}`;

    if (limiter.isBlocked(ipKey, 30) || limiter.isBlocked(userKey, 5)) {
      const retry = Math.max(limiter.retryAfterSec(ipKey), limiter.retryAfterSec(userKey), 1);
      reply.header('Retry-After', String(retry));
      return reply.code(429).send({ error: '登录尝试过于频繁，请稍后再试' });
    }

    const row = db.prepare('SELECT id, username, pass_hash, display, role, disabled, created_at FROM users WHERE username = ? COLLATE NOCASE').get(uname);
    if (!row || !verifyPassword(body.password, row.pass_hash)) {
      limiter.recordFailure(ipKey, 30);
      limiter.recordFailure(userKey, 5);
      return reply.code(401).send({ error: '账号或密码不正确' });
    }
    if (row.disabled) {
      return reply.code(403).send({ error: '账号已停用，请联系管理员' });
    }

    limiter.clear(ipKey);
    limiter.clear(userKey);
    auth.gcSessions();
    const sess = auth.createSession(row.id);
    setSessionCookie(reply, req, sess.token, Math.floor(auth.sessionMs / 1000));
    return { token: sess.token, expiresAt: sess.expiresAt, user: publicUser(row) };
  });

  app.post('/api/v1/auth/logout', async (req, reply) => {
    auth.revokeTokenHash(req.tokenHash);
    reply.header('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
    return { ok: true };
  });

  app.get('/api/v1/auth/me', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const row = db.prepare('SELECT id, username, display, role, disabled, created_at FROM users WHERE id = ?').get(req.user.id);
    if (!row || row.disabled) return reply.code(401).send({ error: '账号不可用' });
    return { user: publicUser(row) };
  });

  app.patch('/api/v1/auth/me', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const body = parseZod(ProfilePatchBodySchema, req.body, reply);
    if (!body) return;
    db.prepare('UPDATE users SET display = ?, updated_at = ? WHERE id = ?')
      .run(body.display, new Date().toISOString(), req.user.id);
    const row = db.prepare('SELECT id, username, display, role, disabled, created_at FROM users WHERE id = ?').get(req.user.id);
    return { user: publicUser(row) };
  });

  app.post('/api/v1/auth/password', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const body = parseZod(PasswordChangeBodySchema, req.body, reply);
    if (!body) return;
    const row = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(req.user.id);
    if (!row || !verifyPassword(body.oldPassword, row.pass_hash)) {
      return reply.code(400).send({ error: '原密码不正确' });
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE users SET pass_hash = ?, updated_at = ? WHERE id = ?').run(hashPassword(body.newPassword), now, req.user.id);
    auth.revokeUserSessions(req.user.id, req.tokenHash);
    return { ok: true };
  });
}
