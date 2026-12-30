// 统一主库本地存储（P1.2 起由 src/pages/trip/store.js 迁入 src/client/storage/，消除 client → pages 层级倒挂）
// 职责：
//  - IndexedDB（浏览器）/ 内存驱动（测试）纯驱动抽象；按 userId 分区库名隔离身份；
//  - v7 主库包含 trips/visits/events/legs/meta/outbox/trackSessions/placeRatings/personalTaxonomy/customPlaces（v4 轨迹，v5 评分，v6 分类行，v7 私有自定义点，跨库迁移见 local-db.js）；
//  - syncOutbox=true 时（登录成员库）：业务写与 Outbox 入队在**同一个 readwrite 事务**提交（废除「先写库再异步桥补 Outbox」的崩溃窗口），
//    且所有 notify 都在事务提交成功（IDB oncomplete / 内存事务无异常完成）之后才广播（事务回滚绝不误报已保存）；
//  - applyRemoteChanges（远端落库）只写业务表、绝不反向入 Outbox；支持 leg 与 force 强制以服务端权威值覆盖（Discard/保留服务端用）。
// 数据保留原则：删行程不删 Visit（解绑 tripId 留档），导入冲突保留高 revision，取消打卡/删行程均写软删墓碑。

import { TRIP_SCHEMA_VERSION, validateChangeEvent, validateTransitLeg, validateTrip, validateVisit } from '../../domain/trip/schema.js';
import { migrateCheckinsToVisits, migratePlansV1 } from '../../domain/trip/migrate.js';
import { notifyQuotaExceeded } from '../../shared/storage-health.js';
import { readUser } from '../../shared/auth-session.js';
import { planOutboxEnqueue, entityKeyOf, newMutationId } from './outbox.js';
import { buildPlaceRatingRecord, validatePlaceRatingData, placeRatingSyncData, legacyRatingToPlaceFields } from '../../domain/place-rating.js';
import { personalTaxonomySyncData, validatePersonalTaxonomyData, validateTaxonomyDraft } from '../../domain/taxonomy/model.js';
import { sessionToCloudMeta } from '../../domain/track/meta-mapper.js';
import { buildCustomPlaceRecord, validateCustomPlaceData, customPlaceSyncData } from '../../domain/place/place-custom.js';

export const TRIP_DB_NAME = 'travel-trips';
export const TRIP_DB_VERSION = 7; // v7：新增 customPlaces（P4 私有自定义点位 CustomPlace）；v6 personalTaxonomy；v5 placeRatings；v4 trackSessions
export const TRIP_STORES = ['trips', 'visits', 'events', 'legs', 'meta', 'outbox', 'trackSessions', 'placeRatings', 'personalTaxonomy', 'customPlaces'];

/** 同步实体类型 → 主库 objectStore 唯一映射表（白名单过滤、远端落库、setServerRevision 共用这一张表，杜绝改一处漏一处静默丢拉） */
export const ENTITY_STORE_MAP = Object.freeze({
  trip: 'trips',
  visit: 'visits',
  leg: 'legs',
  place_rating: 'placeRatings',
  taxonomy_personal: 'personalTaxonomy',
  track_meta: 'trackSessions',
  custom_place: 'customPlaces',
});

export function dbNameForUser(userId) {
  return userId ? `${TRIP_DB_NAME}-u-${encodeURIComponent(String(userId))}` : TRIP_DB_NAME;
}
export const META_PLANS_MIGRATED = 'migrate:travel-plans-v1';
export const META_CHECKINS_MIGRATED = 'migrate:travel-checkin-v2';
export const META_PLANS_BACKUP = 'backup:travel-plans-v1';
export const META_CHECKINS_BACKUP = 'backup:travel-checkin-v2';
export const META_MIGRATION_REPORT = 'migration:report';
export const META_TRACKS_MIGRATED = 'migrate:tracks-into-main-v1';
export const META_TRACKS_BACKUP = 'backup:travel-tracks-pre-migrate-v1';
export const META_PLACE_RATINGS_MIGRATED = 'migrate:visit-rating-to-place-rating-v1';
export const META_PERSONAL_TAXONOMY_MIGRATED = 'migrate:local-taxonomy-to-rows-v1';

const clone = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const dataDeletedAt = (d) => (d && Number.isFinite(d.deletedAt) ? d.deletedAt : 0);
const keyOf = (store, rec) => (store === 'meta' ? rec.k : rec.id);
const idbFail = (err, fallback) => {
  const e = err || new Error(fallback);
  notifyQuotaExceeded(e);
  return e;
};

export function createMemoryDriver(seed = {}) {
  const data = Object.fromEntries(TRIP_STORES.map(name => [name, new Map()]));
  for (const store of TRIP_STORES) {
    for (const rec of Array.isArray(seed[store]) ? seed[store] : []) {
      if (rec && keyOf(store, rec)) data[store].set(keyOf(store, rec), clone(rec));
    }
  }
  return {
    async get(store, key) { return clone(data[store].get(key)); },
    async put(store, rec) { data[store].set(keyOf(store, rec), clone(rec)); },
    async delete(store, key) { data[store].delete(key); },
    async getAll(store) { return [...data[store].values()].map(clone); },
    async clear(store) { data[store].clear(); },
    async transact(stores, mode, fn) {
      const names = Array.isArray(stores) ? stores : [stores];
      const backups = new Map(names.map(name => [name, new Map([...data[name]].map(([k, v]) => [k, clone(v)]))]));
      const tx = {
        get: (store, key) => this.get(store, key),
        put: (store, rec) => this.put(store, rec),
        delete: (store, key) => this.delete(store, key),
        getAll: (store) => this.getAll(store),
        clear: (store) => this.clear(store),
      };
      try {
        return await fn(tx);
      } catch (err) {
        for (const [name, backup] of backups) {
          data[name].clear();
          for (const [k, v] of backup) data[name].set(k, clone(v));
        }
        throw err;
      }
    },
  };
}

export function createIdbDriver(factory = globalThis.indexedDB, dbName = null) {
  const resolvedName = dbName || dbNameForUser((readUser() || {}).id || '');
  let opening = null;
  const open = () => {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      if (!factory) { reject(new Error('当前环境没有 IndexedDB')); return; }
      const req = factory.open(resolvedName, TRIP_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const store of TRIP_STORES) {
          const os = db.objectStoreNames.contains(store)
            ? req.transaction.objectStore(store)
            : db.createObjectStore(store, { keyPath: store === 'meta' ? 'k' : 'id' });
          if (store === 'trackSessions' && !os.indexNames.contains('by_fingerprint')) {
            os.createIndex('by_fingerprint', 'fingerprint', { unique: false });
          }
        }
      };
      req.onsuccess = () => {
        try { req.result.onversionchange = () => { try { req.result.close(); } catch { /* ignore */ } }; } catch { /* ignore */ }
        resolve(req.result);
      };
      req.onerror = () => reject(req.error || new Error('IndexedDB 打开失败'));
      req.onblocked = () => reject(new Error('IndexedDB 被其它标签页占用，请关闭后重试'));
    });
    return opening;
  };
  const run = (store, mode, fn) => open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    let req;
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(idbFail(t.error, 'IndexedDB 事务失败'));
    t.onabort = () => reject(idbFail(t.error, 'IndexedDB 事务中止'));
    try { req = fn(t.objectStore(store)); } catch (err) { try { t.abort(); } catch { /* 已中止 */ } reject(idbFail(err, 'IndexedDB 请求失败')); }
  }));
  const request = req => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(idbFail(req.error, 'IndexedDB 请求失败'));
  });
  const transact = (stores, mode, fn) => open().then(db => new Promise((resolve, reject) => {
    const names = Array.isArray(stores) ? stores : [stores];
    const t = db.transaction(names, mode);
    const api = {
      get: (store, key) => request(t.objectStore(store).get(key)),
      put: (store, rec) => request(t.objectStore(store).put(rec)),
      delete: (store, key) => request(t.objectStore(store).delete(key)),
      getAll: (store) => request(t.objectStore(store).getAll()).then(list => list || []),
      clear: (store) => request(t.objectStore(store).clear()),
    };
    let result;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(idbFail(t.error, 'IndexedDB 事务失败'));
    t.onabort = () => reject(idbFail(t.error || new Error('IndexedDB 事务中止'), 'IndexedDB 事务中止'));
    try {
      Promise.resolve(fn(api)).then(value => { result = value; }, err => {
        try { t.abort(); } catch { /* 已中止 */ }
        reject(idbFail(err, 'IndexedDB 事务失败'));
      });
    } catch (err) {
      try { t.abort(); } catch { /* 已中止 */ }
      reject(idbFail(err, 'IndexedDB 事务失败'));
    }
  }));
  return {
    dbName: resolvedName,
    lockName: `${TRIP_DB_NAME}:write:${resolvedName}`,
    get: (store, key) => run(store, 'readonly', s => s.get(key)),
    put: (store, rec) => run(store, 'readwrite', s => s.put(rec)),
    delete: (store, key) => run(store, 'readwrite', s => s.delete(key)),
    getAll: (store) => run(store, 'readonly', s => s.getAll()).then(list => list || []),
    clear: (store) => run(store, 'readwrite', s => s.clear()),
    transact,
  };
}

const stableStringify = (value) => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
};

const comparableTrip = (trip) => {
  const copy = clone(trip) || {};
  delete copy.revision;
  delete copy.updatedAt;
  return copy;
};

