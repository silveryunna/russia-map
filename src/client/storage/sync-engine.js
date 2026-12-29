// 统一同步调度器（SyncCore 客户端引擎）：唯一 Outbox 调度 + /sync/v2/push|pull + 离线短评队列 + 冲突/失败处置 + 状态订阅。
// P1.2 架构不变量：
//  1) 废除「store 写库 → BroadcastChannel/subscribe 异步桥补 Outbox」机制：成员库业务写在 store 内与 Outbox 同事务提交，
//     本引擎只读/调度同一个 outbox 表（不再有 bridge 参数、不再有第二条入队路径）；
//  2) 实体类型：trip / visit / leg 走服务端 SyncCore（/api/v1/sync/v2/push|pull），moment 走帖子幂等端点 —— 但仍共用一个 Outbox 表、
//     一个调度器、一个同步胶囊与冲突面板（Prefs/分类/Track 元数据在 P1.3 接入同一调度器）；
//  3) 拉取游标只由 /sync/v2/pull 的 nextCursor 推进（键名 'sync:v2:cursor'，绝不复用旧 change_seq 游标防跨表 seq 编号错位），
//     且必须等 store.applyRemoteChanges 成功落库之后才写游标（若落库失败游标不动，下轮重拉幂等收敛，绝不先推游标丢数据）；
//  4) pull 覆盖保护：本地 Outbox 未决项的实体不被 pull 覆盖；已 clean 的实体在 store 内做防回退保护；
//  5) Discard 与「保留服务端」不再只删队列（假丢弃/游标超前永久分歧根因），而是调 /sync/v2/entity 拉服务端当前权威快照
//     并 force 强制覆盖本地；离线或拉取失败时不删队列、不改本地并明确返回错误原因。
import {
  createOutboxQueue, pickNextBatch, nextBackoffMs, newMutationId, entityKeyOf,
  MAX_OUTBOX_ATTEMPTS, OUTBOX_BACKOFF_BASE_MS, OUTBOX_BACKOFF_CAP_MS,
} from './outbox.js';
import { SYNC_SCHEMA_VERSION } from '../../domain/sync-constants.js';
import { createSyncApi } from '../api/modules/sync.js';
import { createPostsApi } from '../api/modules/posts.js';

const ACTIVE_STATUSES = ['pending', 'inflight', 'retrying', 'failed', 'conflict', 'blocked'];
const SYNC_CURSOR_META_KEY = 'sync:v2:cursor'; // 与旧 change_seq 游标 'sync:cursor' 物理隔离，首次自动从 0 全量拉齐 sync_ops 流水

export function summarizeOutbox(items) {
  const list = Array.isArray(items) ? items : [];
  const count = (s) => list.filter((i) => i.status === s).length;
  return {
    total: list.filter((i) => ACTIVE_STATUSES.includes(i.status)).length,
    pending: list.filter((i) => i.status === 'pending').length,
    inflight: count('inflight'),
    retrying: list.filter((i) => i.status === 'retrying').length,
    waiting: list.filter((i) => i.status === 'pending' || i.status === 'retrying').length,
    failed: count('failed'),
    conflict: count('conflict'),
    blocked: count('blocked'),
  };
}

