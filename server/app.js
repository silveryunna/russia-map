// Fastify 应用组装根：createApp 返回已装好路由/中间件/数据库的实例（供 inject 测试与 index.js listen 共用）。
// 纯 ESM .js，生产直接 node server/index.js 运行，无需 TS 编译步骤。
import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import { readConfig } from './config.js';
import { openDb } from './db/client.js';
import { ensureSeedData } from './seed.js';
import {
  createAuthService, hashPassword, parseCookies, SESSION_COOKIE,
} from './plugins/auth.js';
import { installSecurity } from './plugins/security.js';
import { registerHealthRoutes } from './modules/health.js';
import { registerAuthRoutes } from './modules/auth.js';
import { registerUserRoutes } from './modules/users.js';
import { registerPostRoutes } from './modules/posts.js';
import { registerAiRoutes } from './modules/ai.js';
import { registerSyncRoutes } from './modules/sync.js';
import { registerTripRoutes } from './modules/trips.js';

export function ensureBootstrapAdmin(db, config, log = () => {}) {
  const activeAdmins = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND disabled = 0").get().c;
  if (activeAdmins > 0 || !config.adminInitialPassword) return false;
  const now = new Date().toISOString();
  const ph = hashPassword(config.adminInitialPassword);
  const existing = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(config.adminUsername);
  if (existing) {
    db.prepare("UPDATE users SET role='admin', disabled=0, pass_hash=?, updated_at=? WHERE id=?").run(ph, now, existing.id);
  } else {
    db.prepare('INSERT INTO users(id, username, pass_hash, display, role, disabled, created_at, updated_at) VALUES(?,?,?,?,?,0,?,?)')
      .run(randomUUID(), config.adminUsername, ph, config.adminUsername, 'admin', now, now);
  }
  log(`[niuma] 已创建初始管理员账号：${config.adminUsername}（请尽快登录修改密码）`);
  return true;
}

/**
 * @param {object} [opts]
 * @param {string} [opts.dbPath] 覆盖数据库路径（测试可用 ':memory:'）
 * @param {object} [opts.env] 环境变量对象
 * @param {object} [opts.configOverrides] 直接覆盖 config 字段（测试用，如 tokenhubKey / aiDailyQuota）
 * @param {boolean|object} [opts.logger] Fastify logger 配置
 * @param {Function} [opts.fetchImpl] 注入 fetch（AI 上游测试 mock 用，避免真实出网）
 */
export function createApp(opts = {}) {
  const env = opts.env || process.env;
  const config = { ...readConfig(env), ...(opts.configOverrides || {}) };
  if (opts.dbPath) config.dbPath = opts.dbPath;

  const app = Fastify({
    logger: opts.logger ?? false,
    trustProxy: ['127.0.0.1', '::1'],
    bodyLimit: 3 * 1024 * 1024,
  });

  const store = openDb(config.dbPath);
  const { db, tx } = store;
  const auth = createAuthService({ db, config });

  app.decorate('niuma', { db, tx, auth, config });
  app.addHook('onClose', async () => { store.close(); });

  ensureBootstrapAdmin(db, config, (m) => app.log.info(m));
  ensureSeedData(db, tx);
  if (!config.tokenhubKey) app.log.info('[niuma] TOKENHUB_API_KEY 未配置，站内 AI 端点将以 503 关闭');

  installSecurity(app, { config });

  app.decorateRequest('user', null);
  app.decorateRequest('tokenHash', null);
  app.decorateRequest('authViaCookie', false);

  app.addHook('onRequest', async (req) => {
    const h = req.headers.authorization || '';
    let token = /^Bearer\s+/i.test(h) ? h.replace(/^Bearer\s+/i, '').trim() : '';
    let viaCookie = false;
    if (!token) {
      const cookies = parseCookies(req.headers.cookie || '');
      if (cookies[SESSION_COOKIE]) { token = cookies[SESSION_COOKIE]; viaCookie = true; }
    }
    if (token) {
      const u = auth.getSessionUser(token);
      if (u) {
        req.user = u;
        req.tokenHash = u.tokenHash;
        req.authViaCookie = viaCookie;
      }
    }
  });

  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: '接口不存在' });
    return reply.code(404).send({ error: 'Not Found' });
  });

  const cookieSecure = env.NODE_ENV === 'production' || config.cookieSecure === true;
  registerHealthRoutes(app, { db, config });
  registerAuthRoutes(app, { db, config, auth, cookieSecure });
  registerUserRoutes(app, { db, auth, tx });
  registerPostRoutes(app, { db });
  registerAiRoutes(app, { db, config, ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}) });
  registerSyncRoutes(app, { db, tx });
  registerTripRoutes(app, { db });

  return app;
}
