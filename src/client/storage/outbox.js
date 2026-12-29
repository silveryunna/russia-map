// Outbox 离线队列与纯合并规则
// 两种使用方式共用**同一份合并纯函数 planOutboxEnqueue**（绝不写两份合并逻辑）：
//  1) 本地主库业务写时：在 store 的同一个 IndexedDB 事务内调用 planOutboxEnqueue（见 trip-store.js enqueueOutboxInTx），
//     业务记录与 Outbox 记录同事务提交或同事务回滚（废除异步 bridge 窗口）；
//  2) 手动/离线短评队列操作：createOutboxQueue(store) 包装（带串行 promise 锁）。
// 铁律：
//  - 同一 entityKey 严格 FIFO（队首 failed/conflict/inflight 时同实体后续挂起，异实体照跑）；
//  - 同实体在「尚未发出过」（attempts===0）时合并为最新快照保留 mutationId；已发出过（attempts>0）合并新内容换新 mutationId、attempts 归 0、
//    status 回 pending、nextAttemptAt=0（新内容立即具备发送资格），防止服务端幂等表回放旧结果；
//  - 每条携带 clientSchemaVersion，服务端高版本闸 409 schema-mismatch 时转 blocked 不硬写。

import { SYNC_SCHEMA_VERSION } from '../../domain/sync-constants.js';

export const MAX_OUTBOX_ATTEMPTS = 8;
export const OUTBOX_BACKOFF_BASE_MS = 30_000; // 30s 起步
export const OUTBOX_BACKOFF_CAP_MS = 2 * 60 * 60 * 1000; // 上限 2 小时

export const entityKeyOf = (entity, entityId) => `${entity}:${entityId}`;

export function newMutationId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function nextBackoffMs(attempts, baseMs = OUTBOX_BACKOFF_BASE_MS, capMs = OUTBOX_BACKOFF_CAP_MS) {
  const n = Math.max(1, Number(attempts) || 1);
  return Math.min(capMs, baseMs * Math.pow(2, n - 1));
}

/**
 * 纯函数（同步、零 IO、不修改入参）：计算一次入队在该实体当前 outbox 行集上的结果。
 * @returns {{ changed: boolean, row: object }} changed=false 表示内容完全相同无需写；否则 row 为需 upsert 的单行记录
 */
export function planOutboxEnqueue(rowsForKey, incoming, { now = Date.now(), maxOrderSeq = 0, mutationIdFn = newMutationId } = {}) {
  const { entity, entityId, op, data = null, visibility, baseRevision = 0, clientSchemaVersion = SYNC_SCHEMA_VERSION } = incoming;
  const nextData = data === undefined ? null : JSON.parse(JSON.stringify(data ?? null));
  const items = (Array.isArray(rowsForKey) ? rowsForKey : [])
    .filter((r) => r && r.entityKey === entityKeyOf(entity, entityId))
    .sort((a, b) => (b.orderSeq || 0) - (a.orderSeq || 0));

  // 找最新一条尚未在飞的 pending/retrying 行合并（inflight 在飞不可改，failed/conflict 队首保护也不改）
  const target = items.find((i) => i.status === 'pending' || i.status === 'retrying');
  if (target) {
    const nextVis = visibility || target.visibility;
    if (target.op === op && JSON.stringify(target.data ?? null) === JSON.stringify(nextData) && target.visibility === nextVis) {
      return { changed: false, row: target };
    }
    const nextRow = { ...target };
    const alreadySent = (nextRow.attempts || 0) > 0;
    nextRow.op = op;
    nextRow.data = nextData;
    if (nextVis) nextRow.visibility = nextVis;
    nextRow.baseRevision = Number.isInteger(nextRow.baseRevision) ? nextRow.baseRevision : baseRevision;
    nextRow.clientSchemaVersion = clientSchemaVersion;
    if (alreadySent) {
      nextRow.mutationId = mutationIdFn();
      nextRow.attempts = 0;
      nextRow.status = 'pending';
      nextRow.nextAttemptAt = 0;
    }
    nextRow.updatedAt = now;
    return { changed: true, row: nextRow };
  }

  const maxOrder = Math.max(maxOrderSeq, ...items.map((x) => Number(x.orderSeq) || 0));
  const rec = {
    id: mutationIdFn(),
    entityKey: entityKeyOf(entity, entityId),
    mutationId: mutationIdFn(),
    entity,
    entityId,
    op,
    baseRevision: Number.isInteger(baseRevision) ? baseRevision : 0,
    data: nextData,
    ...(visibility ? { visibility } : {}),
    clientSchemaVersion,
    status: 'pending',
    attempts: 0,
    nextAttemptAt: 0,
    lastError: '',
    serverData: null,
    serverRevision: 0,
    createdAt: now,
    updatedAt: now,
    orderSeq: maxOrder + 1,
  };
  return { changed: true, row: rec };
}

