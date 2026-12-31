// SyncCore 服务端同步内核（纯服务层，无 Fastify 依赖；单事务写实体表 + sync_ops + processed_mutations）
// 核心不变量：
//  1) 单一写入内核与单一变更流水 sync_ops：所有同步写入（/sync/v2/push、兼容旧 REST PUT 壳）都走同一 applySingle 内核，
//     绝不写两套流水导致跨版本/跨入口客户端互相漏拉；
//  2) mutationId 按 (owner_id, mutation_id) 幂等：重放直接回放首次结果，不重复写、不涨 revision、不插 sync_ops；
//  3) baseRevision 乐观锁（mergeData 型 adapter 默认 fieldMerge 免冲突，兼容旧 REST 壳可传 checkBaseRevisionForMerge:true 保留 409 语义）；
//  4) 内容未变快路径（stableStringify 键序无关比较）：结果与现有完全一致且未软删 → 直接 applied 当前 revision，不 bump revision 不写流水；
//     fieldMerge 型 upsert 在 applied 结果里附 serverData（合并后的服务端最新快照），客户端 push 后即可本地收敛；
//  5) 软删墓碑只写 deleted_at + revision+1 + sync_ops；pull 按单调 seq 推进，同实体页内合并只下发最新快照，
//     nextCursor 始终取「本页原始流水最后一行的 seq」推进，绝不因去重合并跳过 seq；
//  6) entity_type 由 EntityAdapter 注册表在应用层校验：未注册类型单条返回 rejected，不影响同批其它合法实体。

import { createDefaultSyncAdapters, createEntityRegistry } from './adapters.js';
import { SYNC_SCHEMA_VERSION } from '../contracts/sync-v2.js';

const MAX_PROCESSED_ROWS = 50_000;
const PROCESSED_RETENTION_MS = 90 * 24 * 3600 * 1000;

function parseRowJson(row) {
  try { return JSON.parse(row.data_json) || {}; } catch { return {}; }
}

const stableStringify = (value) => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
};

