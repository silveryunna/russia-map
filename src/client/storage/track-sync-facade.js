// 成员轨迹同步门面（P1.3 替代旧 track-sync-coordinator 的薄接口层）：
//  - 所有上传/下载/删除**全部进入统一 SyncEngine 的 Outbox 与 SyncCore 调度**，本文件不含任何网络重试队列或 localStorage 同步台账；
//  - 保留工具箱/日历调用的方法签名（pushSession/syncNow/pullFromCloud/deleteSession/getSyncMeta），UI 零重构接入；
//  - 未上传删除意图直接存统一 Outbox（op:'delete'，重启恢复不丢，替代旧 localStorage pendingDeletes 台账）。
import { sessionToCloudMeta } from '../../domain/track/cloud-pack.js';
import { computeTrackFingerprint } from './track-store.js';

const ACTIVE = new Set(['pending', 'retrying', 'inflight', 'failed', 'conflict', 'blocked']);

export function createUnifiedTrackSyncFacade({ userId, localStore, engineProvider, dedupResults = null }) {
  if (!userId || !localStore || !engineProvider) return null;
  const metaCache = new Map(); // sessionId -> { cloudRevision, pointCount }
  let pendingIds = new Set();

  const mainStore = localStore.mainStore || localStore;

  async function refreshCache() {
    try {
      const eng = await engineProvider();
      if (eng && eng.outbox) {
        const items = await eng.outbox.list();
        pendingIds = new Set(items.filter((i) => i.entity === 'track_meta' && ACTIVE.has(i.status)).map((i) => i.entityId));
      } else {
        pendingIds = new Set();
      }
      const rows = mainStore.listTrackRecords ? await mainStore.listTrackRecords() : [];
      const next = new Map();
      for (const r of rows || []) {
        if (r && r.id && Number.isInteger(r.serverRevision) && r.serverRevision > 0 && r.session) {
          next.set(r.id, { cloudRevision: r.serverRevision, pointCount: r.session.summary?.pointCount ?? 0 });
        }
      }
      metaCache.clear();
      for (const [k, v] of next) metaCache.set(k, v);
    } catch { /* 缓存读取失败沿用上次 */ }
  }

  // 用户主动推送/点击同步时，唤醒该实体处于退避或失败态的队列项立即重试（不新建重复队列行）
  async function wakeEntityQueue(eng, entityId) {
    const rows = (await eng.outbox.list()).filter((i) => i.entity === 'track_meta' && i.entityId === entityId);
    for (const r of rows) {
      if (r.status === 'retrying' || r.status === 'failed') {
        await eng.outbox.patch(r.id, { status: 'pending', nextAttemptAt: 0, attempts: 0 });
      }
    }
  }

  return {
    userId,
    async ready() {
      await refreshCache();
      // 清理刀 2 前残留的本地 cloudDedupOf 副本行（有本地真身行则直接归一；无真身行留待下次认领 push 时在线归一，不阻塞打开）
      try {
        const rows = mainStore.listTrackRecords ? await mainStore.listTrackRecords() : [];
        for (const r of rows || []) {
          if (r && r.cloudDedupOf && r.id !== r.cloudDedupOf) {
            const canon = mainStore.getTrackRecord ? await mainStore.getTrackRecord(r.cloudDedupOf) : null;
            if (canon && canon.session && mainStore.reconcileCanonicalTrack) {
              await mainStore.reconcileCanonicalTrack(r.id, canon);
            }
          }
        }
        await refreshCache();
      } catch { /* 清理失败不影响正常同步 */ }
      return this;
    },
    getSyncMeta(sessionId) {
      // 工具箱徽标同步读取：有云端版本且 Outbox 无未决项才算已同步
      const m = metaCache.get(sessionId);
      if (!m || pendingIds.has(sessionId)) return null;
      return { cloudRevision: m.cloudRevision, pointCount: m.pointCount };
    },

    async pushSession(session, opts = {}) {
      if (!session || !session.id) throw new Error('缺少轨迹 session');
      if (dedupResults) dedupResults.delete(session.id); // 清掉同 id 上次可能残留的去重标记
      const eng = await engineProvider();
      if (!eng) throw Object.assign(new Error('同步引擎未启动'), { status: 0 });
      const fp = opts.fingerprint || await computeTrackFingerprint(session);
      const before = mainStore.getTrackRecord ? await mainStore.getTrackRecord(session.id) : null;
      if (before && before.cloudDedupOf && before.fingerprint === fp) {
        return { status: 'duplicate-fingerprint', existingSessionId: before.cloudDedupOf };
      }
      await localStore.put(session, fp); // 主库 saveTrackSession 同事务落行 + 入 Outbox（成员），无需再手动 enqueueEntityNow
      const afterPutRec = mainStore.getTrackRecord ? await mainStore.getTrackRecord(session.id) : null;
      const prevRev = afterPutRec?.serverRevision || 0;
      await wakeEntityQueue(eng, session.id);
      await eng.syncNow();
      await refreshCache();

      if (dedupResults && dedupResults.has(session.id)) {
        const existingSessionId = dedupResults.get(session.id);
        return { status: 'duplicate-fingerprint', existingSessionId };
      }
      const stillOb = (await eng.outbox.list()).find((i) => i.entity === 'track_meta' && i.entityId === session.id);
      if (stillOb) {
        if (stillOb.status === 'conflict') return { status: 'conflict', sessionId: session.id };
        throw Object.assign(new Error(stillOb.lastError || '轨迹同步尚未完成，已保留在统一待同步队列自动重试'), { status: stillOb.status === 'failed' ? 422 : 0 });
      }
      const afterRec = mainStore.getTrackRecord ? await mainStore.getTrackRecord(session.id) : null;
      if (!afterRec || !Number.isInteger(afterRec.serverRevision)) {
        throw Object.assign(new Error('轨迹元数据未确认写入云端'), { status: 0 });
      }
      return { status: prevRev > 0 && afterRec.serverRevision === prevRev ? 'unchanged' : 'synced', sessionId: session.id };
    },

    async syncNow() {
      const eng = await engineProvider();
      if (!eng) return { offline: true, pulled: 0, pushed: [] };
      const beforeTrackIds = new Set((await localStore.listSessions()).map((s) => s.id));
      const beforePendingTrackIds = (await eng.outbox.list())
        .filter((i) => i.entity === 'track_meta' && i.op === 'upsert').map((i) => i.entityId);
      await eng.reconcileExtensions({ schedule: false });
      const curItems = (await eng.outbox.list()).filter((i) => i.entity === 'track_meta' && (i.status === 'retrying' || i.status === 'failed'));
      for (const r of curItems) await eng.outbox.patch(r.id, { status: 'pending', nextAttemptAt: 0, attempts: 0 });
      await eng.syncNow();
      await refreshCache();
      const afterLocal = await localStore.listSessions();
      let pulled = 0;
      for (const s of afterLocal) {
        if (!beforeTrackIds.has(s.id)) {
          const r = mainStore.getTrackRecord ? await mainStore.getTrackRecord(s.id) : null;
          if (r && Number.isInteger(r.serverRevision)) pulled++;
        }
      }
      const afterObIds = new Set((await eng.outbox.list()).map((i) => i.entityId));
      const pushedOk = beforePendingTrackIds.filter((id) => !afterObIds.has(id)).map((id) => ({ sessionId: id, status: 'synced' }));
      return { offline: !eng.getStatus().online, pulled, pushed: pushedOk };
    },

    async pullFromCloud() {
      const eng = await engineProvider();
      if (!eng) return { offline: true, pulled: 0 };
      const before = new Set((await localStore.listSessions()).map((s) => s.id));
      try {
        await eng.pull();
        await refreshCache();
      } catch (e) {
        if (e && (e.status === 0 || e.status === 401)) return { offline: e.status === 0, pulled: 0, authRequired: e.status === 401 };
        throw e;
      }
      let pulled = 0;
      for (const s of await localStore.listSessions()) if (!before.has(s.id)) pulled++;
      return { pulled, offline: false };
    },

    async deleteSession(sessionId) {
      // 主库 deleteTrackSession 同事务「删本地行 + 入 Outbox op:delete」：即便引擎尚未启动或离线，删除也已持久化必达
      await localStore.deleteSession(sessionId);
      const eng = await engineProvider();
      if (!eng) return { status: 'queued', pendingUploadDelete: true };
      await wakeEntityQueue(eng, sessionId);
      await eng.syncNow().catch(() => {});
      await refreshCache();
      const still = (await eng.outbox.list()).some((i) => i.entity === 'track_meta' && i.entityId === sessionId && i.op === 'delete');
      return still ? { status: 'queued', pendingUploadDelete: true } : { status: 'soft-deleted' };
    },
  };
}
