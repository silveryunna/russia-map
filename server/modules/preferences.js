// 成员外观与展示偏好云同步（/api/v1/me/preferences）：
// - 全部强制 requireUser，严格 user_id = req.user.id 隔离；游客 401，绝不读写公开接口；
// - 共享纯契约 sanitizeCloudPayload 白名单清洗（device 小卡开关等字段在服务端即被丢弃）；
// - 乐观锁 baseRevision：冲突 409 零写入并返回当前版本供客户端按字段时钟合并重试；
// - 完全独立于行程/打卡 Outbox 与 sync-engine。
import { requireUser } from '../plugins/auth.js';
import { sanitizeCloudPayload } from '../../src/domain/prefs/model.js';

const MAX_PREFS_BYTES = 8192;

function isBaseRevision(v) {
  return Number.isInteger(v) && v >= 0;
}

export function registerPreferenceRoutes(app, { db, tx }) {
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
    const cleanJson = JSON.stringify(v.value);
    if (Buffer.byteLength(cleanJson, 'utf8') > MAX_PREFS_BYTES) {
      return reply.code(413).send({ error: '偏好数据超过 8KB 上限' });
    }

    const res = tx(() => {
      const row = selectRow(req.user.id);
      const curRev = row ? row.revision : 0;
      if (curRev !== body.baseRevision) {
        return { conflict: true, revision: curRev, preferences: parseRow(row, now), updatedAtMs: row ? row.updated_at_ms : 0 };
      }
      const nextRev = curRev + 1;
      db.prepare(`INSERT INTO user_preferences(user_id, data_json, revision, updated_at_ms)
        VALUES(?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, revision = excluded.revision, updated_at_ms = excluded.updated_at_ms`)
        .run(req.user.id, cleanJson, nextRev, now);
      return { conflict: false, revision: nextRev, preferences: v.value, updatedAtMs: now };
    });

    if (res.conflict) {
      return reply.code(409).send({ error: '偏好已被其他设备更新', code: 'revision-conflict', revision: res.revision, preferences: res.preferences, updatedAtMs: res.updatedAtMs });
    }
    return { version: 1, revision: res.revision, updatedAtMs: res.updatedAtMs, preferences: res.preferences };
  });
}
