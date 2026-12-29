// SyncCore 服务端同步内核（纯服务层，无 Fastify 依赖；单事务写实体表 + sync_ops + processed_mutations）
// 核心不变量：
//  1) 单一写入内核与单一变更流水 sync_ops：/api/v1/sync/v2/* 与过渡期旧 URL 都调同一个 core，绝不写两套流水；
//  2) mutationId 按 (owner_id, mutation_id) 幂等：重放直接回放首次结果，不重复写、不涨 revision、不插 sync_ops；
//  3) baseRevision 乐观锁：row 存在且 baseRevision !== row.revision → conflict 并携带最新 serverData，绝不静默覆盖；
//  4) 内容未变快路径：upsert 计算出的最终存储内容与现有完全一致且未软删 → 直接 applied 当前 revision，
//     不 bump revision、不写 sync_ops（根治多端互相同步回声导致的 revision 无限自增与流水膨胀）；
//  5) 软删墓碑只写 deleted_at + revision+1 + sync_ops；pull 按单调 seq 推进，同实体页内合并只下发最新快照，
//     nextCursor 始终取「本页原始流水最后一行的 seq」推进，绝不因去重合并跳过 seq；
//  6) entity_type 由 EntityAdapter 注册表在应用层校验：未注册类型单条返回 rejected，不影响同批其它合法实体。

import { createBaseRevisionAdapters, createEntityRegistry } from './adapters.js';
import { SYNC_SCHEMA_VERSION } from '../../src/domain/contracts/sync-v2.js';

const MAX_PROCESSED_ROWS = 50_000;
const PROCESSED_RETENTION_MS = 90 * 24 * 3600 * 1000;

