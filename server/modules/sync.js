// 云端同步路由：POST /api/v1/sync/push 与 GET /api/v1/sync/pull
// 规则：
//  - 必须登录；所有读写强制 owner_id = 当前用户 id（绝不可能读写他人私有行程/打卡）。
//  - mutationId 按 (owner_id, mutation_id) 幂等：重放直接返回首次结果，不重复写、不涨 revision、不写 change_seq。
//  - baseRevision 乐观锁：与服务端当前 revision 不一致 → 返回 status='conflict' 和 serverData，绝不静默覆盖。
//  - 软删墓碑：delete 只写 deleted_at 并 revision+1、记 change_seq；pull 下发墓碑供其它设备同步删除本地视图。
//  - change_seq.seq（INTEGER PRIMARY KEY AUTOINCREMENT）做单调游标：pull 只按 seq 推进，不用时间戳。
//  - clientSchemaVersion 高于服务端支持版本 → 整批 409 code='schema-mismatch'，零写入。
//  - 单个 mutation 业务失败（参数非法/baseRevision 冲突）只影响该条结果，不拖垮同批其它合法变更。

import { validateTrip, validateVisit } from '../../src/domain/trip/schema.js';
import { RatingSchema } from '../../src/domain/contracts/api.js';
import { SyncPushBodySchema, SYNC_SCHEMA_VERSION } from '../../src/domain/contracts/sync.js';
import { requireUser } from '../plugins/auth.js';
import { parseZod } from './auth.js';

const TABLES = { trip: 'trips', visit: 'visits' };
const MAX_DATA_BYTES = { trip: 400_000, visit: 100_000 };
const MAX_PROCESSED_ROWS = 50_000;

function rowToDto(entity, row) {
  let base = {};
  try { base = JSON.parse(row.data_json); } catch { base = {}; }
  const out = { ...base, serverRevision: row.revision };
  if (entity === 'trip') out.visibility = row.visibility;
  if (row.deleted_at) out.deletedAt = row.deleted_at;
  else delete out.deletedAt;
  return out;
}

function cleanDataForStore(data) {
  const clean = { ...data };
  delete clean.serverRevision;
  delete clean.deletedAt;
  return clean;
}

function validateEntityData(entity, data, expectedId) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'data 必须是对象';
  if (data.id !== expectedId) return 'data.id 必须与变更 id 一致';
  const approxBytes = JSON.stringify(data).length;
  if (approxBytes > MAX_DATA_BYTES[entity]) return '实体数据过大';
  const v = entity === 'trip' ? validateTrip(data) : validateVisit(data);
  if (!v.ok) return v.errors?.[0]?.message || '实体未通过领域校验';
  if (entity === 'visit' && data.rating !== undefined && data.rating !== null) {
    const r = RatingSchema.safeParse(data.rating);
    if (!r.success) return 'Visit 评分 rating 格式不合法（0–5 或维度分对象）';
  }
  return '';
}

