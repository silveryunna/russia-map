// Fastify 应用组装根：createApp 返回已装好路由/中间件/数据库的实例（供 inject 测试与 index.js listen 共用）。
// 纯 ESM .js，生产直接 node server/index.js 运行，无需 TS 编译步骤。
import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { readConfig } from './config.js';
import { openDb } from './db/client.js';
import { ensureSeedData } from './seed.js';
import {
  createAuthService, hashPassword, parseCookies, SESSION_COOKIE,
} from './plugins/auth.js';
import { installSecurity } from './plugins/security.js';
import { createBlobStore } from './storage/blob-store.js';
import { registerHealthRoutes } from './modules/health.js';
import { registerAuthRoutes } from './modules/auth.js';
import { registerUserRoutes } from './modules/users.js';
import { registerPostRoutes } from './modules/posts.js';
import { registerPlaceRatingRoutes } from './modules/place-ratings.js';
import { migrateLegacyRatingsToPlaceRatings } from './db/place-ratings-migrate.js';
import { registerAiRoutes } from './modules/ai.js';
import { registerSyncRoutes } from './modules/sync.js';
import { registerTaxonomyRoutes } from './modules/taxonomy.js';
import { registerPreferenceRoutes } from './modules/preferences.js';
import { registerTrackRoutes, purgeExpiredTrackTombstones, TRACK_LIMITS } from './modules/tracks.js';
import { registerTrackShareRoutes } from './modules/track-shares.js';
import { createMediaSigner, resolveMediaSignSecret } from './modules/media-sign.js';
import { createImmichContext, registerImmichRoutes } from './modules/immich.js';
import { registerAlbumRoutes } from './modules/albums.js';
import { registerAdminToolRoutes } from './modules/admin-tools.js';
import { createSyncCore } from './sync/core.js';
import { createShareStore } from './share/share-store.js';
import { registerSharePackRoutes } from './modules/share-packs.js';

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

  let autoTempMediaDir = null;
  if (!config.mediaDir) {
    if (config.dbPath !== ':memory:') config.mediaDir = join(dirname(config.dbPath), 'media-files');
    else {
      autoTempMediaDir = mkdtempSync(join(tmpdir(), 'niuma-media-'));
      config.mediaDir = autoTempMediaDir;
    }
  }
  mkdirSync(config.mediaDir, { recursive: true });

  let autoTempTrackDir = null;
  if (!config.trackDir) {
    if (config.dbPath !== ':memory:') config.trackDir = join(dirname(config.dbPath), 'track-files');
    else {
      autoTempTrackDir = mkdtempSync(join(tmpdir(), 'niuma-tracks-'));
      config.trackDir = autoTempTrackDir;
    }
  }
  mkdirSync(config.trackDir, { recursive: true });

  // 统一 Blob 生命周期（JPEG 相册图 + 轨迹压缩块）：标记-清除 + 24h 宽限期，替代手写引用计数立即 unlink
  const blobStore = createBlobStore({ db, mediaDir: config.mediaDir, trackDir: config.trackDir });

  // multipart 纯 JS（@fastify/busboy），限单文件 12MB、字段/文件数上限；路由在请求前完成插件加载
  app.register(multipart, { limits: { fileSize: 12 * 1024 * 1024, files: 4, fields: 20 }, bodyLimit: 20 * 1024 * 1024 });

  const mediaSigner = createMediaSigner(resolveMediaSignSecret({ config, dbPath: config.dbPath }));
  const immichCtx = createImmichContext({
    db, config, dbPath: config.dbPath, mediaDir: config.mediaDir,
    ...(opts.immichFetchImpl ? { fetchImpl: opts.immichFetchImpl } : {}),
  });
  immichCtx.blobStore = blobStore;

  // 定期 GC：每 10 分钟扫一次到期 blob_gc 与超宽限期磁盘孤儿；unref + onClose 清理保证测试进程可正常退出
  const blobGcTimer = setInterval(() => {
    try {
      // 服务端按保留期（14 天）自动清理到期轨迹软删墓碑（不再依赖用户访问列表接口触发），候选块进 blob_gc
      purgeExpiredTrackTombstones({ db, tx, trackDir: config.trackDir, blobStore, limit: TRACK_LIMITS.purgeBatchLimit });
      blobStore.sweep();
      blobStore.sweepOrphanDiskFiles();
    } catch (e) {
      app.log.error({ err: e }, '[blob-gc] 定期回收失败');
    }
  }, 10 * 60 * 1000);
  if (typeof blobGcTimer.unref === 'function') blobGcTimer.unref();
  app.addHook('onClose', async () => { clearInterval(blobGcTimer); });

  app.decorate('niuma', { db, tx, auth, config, blobStore });
  app.addHook('onClose', async () => { store.close(); });
  app.addHook('onClose', async () => {
    if (autoTempMediaDir) {
      try { rmSync(autoTempMediaDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });
  app.addHook('onClose', async () => {
    if (autoTempTrackDir) {
      try { rmSync(autoTempTrackDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
  });

  ensureBootstrapAdmin(db, config, (m) => app.log.info(m));
  ensureSeedData(db, tx);
  // P2.1 评分三分离：存量 posts.rating_json / visits.data_json.rating 幂等迁入 place_ratings，michelin-manual 归位为站长本人评分种子
  migrateLegacyRatingsToPlaceRatings({ db, tx });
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
  registerUserRoutes(app, { db, auth, tx, blobStore });
  registerPostRoutes(app, { db });
  registerPlaceRatingRoutes(app, { db });
  registerAiRoutes(app, { db, config, ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}) });
  const syncCore = createSyncCore({ db, tx }); // 全站唯一 SyncCore 实例（同步路由与旧 REST 兼容壳共用，同一 sync_ops 流水）
  registerSyncRoutes(app, { db, tx, syncCore });
  registerTaxonomyRoutes(app, { db, tx, syncCore });
  registerPreferenceRoutes(app, { db, tx, syncCore });
  registerTrackRoutes(app, { db, tx, trackDir: config.trackDir, blobStore, syncCore });
  const shareStore = createShareStore({ db, pointsMap: opts.pointsMap || null }); // 全站唯一 SharePack 存储服务实例（统一 share_packs 表）
  registerTrackShareRoutes(app, { db, shareStore });
  registerSharePackRoutes(app, { db, shareStore });
  registerAlbumRoutes(app, { db, tx, mediaDir: config.mediaDir, signer: mediaSigner, immichCtx, blobStore });
  registerImmichRoutes(app, { ctx: immichCtx });
  registerAdminToolRoutes(app, { db, config, mediaDir: config.mediaDir, blobStore });

  return app;
}