const revisionConflict = (current) => ({
  ok: false,
  code: 'revision-conflict',
  errors: [{ path: 'revision', code: 'revision-conflict', message: '行程已在其它标签页更新，请刷新后再改' }],
  current,
});

function prepareIncomingTrip(existing, incoming, stamp) {
  if (existing) {
    if (incoming.revision !== existing.revision) return { conflict: existing };
    incoming.revision = existing.revision + 1;
    incoming.createdAt = Number.isFinite(existing.createdAt) ? existing.createdAt : stamp;
  } else {
    if (incoming.revision !== 1) return { conflict: null };
    incoming.revision = 1;
    if (!Number.isFinite(incoming.createdAt)) incoming.createdAt = stamp;
  }
  incoming.updatedAt = stamp;
  return { ok: true };
}

let storeClientSeq = 0;
function defaultIdSafe() {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  storeClientSeq += 1;
  return `client_${Date.now().toString(36)}_${storeClientSeq}`;
}

async function withNavigatorLock(name, fn) {
  const locks = globalThis.navigator && globalThis.navigator.locks;
  if (!locks || typeof locks.request !== 'function') return fn();
  return locks.request(name, fn);
}

export async function openTripStore({ driver = createMemoryDriver(), now = () => Date.now(), idFn, syncOutbox = false, extrasCollector = null, applyExtras = null } = {}) {
  const outboxOn = syncOutbox === true;
  let writeQueue = Promise.resolve();
  const clientId = defaultIdSafe();
  const lockName = driver.lockName || 'travel-trips:write';
  const listeners = new Set();
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`${lockName}:changes`) : null;
  if (channel && typeof channel.unref === 'function') channel.unref();
  const emitLocal = (change) => {
    for (const listener of listeners) {
      try { listener(change); } catch { /* 页面监听器异常不影响存储 */ }
    }
  };
  if (channel) {
    channel.onmessage = (event) => {
      const change = event && event.data;
      if (change && change.origin !== clientId) emitLocal(change);
    };
  }
  const notify = (area, detail = {}) => {
    const change = { area, detail, origin: clientId, at: now() };
    emitLocal(change);
    try { channel && channel.postMessage(change); } catch { /* 跨标签页通知失败不影响本地写入 */ }
  };
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const enqueueWrite = (fn) => {
    const task = writeQueue.then(() => withNavigatorLock(lockName, fn));
    writeQueue = task.catch(() => {});
    return task;
  };
  const transact = (stores, fn) => driver.transact(stores, 'readwrite', fn);
  const getMeta = (k) => driver.get('meta', k).then(r => (r ? r.v : null));
  const setMeta = (k, v, at = now()) => enqueueWrite(async () => {
    const result = await driver.put('meta', { k, v, updatedAt: at });
    notify('meta', { key: k });
    return result;
  });

  const withOutboxStores = (baseStores) => [...new Set([...baseStores, ...(outboxOn ? ['outbox'] : [])])];

  /**
   * 事务内 Outbox 入队（必须只在 IDB 事务读写之间调用：只 await tx.getAll/tx.put 这类 IDB 请求 Promise，
   * 绝不 await 网络/crypto/定时器，保证 IndexedDB 事务在整个入队过程保持 active）。
   */
  async function enqueueOutboxInTx(tx, entries) {
    if (!outboxOn || !entries.length) return 0;
    const all = await tx.getAll('outbox');
    const working = [...all];
    let maxOrderSeq = working.reduce((m, x) => Math.max(m, Number(x.orderSeq) || 0), 0);
    const toWrite = [];
    for (const entry of entries) {
      const plan = planOutboxEnqueue(working, entry, { now: now(), maxOrderSeq, mutationIdFn: newMutationId });
      if (!plan.changed) continue;
      maxOrderSeq = Math.max(maxOrderSeq, Number(plan.row.orderSeq) || 0);
      const idx = working.findIndex((r) => r.id === plan.row.id);
      if (idx >= 0) working[idx] = plan.row; else working.push(plan.row);
      toWrite.push(plan.row);
    }
    for (const r of toWrite) await tx.put('outbox', clone(r));
    return toWrite.length;
  }

  const tripOutboxEntry = (t) => ({
    entity: 'trip', entityId: t.id, op: t.deletedAt ? 'delete' : 'upsert',
    data: t.deletedAt ? null : t, visibility: t.visibility || 'private', baseRevision: t.serverRevision || 0,
  });
  const visitOutboxEntry = (v) => ({
    entity: 'visit', entityId: v.id, op: v.deletedAt ? 'delete' : 'upsert',
    data: v.deletedAt ? null : v, baseRevision: v.serverRevision || 0,
  });
  const legOutboxEntry = (l) => ({
    entity: 'leg', entityId: l.id, op: l.deletedAt ? 'delete' : 'upsert',
    data: l.deletedAt ? null : l, baseRevision: l.serverRevision || 0,
  });
  const placeRatingOutboxEntry = (r) => ({
    entity: 'place_rating', entityId: r.id, op: r.deletedAt ? 'delete' : 'upsert',
    data: r.deletedAt ? null : placeRatingSyncData(r), visibility: r.visibility || 'private', baseRevision: r.serverRevision || 0,
  });
  const personalTaxonomyOutboxEntry = (r) => ({
    entity: 'taxonomy_personal', entityId: r.id, op: r.deletedAt ? 'delete' : 'upsert',
    data: r.deletedAt ? null : personalTaxonomySyncData(r, r.id), baseRevision: r.serverRevision || 0,
  });
  const customPlaceOutboxEntry = (r) => ({
    entity: 'custom_place', entityId: r.id, op: r.deletedAt ? 'delete' : 'upsert',
    data: r.deletedAt ? null : customPlaceSyncData(r), visibility: 'private', baseRevision: r.serverRevision || 0,
  });

  async function listTrips(filter = {}) {
    const trips = await driver.getAll('trips');
    return trips
      .filter(t => filter.includeDeleted === true || !t.deletedAt)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  async function getTrip(id) {
    const t = await driver.get('trips', id);
    return t && !t.deletedAt ? t : undefined;
  }

  async function saveTrip(trip) {
    const incoming = clone(trip);
    incoming.schemaVersion = TRIP_SCHEMA_VERSION;
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['trips']), async (tx) => {
        const existing = await tx.get('trips', incoming.id);
        if (incoming.serverRevision === undefined && existing && existing.serverRevision !== undefined) incoming.serverRevision = existing.serverRevision;
        if (incoming.visibility === undefined && existing && existing.visibility !== undefined) incoming.visibility = existing.visibility;
        const prepared = prepareIncomingTrip(existing, incoming, now());
        if (prepared.conflict !== undefined) return revisionConflict(prepared.conflict);
        const check = validateTrip(incoming);
        if (!check.ok) return { ok: false, errors: check.errors };
        await tx.put('trips', incoming);
        if (outboxOn) await enqueueOutboxInTx(tx, [tripOutboxEntry(incoming)]);
        return { ok: true, trip: incoming };
      });
      if (res.ok) notify('trips', { id: incoming.id, revision: incoming.revision }); // 事务提交后才通知
      return res;
    });
  }

  // M1 行中执行落库：Trip + Visit + ChangeEvent + TransitLeg（+ Outbox）同一个事务原子写入
  async function applyExecution({ trip = null, visit = null, event = null, leg = null } = {}) {
    if (!trip && !visit && !event && !leg) return { ok: false, errors: [{ path: '', code: 'empty', message: '没有要写入的内容' }] };
    const incomingTrip = trip ? clone(trip) : null;
    if (incomingTrip) incomingTrip.schemaVersion = TRIP_SCHEMA_VERSION;
    const incomingVisit = visit ? clone(visit) : null;
    const incomingEvent = event ? clone(event) : null;
    const incomingLeg = leg ? clone(leg) : null;
    if (incomingTrip) {
      const check = validateTrip(incomingTrip);
      if (!check.ok) return { ok: false, errors: check.errors };
    }
    if (incomingVisit) {
      const check = validateVisit(incomingVisit);
      if (!check.ok) return { ok: false, errors: check.errors };
    }
    if (incomingEvent) {
      const check = validateChangeEvent(incomingEvent);
      if (!check.ok) return { ok: false, errors: check.errors };
    }
    if (incomingLeg) {
      const check = validateTransitLeg(incomingLeg);
      if (!check.ok) return { ok: false, errors: check.errors };
    }
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['trips', 'visits', 'events', 'legs']), async (tx) => {
        const obEntries = [];
        if (incomingTrip) {
          const existing = await tx.get('trips', incomingTrip.id);
          if (incomingTrip.serverRevision === undefined && existing && existing.serverRevision !== undefined) incomingTrip.serverRevision = existing.serverRevision;
          const prepared = prepareIncomingTrip(existing, incomingTrip, now());
          if (prepared.conflict !== undefined) return revisionConflict(prepared.conflict);
          await tx.put('trips', incomingTrip);
          obEntries.push(tripOutboxEntry(incomingTrip));
        }
        if (incomingVisit) {
          const exV = await tx.get('visits', incomingVisit.id);
          if (incomingVisit.serverRevision === undefined && exV && exV.serverRevision !== undefined) incomingVisit.serverRevision = exV.serverRevision;
          await tx.put('visits', incomingVisit);
          obEntries.push(visitOutboxEntry(incomingVisit));
        }
        if (incomingEvent) await tx.put('events', incomingEvent);
        if (incomingLeg) {
          const exL = await tx.get('legs', incomingLeg.id);
          if (exL && exL.serverRevision !== undefined) incomingLeg.serverRevision = exL.serverRevision;
          await tx.put('legs', incomingLeg);
          obEntries.push(legOutboxEntry(incomingLeg));
        }
        if (outboxOn) await enqueueOutboxInTx(tx, obEntries);
        return { ok: true, trip: incomingTrip, visit: incomingVisit, leg: incomingLeg, savedVisit: !!incomingVisit, savedLeg: !!incomingLeg };
      });
      if (res.ok) {
        notify('execution', {
          tripId: incomingTrip ? incomingTrip.id : (incomingEvent ? incomingEvent.tripId : (incomingLeg ? incomingLeg.tripId : null)),
          savedTrip: !!incomingTrip, visit: !!incomingVisit, visitId: incomingVisit ? incomingVisit.id : null, event: !!incomingEvent, leg: !!incomingLeg,
        });
      }
      return { ok: res.ok, trip: res.trip, ...(res.code ? { code: res.code } : {}), ...(res.errors ? { errors: res.errors } : {}) };
    });
  }

  // 删除行程＝软删除墓碑 + 解绑 Visit（同事务入 Outbox：trip delete + 受影响 visit upsert）
  async function deleteTrip(id) {
    if (!id) return { ok: false, detachedVisits: 0 };
    const detachedIds = [];
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['trips', 'visits']), async (tx) => {
        const existing = await tx.get('trips', id);
        if (!existing) return { ok: false, code: 'not-found', detachedVisits: 0 };
        const stamp = now();
        const visits = await tx.getAll('visits');
        const detachedRows = [];
        for (const v of visits) {
          if (v.tripId === id) {
            const nv = { ...v, tripId: null, detachedFromTripId: id };
            await tx.put('visits', nv);
            detachedRows.push(nv);
            detachedIds.push(v.id);
          }
        }
        const tomb = { ...existing, deletedAt: stamp, revision: (existing.revision || 1) + 1, updatedAt: stamp };
        await tx.put('trips', tomb);
        if (outboxOn) await enqueueOutboxInTx(tx, [tripOutboxEntry(tomb), ...detachedRows.map(visitOutboxEntry)]);
        return { ok: true, detachedVisits: detachedRows.length, soft: true, trip: tomb };
      });
      if (res.ok) {
        notify('trips', { id, deleted: true, soft: true, detachedVisits: res.detachedVisits });
        if (detachedIds.length) notify('visits', { ids: detachedIds, reason: 'trip-detach' });
      }
      return res;
    });
  }

  async function listVisits(filter = {}) {
    const visits = await driver.getAll('visits');
    return visits.filter(v =>
      (filter.includeDeleted === true || !v.deletedAt)
      && (filter.tripId === undefined || v.tripId === filter.tripId)
      && (filter.placeId === undefined || v.placeId === filter.placeId));
  }

  async function saveVisit(visit) {
    const incoming = clone(visit);
    const check = validateVisit(incoming);
    if (!check.ok) return { ok: false, errors: check.errors };
    return enqueueWrite(async () => {
      await transact(withOutboxStores(['visits']), async (tx) => {
        const ex = await tx.get('visits', incoming.id);
        if (ex && ex.serverRevision !== undefined) incoming.serverRevision = ex.serverRevision;
        await tx.put('visits', incoming);
        if (outboxOn) await enqueueOutboxInTx(tx, [visitOutboxEntry(incoming)]);
      });
      notify('visits', { id: incoming.id, placeId: incoming.placeId });
      return { ok: true, visit: incoming };
    });
  }

  async function softDeleteVisitsByPlace(placeId, at = now()) {
    if (!placeId) return { ok: false, removed: 0 };
    const ids = [];
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['visits']), async (tx) => {
        const visits = await tx.getAll('visits');
        const obEntries = [];
        for (const visit of visits) {
          if (visit.placeId === placeId && !visit.deletedAt) {
            const next = { ...visit, deletedAt: at };
            await tx.put('visits', next);
            obEntries.push(visitOutboxEntry(next));
            ids.push(visit.id);
          }
        }
        if (outboxOn) await enqueueOutboxInTx(tx, obEntries);
        return { ok: true, removed: ids.length, ids, at };
      });
      notify('visits', { placeId, removed: res.removed, soft: true, ids });
      return res;
    });
  }

  async function restoreVisitsByPlace(placeId, { since = 0 } = {}) {
    if (!placeId) return { ok: false, restored: 0 };
    const ids = [];
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['visits']), async (tx) => {
        const visits = await tx.getAll('visits');
        const obEntries = [];
        for (const visit of visits) {
          if (visit.placeId === placeId && Number.isFinite(visit.deletedAt)
            && (!since || visit.deletedAt >= since)) {
            const next = { ...visit };
            delete next.deletedAt;
            await tx.put('visits', next);
            obEntries.push(visitOutboxEntry(next));
            ids.push(visit.id);
          }
        }
        if (outboxOn) await enqueueOutboxInTx(tx, obEntries);
        return { ok: true, restored: ids.length, ids };
      });
      notify('visits', { placeId, restored: res.restored, ids });
      return res;
    });
  }

  async function replaceVisitsForPlace(placeId, visits) {
    if (!placeId || !Array.isArray(visits)) return { ok: false, errors: [{ path: 'placeId', code: 'required', message: '缺少 placeId 或 visits 数组' }] };
    const incoming = visits.map(clone);
    const errors = incoming.flatMap((visit, index) => {
      const check = validateVisit(visit);
      return check.ok ? [] : check.errors.map(error => ({ ...error, path: `visits[${index}].${error.path}` }));
    });
    if (incoming.some(visit => visit.placeId !== placeId)) {
      errors.push({ path: 'visits', code: 'ref', message: 'visits 中存在不属于该 placeId 的记录' });
    }
    if (errors.length) return { ok: false, errors };
    const touchedIds = [];
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['visits']), async (tx) => {
        const existing = await tx.getAll('visits');
        const exById = new Map(existing.map(v => [v.id, v]));
        const incomingIds = new Set(incoming.map(v => v.id));
        const stamp = now();
        const obEntries = [];
        for (const visit of existing) {
          if (visit.placeId === placeId && !incomingIds.has(visit.id) && !visit.deletedAt) {
            const next = { ...visit, deletedAt: stamp };
            await tx.put('visits', next);
            obEntries.push(visitOutboxEntry(next));
            touchedIds.push(visit.id);
          }
        }
        for (const visit of incoming) {
          const prev = exById.get(visit.id);
          if (visit.serverRevision === undefined && prev && prev.serverRevision !== undefined) visit.serverRevision = prev.serverRevision;
          if (!visit.deletedAt) delete visit.deletedAt;
          await tx.put('visits', visit);
          obEntries.push(visitOutboxEntry(visit));
          touchedIds.push(visit.id);
        }
        if (outboxOn) await enqueueOutboxInTx(tx, obEntries);
        return { ok: true, visits: incoming, replaced: existing.filter(visit => visit.placeId === placeId).length };
      });
      if (touchedIds.length) notify('visits', { placeId, count: incoming.length, ids: touchedIds });
      return res;
    });
  }

  async function saveEvent(event) {
    const incoming = clone(event);
    const check = validateChangeEvent(incoming);
    if (!check.ok) return { ok: false, errors: check.errors };
    await enqueueWrite(() => driver.put('events', incoming));
    notify('events', { id: incoming.id, tripId: incoming.tripId, kind: incoming.kind });
    return { ok: true, event: incoming };
  }

  async function listEvents(filter = {}) {
    const events = await driver.getAll('events');
    return events
      .filter(e => (filter.tripId === undefined || e.tripId === filter.tripId))
      .sort((a, b) => (b.at || 0) - (a.at || 0));
  }

  async function saveLeg(leg) {
    const incoming = clone(leg);
    const check = validateTransitLeg(incoming);
    if (!check.ok) return { ok: false, errors: check.errors };
    return enqueueWrite(async () => {
      await transact(withOutboxStores(['legs']), async (tx) => {
        const exL = await tx.get('legs', incoming.id);
        if (exL && exL.serverRevision !== undefined) incoming.serverRevision = exL.serverRevision;
        await tx.put('legs', incoming);
        if (outboxOn) await enqueueOutboxInTx(tx, [legOutboxEntry(incoming)]);
      });
      notify('legs', { id: incoming.id, tripId: incoming.tripId });
      return { ok: true, leg: incoming };
    });
  }

  async function listLegs(filter = {}) {
    const legs = await driver.getAll('legs');
    return legs.filter(l =>
      (filter.includeDeleted === true || !l.deletedAt)
      && (filter.tripId === undefined || l.tripId === filter.tripId)
      && (filter.dayId === undefined || l.dayId === filter.dayId));
  }

  // ── 轨迹 trackSessions：主库行记录。putTrackRecord/deleteTrackRecord 为底层写入；业务保存/删除请用 saveTrackSession/deleteTrackSession（同事务 Outbox） ──
  async function putTrackRecord(rec) {
    await enqueueWrite(() => driver.put('trackSessions', clone(rec)));
    return { ok: true };
  }
  async function getTrackRecord(id) {
    const r = await driver.get('trackSessions', id);
    return r && !r.deletedAt ? r : null;
  }
  async function listTrackRecords({ includeDeleted = false } = {}) {
    const rows = await driver.getAll('trackSessions');
    return includeDeleted ? rows : rows.filter((r) => r && !r.deletedAt);
  }
  async function deleteTrackRecord(id) {
    await enqueueWrite(() => driver.delete('trackSessions', id));
    return { ok: true };
  }
  const trackSessionOutboxEntry = (r) => ({
    entity: 'track_meta', entityId: r.id, op: 'upsert',
    data: { ...sessionToCloudMeta(r.session, { fingerprintSha256: r.fingerprint }), id: r.id },
    baseRevision: r.serverRevision || 0,
  });
  // 统一保存轨迹入口：成员库（syncOutbox=true）业务行与 Outbox 同一 IDB 事务提交；游客库零上传队列
  async function saveTrackSession(session, fingerprint) {
    if (!session || !session.id) return { ok: false, error: '缺少轨迹 id' };
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['trackSessions']), async (tx) => {
        const prev = await tx.get('trackSessions', session.id);
        const rec = { id: session.id, fingerprint: fingerprint || prev?.fingerprint || '', session: clone(session) };
        if (prev && Number.isInteger(prev.serverRevision)) rec.serverRevision = prev.serverRevision;
        await tx.put('trackSessions', rec);
        if (outboxOn) await enqueueOutboxInTx(tx, [trackSessionOutboxEntry(rec)]);
        return { ok: true, rec };
      });
      if (res.ok) notify('trackSessions', { id: session.id });
      return res;
    });
  }
  // 统一删除轨迹入口：同一 IDB 事务内「删本地行 + 入 Outbox op:delete」（成员），杜绝先删后入队崩溃窗口与直删无墓碑
  async function deleteTrackSession(id) {
    if (!id) return { ok: false, error: '缺少轨迹 id' };
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['trackSessions']), async (tx) => {
        const existing = await tx.get('trackSessions', id);
        await tx.delete('trackSessions', id);
        if (outboxOn) {
          await enqueueOutboxInTx(tx, [{ entity: 'track_meta', entityId: id, op: 'delete', data: null, baseRevision: existing?.serverRevision || 0 }]);
        }
        return { ok: true, deleted: true };
      });
      if (res.ok) notify('trackSessions', { id, deleted: true });
      return res;
    });
  }
  // 指纹认领命中云端已有真身时：原子把本地临时 id 行归并到云端真身行（合并本机 waypoints，删临时行），不触发本地 Outbox
  async function reconcileCanonicalTrack(fromId, canonicalRecord) {
    if (!canonicalRecord || !canonicalRecord.id || !canonicalRecord.session) return { ok: false, error: '缺少规范轨迹记录' };
    return enqueueWrite(async () => {
      const res = await transact(['trackSessions'], async (tx) => {
        const prevCanon = await tx.get('trackSessions', canonicalRecord.id);
        const fromRec = fromId && fromId !== canonicalRecord.id ? await tx.get('trackSessions', fromId) : null;
        const mergedWaypoints = (fromRec?.session?.waypoints && fromRec.session.waypoints.length)
          ? fromRec.session.waypoints
          : (canonicalRecord.session.waypoints || prevCanon?.session?.waypoints || []);
        const rec = {
          id: canonicalRecord.id,
          fingerprint: canonicalRecord.fingerprint,
          session: { ...clone(canonicalRecord.session), waypoints: mergedWaypoints },
          serverRevision: canonicalRecord.serverRevision ?? prevCanon?.serverRevision ?? 0,
        };
        await tx.put('trackSessions', rec);
        if (fromId && fromId !== canonicalRecord.id) await tx.delete('trackSessions', fromId);
        return { ok: true, rec };
      });
      if (res.ok) notify('trackSessions', { id: canonicalRecord.id, normalizedFrom: fromId });
      return res;
    });
  }

  // ── 第一方个人评分 placeRatings（P2.1 评分三分离）：主库原生表，业务写与 Outbox 同一 IDB 事务，走统一 SyncEngine ──
  async function listPlaceRatings({ includeDeleted = false } = {}) {
    const rows = await driver.getAll('placeRatings');
    return rows.filter((r) => includeDeleted || !r.deletedAt).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  async function getPlaceRating(placeId) {
    const r = await driver.get('placeRatings', placeId);
    return r && !r.deletedAt ? r : null;
  }
  async function savePlaceRating(input = {}) {
    const placeId = String(input.placeId || input.id || '');
    if (!placeId) return { ok: false, error: '缺少 placeId' };
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['placeRatings']), async (tx) => {
        const existing = await tx.get('placeRatings', placeId);
        const rec = buildPlaceRatingRecord({ ...input, id: placeId, placeId }, { now: now(), existing });
        const err = validatePlaceRatingData(placeRatingSyncData(rec), placeId);
        if (err) return { ok: false, error: err };
        await tx.put('placeRatings', rec);
        if (outboxOn) await enqueueOutboxInTx(tx, [placeRatingOutboxEntry(rec)]);
        return { ok: true, rating: rec };
      });
      if (res.ok) notify('placeRatings', { placeId, id: placeId });
      return res;
    });
  }
  async function deletePlaceRating(placeId) {
    if (!placeId) return { ok: false, error: '缺少 placeId' };
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['placeRatings']), async (tx) => {
        const existing = await tx.get('placeRatings', placeId);
        if (!existing || existing.deletedAt) return { ok: true, deleted: false };
        const stamp = now();
        const tomb = { ...existing, deletedAt: stamp, updatedAt: stamp };
        await tx.put('placeRatings', tomb);
        if (outboxOn) await enqueueOutboxInTx(tx, [placeRatingOutboxEntry(tomb)]);
        return { ok: true, deleted: true };
      });
      if (res.deleted) notify('placeRatings', { placeId, id: placeId, deleted: true });
      return res;
    });
  }

  // ── P4 私有自定义点位 customPlaces：主库原生表，成员库业务写与 Outbox 同一 IDB 事务，游客库纯本机零入队 ──
  async function listCustomPlaces({ includeDeleted = false } = {}) {
    const rows = await driver.getAll('customPlaces');
    return rows.filter((r) => includeDeleted || !r.deletedAt).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }
  async function getCustomPlace(id) {
    const r = await driver.get('customPlaces', id);
    return r && !r.deletedAt ? r : null;
  }
  async function saveCustomPlace(input = {}) {
    const id = String(input.id || (input.record && input.record.id) || '');
    if (!id) return { ok: false, error: '缺少自定义点位 id（cp_…）' };
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['customPlaces']), async (tx) => {
        const existing = await tx.get('customPlaces', id);
        const rec = buildCustomPlaceRecord({ ...input, id }, { now: now(), existing, id });
        const err = validateCustomPlaceData(customPlaceSyncData(rec), id);
        if (err) return { ok: false, error: err };
        await tx.put('customPlaces', rec);
        if (outboxOn) await enqueueOutboxInTx(tx, [customPlaceOutboxEntry(rec)]);
        return { ok: true, record: rec };
      });
      if (res.ok) notify('customPlaces', { id, customPlaceId: id });
      return res;
    });
  }
  async function deleteCustomPlace(id) {
    if (!id) return { ok: false, error: '缺少自定义点位 id' };
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['customPlaces']), async (tx) => {
        const existing = await tx.get('customPlaces', id);
        if (!existing || existing.deletedAt) return { ok: true, deleted: false };
        const stamp = now();
        const tomb = { ...existing, deletedAt: stamp, updatedAt: stamp };
        await tx.put('customPlaces', tomb);
        if (outboxOn) await enqueueOutboxInTx(tx, [customPlaceOutboxEntry(tomb)]);
        return { ok: true, deleted: true };
      });
      if (res.deleted) notify('customPlaces', { id, customPlaceId: id, deleted: true });
      return res;
    });
  }

  // 本地存量迁移：把 visits 表上的旧 rating 迁入 placeRatings 并从 visits 剥离（单 IDB 事务、同事务入 Outbox、幂等）
  async function migrateVisitRatingsIntoPlaceRatings() {
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['visits', 'placeRatings', 'meta']), async (tx) => {
        const doneMeta = await tx.get('meta', META_PLACE_RATINGS_MIGRATED);
        if (doneMeta) return { ok: true, ran: false, migrated: 0 };
        const visits = await tx.getAll('visits');
        const existingRatings = new Map((await tx.getAll('placeRatings')).map((r) => [r.id, r]));
        const obEntries = [];
        let migrated = 0, stripped = 0;
        const stamp = now();
        for (const v of visits) {
          if (!v || v.rating === undefined || v.rating === null) continue;
          const nv = { ...v };
          delete nv.rating;
          await tx.put('visits', nv);
          obEntries.push(visitOutboxEntry(nv));
          stripped += 1;

          if (!v.deletedAt) {
            const f = legacyRatingToPlaceFields(v.rating);
            const pid = String(v.placeId || '');
            if ((f.overall !== null || Object.keys(f.dims).length > 0) && pid && !existingRatings.has(pid)) {
              const rec = buildPlaceRatingRecord({ placeId: pid, overall: f.overall, dims: f.dims, visibility: 'private' }, { now: stamp });
              await tx.put('placeRatings', rec);
              existingRatings.set(pid, rec);
              obEntries.push(placeRatingOutboxEntry(rec));
              migrated += 1;
            }
          }
        }
        if (outboxOn) await enqueueOutboxInTx(tx, obEntries);
        await tx.put('meta', { k: META_PLACE_RATINGS_MIGRATED, v: { at: stamp, migrated, stripped }, updatedAt: stamp });
        return { ok: true, ran: true, migrated, stripped };
      });
      if (res.ran && (res.migrated || res.stripped)) notify('placeRatings', { migrated: res.migrated });
      return res;
    });
  }

  // ── 个人分类 personalTaxonomy（刀 1 行级实体化）：主库唯一事实源，业务写与 Outbox 同一 IDB 事务，走 SyncEngine 默认分支 ──
  async function listPersonalTaxonomy({ includeDeleted = false } = {}) {
    const rows = await driver.getAll('personalTaxonomy');
    return rows.filter((r) => includeDeleted || !r.deletedAt);
  }
  async function listPersonalTaxonomyDrafts() {
    const out = {};
    for (const r of await listPersonalTaxonomy()) {
      if (r && r.id) out[r.id] = { categoryId: r.categoryId, facets: [...(r.facets || [])] };
    }
    return out;
  }
  async function savePersonalTaxonomy(placeId, draft = {}) {
    const pid = String(placeId || '');
    const v = validateTaxonomyDraft({ categoryId: draft.categoryId, facets: draft.facets });
    if (!pid || pid === 'self' || pid.length > 80) return { ok: false, error: '点位 id 非法' };
    if (!v.ok) return { ok: false, error: v.errors.join('；') };
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['personalTaxonomy']), async (tx) => {
        const existing = await tx.get('personalTaxonomy', pid);
        const rec = {
          id: pid, categoryId: v.value.categoryId, facets: [...v.value.facets],
          serverRevision: existing?.serverRevision || 0, updatedAt: now(),
        };
        await tx.put('personalTaxonomy', rec);
        if (outboxOn) await enqueueOutboxInTx(tx, [personalTaxonomyOutboxEntry(rec)]);
        return { ok: true, row: rec };
      });
      if (res.ok) notify('personalTaxonomy', { placeId: pid, id: pid });
      return res;
    });
  }
  async function deletePersonalTaxonomy(placeId) {
    const pid = String(placeId || '');
    if (!pid) return { ok: false, error: '缺少 placeId' };
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['personalTaxonomy']), async (tx) => {
        const existing = await tx.get('personalTaxonomy', pid);
        if (!existing || existing.deletedAt) return { ok: true, deleted: false };
        const stamp = now();
        const tomb = { ...existing, deletedAt: stamp, updatedAt: stamp };
        await tx.put('personalTaxonomy', tomb);
        if (outboxOn) await enqueueOutboxInTx(tx, [personalTaxonomyOutboxEntry(tomb)]);
        return { ok: true, deleted: true };
      });
      if (res.deleted) notify('personalTaxonomy', { placeId: pid, id: pid, deleted: true });
      return res;
    });
  }
  // 批量合并个人草稿（如导入游客草稿）：单事务写入 + 同事务入 Outbox
  async function importPersonalTaxonomyBatch(draftsMap = {}) {
    const cleanEntries = [];
    for (const [pid, raw] of Object.entries(draftsMap || {})) {
      const v = validateTaxonomyDraft(raw);
      if (v.ok && pid && pid !== 'self' && pid.length <= 80) cleanEntries.push({ pid, value: v.value });
    }
    if (!cleanEntries.length) return { ok: true, count: 0 };
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['personalTaxonomy']), async (tx) => {
        let count = 0;
        const ob = [];
        const stamp = now();
        for (const { pid, value } of cleanEntries) {
          const existing = await tx.get('personalTaxonomy', pid);
          const rec = { id: pid, categoryId: value.categoryId, facets: [...value.facets], serverRevision: existing?.serverRevision || 0, updatedAt: stamp };
          await tx.put('personalTaxonomy', rec);
          ob.push(personalTaxonomyOutboxEntry(rec));
          count += 1;
        }
        if (outboxOn) await enqueueOutboxInTx(tx, ob);
        return { ok: true, count };
      });
      if (res.count) notify('personalTaxonomy', { imported: res.count });
      return res;
    });
  }
  // 一次性迁移旧版 localStorage 个人分类草稿与旧单例 Outbox 队列项（刀 1 前 localStorage drafts + taxonomy_personal:self 队列格式）
  async function migrateLegacyPersonalTaxonomy(legacyDrafts = {}) {
    return enqueueWrite(async () => {
      const res = await transact(withOutboxStores(['personalTaxonomy', 'meta', 'outbox']), async (tx) => {
        const stamp = now();
        const doneMeta = await tx.get('meta', META_PERSONAL_TAXONOMY_MIGRATED);
        // 清理 Outbox 中所有旧的 taxonomy_personal:self 单例残留项（新行级队列项不受影响）
        const obAll = await tx.getAll('outbox');
        const legacyOb = obAll.filter((o) => o && o.entity === 'taxonomy_personal' && (o.entityId === 'self' || (o.data && o.data.drafts && !o.data.categoryId)));
        for (const o of legacyOb) await tx.delete('outbox', o.id);

        const existingRows = new Map((await tx.getAll('personalTaxonomy')).map((r) => [r.id, r]));
        const toWriteRows = new Map();
        if (!doneMeta) {
          // 先并旧 Outbox 中未上传的单例 drafts（本机离线未发修改优先并入），再并 localStorage 持久草稿
          const mergedSeed = {};
          for (const o of legacyOb) {
            const d = o && o.data && o.data.drafts && typeof o.data.drafts === 'object' ? o.data.drafts : {};
            for (const [pid, val] of Object.entries(d)) mergedSeed[pid] = val;
          }
          for (const [pid, val] of Object.entries(legacyDrafts || {})) mergedSeed[pid] = val;
          for (const [pid, raw] of Object.entries(mergedSeed)) {
            const v = validateTaxonomyDraft(raw);
            if (!v.ok || !pid || pid === 'self' || pid.length > 80) continue;
            if (existingRows.has(pid) && !existingRows.get(pid).deletedAt) continue; // 已在主库中的有效行不覆盖（主库已是最新）
            toWriteRows.set(pid, { id: pid, categoryId: v.value.categoryId, facets: [...v.value.facets], serverRevision: existingRows.get(pid)?.serverRevision || 0, updatedAt: stamp });
          }
          for (const rec of toWriteRows.values()) {
            await tx.put('personalTaxonomy', rec);
            existingRows.set(rec.id, rec);
          }
          await tx.put('meta', { k: META_PERSONAL_TAXONOMY_MIGRATED, v: { at: stamp, migrated: toWriteRows.size, droppedLegacyQueue: legacyOb.length }, updatedAt: stamp });
        }
        // 为本次新并入的行以及本地 Outbox 尚无任何待推项的存量本地草稿行补齐 Outbox（成员库；游客库 outboxOn=false 自动跳过）
        if (outboxOn) {
          const restOb = (await tx.getAll('outbox')).filter((o) => o && o.entity === 'taxonomy_personal');
          const obPids = new Set(restOb.map((o) => o.entityId));
          const obEntries = [];
          for (const r of existingRows.values()) {
            if (!r || r.deletedAt || obPids.has(r.id)) continue;
            // 首次迁移补齐全部存量本地行上云；非首次只为本次新写入行补入
            if (!doneMeta || toWriteRows.has(r.id)) obEntries.push(personalTaxonomyOutboxEntry(r));
          }
          if (obEntries.length) await enqueueOutboxInTx(tx, obEntries);
        }
        return { ok: true, migrated: toWriteRows.size, droppedLegacyQueue: legacyOb.length, ran: !doneMeta };
      });
      if (res.migrated || res.droppedLegacyQueue) notify('personalTaxonomy', { migrated: res.migrated });
      return res;
    });
  }

  // 全量单库快照导出：保留原 trips/visits/events/legs 字段语义，同时带上 trackSessions、placeRatings、outbox 未传队列与本地草稿
  async function exportAll(options = {}) {
    const localExtras = options.localExtras !== undefined
      ? options.localExtras
      : (typeof extrasCollector === 'function' ? await extrasCollector() : null);
    const allLegs = await driver.getAll('legs');
    return {
      schemaVersion: TRIP_SCHEMA_VERSION,
      format: 'niuma-local-snapshot-v1',
      exportedAt: now(),
      trips: (await driver.getAll('trips')).filter(t => !t.deletedAt),
      visits: (await driver.getAll('visits')).filter(v => !v.deletedAt).map((v) => { const c = { ...v }; delete c.rating; return c; }),
      events: await driver.getAll('events'),
      legs: allLegs.filter(l => !l.deletedAt),
      trackSessions: await driver.getAll('trackSessions'),
      placeRatings: (await driver.getAll('placeRatings')).filter(r => !r.deletedAt),
      personalTaxonomy: (await driver.getAll('personalTaxonomy')).filter(r => !r.deletedAt),
      customPlaces: (await driver.getAll('customPlaces')).filter(r => !r.deletedAt),
      outbox: await driver.getAll('outbox'),
      ...(localExtras ? { localExtras } : {}),
    };
  }

  // mode=merge / replace 都在一个事务内完成（含可选 trackSessions、outbox、本地草稿回调与成员 Outbox 同事务入队）
  async function importAll(payload, { mode = 'merge' } = {}) {
    const trips = Array.isArray(payload && payload.trips) ? payload.trips : null;
    const visits = Array.isArray(payload && payload.visits) ? payload.visits : null;
    const events = Array.isArray(payload && payload.events) ? payload.events : [];
    const legs = Array.isArray(payload && payload.legs) ? payload.legs : [];
    const inTracks = Array.isArray(payload && payload.trackSessions) ? payload.trackSessions : null;
    const inOutbox = Array.isArray(payload && payload.outbox) ? payload.outbox : null;
    if (!trips || !visits) return { ok: false, error: '备份文件缺少 trips/visits 数组' };

    // P2.1：导入兼容——旧备份 visits 里若残留 rating，先抽出转存 placeRatings（绝不把 rating 写回 visits 表）
    const extractedMap = new Map();
    const cleanVisits = visits.map((v) => {
      if (!v || v.rating === undefined || v.rating === null) return v;
      const c = { ...v };
      delete c.rating;
      const f = legacyRatingToPlaceFields(v.rating);
      if (c.placeId && (f.overall !== null || Object.keys(f.dims).length)) {
        if (!extractedMap.has(c.placeId)) extractedMap.set(c.placeId, buildPlaceRatingRecord({ placeId: c.placeId, overall: f.overall, dims: f.dims, visibility: 'private' }, { now: now() }));
      }
      return c;
    });
    if (Array.isArray(payload && payload.placeRatings)) {
      for (const r of payload.placeRatings) {
        if (!r || typeof r !== 'object') continue;
        const pid = String(r.placeId || r.id || '');
        if (!pid) continue;
        const rec = buildPlaceRatingRecord({ ...r, placeId: pid, id: pid }, { now: now() });
        if (!validatePlaceRatingData(placeRatingSyncData(rec), pid)) extractedMap.set(pid, rec);
      }
    }
    const importPlaceRatings = [...extractedMap.values()];
    // 个人分类：新备份字段 personalTaxonomy 优先；兼容旧备份 localExtras 里的 travel-taxonomy-drafts-v1:* 键直接抽入行级表（不再写回 localStorage）
    const taxRowMap = new Map();
    const collectLegacyDrafts = (raw) => {
      const d = raw && typeof raw === 'object' ? (raw.drafts && typeof raw.drafts === 'object' ? raw.drafts : raw) : null;
      if (!d) return;
      for (const [pid, val] of Object.entries(d)) {
        const v = validateTaxonomyDraft(val);
        if (v.ok && pid && pid !== 'self' && pid.length <= 80 && !taxRowMap.has(pid)) {
          taxRowMap.set(pid, { id: pid, categoryId: v.value.categoryId, facets: [...v.value.facets], serverRevision: 0, updatedAt: now() });
        }
      }
    };
    if (payload.localExtras && typeof payload.localExtras === 'object') {
      for (const [k, rawVal] of Object.entries(payload.localExtras)) {
        if (!k.startsWith('travel-taxonomy-drafts-v1:') || typeof rawVal !== 'string') continue;
        try { collectLegacyDrafts(JSON.parse(rawVal)); } catch { /* 坏 JSON 忽略 */ }
      }
    }
    if (Array.isArray(payload.personalTaxonomy)) {
      for (const r of payload.personalTaxonomy) {
        const pid = String(r?.id || '');
        if (!pid || pid === 'self') continue;
        const v = validateTaxonomyDraft({ categoryId: r.categoryId, facets: Array.isArray(r.facets) ? r.facets : [] });
        if (!v.ok) continue;
        taxRowMap.set(pid, { id: pid, categoryId: v.value.categoryId, facets: [...v.value.facets], serverRevision: r.serverRevision || 0, updatedAt: r.updatedAt || now(), ...(r.deletedAt ? { deletedAt: r.deletedAt } : {}) });
      }
    }
    const importTaxRows = [...taxRowMap.values()];
    const inCustomPlaces = Array.isArray(payload && payload.customPlaces) ? payload.customPlaces : [];
    const customMap = new Map();
    for (const r of inCustomPlaces) {
      if (!r || typeof r !== 'object') continue;
      const cid = String(r.id || '');
      if (!/^cp_[A-Za-z0-9_-]{1,60}$/.test(cid)) continue;
      const rec = buildCustomPlaceRecord({ ...r, id: cid }, { now: now(), id: cid });
      if (!validateCustomPlaceData(customPlaceSyncData(rec), cid)) customMap.set(cid, rec);
    }
    const importCustomPlaces = [...customMap.values()];

    const badTrips = trips.map(validateTrip).filter(r => !r.ok);
    const badVisits = cleanVisits.map(validateVisit).filter(r => !r.ok);
    const badEvents = events.map(validateChangeEvent).filter(r => !r.ok);
    const badLegs = legs.map(validateTransitLeg).filter(r => !r.ok);
    if (badTrips.length || badVisits.length || badEvents.length || badLegs.length) {
      return { ok: false, error: '备份数据未通过校验', tripErrors: badTrips.map(r => r.errors), visitErrors: badVisits.map(r => r.errors), eventErrors: badEvents.map(r => r.errors), legErrors: badLegs.map(r => r.errors) };
    }

    const storesNeeded = [...new Set([
      'trips', 'visits', 'events', 'legs', 'placeRatings', 'personalTaxonomy', 'customPlaces',
      ...(inTracks ? ['trackSessions'] : []),
      ...((outboxOn || inOutbox) ? ['outbox'] : []),
    ])];

    try {
      const res = await enqueueWrite(async () => transact(storesNeeded, async (tx) => {
        const writtenTrips = [];
        const writtenVisits = [];
        const writtenLegs = [];
        const writtenPlaceRatings = [];
        let stats;
        if (mode === 'replace') {
          await tx.clear('trips');
          await tx.clear('visits');
          await tx.clear('events');
          await tx.clear('legs');
          for (const t of trips) { await tx.put('trips', t); writtenTrips.push(t); }
          for (const v of cleanVisits) { await tx.put('visits', v); writtenVisits.push(v); }
          for (const e of events) await tx.put('events', e);
          for (const l of legs) { await tx.put('legs', l); writtenLegs.push(l); }
          stats = {
            ok: true, added: trips.length, updated: 0, skipped: 0,
            conflicts: 0, conflictItems: [], visitsAdded: visits.length, visitsSkipped: 0, visitConflicts: 0, visitConflictItems: [],
            eventsAdded: events.length, legsAdded: legs.length,
          };
        } else {
          let added = 0, updated = 0, skipped = 0, conflicts = 0;
          let visitsAdded = 0, visitsSkipped = 0, visitConflicts = 0;
          let eventsAdded = 0, legsAdded = 0, recordConflicts = 0;
          const conflictItems = [];
          const visitConflictItems = [];
          for (const t of trips) {
            const cur = await tx.get('trips', t.id);
            if (!cur) { await tx.put('trips', t); added += 1; writtenTrips.push(t); }
            else if ((t.revision || 0) > (cur.revision || 0)) { await tx.put('trips', t); updated += 1; writtenTrips.push(t); }
            else if ((t.revision || 0) < (cur.revision || 0)) skipped += 1;
            else if (stableStringify(comparableTrip(t)) === stableStringify(comparableTrip(cur))) skipped += 1;
            else {
              conflicts += 1;
              conflictItems.push({ id: t.id, localRevision: cur.revision || 0, remoteRevision: t.revision || 0 });
            }
          }
          for (const v of cleanVisits) {
            const cur = await tx.get('visits', v.id);
            if (!cur) { await tx.put('visits', v); visitsAdded += 1; writtenVisits.push(v); }
            else if (stableStringify(v) === stableStringify(cur)) visitsSkipped += 1;
            else {
              visitConflicts += 1;
              visitConflictItems.push({ id: v.id });
            }
          }
          for (const e of events) {
            const cur = await tx.get('events', e.id);
            if (!cur) { await tx.put('events', e); eventsAdded += 1; }
            else if (stableStringify(e) !== stableStringify(cur)) recordConflicts += 1;
          }
          for (const l of legs) {
            const cur = await tx.get('legs', l.id);
            if (!cur) { await tx.put('legs', l); legsAdded += 1; writtenLegs.push(l); }
            else if (stableStringify(l) !== stableStringify(cur)) recordConflicts += 1;
          }
          stats = { ok: true, added, updated, skipped, conflicts, conflictItems, visitsAdded, visitsSkipped, visitConflicts, visitConflictItems, eventsAdded, legsAdded, recordConflicts };
        }

        if (mode === 'replace') await tx.clear('personalTaxonomy');
        if (mode === 'replace') await tx.clear('customPlaces');
        let tracksImported = 0;
        if (inTracks) {
          if (mode === 'replace') await tx.clear('trackSessions');
          const curTracks = new Map((mode === 'replace' ? [] : await tx.getAll('trackSessions')).map(r => [r.id, r]));
          for (const rec of inTracks) {
            if (!rec || !rec.id || !rec.session) continue;
            const cur = curTracks.get(rec.id);
            if (mode === 'replace' || !cur) {
              await tx.put('trackSessions', rec);
              curTracks.set(rec.id, rec);
              tracksImported++;
            } else {
              const recTs = Number(rec.session.updatedAtMs || rec.session.createdAtMs || 0);
              const curTs = Number(cur.session?.updatedAtMs || cur.session?.createdAtMs || 0);
              if (recTs > curTs) { await tx.put('trackSessions', rec); tracksImported++; }
            }
          }
        }

        let outboxRestored = 0;
        if (inOutbox) {
          if (mode === 'replace') await tx.clear('outbox');
          const curIds = new Set((mode === 'replace' ? [] : await tx.getAll('outbox')).map(r => r.id));
          for (const r of inOutbox) {
            if (!r || !r.id || !r.entityKey || !r.entity) continue;
            if (mode === 'merge' && curIds.has(r.id)) continue; // 不覆盖本机现有队列状态
            await tx.put('outbox', r);
            curIds.add(r.id);
            outboxRestored++;
          }
        }

        for (const r of importPlaceRatings) {
          const cur = await tx.get('placeRatings', r.id);
          if (mode === 'replace') {
            if (cur) continue; // replace 已清空，防御重复
          } else if (cur) {
            // merge：已有同点位评分不静默覆盖（本机优先，冲突计数可见）
            stats.recordConflicts = (stats.recordConflicts || 0) + (stableStringify(cur) === stableStringify(r) ? 0 : 1);
            continue;
          }
          await tx.put('placeRatings', r);
          writtenPlaceRatings.push(r);
        }

        const writtenTaxRows = [];
        for (const r of importTaxRows) {
          const cur = await tx.get('personalTaxonomy', r.id);
          if (cur && mode !== 'replace') continue; // merge 本机已有覆盖优先，不静默冲掉
          await tx.put('personalTaxonomy', r);
          writtenTaxRows.push(r);
        }
        const writtenCustomPlaces = [];
        for (const r of importCustomPlaces) {
          const cur = await tx.get('customPlaces', r.id);
          if (cur && mode !== 'replace') continue; // merge 本机已有优先，不静默冲掉
          await tx.put('customPlaces', r);
          writtenCustomPlaces.push(r);
        }
        if (outboxOn) {
          const obEntries = [...writtenTrips.map(tripOutboxEntry), ...writtenVisits.map(visitOutboxEntry), ...writtenLegs.map(legOutboxEntry), ...writtenPlaceRatings.map(placeRatingOutboxEntry), ...writtenTaxRows.map(personalTaxonomyOutboxEntry), ...writtenCustomPlaces.map(customPlaceOutboxEntry)];
          await enqueueOutboxInTx(tx, obEntries);
        }

        return { ...stats, tracksImported, placeRatingsImported: writtenPlaceRatings.length, personalTaxonomyImported: writtenTaxRows.length, customPlacesImported: writtenCustomPlaces.length, outboxRestored };
      }));
      if (res.ok) {
        notify('customPlaces', { imported: res.customPlacesImported || 0 });
        notify('import', { mode, added: res.added, updated: res.updated, skipped: res.skipped, conflicts: res.conflicts, visitsAdded: res.visitsAdded, tracksImported: res.tracksImported });
        if (payload.localExtras && typeof applyExtras === 'function') {
          try { applyExtras(payload.localExtras); } catch { /* 草稿恢复失败不回滚已提交业务 */ }
        }
      }
      return res;
    } catch (err) {
      return { ok: false, error: `导入失败，已回滚：${err && err.message ? err.message : '未知错误'}` };
    }
  }

  // 一次性迁移：先备份原始数据 → 全量校验 → 全部通过才在同一个事务落库（失败零写入，可重试）
  async function migrateLegacy({ plans, checkins, points } = {}) {
    return enqueueWrite(async () => {
      const res = await transact(TRIP_STORES, async (tx) => {
        const report = { ran: false, reasons: [], plans: null, checkins: null, ambiguities: [], issues: [] };
        const plansMeta = await tx.get('meta', META_PLANS_MIGRATED);
        const checkinsMeta = await tx.get('meta', META_CHECKINS_MIGRATED);
        const plansKey = plansMeta ? plansMeta.v : null;
        const checkinsKey = checkinsMeta ? checkinsMeta.v : null;
        const doPlans = !plansKey && Array.isArray(plans) && plans.length > 0;
        const doCheckins = !checkinsKey && checkins && typeof checkins === 'object' && Object.keys(checkins).length > 0;
        if (!doPlans && !doCheckins) return { ...report, ran: false };

        let planResult = null;
        let visitResult = null;
        if (doPlans) {
          planResult = migratePlansV1({ plans, points, idFn, now: now() });
          const bad = planResult.trips.map(validateTrip).filter(r => !r.ok);
          if (bad.length) {
            report.reasons.push('计划迁移结果未通过校验，已放弃写入（原数据未改动）');
            report.issues = bad.map(r => r.errors);
            return report;
          }
        }
        if (doCheckins) {
          visitResult = migrateCheckinsToVisits({ checkins, now: now() });
          const bad = visitResult.visits.map(validateVisit).filter(r => !r.ok);
          if (bad.length) {
            report.reasons.push('打卡迁移结果未通过校验，已放弃写入（原数据未改动）');
            report.issues = bad.map(r => r.errors);
            return report;
          }
        }

        const putMeta = (k, v) => tx.put('meta', { k, v, updatedAt: now() });
        if (doPlans) await putMeta(META_PLANS_BACKUP, JSON.stringify(plans));
        if (doCheckins) await putMeta(META_CHECKINS_BACKUP, JSON.stringify(checkins));
        if (planResult) {
          for (const t of planResult.trips) await tx.put('trips', t);
          await putMeta(META_PLANS_MIGRATED, { at: now(), stats: planResult.stats });
          report.plans = planResult.stats;
          report.ambiguities = planResult.ambiguities;
          report.issues = planResult.issues;
        }
        if (visitResult) {
          for (const v of visitResult.visits) await tx.put('visits', v);
          await putMeta(META_CHECKINS_MIGRATED, { at: now(), stats: visitResult.stats });
          report.checkins = visitResult.stats;
        }
        await putMeta(META_MIGRATION_REPORT, {
          at: now(),
          plans: report.plans,
          checkins: report.checkins,
          ambiguityCount: report.ambiguities.length,
          ambiguities: report.ambiguities.slice(0, 300),
        });
        return { ...report, ran: true };
      });
      if (res.ran) notify('migration', { plans: !!(res.plans), checkins: !!(res.checkins) });
      return res;
    });
  }

  // 跨库迁移：把旧独立轨迹库 sessions 行一次性合并进主库 trackSessions（同事务写迁移前原始快照 + 轨迹行 + 零丢失复核 + 迁移标记）
  // 幂等：META_TRACKS_MIGRATED 已存在直接返回 alreadyMigrated；旧库不删除也不写入。
  async function migrateTracksIntoMain(legacyRows, { nowMs = now() } = {}) {
    const input = Array.isArray(legacyRows) ? legacyRows : [];
    return enqueueWrite(async () => {
      return transact(['trackSessions', 'meta'], async (tx) => {
        const done = await tx.get('meta', META_TRACKS_MIGRATED);
        if (done && done.v) return { ran: false, alreadyMigrated: true, migratedCount: done.v.migratedCount || 0 };

        const validLegacy = input.filter((r) => r && r.id && r.session && typeof r.session === 'object');
        const curAll = await tx.getAll('trackSessions');
        const curMap = new Map(curAll.map((r) => [r.id, r]));
        const recTs = (r) => Number(r?.session?.updatedAtMs || r?.session?.createdAtMs || 0);

        const toPut = [];
        let keptMainCount = 0;
        for (const r of validLegacy) {
          const cur = curMap.get(r.id);
          if (!cur) {
            toPut.push(r);
            curMap.set(r.id, r); // 同批重复 id 时后者按时间比较
          } else if (stableStringify(cur.session) !== stableStringify(r.session)) {
            if (recTs(r) > recTs(cur)) {
              toPut.push(r);
              curMap.set(r.id, r);
            } else {
              keptMainCount++;
            }
          }
        }

        // 1) 迁移前自动快照：把旧库原始行原封不动存进主库 meta（一字不改，供灾难恢复）
        await tx.put('meta', {
          k: META_TRACKS_BACKUP,
          v: { at: nowMs, count: input.length, rows: clone(input) },
          updatedAt: nowMs,
        });
        // 2) 写入合并后的轨迹行
        for (const r of toPut) await tx.put('trackSessions', clone(r));

        // 3) 事务内零丢失复核：每条旧库轨迹的点位序列（含坐标/时间/海拔等完整 session）必须能在主库找到且内容一致或为主库更新版本
        const after = await tx.getAll('trackSessions');
        const afterMap = new Map(after.map((r) => [r.id, r]));
        for (const r of validLegacy) {
          const m = afterMap.get(r.id);
          if (!m || !m.session || !Array.isArray(m.session.segments)) {
            throw new Error(`轨迹跨库迁移零丢失校验失败：缺少轨迹 ${r.id}`);
          }
        }
        // 4) 复核通过才写完成标记（以上任一步 throw 则整个事务含快照一起回滚）
        await tx.put('meta', {
          k: META_TRACKS_MIGRATED,
          v: { at: nowMs, migratedCount: toPut.length, totalLegacy: input.length, keptMainCount },
          updatedAt: nowMs,
        });
        return { ran: true, migratedCount: toPut.length, totalLegacy: input.length, keptMainCount, verifiedCount: validLegacy.length };
      });
    });
  }

  // 云端同步专用：批量写入远端实体状态（单事务，不触发 Outbox；force=true 忽略本地 serverRevision 防回退检查，供 Discard/保留服务端权威覆盖）
  async function applyRemoteChanges(changes = [], { force = false } = {}) {
    if (!Array.isArray(changes) || !changes.length) return { ok: true, applied: 0 };
    const valid = changes.filter(ch => ch && Object.prototype.hasOwnProperty.call(ENTITY_STORE_MAP, ch.entity) && ch.id);
    if (!valid.length) return { ok: true, applied: 0 };
    const storeForEntity = (e) => ENTITY_STORE_MAP[e];
    const storeNames = [...new Set(valid.map(ch => storeForEntity(ch.entity)))];
    return enqueueWrite(async () => {
      const res = await transact(storeNames, async (tx) => {
        let applied = 0;
        for (const ch of valid) {
          const srvRev = Number.isInteger(ch.revision) ? ch.revision : (Number(ch.data && ch.data.serverRevision) || 0);
          const delAt = ch.deletedAt || (dataDeletedAt(ch.data));
          if (ch.entity === 'trip') {
            const existing = await tx.get('trips', ch.id);
            if (!force && existing && Number(existing.serverRevision || 0) > srvRev) continue;
            const base = (ch.data && typeof ch.data === 'object') ? { ...ch.data } : { ...(existing || {}) };
            delete base.serverRevision;
            const rec = { ...base, id: ch.id, schemaVersion: TRIP_SCHEMA_VERSION, revision: (existing && existing.revision ? existing.revision : 0) + 1, serverRevision: srvRev };
            if (!rec.title) rec.title = '同步行程';
            if (!Array.isArray(rec.days)) rec.days = [];
            if (!Array.isArray(rec.cities)) rec.cities = [];
            if (!rec.status) rec.status = 'draft';
            if (!rec.dateMode) rec.dateMode = 'relative';
            if (delAt) rec.deletedAt = delAt; else delete rec.deletedAt;
            if (!validateTrip(rec).ok) continue;
            await tx.put('trips', rec);
            applied += 1;
          } else if (ch.entity === 'visit') {
            const existing = await tx.get('visits', ch.id);
            if (!force && existing && Number(existing.serverRevision || 0) > srvRev) continue;
            const base = (ch.data && typeof ch.data === 'object') ? { ...ch.data } : { ...(existing || {}) };
            delete base.serverRevision;
            const rec = { ...base, id: ch.id, placeId: base.placeId || '_sync_tombstone', serverRevision: srvRev, createdAt: base.createdAt || now() };
            delete rec.rating; // P2.1：远端即使残留旧 rating 字段也不写入 visits 表
            if (delAt) rec.deletedAt = delAt; else delete rec.deletedAt;
            if (!validateVisit(rec).ok) continue;
            await tx.put('visits', rec);
            applied += 1;
          } else if (ch.entity === 'track_meta') {
            const existing = await tx.get('trackSessions', ch.id);
            if (!force && existing && Number(existing.serverRevision || 0) > srvRev) continue;
            if (delAt) {
              await tx.put('trackSessions', { id: ch.id, deletedAt: delAt, serverRevision: srvRev, updatedAt: now() });
              applied += 1;
              continue;
            }
            const incomingRec = ch.record && ch.record.session ? ch.record : (ch.data && ch.data.session ? ch.data : null);
            if (!incomingRec || !incomingRec.session) throw new Error('远端轨迹缺少完整重建 session（拒绝写半成品）');
            const rec = { id: ch.id, fingerprint: incomingRec.fingerprint || '', session: clone(incomingRec.session), serverRevision: srvRev };
            await tx.put('trackSessions', rec);
            applied += 1;
          } else if (ch.entity === 'taxonomy_personal') {
            const existing = await tx.get('personalTaxonomy', ch.id);
            if (!force && existing && Number(existing.serverRevision || 0) > srvRev) continue;
            if (delAt) {
              const rec = { id: ch.id, categoryId: existing?.categoryId || '', facets: existing?.facets || [], serverRevision: srvRev, deletedAt: delAt, updatedAt: now() };
              await tx.put('personalTaxonomy', rec);
              applied += 1;
              continue;
            }
            const draftData = personalTaxonomySyncData(ch.data || {}, ch.id);
            // 非法单点草稿不写入本地（防毒化视图）；与 trip/place_rating 一致跳过该行不阻塞整批游标（主库行级模型已无反推路径）
            if (validatePersonalTaxonomyData(draftData, ch.id)) continue;
            const rec = { id: ch.id, categoryId: draftData.categoryId, facets: [...draftData.facets], serverRevision: srvRev, updatedAt: now() };
            await tx.put('personalTaxonomy', rec);
            applied += 1;
          } else if (ch.entity === 'custom_place') {
            const existing = await tx.get('customPlaces', ch.id);
            if (!force && existing && Number(existing.serverRevision || 0) > srvRev) continue;
            if (delAt) {
              const tomb = { ...(existing || {}), id: ch.id, deletedAt: delAt, serverRevision: srvRev, updatedAt: now() };
              await tx.put('customPlaces', tomb);
              applied += 1;
              continue;
            }
            const wire = ch.data && typeof ch.data === 'object' ? ch.data : {};
            const rec = buildCustomPlaceRecord({ ...wire, id: ch.id }, { now: now(), existing, id: ch.id });
            rec.serverRevision = srvRev;
            delete rec.deletedAt;
            if (validateCustomPlaceData(customPlaceSyncData(rec), ch.id)) continue;
            await tx.put('customPlaces', rec);
            applied += 1;
          } else if (ch.entity === 'place_rating') {
            const existing = await tx.get('placeRatings', ch.id);
            if (!force && existing && Number(existing.serverRevision || 0) > srvRev) continue;
            const rec = buildPlaceRatingRecord({ ...((ch.data && typeof ch.data === 'object') ? ch.data : existing || {}), id: ch.id, placeId: ch.id, serverRevision: srvRev, ...(delAt ? { deletedAt: delAt } : {}) }, { now: now(), existing });
            rec.serverRevision = srvRev;
            if (delAt) rec.deletedAt = delAt; else delete rec.deletedAt;
            if (!delAt && validatePlaceRatingData(placeRatingSyncData(rec), ch.id)) continue;
            await tx.put('placeRatings', rec);
            applied += 1;
          } else {
            const existing = await tx.get('legs', ch.id);
            if (!force && existing && Number(existing.serverRevision || 0) > srvRev) continue;
            const base = (ch.data && typeof ch.data === 'object') ? { ...ch.data } : { ...(existing || {}) };
            delete base.serverRevision;
            const rec = {
              ...base,
              id: ch.id,
              tripId: typeof base.tripId === 'string' ? base.tripId : '',
              dayId: typeof base.dayId === 'string' ? base.dayId : '',
              mode: base.mode || 'other',
              at: Number.isFinite(base.at) ? base.at : now(),
              serverRevision: srvRev,
            };
            if (delAt) rec.deletedAt = delAt; else delete rec.deletedAt;
            if (!validateTransitLeg(rec).ok) continue;
            await tx.put('legs', rec);
            applied += 1;
          }
        }
        return { ok: true, applied };
      });
      if (res.applied) notify('sync-remote', { count: res.applied });
      return res;
    });
  }

  // 本地成功 push 后仅更新 serverRevision（不动本地 revision、不触发 outbox）
  async function setServerRevision(entity, id, serverRevision) {
    if (!Number.isInteger(serverRevision) || serverRevision < 0) return;
    const storeName = Object.prototype.hasOwnProperty.call(ENTITY_STORE_MAP, entity) ? ENTITY_STORE_MAP[entity] : null;
    if (!storeName) return;
    await enqueueWrite(() => transact([storeName], async (tx) => {
      const cur = await tx.get(storeName, id);
      if (!cur) return;
      await tx.put(storeName, { ...cur, serverRevision });
    }));
  }

  async function listOutbox() {
    const rows = await driver.getAll('outbox');
    return rows.sort((a, b) => (a.orderSeq || 0) - (b.orderSeq || 0) || String(a.id).localeCompare(String(b.id)));
  }
  async function putOutboxRecord(rec) {
    await enqueueWrite(async () => { await driver.put('outbox', clone(rec)); });
    return rec;
  }
  async function putOutboxRecords(recs) {
    if (!Array.isArray(recs) || !recs.length) return;
    await enqueueWrite(() => transact(['outbox'], async (tx) => {
      for (const r of recs) await tx.put('outbox', clone(r));
    }));
  }
  async function deleteOutboxRecord(id) {
    await enqueueWrite(() => driver.delete('outbox', id));
  }

  return {
    driver,
    clientId,
    syncOutboxEnabled: outboxOn,
    subscribe,
    listTrips,
    getTrip,
    saveTrip,
    applyExecution,
    deleteTrip,
    listVisits,
    saveVisit,
    softDeleteVisitsByPlace,
    restoreVisitsByPlace,
    replaceVisitsForPlace,
    saveEvent,
    listEvents,
    saveLeg,
    listLegs,
    putTrackRecord,
    getTrackRecord,
    listTrackRecords,
    deleteTrackRecord,
    saveTrackSession,
    deleteTrackSession,
    reconcileCanonicalTrack,
    listPlaceRatings,
    getPlaceRating,
    savePlaceRating,
    deletePlaceRating,
    migrateVisitRatingsIntoPlaceRatings,
    listPersonalTaxonomy,
    listPersonalTaxonomyDrafts,
    savePersonalTaxonomy,
    deletePersonalTaxonomy,
    listCustomPlaces,
    getCustomPlace,
    saveCustomPlace,
    deleteCustomPlace,
    importPersonalTaxonomyBatch,
    migrateLegacyPersonalTaxonomy,
    exportAll,
    importAll,
    migrateLegacy,
    migrateTracksIntoMain,
    getMeta,
    setMeta,
    listOutbox,
    putOutboxRecord,
    putOutboxRecords,
    deleteOutboxRecord,
    applyRemoteChanges,
    setServerRevision,
  };
}