export function createSyncCore({ db, tx, adapters = createBaseRevisionAdapters(), now = () => Date.now() }) {
  const registry = createEntityRegistry(adapters);

  // 为每个 adapter 一次性预编译 SQL（表名/列名全部来自服务端硬编码白名单）
  const compiled = new Map();
  for (const a of registry.list()) {
    const cols = a.columnNames || [];
    const colSet = cols.length ? `${cols.join(', ')}, ` : '';
    const colPh = cols.length ? `${cols.map(() => '?').join(', ')}, ` : '';
    const colUpdate = cols.length ? `${cols.map((c) => `${c}=?`).join(', ')}, ` : '';
    compiled.set(a.entityType, {
      select: db.prepare(`SELECT * FROM ${a.table} WHERE owner_id = ? AND id = ?`),
      insertUpsert: db.prepare(`INSERT INTO ${a.table} (owner_id, id, ${colSet}data_json, revision, deleted_at, created_at_ms, updated_at_ms) VALUES (?, ?, ${colPh}?, ?, NULL, ?, ?)`),
      updateUpsert: db.prepare(`UPDATE ${a.table} SET ${colUpdate}data_json = ?, deleted_at = NULL, revision = ?, updated_at_ms = ? WHERE owner_id = ? AND id = ?`),
      deleteRow: db.prepare(`UPDATE ${a.table} SET deleted_at = ?, revision = ?, updated_at_ms = ? WHERE owner_id = ? AND id = ?`),
    });
  }

  const stmt = {
    findProcessed: db.prepare('SELECT result_json FROM processed_mutations WHERE owner_id = ? AND mutation_id = ?'),
    putProcessed: db.prepare('INSERT OR REPLACE INTO processed_mutations(owner_id, mutation_id, result_json, created_at_ms) VALUES (?, ?, ?, ?)'),
    insertOp: db.prepare('INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)'),
    maxSeq: db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM sync_ops WHERE user_id = ?'),
    pullPage: db.prepare('SELECT seq, entity_type, entity_id, op FROM sync_ops WHERE user_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?'),
  };

  function maxCursorFor(userId) {
    return Number(stmt.maxSeq.get(userId)?.m || 0);
  }

  function push(userId, body) {
    const nowMs = now();
    return tx(() => {
      const pCount = Number(db.prepare('SELECT COUNT(*) AS c FROM processed_mutations').get().c);
      if (pCount > MAX_PROCESSED_ROWS) {
        db.prepare('DELETE FROM processed_mutations WHERE created_at_ms < ?').run(nowMs - PROCESSED_RETENTION_MS);
      }

      const out = [];
      const recordResult = (m, result) => {
        const cleanResult = { ...result };
        // 结果幂等缓存：applied/conflict/rejected 均按首次结果回放，重放绝不产生第二次副作用
        stmt.putProcessed.run(userId, m.mutationId, JSON.stringify(cleanResult), nowMs);
        out.push(cleanResult);
      };

      for (const m of body.mutations) {
        const prev = stmt.findProcessed.get(userId, m.mutationId);
        if (prev) {
          try { out.push(JSON.parse(prev.result_json)); continue; } catch { /* 损坏则按新事务重算 */ }
        }

        const adapter = registry.get(m.entity);
        if (!adapter) {
          recordResult(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'rejected', revision: 0, error: `未注册的实体类型：${m.entity}` });
          continue;
        }

        const c = compiled.get(adapter.entityType);
        if (adapter.singleton && m.id !== (adapter.singletonId || 'self')) {
          recordResult(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'rejected', revision: 0, error: `单例实体 id 必须为 ${adapter.singletonId || 'self'}` });
          continue;
        }

        const row = c.select.get(userId, m.id);

        if (m.op === 'delete') {
          if (!row) {
            recordResult(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'delete', status: 'applied', revision: 0 });
            continue;
          }
          if (Number(m.baseRevision) !== row.revision) {
            recordResult(m, {
              mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'delete', status: 'conflict',
              revision: row.revision, serverData: adapter.toDto(row),
            });
            continue;
          }
          if (row.deleted_at) {
            recordResult(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'delete', status: 'applied', revision: row.revision });
            continue;
          }
          const rev = row.revision + 1;
          c.deleteRow.run(nowMs, rev, nowMs, userId, m.id);
          stmt.insertOp.run(userId, adapter.entityType, m.id, 'delete', rev, nowMs);
          recordResult(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'delete', status: 'applied', revision: rev });
          continue;
        }

        // op === 'upsert'
        const errMsg = adapter.validate(m.data, m.id);
        if (errMsg) {
          recordResult(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'rejected', revision: row ? row.revision : 0, error: errMsg });
          continue;
        }

        const isFieldMerge = typeof adapter.mergeData === 'function';
        if (!isFieldMerge && row && Number(m.baseRevision) !== row.revision) {
          recordResult(m, {
            mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'conflict',
            revision: row.revision, serverData: adapter.toDto(row),
          });
          continue;
        }

        const sourceData = isFieldMerge
          ? adapter.mergeData(row && !row.deleted_at ? adapter.toDto(row) : null, m.data, nowMs)
          : m.data;
        const clean = adapter.cleanData(sourceData, { visibility: m.visibility, existingRow: row });
        const json = JSON.stringify(clean);
        const extraCols = adapter.columnValues(clean, adapter.resolveContext ? adapter.resolveContext(clean, { visibility: m.visibility, existingRow: row }) : {});
        const visUnchanged = !('visibility' in clean) || !row || row.visibility === clean.visibility;

        // 内容未变快路径：同 revision 直接成功，不制造新 revision / 新流水 / 更新 updated_at_ms（防多端回声自激）
        if (row && !row.deleted_at && row.data_json === json && visUnchanged) {
          recordResult(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'upsert', status: 'applied', revision: row.revision, unchanged: true });
          continue;
        }

        const rev = row ? row.revision + 1 : 1;
        const createdMs = row ? row.created_at_ms : nowMs;
        if (row) {
          c.updateUpsert.run(...extraCols, json, rev, nowMs, userId, m.id);
        } else {
          c.insertUpsert.run(userId, m.id, ...extraCols, json, rev, createdMs, nowMs);
        }
        stmt.insertOp.run(userId, adapter.entityType, m.id, 'upsert', rev, nowMs);
        recordResult(m, { mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'upsert', status: 'applied', revision: rev });
      }

      return {
        results: out,
        cursor: maxCursorFor(userId), // 仅作兼容统计字段；客户端 pull 游标只能由 pull 的 nextCursor 推进
        serverTimeMs: nowMs,
        serverSchemaVersion: SYNC_SCHEMA_VERSION,
      };
    });
  }

  function pull(userId, { cursor = 0, limit = 200 } = {}) {
    const cur = Math.max(0, Math.trunc(Number(cursor) || 0));
    const lim = Math.max(1, Math.min(500, Math.trunc(Number(limit) || 200)));

    return tx(() => {
      const raw = stmt.pullPage.all(userId, cur, lim + 1);
      const hasMore = raw.length > lim;
      const page = raw.slice(0, lim);
      // 游标取本页原始流水最后一行 seq：即使后面按实体去重合并，也绝不会跨过未下发的流水序号
      const nextCursor = page.length ? page[page.length - 1].seq : cur;

      const byEntity = new Map();
      for (const r of page) byEntity.set(`${r.entity_type}\u0000${r.entity_id}`, r);
      const latestOps = [...byEntity.values()].sort((a, b) => a.seq - b.seq);

      const changes = [];
      for (const it of latestOps) {
        const adapter = registry.get(it.entity_type);
        if (!adapter) continue; // 注册表已下线某历史类型时安全跳过（游标仍推进）
        const c = compiled.get(adapter.entityType);
        const row = c.select.get(userId, it.entity_id);
        if (!row) {
          changes.push({ seq: it.seq, entity: it.entity_type, id: it.entity_id, op: 'delete', revision: 0, deletedAt: now(), data: null });
          continue;
        }
        changes.push({
          seq: it.seq,
          entity: it.entity_type,
          id: row.id,
          op: row.deleted_at ? 'delete' : 'upsert',
          revision: row.revision,
          deletedAt: row.deleted_at || null,
          data: adapter.toDto(row),
        });
      }

      return {
        changes,
        nextCursor,
        hasMore,
        serverTimeMs: Date.now(),
        serverSchemaVersion: SYNC_SCHEMA_VERSION,
      };
    });
  }

  // 单实体服务端权威快照（只读，严格 owner_id 隔离；供客户端 Discard/保留服务端精确回滚，不依赖游标流水）
  function getEntity(userId, entityType, entityId) {
    const adapter = registry.get(entityType);
    if (!adapter || !entityId) return null;
    const c = compiled.get(adapter.entityType);
    const row = c.select.get(userId, String(entityId));
    if (!row) return null;
    return {
      entity: adapter.entityType,
      id: row.id,
      op: row.deleted_at ? 'delete' : 'upsert',
      revision: row.revision,
      deletedAt: row.deleted_at || null,
      data: adapter.toDto(row),
    };
  }

  return { push, pull, getEntity, registry };
}