export function registerSyncRoutes(app, { db, tx }) {
  const readRow = (entity, ownerId, id) => db.prepare(`SELECT * FROM ${TABLES[entity]} WHERE owner_id = ? AND id = ?`).get(ownerId, id);
  const maxCursorFor = (userId) => Number(db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM change_seq WHERE user_id = ?').get(userId).m || 0);

  app.post('/api/v1/sync/push', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    if (req.body && Number(req.body.clientSchemaVersion) > SYNC_SCHEMA_VERSION) {
      return reply.code(409).send({ error: '客户端版本高于服务端，请刷新页面升级后再同步', code: 'schema-mismatch', serverSchemaVersion: SYNC_SCHEMA_VERSION });
    }
    const body = parseZod(SyncPushBodySchema, req.body, reply);
    if (!body) return;

    const userId = req.user.id;

    const results = tx(() => {
      // 幂等表有界清理（防长年累积）：超过阈值时清理 90 天前的记录
      const pCount = Number(db.prepare('SELECT COUNT(*) AS c FROM processed_mutations').get().c);
      if (pCount > MAX_PROCESSED_ROWS) {
        db.prepare('DELETE FROM processed_mutations WHERE created_at_ms < ?').run(Date.now() - 90 * 86400 * 1000);
      }

      const out = [];
      const recordMutation = (m, result) => {
        db.prepare('INSERT OR REPLACE INTO processed_mutations(owner_id, mutation_id, result_json, created_at_ms) VALUES(?, ?, ?, ?)')
          .run(userId, m.mutationId, JSON.stringify(result), Date.now());
        out.push(result);
      };
      const logChange = (entity, id, at) => {
        db.prepare('INSERT INTO change_seq(entity, entity_id, user_id, created_at_ms) VALUES(?, ?, ?, ?)').run(entity, id, userId, at);
      };

      for (const m of body.mutations) {
        const prev = db.prepare('SELECT result_json FROM processed_mutations WHERE owner_id = ? AND mutation_id = ?').get(userId, m.mutationId);
        if (prev) {
          try { out.push(JSON.parse(prev.result_json)); continue; } catch { /* 损坏则重算 */ }
        }

        const row = readRow(m.entity, userId, m.id);
        const table = TABLES[m.entity];

        if (m.op === 'delete') {
          if (!row) {
            recordMutation(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'applied', revision: 0 });
            continue;
          }
          if (Number(m.baseRevision) !== row.revision) {
            recordMutation(m, {
              mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'conflict',
              revision: row.revision, serverData: rowToDto(m.entity, row),
            });
            continue;
          }
          if (row.deleted_at) {
            recordMutation(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'applied', revision: row.revision });
            continue;
          }
          const at = Date.now();
          const rev = row.revision + 1;
          db.prepare(`UPDATE ${table} SET deleted_at = ?, revision = ?, updated_at_ms = ? WHERE owner_id = ? AND id = ?`)
            .run(at, rev, at, userId, m.id);
          logChange(m.entity, m.id, at);
          recordMutation(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'applied', revision: rev });
          continue;
        }

        // op === 'upsert'
        const data = m.data;
        const errMsg = validateEntityData(m.entity, data, m.id);
        if (errMsg) {
          recordMutation(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'rejected', revision: row ? row.revision : 0, error: errMsg });
          continue;
        }
        if (row && Number(m.baseRevision) !== row.revision) {
          recordMutation(m, {
            mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'conflict',
            revision: row.revision, serverData: rowToDto(m.entity, row),
          });
          continue;
        }

        const now = Date.now();
        const rev = row ? row.revision + 1 : 1;
        const createdMs = row ? row.created_at_ms : now;
        if (m.entity === 'trip') {
          const rawVis = m.visibility || data.visibility;
          const visibility = ['public', 'private'].includes(rawVis) ? rawVis : (row ? row.visibility : 'private');
          const clean = cleanDataForStore({ ...data, visibility });
          const json = JSON.stringify(clean);
          if (row) {
            db.prepare('UPDATE trips SET visibility=?, data_json=?, deleted_at=NULL, revision=?, updated_at_ms=? WHERE owner_id=? AND id=?')
              .run(visibility, json, rev, now, userId, m.id);
          } else {
            db.prepare('INSERT INTO trips(id, owner_id, visibility, data_json, deleted_at, revision, created_at_ms, updated_at_ms) VALUES(?,?,?,?,NULL,?,?,?)')
              .run(m.id, userId, visibility, json, rev, createdMs, now);
          }
        } else {
          const clean = cleanDataForStore(data);
          const json = JSON.stringify(clean);
          if (row) {
            db.prepare('UPDATE visits SET place_id=?, trip_id=?, data_json=?, deleted_at=NULL, revision=?, updated_at_ms=? WHERE owner_id=? AND id=?')
              .run(String(clean.placeId || ''), clean.tripId || null, json, rev, now, userId, m.id);
          } else {
            db.prepare('INSERT INTO visits(id, owner_id, place_id, trip_id, data_json, deleted_at, revision, created_at_ms, updated_at_ms) VALUES(?,?,?,?,?,NULL,?,?,?)')
              .run(m.id, userId, String(clean.placeId || ''), clean.tripId || null, json, rev, createdMs, now);
          }
        }
        logChange(m.entity, m.id, now);
        recordMutation(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'applied', revision: rev });
      }
      return out;
    });

    return {
      results,
      cursor: maxCursorFor(userId),
      serverTimeMs: Date.now(),
      serverSchemaVersion: SYNC_SCHEMA_VERSION,
    };
  });

  app.get('/api/v1/sync/pull', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const cursor = Math.max(0, Math.trunc(Number(req.query?.cursor) || 0));
    const limit = Math.max(1, Math.min(500, Math.trunc(Number(req.query?.limit) || 200)));

    const raw = db.prepare('SELECT seq, entity, entity_id FROM change_seq WHERE user_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?')
      .all(req.user.id, cursor, limit + 1);
    const hasMore = raw.length > limit;
    const page = raw.slice(0, limit);
    const nextCursor = page.length ? page[page.length - 1].seq : cursor;

    // 同一实体在一页内多次变更只下发最新快照（游标仍按 seq 推进，不丢任何后续变更）
    const byEntity = new Map();
    for (const r of page) byEntity.set(`${r.entity}:${r.entity_id}`, r);
    const items = [...byEntity.values()].sort((a, b) => a.seq - b.seq);

    const changes = items.map((it) => {
      const row = readRow(it.entity, req.user.id, it.entity_id);
      if (!row) {
        return { seq: it.seq, entity: it.entity, id: it.entity_id, revision: 0, deletedAt: Date.now(), data: null };
      }
      return {
        seq: it.seq,
        entity: it.entity,
        id: row.id,
        revision: row.revision,
        deletedAt: row.deleted_at || null,
        data: rowToDto(it.entity, row),
      };
    });

    return {
      changes,
      nextCursor,
      hasMore,
      serverTimeMs: Date.now(),
      serverSchemaVersion: SYNC_SCHEMA_VERSION,
    };
  });
}