export function createSyncEngine({
  store,
  userId = '',
  api = createSyncApi(),
  postsApi = createPostsApi(),
  outbox = createOutboxQueue(store),
  now = () => Date.now(),
  onlineFn = () => (globalThis.navigator ? globalThis.navigator.onLine !== false : true),
  autoFlush = true,
  autoPullOnStart = true,
  debounceMs = 800,
  pollIntervalMs = 30_000,
  backoffBaseMs = OUTBOX_BACKOFF_BASE_MS,
  backoffCapMs = OUTBOX_BACKOFF_CAP_MS,
  maxAttempts = MAX_OUTBOX_ATTEMPTS,
  chainConcurrency = 4,
  clientSchemaVersion = SYNC_SCHEMA_VERSION,
  timerSet = (fn, ms) => setTimeout(fn, ms),
  timerClear = (id) => clearTimeout(id),
  eventTarget = typeof globalThis.window !== 'undefined' ? globalThis.window : null,
} = {}) {
  if (!store) throw new Error('createSyncEngine 需要 store');

  const listeners = new Set();
  let cachedItems = [];
  let running = false;
  let authRequired = false;
  let schemaBlocked = false;
  let lastSyncAt = 0;
  let lastError = '';
  let lastOnline = true;

  let started = false;
  let flushTimer = null;
  let retryTimer = null;
  let pollTimer = null;
  let runningPromise = null;
  let rerunRequested = false;

  async function refreshItemsAndEmit() {
    cachedItems = await outbox.list();
    const snap = getStatus();
    for (const fn of [...listeners]) {
      try { fn(snap); } catch { /* 监听者异常不影响引擎 */ }
    }
  }

  function getStatus() {
    const counts = summarizeOutbox(cachedItems);
    return {
      userId,
      online: lastOnline,
      running,
      authRequired,
      schemaBlocked,
      lastSyncAt,
      lastError,
      counts,
      pendingCount: counts.waiting + counts.inflight,
      failedCount: counts.failed,
      conflictCount: counts.conflict,
      blockedCount: counts.blocked,
    };
  }

  function subscribe(fn) {
    listeners.add(fn);
    try { fn(getStatus()); } catch { /* ignore */ }
    return () => listeners.delete(fn);
  }

  function getPendingMoments() {
    return cachedItems.filter((i) => i.entity === 'moment' && i.op === 'upsert');
  }

  function clearTimer(id) { if (id !== null && id !== undefined) timerClear(id); }

  function scheduleAutoRetry() {
    if (!autoFlush) return;
    clearTimer(retryTimer);
    retryTimer = null;
    const retryItems = cachedItems.filter((i) => (i.status === 'retrying' || i.status === 'pending') && i.nextAttemptAt > now());
    if (!retryItems.length) return;
    const nextAt = Math.min(...retryItems.map((i) => i.nextAttemptAt));
    retryTimer = timerSet(() => {
      retryTimer = null;
      if (onlineFn()) syncNow().catch(() => {});
    }, Math.max(50, nextAt - now()));
  }

  function scheduleFlush(delayMs = debounceMs) {
    refreshItemsAndEmit().catch(() => {});
    if (!autoFlush) return;
    if (!onlineFn()) return;
    clearTimer(flushTimer);
    flushTimer = timerSet(() => {
      flushTimer = null;
      syncNow().catch(() => {});
    }, Math.max(0, delayMs));
  }

  async function loadCursor() {
    return Number(await store.getMeta(SYNC_CURSOR_META_KEY)) || 0;
  }

  async function pull({ reset = false } = {}) {
    let cursor = reset ? 0 : await loadCursor();
    let pages = 0;
    let totalApplied = 0;
    do {
      const page = await api.pullChanges(cursor, 200);
      const obItems = await outbox.list();
      const busyKeys = new Set(obItems.map((i) => i.entityKey));
      const applicable = (page.changes || []).filter((c) => c && !busyKeys.has(entityKeyOf(c.entity, c.id)));
      if (applicable.length) {
        // 先落库成功（可能抛错中止）：只有落库成功后才推进持久化游标，绝不允许游标超前导致永久丢拉
        const r = await store.applyRemoteChanges(applicable);
        totalApplied += r.applied || 0;
      }
      cursor = Number(page.nextCursor) || cursor;
      await store.setMeta(SYNC_CURSOR_META_KEY, cursor);
      pages += 1;
      if (!page.hasMore) break;
    } while (pages < 200);
    return { ok: true, applied: totalApplied, cursor };
  }

  function toWireSync(i) {
    return {
      mutationId: i.mutationId,
      entity: i.entity,
      id: i.entityId,
      op: i.op,
      baseRevision: i.baseRevision || 0,
      ...(i.op === 'upsert' ? { data: i.data } : {}),
      ...(i.visibility ? { visibility: i.visibility } : {}),
    };
  }

  async function failItems(items, e, { allowBackoff = true } = {}) {
    const t = now();
    const toWrite = [];
    const statusCode = e && typeof e.status === 'number' ? e.status : 0;
    const retryableHttp = allowBackoff && (statusCode === 0 || statusCode === 408 || statusCode === 429 || statusCode >= 500);

    if (statusCode === 401) {
      authRequired = true;
      for (const it of items) toWrite.push({ ...it, status: 'pending' });
      await outbox.patchMany(toWrite);
      lastError = '登录已过期，重新登录后继续同步';
      return;
    }

    if (statusCode === 409 && e && e.code === 'schema-mismatch') {
      schemaBlocked = true;
      for (const it of items) {
        toWrite.push({ ...it, status: 'blocked', lastError: (e && e.message) || '客户端与服务端同步版本不兼容' });
      }
      await outbox.patchMany(toWrite);
      lastError = '同步协议版本不兼容：请刷新页面升级后再同步';
      return;
    }

    for (const it of items) {
      const nextAttempts = (it.attempts || 0) + 1;
      if (retryableHttp && nextAttempts < maxAttempts) {
        toWrite.push({
          ...it,
          status: 'retrying',
          attempts: nextAttempts,
          nextAttemptAt: t + nextBackoffMs(nextAttempts, backoffBaseMs, backoffCapMs),
          lastError: (e && e.message) || '网络异常',
        });
      } else {
        toWrite.push({
          ...it,
          status: 'failed',
          attempts: nextAttempts,
          lastError: (e && e.message) || '同步失败',
        });
      }
    }
    await outbox.patchMany(toWrite);
    lastError = (e && e.message) || '同步失败';
  }

  async function processMomentItem(item) {
    await outbox.patch(item.id, { status: 'inflight' });
    try {
      if (item.op === 'delete') await postsApi.deletePost(item.entityId);
      else await postsApi.createPost({ ...(item.data || {}), id: item.entityId, kind: 'moment' });
      await outbox.remove(item.id);
    } catch (e) {
      await failItems([item], e, { allowBackoff: true });
    }
  }

  async function flush() {
    if (schemaBlocked) { await refreshItemsAndEmit(); return { skipped: 'schema-blocked' }; }
    if (!onlineFn()) { lastOnline = false; await refreshItemsAndEmit(); return { offline: true }; }
    lastOnline = true;

    let rounds = 0;
    while (rounds < 200) {
      rounds++;
      const items = await outbox.list();
      const batch = pickNextBatch(items, now(), chainConcurrency);
      if (!batch.length) break;

      await outbox.patchMany(batch.map((b) => ({ ...b, status: 'inflight' })));
      await refreshItemsAndEmit();

      const syncBatch = batch.filter((b) => b.entity === 'trip' || b.entity === 'visit' || b.entity === 'leg');
      const momentBatch = batch.filter((b) => b.entity === 'moment');
      const tasks = momentBatch.map((m) => processMomentItem(m));

      if (syncBatch.length) {
        tasks.push((async () => {
          try {
            const res = await api.pushMutations(syncBatch.map(toWireSync), clientSchemaVersion);
            const byMid = new Map((res.results || []).map((r) => [r.mutationId, r]));
            const missing = [];
            for (const it of syncBatch) {
              const r = byMid.get(it.mutationId);
              if (!r) { missing.push(it); continue; }
              if (r.status === 'applied') {
                await outbox.remove(it.id);
                await store.setServerRevision(it.entity, it.entityId, r.revision);
                // 同实体后续未发送项继承新 serverRevision，避免无谓冲突
                const rest = await outbox.list();
                const toRebase = rest.filter((x) => x.entityKey === it.entityKey && (x.status === 'pending' || x.status === 'retrying'));
                for (const x of toRebase) x.baseRevision = r.revision;
                if (toRebase.length) await outbox.patchMany(toRebase);
              } else if (r.status === 'conflict') {
                await outbox.patch(it.id, {
                  status: 'conflict',
                  serverData: r.serverData || null,
                  serverRevision: r.revision,
                  lastError: '远端已有更新版本，请选择保留哪一份',
                });
              } else {
                await outbox.patch(it.id, {
                  status: 'failed',
                  attempts: maxAttempts,
                  lastError: r.error || '服务端拒绝此变更',
                });
              }
            }
            if (missing.length) await failItems(missing, { status: 502, message: '服务端响应缺少对应变更结果' });
          } catch (e) {
            await failItems(syncBatch, e);
          }
        })());
      }

      await Promise.all(tasks);
      await refreshItemsAndEmit();
      if (authRequired || schemaBlocked) break;
      const after = await outbox.list();
      if (!pickNextBatch(after, now(), chainConcurrency).length) break;
    }
    scheduleAutoRetry();
    await refreshItemsAndEmit();
    return { ok: !authRequired && !schemaBlocked };
  }

  async function runCycle() {
    await refreshItemsAndEmit();
    if (!onlineFn()) {
      lastOnline = false;
      await refreshItemsAndEmit();
      return { offline: true };
    }
    lastOnline = true;
    running = true;
    await refreshItemsAndEmit();
    try {
      let pullOk = true;
      try {
        await pull({ reset: false });
      } catch (e) {
        pullOk = false;
        if (e && e.status === 401) {
          authRequired = true;
          lastError = '登录已过期，请重新登录';
          return { authRequired: true };
        }
        lastError = (e && e.message) || '拉取云端失败';
      }
      const f = await flush();
      if (pullOk && f.ok && !authRequired && !schemaBlocked) {
        lastSyncAt = now();
        lastError = '';
        authRequired = false;
      }
      return f;
    } finally {
      running = false;
      await refreshItemsAndEmit();
    }
  }

  async function syncNow() {
    if (runningPromise) {
      rerunRequested = true;
      return runningPromise;
    }
    clearTimer(flushTimer);
    flushTimer = null;
    runningPromise = (async () => {
      try {
        do {
          rerunRequested = false;
          await runCycle();
        } while (rerunRequested);
      } finally {
        runningPromise = null;
      }
    })();
    return runningPromise;
  }

  async function retryItem(id) {
    await outbox.patch(id, { status: 'pending', attempts: 0, nextAttemptAt: 0, lastError: '' });
    if (schemaBlocked) schemaBlocked = false;
    await refreshItemsAndEmit();
    return syncNow();
  }

  async function retryAllFailed() {
    const items = await outbox.list();
    const failed = items.filter((i) => i.status === 'failed' || i.status === 'blocked');
    for (const i of failed) {
      await outbox.patch(i.id, { status: 'pending', attempts: 0, nextAttemptAt: 0, lastError: '' });
    }
    schemaBlocked = false;
    await refreshItemsAndEmit();
    return syncNow();
  }

  /** 从服务端精确拉取该实体当前权威快照并强制覆盖本地（服务端 404 视为已不存在，本地落墓碑清理）。失败抛错不改本地。 */
  async function restoreEntityFromServer(item) {
    let change;
    try {
      const snap = await api.getEntitySnapshot(item.entity, item.entityId);
      change = {
        entity: item.entity, id: item.entityId,
        revision: Number(snap.revision) || 0,
        deletedAt: snap.deletedAt || null,
        data: snap.data || null,
      };
    } catch (e) {
      if (e && e.status === 404) {
        change = { entity: item.entity, id: item.entityId, revision: 0, deletedAt: now(), data: null };
      } else {
        throw e; // 网络错误等：绝不删队列、不覆盖本地
      }
    }
    await store.applyRemoteChanges([change], { force: true });
  }

  // Discard = 放弃本机未上传修改并用云端最新值覆盖本地（真回滚，非只删队列假丢弃）；离线时不执行破坏性操作
  async function discardItem(id) {
    const items = await outbox.list();
    const item = items.find((x) => x.id === id);
    if (!item) return { ok: false, error: '待处理项不存在或已处理' };
    if (item.status === 'inflight') {
      return { ok: false, busy: true, error: '这条记录正在上传中，请稍候再操作' };
    }
    if (!onlineFn() || typeof api.getEntitySnapshot !== 'function') {
      const msg = '当前离线：放弃本地修改需要读取云端最新版本覆盖本机，请联网后再试（本地修改已保留）';
      lastError = msg;
      await refreshItemsAndEmit();
      return { ok: false, offline: true, error: msg };
    }
    try {
      await restoreEntityFromServer(item);
      await outbox.remove(id);
      lastError = '';
      await refreshItemsAndEmit();
      return { ok: true };
    } catch (e) {
      lastError = (e && e.message) || '拉取云端版本失败，已保留本地修改';
      await refreshItemsAndEmit();
      return { ok: false, offline: !!(e && e.status === 0), error: lastError };
    }
  }

  async function resolveConflict(id, choice) {
    const items = await outbox.list();
    const item = items.find((i) => i.id === id && i.status === 'conflict');
    if (!item) return { ok: false, error: '冲突项不存在或已处理' };

    if (choice === 'mine') {
      const serverRev = Number(item.serverRevision || (item.serverData && item.serverData.serverRevision) || 0);
      await outbox.patch(item.id, {
        baseRevision: serverRev,
        mutationId: newMutationId(), // baseRevision 变了必须换新幂等键
        status: 'pending',
        attempts: 0,
        nextAttemptAt: 0,
        serverData: null,
        lastError: '',
      });
      await refreshItemsAndEmit();
      await syncNow();
      return { ok: true };
    }

    if (choice === 'server') {
      // 精确用服务端当前权威快照 force 覆盖本实体（不依赖游标是否越过、不受本地 serverRevision 防回退阻挡、不扰动其它实体）
      try {
        await restoreEntityFromServer(item);
      } catch (e) {
        lastError = (e && e.message) || '拉取云端版本失败，冲突项已保留';
        await refreshItemsAndEmit();
        return { ok: false, error: lastError };
      }
      await outbox.remove(item.id);
      await refreshItemsAndEmit();
      return { ok: true };
    }
    return { ok: false, error: '未知冲突处理选项' };
  }

  async function enqueueOfflineMoment(payload, { now: at, op = 'upsert', id } = {}) {
    const idVal = id || newMutationId();
    const data = { ...payload, id: idVal, kind: 'moment' };
    const rec = await outbox.enqueue({ entity: 'moment', entityId: idVal, op, data: op === 'upsert' ? data : null });
    await refreshItemsAndEmit();
    scheduleFlush(0);
    void at;
    return rec;
  }

  async function start() {
    if (started) return;
    started = true;
    await outbox.recoverInflight();
    await refreshItemsAndEmit();
    if (eventTarget && typeof eventTarget.addEventListener === 'function') {
      eventTarget.addEventListener('online', onWindowOnline);
    }
    if (autoFlush && pollIntervalMs > 0) {
      pollTimer = timerSet(function tick() {
        if (onlineFn()) syncNow().catch(() => {}).finally(() => {
          pollTimer = timerSet(tick, pollIntervalMs);
        });
        else pollTimer = timerSet(tick, pollIntervalMs);
      }, pollIntervalMs);
    }
    if (autoFlush && autoPullOnStart && onlineFn()) await syncNow();
  }

  function onWindowOnline() {
    if (onlineFn()) syncNow().catch(() => {});
  }

  async function stop() {
    started = false;
    clearTimer(flushTimer); flushTimer = null;
    clearTimer(retryTimer); retryTimer = null;
    clearTimer(pollTimer); pollTimer = null;
    if (eventTarget && typeof eventTarget.removeEventListener === 'function') {
      eventTarget.removeEventListener('online', onWindowOnline);
    }
  }

  return {
    store,
    userId,
    outbox,
    getStatus,
    subscribe,
    getPendingMoments,
    start,
    stop,
    syncNow,
    pull,
    flush,
    retryItem,
    retryAllFailed,
    discardItem,
    resolveConflict,
    enqueueOfflineMoment,
  };
}

export { ACTIVE_STATUSES, SYNC_CURSOR_META_KEY };
