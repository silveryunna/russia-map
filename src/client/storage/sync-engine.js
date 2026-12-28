// 同步引擎（每用户分区库一个实例）：Outbox 调度 + /sync/push、/sync/pull + 离线短评队列 + 冲突/失败处置 + 状态订阅。
// 核心不变量：
//  1) 拉取游标只由 /sync/pull 的 nextCursor 推进，绝不用 push 返回的 maxSeq（防跳过别的设备新写入而漏拉）；
//  2) pull 覆盖保护：本地仍有 Outbox 未决项的实体一律不被 pull 覆盖（防回声覆盖离线未传修改）；
//     已 clean 的实体仅在 change.revision > 本地 serverRevision 时应用（store.applyRemoteChanges 内还有一层防回退）；
//  3) 同 entityKey 严格 FIFO（队首 failed/conflict 挂起同实体后续，异实体照常并行）；单实体连续网络/5xx 失败 8 次转 failed；
//     Retry 保留原 mutationId（防已落地请求重复执行）；Discard 仅从队列移除（不删本机内容，不做全量覆盖）；
//     冲突支持「保留我的」（以最新 serverRevision 为 baseRevision 重推）与「保留服务端」（重新全量 pull 服务端权威值）。
import {
  createOutboxQueue, pickNextBatch, nextBackoffMs, newMutationId, entityKeyOf,
  MAX_OUTBOX_ATTEMPTS, OUTBOX_BACKOFF_BASE_MS, OUTBOX_BACKOFF_CAP_MS,
} from './outbox.js';
import { SYNC_SCHEMA_VERSION } from '../../domain/contracts/sync.js';
import { createSyncApi } from '../api/modules/sync.js';
import { createPostsApi } from '../api/modules/posts.js';

const ACTIVE_STATUSES = ['pending', 'inflight', 'retrying', 'failed', 'conflict', 'blocked'];