/**
 * 选出下一轮可并行执行的队首批次：每个 entityKey 只看「最老的一条活跃队列项」
 */
export function pickNextBatch(items, now, chainLimit = 4) {
  const ACTIVE = new Set(['pending', 'retrying', 'inflight', 'failed', 'conflict']);
  const headByKey = new Map();
  const sorted = [...(Array.isArray(items) ? items : [])].sort((a, b) => (a.orderSeq || 0) - (b.orderSeq || 0));
  for (const it of sorted) {
    if (!it || !ACTIVE.has(it.status)) continue;
    if (!headByKey.has(it.entityKey)) headByKey.set(it.entityKey, it);
  }
  const out = [];
  for (const it of headByKey.values()) {
    if (it.status !== 'pending' && it.status !== 'retrying') continue;
    if (Number(it.nextAttemptAt || 0) > now) continue;
    out.push(it);
    if (out.length >= chainLimit) break;
  }
  return out.sort((a, b) => (a.orderSeq || 0) - (b.orderSeq || 0));
}

export function createOutboxQueue(store, { now = () => Date.now() } = {}) {
  let lock = Promise.resolve();
  const withLock = (fn) => {
    const p = lock.then(fn, fn);
    lock = p.catch(() => {});
    return p;
  };

  // 页面刷新/崩溃恢复：把上次遗留的 inflight 还原为 pending（mutationId 不变，重发安全）
  async function recoverInflight() {
    return withLock(async () => {
      const items = await store.listOutbox();
      const stuck = items.filter((i) => i.status === 'inflight');
      for (const i of stuck) {
        i.status = 'pending';
        i.updatedAt = now();
      }
      if (stuck.length) await store.putOutboxRecords(stuck);
      return stuck.length;
    });
  }

  async function enqueue(input) {
    return withLock(async () => {
      const all = await store.listOutbox();
      const maxOrderSeq = all.reduce((m, x) => Math.max(m, Number(x.orderSeq) || 0), 0);
      const plan = planOutboxEnqueue(all, input, { now: now(), maxOrderSeq });
      if (plan.changed) await store.putOutboxRecord(plan.row);
      return plan.row;
    });
  }

  async function list() {
    return store.listOutbox();
  }

  async function patch(id, patchObj) {
    return withLock(async () => {
      const all = await store.listOutbox();
      const cur = all.find((x) => x.id === id);
      if (!cur) return null;
      const next = { ...cur, ...patchObj, updatedAt: now() };
      await store.putOutboxRecord(next);
      return next;
    });
  }

  async function patchMany(recs) {
    return withLock(async () => {
      if (!recs || !recs.length) return;
      const t = now();
      await store.putOutboxRecords(recs.map((r) => ({ ...r, updatedAt: t })));
    });
  }

  async function remove(id) {
    return withLock(async () => { await store.deleteOutboxRecord(id); });
  }

  async function removeMany(ids) {
    return withLock(async () => {
      for (const id of ids) await store.deleteOutboxRecord(id);
    });
  }

  return { enqueue, list, patch, patchMany, remove, removeMany, recoverInflight };
}
