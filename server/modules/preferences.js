// 成员外观与展示偏好兼容路由（/api/v1/me/preferences）：
// - 全部强制 requireUser，严格 user_id = req.user.id 隔离；游客 401；共享纯契约 sanitizeCloudPayload 白名单剥离 device 字段；
// - P1.3 起客户端统一走 SyncCore Outbox（/sync/v2/push|pull 的 prefs fieldMerge 实体）；本文件作为旧接口兼容壳，
//   写入**委托同一个 SyncCore applySingle 内核**（checkBaseRevisionForMerge 保留旧 PUT 409 乐观锁响应契约），
//   因此旧缓存页面 PUT 也**写入同一 sync_ops 流水**，其它走 v2 pull 的新设备绝不会漏掉这次修改！
import { randomUUID } from 'node:crypto';
import { requireUser } from '../plugins/auth.js';
import { sanitizeCloudPayload } from '../../src/domain/prefs/model.js';
import { createSyncCore } from '../sync/core.js';

const MAX_PREFS_BYTES = 8192;

function isBaseRevision(v) {
  return Number.isInteger(v) && v >= 0;
}

export function registerPreferenceRoutes(app, { db, tx, syncCore = null }) {
  const core = syncCore || createSyncCore({ db, tx });
  const selectRow = (uid) => db.prepare('SELECT data_json, revision, updated_at_ms FROM user_preferences WHERE user_id = ?').get(uid);
  const parseRow = (row, nowMs) => {
    if (!row) return null;
    try {
      const v = sanitizeCloudPayload(JSON.parse(row.data_json), nowMs);
      return v.ok ? v.value : null;
    } catch { return null; }
  };

  app.get('/api/v1/me/preferences', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    reply.header('Cache-Control', 'no-store');
    const now = Date.now();
    const row = selectRow(req.user.id);
    if (!row) return { version: 1, revision: 0, updatedAtMs: 0, preferences: null };
    return { version: 1, revision: row.revision, updatedAtMs: row.updated_at_ms, preferences: parseRow(row, now) };
  });

  app.put('/api/v1/me/preferences', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    reply.header('Cache-Control', 'no-store');
    const body = req.body || {};
    if (!isBaseRevision(body.baseRevision)) return reply.code(400).send({ error: 'baseRevision 必须是非负整数' });
    const now = Date.now();
    const v = sanitizeCloudPayload(body.preferences, now);
    if (!v.ok) return reply.code(400).send({ error: v.error });
    if (Buffer.byteLength(JSON.stringify(v.value), 'utf8') > MAX_PREFS_BYTES) {
      return reply.code(413).send({ error: '偏好数据超过 8KB 上限' });
    }

    const res = tx(() => core.applySingle(req.user.id, {
      mutationId: 'rest-prefs-' + randomUUID(),
      entity: 'prefs', id: 'self', op: 'upsert', baseRevision: body.baseRevision, data: v.value,
    }, { checkBaseRevisionForMerge: true, nowMs: now }));

    if (res.status === 'conflict') {
      return reply.code(409).send({ error: '偏好已被其他设备更新', code: 'revision-conflict', revision: res.revision, preferences: res.serverData || null, updatedAtMs: now });
    }
    if (res.status === 'rejected') return reply.code(400).send({ error: res.error || '偏好数据不合法' });

    const row = selectRow(req.user.id);
    return { version: 1, revision: row.revision, updatedAtMs: row.updated_at_ms, preferences: parseRow(row, now) };
  });
}