export function summarizeOutbox(items) {
  const list = Array.isArray(items) ? items : [];
  const count = (s) => list.filter((i) => i.status === s).length;
  const retryingDue = list.filter((i) => i.status === 'retrying');
  return {
    total: list.filter((i) => ACTIVE_STATUSES.includes(i.status)).length,
    pending: list.filter((i) => i.status === 'pending').length,
    inflight: count('inflight'),
    retrying: retryingDue.length,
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
  autoFlush = true,          // true=真实浏览器自动调度；false=测试手动调 syncNow()/flush() 精确驱动
  autoPullOnStart = true,    // start() 时是否先 pull 一次（生产 true，测试可关）
  bridge = true,             // 是否订阅 store 本地写入自动入队（测试纯手动 enqueue 可传 false）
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
  let unsubStore = null;
  let bridgeChain = Promise.resolve();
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
      // 供顶部胶囊直接展示的汇总字段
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

  // 订阅本地 store 写入 → 自动写入 Outbox（忽略远端同步落库 sync-remote 与导入事件，防回声循环）
  async function handleStoreChange(change) {
    if (!change || !change.detail) return;
    if (change.area === 'trips' && change.detail.id) {
      const all = await store.listTrips({ includeDeleted: true });
      const t = all.find((x) => x.id === change.detail.id);
      if (!t) return;
      if (t.deletedAt) {
        await outbox.enqueue({ entity: 'trip', entityId: t.id, op: 'delete', baseRevision: t.serverRevision || 0 });
      } else {
        await outbox.enqueue({ entity: 'trip', entityId: t.id, op: 'upsert', data: t, visibility: t.visibility || 'private', baseRevision: t.serverRevision || 0 });
      }
    } else if (change.area === 'visits') {
      let ids = Array.isArray(change.detail.ids) ? change.detail.ids : (change.detail.id ? [change.detail.id] : []);
      if (!ids.length && change.detail.placeId) {
        const forPlace = await store.listVisits({ placeId: change.detail.placeId, includeDeleted: true });
        ids = forPlace.map((v) => v.id);
      }
      if (!ids.length) return;
      const idSet = new Set(ids);
      const all = await store.listVisits({ includeDeleted: true });
      for (const v of all.filter((x) => idSet.has(x.id))) {
        if (v.deletedAt) await outbox.enqueue({ entity: 'visit', entityId: v.id, op: 'delete', baseRevision: v.serverRevision || 0 });
        else await outbox.enqueue({ entity: 'visit', entityId: v.id, op: 'upsert', data: v, baseRevision: v.serverRevision || 0 });
      }
    } else if (change.area === 'execution') {
      if (change.detail.savedTrip && change.detail.tripId) {
        const t = await store.getTrip(change.detail.tripId);
        if (t) await outbox.enqueue({ entity: 'trip', entityId: t.id, op: 'upsert', data: t, visibility: t.visibility || 'private', baseRevision: t.serverRevision || 0 });
      }
      if (change.detail.visitId) {
        const vs = await store.listVisits({ includeDeleted: true });
        const v = vs.find((x) => x.id === change.detail.visitId);
        if (v) {
          if (v.deletedAt) await outbox.enqueue({ entity: 'visit', entityId: v.id, op: 'delete', baseRevision: v.serverRevision || 0 });
          else await outbox.enqueue({ entity: 'visit', entityId: v.id, op: 'upsert', data: v, baseRevision: v.serverRevision || 0 });
        }
      }
    } else {
      return;
    }
    scheduleFlush();
  }

  function onStoreChange(change) {
    if (!change || change.area === 'sync-remote' || change.detail?.fromSync) return;
    bridgeChain = bridgeChain.then(() => handleStoreChange(change)).catch(() => {});
  }

  async function loadCursor() {
    return Number(await store.getMeta('sync:cursor')) || 0;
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
        const r = await store.applyRemoteChanges(applicable);
        totalApplied += r.applied || 0;
      }
      cursor = Number(page.nextCursor) || cursor;
      await store.setMeta('sync:cursor', cursor);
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
      for (const it of items) {
        toWrite.push({ ...it, status: 'pending' }); // 登录过期不消耗重试次数、不丢队列
      }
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
      if (item.op === 'delete') {
        await postsApi.deletePost(item.entityId);
      } else {
        const body = { ...(item.data || {}), id: item.entityId, kind: 'moment' };
        await postsApi.createPost(body);
      }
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

      // 先把整批标为 inflight（持久化，崩溃重启由 recoverInflight 还原）
      await outbox.patchMany(batch.map((b) => ({ ...b, status: 'inflight' })));
      await refreshItemsAndEmit();

      const syncBatch = batch.filter((b) => b.entity === 'trip' || b.entity === 'visit');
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
                // 同实体排在后面尚未发送的新项继承新 serverRevision，避免无谓冲突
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
                // rejected：参数级拒绝不会靠重试变好，直接转 failed 供 Retry/Discard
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
      // 若本轮出现了 conflict/failed，避免死循环空转（它们不占 pickNextBatch 可发送位，自然会在下一轮跳过）
      const after = await outbox.list();
      const moreDue = pickNextBatch(after, now(), chainConcurrency);
      if (!moreDue.length) break;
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

  // Discard 只丢弃「待上传队列项」，不删除本机已有记录、不做全量拉取覆盖本机数据
  async function discardItem(id) {
    await outbox.remove(id);
    await refreshItemsAndEmit();
    return { ok: true };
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
      await outbox.remove(item.id);
      // 从 cursor=0 全量重拉服务端权威状态（pull 自动跳过其它仍在 Outbox 未决的实体），杜绝旧 serverData 过期
      if (onlineFn()) await pull({ reset: true });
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
    if (bridge && typeof store.subscribe === 'function' && !unsubStore) {
      unsubStore = store.subscribe(onStoreChange); // stop() 后重新 start 时再挂
    }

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
    if (typeof unsubStore === 'function') { try { unsubStore(); } catch { /* ignore */ } }
    unsubStore = null;
  }

  // 桥订阅在工厂创建时立即挂载（start() 只负责恢复 inflight、网络事件与初始自动同步），避免漏调 start 丢变更
  if (bridge && typeof store.subscribe === 'function') unsubStore = store.subscribe(onStoreChange);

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
    // 测试辅助：直接触发手动入队并等待桥队列清空
    async drainBridge() { await bridgeChain; await refreshItemsAndEmit(); },
  };
}

// 供需要跨引擎共享订阅的工具（若同一 store 只 create 一次则不需要）
export { ACTIVE_STATUSES };
