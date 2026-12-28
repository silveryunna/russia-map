// Outbox 离线队列（持久化在当前用户的 IndexedDB 分区库 'outbox' 表）
// 铁律：
//  - 同一 entityKey 严格 FIFO（队首未成功前后续同实体变更不抢跑；队首 failed/conflict 时同实体后续挂起，异实体照跑）；
//  - 同实体在「尚未发出过」（attempts===0）时合并多次本地修改为最新快照（省流量）；一旦已经发出过（attempts>0），
//    合并新快照必须生成新 mutationId，否则服务端幂等表会把旧 mutationId 的缓存结果回放而丢掉新内容；
//  - 网络超时重发沿用原 mutationId（服务端幂等回放防双写）；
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
 * 选出下一轮可并行执行的队首批次：每个 entityKey 只看「最老的一条活跃队列项」
 * （pending/retrying/inflight/failed/conflict 都算占住队首）。只有最老项是 pending/retrying 且已到期时才入选，
 * 因此不同 entityKey 互不阻塞，同 entityKey 绝不越序。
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

  async function enqueue({ entity, entityId, op, data = null, visibility, baseRevision = 0, clientSchemaVersion = SYNC_SCHEMA_VERSION }) {
    return withLock(async () => {
      const items = await store.listOutbox();
      const key = entityKeyOf(entity, entityId);
      const t = now();
      // 合并尚未进入在飞状态的 pending/retrying 项（failed/conflict 保留状态等用户处理；若队首 failed/conflict 且本次为其同实体新修改，合并进该项快照并保留原状态提示用户）
      let target = [...items].reverse().find((i) => i.entityKey === key && (i.status === 'pending' || i.status === 'retrying'));

      if (target) {
        const nextData = data === undefined ? null : JSON.parse(JSON.stringify(data ?? null));
        const nextVis = visibility || target.visibility;
        // 内容未变的重复通知（跨标签页/多 store 包装器重复触发）直接返回，不制造重复队列项或重置计数
        if (target.op === op && JSON.stringify(target.data ?? null) === JSON.stringify(nextData) && target.visibility === nextVis) {
          return target;
        }
        const alreadySent = (target.attempts || 0) > 0;
        target.op = op;
        target.data = nextData;
        if (nextVis) target.visibility = nextVis;
        target.baseRevision = Number.isInteger(target.baseRevision) ? target.baseRevision : baseRevision;
        target.clientSchemaVersion = clientSchemaVersion;
        if (alreadySent) {
          target.mutationId = newMutationId();
          target.attempts = 0; // 新变更重来计数，但下次发送即会带上新 baseRevision（若前次已在服务端落地，冲突机制会安全接住）
        }
        target.updatedAt = t;
        await store.putOutboxRecord(target);
        return target;
      }

      const maxOrder = items.reduce((m, x) => Math.max(m, Number(x.orderSeq) || 0), 0);
      const rec = {
        id: newMutationId(),
        entityKey: key,
        mutationId: newMutationId(),
        entity,
        entityId,
        op,
        baseRevision: Number.isInteger(baseRevision) ? baseRevision : 0,
        data: data === undefined ? null : JSON.parse(JSON.stringify(data ?? null)),
        ...(visibility ? { visibility } : {}),
        clientSchemaVersion,
        status: 'pending',
        attempts: 0,
        nextAttemptAt: 0,
        lastError: '',
        serverData: null,
        serverRevision: 0,
        createdAt: t,
        updatedAt: t,
        orderSeq: maxOrder + 1,
      };
      await store.putOutboxRecord(rec);
      return rec;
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