export function createSyncCore({ db, tx, adapters = null, now = () => Date.now() }) {
  const adapterList = adapters || createDefaultSyncAdapters(db);
  const registry = createEntityRegistry(adapterList);

  // 为每个 adapter 构建统一存储操作接口（默认走预编译通用 SQL；自定义 adapter.storage 可适配结构化表/异构主键表）
  const compiled = new Map();
  for (const a of registry.list()) {
    if (a.storage && typeof a.storage.select === 'function') {
      compiled.set(a.entityType, {
        custom: true,
        select: (ownerId, id) => a.storage.select(ownerId, id),
        upsert: (args) => a.storage.upsert(args),
        softDelete: (args) => a.storage.softDelete(args),
        rowClean: (row) => a.storage.rowClean(row),
      });
      continue;
    }
    const cols = a.columnNames || [];
    const colSet = cols.length ? `${cols.join(', ')}, ` : '';
    const colPh = cols.length ? `${cols.map(() => '?').join(', ')}, ` : '';
    const colUpdate = cols.length ? `${cols.map((c) => `${c}=?`).join(', ')}, ` : '';
    const sInsert = db.prepare(`INSERT INTO ${a.table} (owner_id, id, ${colSet}data_json, revision, deleted_at, created_at_ms, updated_at_ms) VALUES (?, ?, ${colPh}?, ?, NULL, ?, ?)`);
    const sUpdate = db.prepare(`UPDATE ${a.table} SET ${colUpdate}data_json = ?, deleted_at = NULL, revision = ?, updated_at_ms = ? WHERE owner_id = ? AND id = ?`);
    const sDelete = db.prepare(`UPDATE ${a.table} SET deleted_at = ?, revision = ?, updated_at_ms = ? WHERE owner_id = ? AND id = ?`);
    const sSelect = db.prepare(`SELECT * FROM ${a.table} WHERE owner_id = ? AND id = ?`);
    compiled.set(a.entityType, {
      custom: false,
      select: (ownerId, id) => sSelect.get(ownerId, id),
      upsert: ({ row, clean, extraCols, json, rev, createdMs, nowMs, ownerId, id }) => {
        if (row) sUpdate.run(...extraCols, json, rev, nowMs, ownerId, id);
        else sInsert.run(ownerId, id, ...extraCols, json, rev, createdMs, nowMs);
      },
      softDelete: ({ rev, nowMs, ownerId, id }) => sDelete.run(nowMs, rev, nowMs, ownerId, id),
      rowClean: (row) => parseRowJson(row),
    });
  }

  const stmt = {
    findProcessed: db.prepare('SELECT result_json FROM processed_mutations WHERE owner_id = ? AND mutation_id = ?'),
    putProcessed: db.prepare('INSERT OR REPLACE INTO processed_mutations(owner_id, mutation_id, result_json, created_at_ms) VALUES (?, ?, ?, ?)'),
    insertOp: db.prepare('INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)'),
    maxSeq: db.prepare('SELECT COALESCE(MAX(seq), 0) AS m FROM sync_ops WHERE user_id = ?'),
    pullPage: db.prepare('SELECT seq, entity_type, entity_id, op, revision FROM sync_ops WHERE user_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?'),
  };

  function maxCursorFor(userId) {
    return Number(stmt.maxSeq.get(userId)?.m || 0);
  }

  /** 单条变更核心应用（必须在 tx() 同步事务内调用）：写实体存储 + 写 sync_ops，返回单条结果（不写 processed_mutations） */
  function applySingle(userId, m, { nowMs = now(), checkBaseRevisionForMerge = false } = {}) {
    const adapter = registry.get(m.entity);
    if (!adapter) return { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'rejected', revision: 0, error: `未注册的实体类型：${m.entity}` };

    // 供 adapter 的 afterSoftDeleteInTx 等同步钩子递归软删其它实体：走标准 delete 分支（c.softDelete + sync_ops 'delete' 流水），
    // 天然在同一 tx 内、天然发同步墓碑；目标已软删或不存在时返回 null 天然幂等防环
    function softDeleteEntity(entityType, targetId) {
      const ad = registry.get(entityType);
      const rowNow = ad ? compiled.get(entityType).select(userId, targetId) : null;
      if (!rowNow || rowNow.deleted_at) return null;
      return applySingle(userId, { entity: entityType, id: targetId, op: 'delete', baseRevision: rowNow.revision, data: null }, { nowMs });
    }

    const c = compiled.get(adapter.entityType);
    if (adapter.singleton && m.id !== (adapter.singletonId || 'self')) {
      return { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'rejected', revision: 0, error: `单例实体 id 必须为 ${adapter.singletonId || 'self'}` };
    }

    const row = c.select(userId, m.id);

    if (m.op === 'delete') {
      if (!row) return { mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'delete', status: 'applied', revision: 0 };
      if (Number(m.baseRevision) !== row.revision) {
        return {
          mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'delete', status: 'conflict',
          revision: row.revision, serverData: adapter.toDto(row),
        };
      }
      if (row.deleted_at) return { mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'delete', status: 'applied', revision: row.revision };
      const rev = row.revision + 1;
      c.softDelete({ ownerId: userId, id: m.id, rev, nowMs });
      stmt.insertOp.run(userId, adapter.entityType, m.id, 'delete', rev, nowMs);
      // 解耦钩子：adapter 可定义 afterSoftDeleteInTx 在同一事务内做关联清理（如 custom_place 解挂照片/级联软删评分），
      // 通用内核绝不硬编码任何业务表名；钩子异常直接冒泡使整个 push 事务回滚，绝不留下半删状态
      if (typeof adapter.afterSoftDeleteInTx === 'function') adapter.afterSoftDeleteInTx(userId, m.id, { nowMs, softDeleteEntity });
      return { mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'delete', status: 'applied', revision: rev };
    }

    // op === 'upsert'
    const errMsg = adapter.validate(m.data, m.id);
    if (errMsg) {
      return { mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'rejected', revision: row ? row.revision : 0, error: errMsg };
    }

    const isFieldMerge = typeof adapter.mergeData === 'function';
    const curRev = row ? row.revision : 0;
    if (!isFieldMerge || checkBaseRevisionForMerge) {
      const badRev = checkBaseRevisionForMerge ? curRev !== Number(m.baseRevision) : (row && Number(m.baseRevision) !== row.revision);
      if (badRev) {
        return {
          mutationId: m.mutationId, entity: m.entity, id: m.id, status: 'conflict',
          revision: curRev, serverData: adapter.toDto(row),
        };
      }
    }

    const sourceData = isFieldMerge
      ? adapter.mergeData(row && !row.deleted_at ? adapter.toDto(row) : null, m.data, nowMs)
      : m.data;
    const clean = adapter.cleanData(sourceData, { visibility: m.visibility, existingRow: row });
    const json = JSON.stringify(clean);
    const ctx = adapter.resolveContext ? adapter.resolveContext(clean, { visibility: m.visibility, existingRow: row }) : {};
    const extraCols = adapter.columnValues ? adapter.columnValues(clean, ctx) : [];
    const visUnchanged = !('visibility' in clean) || !row || row.visibility === clean.visibility || adapter.ignoreVisibilityInRow;
    const unchanged = row && !row.deleted_at && visUnchanged && stableStringify(c.rowClean(row)) === stableStringify(clean);

    if (unchanged) {
      const base = { mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'upsert', status: 'applied', revision: row.revision, unchanged: true };
      if (isFieldMerge) base.serverData = adapter.toDto(row);
      return base;
    }

    const rev = row ? row.revision + 1 : 1;
    const createdMs = row ? row.created_at_ms : nowMs;
    c.upsert({ row, clean, raw: sourceData, extraCols, json, rev, createdMs, nowMs, ownerId: userId, id: m.id });
    stmt.insertOp.run(userId, adapter.entityType, m.id, 'upsert', rev, nowMs);
    const out = { mutationId: m.mutationId, entity: m.entity, id: m.id, op: 'upsert', status: 'applied', revision: rev };
    if (isFieldMerge) out.serverData = adapter.toDto(c.select(userId, m.id));
    return out;
  }

  function push(userId, body) {
    const nowMs = now();
    return tx(() => {
      const pCount = Number(db.prepare('SELECT COUNT(*) AS c FROM processed_mutations').get().c);
      if (pCount > MAX_PROCESSED_ROWS) {
        db.prepare('DELETE FROM processed_mutations WHERE created_at_ms < ?').run(nowMs - PROCESSED_RETENTION_MS);
      }

      const out = [];
      for (const m of body.mutations) {
        const prev = stmt.findProcessed.get(userId, m.mutationId);
        if (prev) {
          try { out.push(JSON.parse(prev.result_json)); continue; } catch { /* 损坏则按新事务重算 */ }
        }
        const result = applySingle(userId, m, { nowMs });
        stmt.putProcessed.run(userId, m.mutationId, JSON.stringify(result), nowMs);
        out.push(result);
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
      const nextCursor = page.length ? page[page.length - 1].seq : cur;

      const byEntity = new Map();
      for (const r of page) byEntity.set(`${r.entity_type}\u0000${r.entity_id}`, r);
      const latestOps = [...byEntity.values()].sort((a, b) => a.seq - b.seq);

      const changes = [];
      for (const it of latestOps) {
        const adapter = registry.get(it.entity_type);
        if (!adapter) continue;
        const c = compiled.get(adapter.entityType);
        const row = c.select(userId, it.entity_id);
        if (!row) {
          changes.push({ seq: it.seq, entity: it.entity_type, id: it.entity_id, op: 'delete', revision: it.revision || 0, deletedAt: now(), data: null });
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
    const row = c.select(userId, String(entityId));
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

  return { push, pull, getEntity, applySingle, registry };
}
