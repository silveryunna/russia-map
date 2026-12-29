// 轨迹只读脱敏分享兼容路由（P1.3 起底层统一写 share_packs 表 kind='track'，不再写 track_share_snapshots）
// 保留 /api/v1/me/track-shares* 与 /api/v1/public/track-shares/:token 原契约不变（已发出的前端与分享查看器继续可用）；
// 新生成的分享链接 urlPath 统一指向 /s/:token SharePack 只读页（旧 ?trackShare= 链接也继续可读，因为 token 原样迁移到 share_packs）。
import { requireUser } from '../plugins/auth.js';
import { createShareStore } from '../share/share-store.js';
import { TRACK_SHARE_LIMITS, cleanShareSegments } from '../../src/domain/track/share-clean.js';

export { TRACK_SHARE_LIMITS, cleanShareSegments };

export function registerTrackShareRoutes(app, { db, shareStore = null }) {
  const store = shareStore || createShareStore({ db });
  const bodyOpts = { bodyLimit: TRACK_SHARE_LIMITS.bodyLimitBytes };

  app.post('/api/v1/me/track-shares', bodyOpts, async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const r = store.createTrackPack(req.user.id, req.body || {}); // 默认永久直至显式撤销（与历史行为一致）
    return reply.code(r.status).send(r.body);
  });

  app.get('/api/v1/me/track-shares', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    return { shares: store.listLegacyTrackShares(req.user.id) };
  });

  app.delete('/api/v1/me/track-shares/:token', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    if (!store.revokePack(req.user.id, req.params.token, { kind: 'track' })) {
      return reply.code(404).send({ error: '分享链接不存在或已被撤销' });
    }
    return { ok: true };
  });

  app.get('/api/v1/public/track-shares/:token', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const r = store.getPublicTrackLegacy(req.params.token);
    return reply.code(r.status).send(r.body);
  });
}
