// SyncCore 同步路由（薄路由层：鉴权 + zod 契约 + schema-mismatch 闸 → 委托 server/sync/core.js 单内核）
// 说明：P1 过渡期 /api/v1/sync/v2/*（正式路径）与 /api/v1/sync/*（旧 URL 别名）指向**同一个 handler 函数**，
// 底层只写同一套 trips/visits/transit_legs 表与**唯一 sync_ops 变更流水**（绝不写两套流水导致跨版本客户端互相漏拉）。
// 客户端全量切到 /sync/v2 并稳定后，删除 v1 URL 别名即完成路由单轨收口（见 HANDOFF P1 跟踪项）。
import { SyncV2PushBodySchema, SYNC_SCHEMA_VERSION } from '../../src/domain/contracts/sync-v2.js';
import { requireUser } from '../plugins/auth.js';
import { parseZod } from './auth.js';
import { createSyncCore } from '../sync/core.js';

export function registerSyncRoutes(app, { db, tx }) {
  const core = createSyncCore({ db, tx });

  const pushHandler = async (req, reply) => {
    if (!requireUser(req, reply)) return;
    if (req.body && Number(req.body.clientSchemaVersion) > SYNC_SCHEMA_VERSION) {
      return reply.code(409).send({ error: '客户端版本高于服务端，请刷新页面升级后再同步', code: 'schema-mismatch', serverSchemaVersion: SYNC_SCHEMA_VERSION });
    }
    const body = parseZod(SyncV2PushBodySchema, req.body, reply);
    if (!body) return;
    return core.push(req.user.id, body);
  };

  const pullHandler = async (req, reply) => {
    if (!requireUser(req, reply)) return;
    return core.pull(req.user.id, { cursor: req.query?.cursor, limit: req.query?.limit });
  };

  // 单实体只读权威快照（仅 v2 路径；强制 owner_id = 当前用户，非本人或不存在统一 404）
  app.get('/api/v1/sync/v2/entity', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const entity = String(req.query?.entity || '');
    const id = String(req.query?.id || '');
    if (!entity || !id) return reply.code(400).send({ error: '缺少 entity 或 id 参数' });
    const snap = core.getEntity(req.user.id, entity, id);
    if (!snap) return reply.code(404).send({ error: '实体不存在' });
    return snap;
  });

  app.post('/api/v1/sync/v2/push', pushHandler);
  app.get('/api/v1/sync/v2/pull', pullHandler);
  // 过渡期旧 URL 别名：与 v2 完全同一 handler（非第二套实现）
  app.post('/api/v1/sync/push', pushHandler);
  app.get('/api/v1/sync/pull', pullHandler);
}
