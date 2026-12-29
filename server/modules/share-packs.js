// SharePack 统一分享快照路由：本人创建/列表/撤销（强制登录）+ 公开只读凭不可猜 token 读取（无需登录）
import { requireUser } from '../plugins/auth.js';
import { createShareStore } from '../share/share-store.js';

export function registerSharePackRoutes(app, { db, shareStore = null }) {
  const store = shareStore || createShareStore({ db });

  app.post('/api/v1/me/share-packs', { bodyLimit: 4 * 1024 * 1024 }, async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const r = store.createPack(req.user.id, req.body || {});
    return reply.code(r.status).send(r.body);
  });

  app.get('/api/v1/me/share-packs', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    return { shares: store.listPacks(req.user.id) };
  });

  app.delete('/api/v1/me/share-packs/:token', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    if (!store.revokePack(req.user.id, req.params.token)) return reply.code(404).send({ error: '分享链接不存在或已被撤销' });
    return { ok: true };
  });

  app.get('/api/v1/public/share-packs/:token', async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const r = store.getPublicPack(req.params.token);
    return reply.code(r.status).send(r.body);
  });
}
