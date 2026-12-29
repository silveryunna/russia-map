// SyncCore 同步路由（薄路由层：鉴权 + zod 契约 + schema-mismatch 闸 → 委托唯一 SyncCore 内核）
// P1.3 起正式路径 /api/v1/sync/v2/* 为唯一同步 HTTP 路径：旧 /api/v1/sync/push|pull 别名已删除（返回 404，防多轨）。
import { SyncV2PushBodySchema, SYNC_SCHEMA_VERSION } from '../../src/domain/contracts/sync-v2.js';
import { requireUser } from '../plugins/auth.js';
import { parseZod } from './auth.js';
import { createSyncCore } from '../sync/core.js';

export function registerSyncRoutes(app, { db, tx, syncCore = null }) {
  const core = syncCore || createSyncCore({ db, tx });

  app.post('/api/v1/sync/v2/push', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    if (req.body && Number(req.body.clientSchemaVersion) > SYNC_SCHEMA_VERSION) {
      return reply.code(409).send({ error: '客户端版本高于服务端，请刷新页面升级后再同步', code: 'schema-mismatch', serverSchemaVersion: SYNC_SCHEMA_VERSION });
    }
    const body = parseZod(SyncV2PushBodySchema, req.body, reply);
    if (!body) return;
    return core.push(req.user.id, body);
  });

  app.get('/api/v1/sync/v2/pull', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    return core.pull(req.user.id, { cursor: req.query?.cursor, limit: req.query?.limit });
  });

  // 单实体只读权威快照（强制 owner_id = 当前用户，非本人或不存在统一 404）
  app.get('/api/v1/sync/v2/entity', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const entity = String(req.query?.entity || '');
    const id = String(req.query?.id || '');
    if (!entity || !id) return reply.code(400).send({ error: '缺少 entity 或 id 参数' });
    const snap = core.getEntity(req.user.id, entity, id);
    if (!snap) return reply.code(404).send({ error: '实体不存在' });
    return snap;
  });
}
