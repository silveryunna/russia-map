// Trip v2 本地存储：IndexedDB（浏览器）/ 内存驱动（测试）
// 纯逻辑与驱动分离：修订号、导入合并、迁移一次性都由这里保证，驱动只管读写。
// 数据保留原则：删行程不删 Visit（解绑 tripId 留档），导入冲突保留高 revision。

import { TRIP_SCHEMA_VERSION, validateChangeEvent, validateTransitLeg, validateTrip, validateVisit } from '../../domain/trip/schema.js';
import { migrateCheckinsToVisits, migratePlansV1 } from '../../domain/trip/migrate.js';
import { notifyQuotaExceeded } from '../../shared/storage-health.js';
import { readUser } from '../../shared/auth-session.js';

export const TRIP_DB_NAME = 'travel-trips';
export const TRIP_DB_VERSION = 3; // v3 新增 outbox 表（离线待同步队列）
export const TRIP_STORES = ['trips', 'visits', 'events', 'legs', 'meta', 'outbox'];

// 按 userId 分区的 IndexedDB 库名：游客沿用 travel-trips，登录成员用 travel-trips-u-<id>
// 不同用户物理分库，登出换号绝不串私有缓存。
export function dbNameForUser(userId) {
  return userId ? `${TRIP_DB_NAME}-u-${encodeURIComponent(String(userId))}` : TRIP_DB_NAME;
}
export const META_PLANS_MIGRATED = 'migrate:travel-plans-v1';
export const META_CHECKINS_MIGRATED = 'migrate:travel-checkin-v2';
export const META_PLANS_BACKUP = 'backup:travel-plans-v1';
export const META_CHECKINS_BACKUP = 'backup:travel-checkin-v2';
export const META_MIGRATION_REPORT = 'migration:report';

const clone = v => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const dataDeletedAt = (d) => (d && Number.isFinite(d.deletedAt) ? d.deletedAt : 0);
const keyOf = (store, rec) => (store === 'meta' ? rec.k : rec.id);
// IndexedDB 没有统一的错误类型；配额错误在页面层升级为常驻横幅（shared/top-banner.js）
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
          if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: store === 'meta' ? 'k' : 'id' });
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
    t.onabort = () => reject(idbFail(t.error, 'IndexedDB 事务中止'));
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

// saveTrip 与 applyExecution 共用的乐观 revision 检查：冲突返回 {conflict}，否则就地 bump revision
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

export async function openTripStore({ driver = createMemoryDriver(), now = () => Date.now(), idFn } = {}) {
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
    return enqueueWrite(() => transact(['trips'], async (tx) => {
      const existing = await tx.get('trips', incoming.id);
      if (incoming.serverRevision === undefined && existing && existing.serverRevision !== undefined) incoming.serverRevision = existing.serverRevision;
      if (incoming.visibility === undefined && existing && existing.visibility !== undefined) incoming.visibility = existing.visibility;
      const prepared = prepareIncomingTrip(existing, incoming, now());
      if (prepared.conflict !== undefined) return revisionConflict(prepared.conflict);
      const check = validateTrip(incoming);
      if (!check.ok) return { ok: false, errors: check.errors };
      await tx.put('trips', incoming);
      notify('trips', { id: incoming.id, revision: incoming.revision });
      return { ok: true, trip: incoming };
    }));
  }

  // M1 行中执行落库：Trip 修订 + Visit + ChangeEvent（+可选 TransitLeg）一个事务原子写入。
  // trip 为 null 时只写事实记录（如"到达"打点的 leg+event，不改行程）。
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
    return enqueueWrite(() => transact(['trips', 'visits', 'events', 'legs'], async (tx) => {
      let resolvedVisit = incomingVisit;
      if (incomingTrip) {
        const existing = await tx.get('trips', incomingTrip.id);
        if (incomingTrip.serverRevision === undefined && existing && existing.serverRevision !== undefined) incomingTrip.serverRevision = existing.serverRevision;
        const prepared = prepareIncomingTrip(existing, incomingTrip, now());
        if (prepared.conflict !== undefined) return revisionConflict(prepared.conflict);
        await tx.put('trips', incomingTrip);
      }
      if (resolvedVisit) {
        const exV = await tx.get('visits', resolvedVisit.id);
        if (resolvedVisit.serverRevision === undefined && exV && exV.serverRevision !== undefined) resolvedVisit = { ...resolvedVisit, serverRevision: exV.serverRevision };
        await tx.put('visits', resolvedVisit);
      }
      if (incomingEvent) await tx.put('events', incomingEvent);
      if (incomingLeg) await tx.put('legs', incomingLeg);
      notify('execution', {
        tripId: incomingTrip ? incomingTrip.id : (incomingEvent ? incomingEvent.tripId : null),
        savedTrip: !!incomingTrip, visit: !!resolvedVisit, visitId: resolvedVisit ? resolvedVisit.id : null, event: !!incomingEvent, leg: !!incomingLeg,
      });
      return { ok: true, trip: incomingTrip };
    }));
  }

  // 删除行程＝软删除墓碑（标记 deletedAt，其它设备经同步收到墓碑；不在本地物理抹除）
  async function deleteTrip(id) {
    if (!id) return { ok: false, detachedVisits: 0 };
    return enqueueWrite(() => transact(['trips', 'visits'], async (tx) => {
      const existing = await tx.get('trips', id);
      if (!existing) return { ok: false, code: 'not-found', detachedVisits: 0 };
      const stamp = now();
      const visits = await tx.getAll('visits');
      let detached = 0;
      const detachedIds = [];
      for (const v of visits) {
        if (v.tripId === id) {
          await tx.put('visits', { ...v, tripId: null, detachedFromTripId: id });
          detached += 1;
          detachedIds.push(v.id);
        }
      }
      const tomb = { ...existing, deletedAt: stamp, revision: (existing.revision || 1) + 1, updatedAt: stamp };
      await tx.put('trips', tomb);
      notify('trips', { id, deleted: true, soft: true, detachedVisits: detached });
      if (detachedIds.length) notify('visits', { ids: detachedIds, reason: 'trip-detach' });
      return { ok: true, detachedVisits: detached, soft: true, trip: tomb };
    }));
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
      const ex = await driver.get('visits', incoming.id);
      if (incoming.serverRevision === undefined && ex && ex.serverRevision !== undefined) incoming.serverRevision = ex.serverRevision;
      await driver.put('visits', incoming);
      notify('visits', { id: incoming.id, placeId: incoming.placeId });
      return { ok: true, visit: incoming };
    });
  }

  // 取消打卡＝软删除：标记 deletedAt，保留历史、可撤销（不物理删除）
  async function softDeleteVisitsByPlace(placeId, at = now()) {
    if (!placeId) return { ok: false, removed: 0 };
    return enqueueWrite(() => transact(['visits'], async (tx) => {
      const visits = await tx.getAll('visits');
      let removed = 0;
      const ids = [];
      for (const visit of visits) {
        if (visit.placeId === placeId && !visit.deletedAt) {
          await tx.put('visits', { ...visit, deletedAt: at });
          removed += 1;
          ids.push(visit.id);
        }
      }
      notify('visits', { placeId, removed, soft: true, ids });
      return { ok: true, removed, ids, at };
    }));
  }

  // 撤销取消打卡：只恢复 since 之后被软删的记录，避免把更早的删除一起复活
  async function restoreVisitsByPlace(placeId, { since = 0 } = {}) {
    if (!placeId) return { ok: false, restored: 0 };
    return enqueueWrite(() => transact(['visits'], async (tx) => {
      const visits = await tx.getAll('visits');
      let restored = 0;
      const ids = [];
      for (const visit of visits) {
        if (visit.placeId === placeId && Number.isFinite(visit.deletedAt)
          && (!since || visit.deletedAt >= since)) {
          const next = { ...visit };
          delete next.deletedAt;
          await tx.put('visits', next);
          restored += 1;
          ids.push(visit.id);
        }
      }
      notify('visits', { placeId, restored, ids });
      return { ok: true, restored, ids };
    }));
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
    return enqueueWrite(() => transact(['visits'], async (tx) => {
      const existing = await tx.getAll('visits');
      const exById = new Map(existing.map(v => [v.id, v]));
      const incomingIds = new Set(incoming.map(v => v.id));
      const stamp = now();
      // 物理删除红线：缩减次数/旧墓碑绝不 tx.delete，全部改为软删墓碑（同步 tombstone 所需的 deletedAt 必须保留）
      const removedIds = [];
      for (const visit of existing) {
        if (visit.placeId === placeId && !incomingIds.has(visit.id)) {
          if (!visit.deletedAt) {
            await tx.put('visits', { ...visit, deletedAt: stamp });
            removedIds.push(visit.id);
          }
        }
      }
      for (const visit of incoming) {
        const prev = exById.get(visit.id);
        if (visit.serverRevision === undefined && prev && prev.serverRevision !== undefined) visit.serverRevision = prev.serverRevision;
        if (!visit.deletedAt) delete visit.deletedAt;
        await tx.put('visits', visit);
      }
      const touchedIds = [...incoming.map(v => v.id), ...removedIds];
      if (touchedIds.length) notify('visits', { placeId, count: incoming.length, ids: touchedIds });
      return { ok: true, visits: incoming, replaced: existing.filter(visit => visit.placeId === placeId).length };
    }));
  }

  async function saveEvent(event) {
    const incoming = clone(event);
    const check = validateChangeEvent(incoming);
    if (!check.ok) return { ok: false, errors: check.errors };
    return enqueueWrite(async () => {
      await driver.put('events', incoming);
      notify('events', { id: incoming.id, tripId: incoming.tripId, kind: incoming.kind });
      return { ok: true, event: incoming };
    });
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
      await driver.put('legs', incoming);
      notify('legs', { id: incoming.id, tripId: incoming.tripId });
      return { ok: true, leg: incoming };
    });
  }

  async function listLegs(filter = {}) {
    const legs = await driver.getAll('legs');
    return legs.filter(l =>
      (filter.tripId === undefined || l.tripId === filter.tripId)
      && (filter.dayId === undefined || l.dayId === filter.dayId));
  }

  async function exportAll() {
    return {
      schemaVersion: TRIP_SCHEMA_VERSION,
      exportedAt: now(),
      trips: (await driver.getAll('trips')).filter(t => !t.deletedAt),
      // 软删除（取消打卡）的记录不进备份：避免导出计数虚高，也避免导入后"复活"已取消的打卡
      visits: (await driver.getAll('visits')).filter(v => !v.deletedAt),
      events: await driver.getAll('events'),
      legs: await driver.getAll('legs'),
    };
  }

  // mode=merge：同 id 保留 revision 更高的一方；同 revision 异文显式冲突。replace/merge 都在一个事务内完成。
  // events/legs 是追加型记录：同 id 同内容跳过，异文记冲突；旧备份没有 events/legs 字段时按空数组兼容。
  async function importAll(payload, { mode = 'merge' } = {}) {
    const trips = Array.isArray(payload && payload.trips) ? payload.trips : null;
    const visits = Array.isArray(payload && payload.visits) ? payload.visits : null;
    const events = Array.isArray(payload && payload.events) ? payload.events : [];
    const legs = Array.isArray(payload && payload.legs) ? payload.legs : [];
    if (!trips || !visits) return { ok: false, error: '备份文件缺少 trips/visits 数组' };

    const badTrips = trips.map(validateTrip).filter(r => !r.ok);
    const badVisits = visits.map(validateVisit).filter(r => !r.ok);
    const badEvents = events.map(validateChangeEvent).filter(r => !r.ok);
    const badLegs = legs.map(validateTransitLeg).filter(r => !r.ok);
    if (badTrips.length || badVisits.length || badEvents.length || badLegs.length) {
      return { ok: false, error: '备份数据未通过校验', tripErrors: badTrips.map(r => r.errors), visitErrors: badVisits.map(r => r.errors), eventErrors: badEvents.map(r => r.errors), legErrors: badLegs.map(r => r.errors) };
    }

    try {
      return await enqueueWrite(() => transact(['trips', 'visits', 'events', 'legs'], async (tx) => {
        if (mode === 'replace') {
          await tx.clear('trips');
          await tx.clear('visits');
          await tx.clear('events');
          await tx.clear('legs');
          for (const t of trips) await tx.put('trips', t);
          for (const v of visits) await tx.put('visits', v);
          for (const e of events) await tx.put('events', e);
          for (const l of legs) await tx.put('legs', l);
          notify('import', { mode: 'replace', trips: trips.length, visits: visits.length, events: events.length, legs: legs.length });
          return {
            ok: true, added: trips.length, updated: 0, skipped: 0,
            conflicts: 0, conflictItems: [], visitsAdded: visits.length, visitsSkipped: 0, visitConflicts: 0, visitConflictItems: [],
            eventsAdded: events.length, legsAdded: legs.length,
          };
        }

        let added = 0; let updated = 0; let skipped = 0; let conflicts = 0;
        let visitsAdded = 0; let visitsSkipped = 0; let visitConflicts = 0;
        let eventsAdded = 0; let legsAdded = 0; let recordConflicts = 0;
        const conflictItems = [];
        const visitConflictItems = [];
        for (const t of trips) {
          const cur = await tx.get('trips', t.id);
          if (!cur) { await tx.put('trips', t); added += 1; }
          else if ((t.revision || 0) > (cur.revision || 0)) { await tx.put('trips', t); updated += 1; }
          else if ((t.revision || 0) < (cur.revision || 0)) skipped += 1;
          else if (stableStringify(comparableTrip(t)) === stableStringify(comparableTrip(cur))) skipped += 1;
          else {
            conflicts += 1;
            conflictItems.push({ id: t.id, localRevision: cur.revision || 0, remoteRevision: t.revision || 0 });
          }
        }
        for (const v of visits) {
          const cur = await tx.get('visits', v.id);
          if (!cur) { await tx.put('visits', v); visitsAdded += 1; }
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
          if (!cur) { await tx.put('legs', l); legsAdded += 1; }
          else if (stableStringify(l) !== stableStringify(cur)) recordConflicts += 1;
        }
        notify('import', { mode: 'merge', added, updated, skipped, conflicts, visitsAdded, visitsSkipped, visitConflicts, eventsAdded, legsAdded });
        return { ok: true, added, updated, skipped, conflicts, conflictItems, visitsAdded, visitsSkipped, visitConflicts, visitConflictItems, eventsAdded, legsAdded, recordConflicts };
      }));
    } catch (err) {
      return { ok: false, error: `导入失败，已回滚：${err && err.message ? err.message : '未知错误'}` };
    }
  }

  // 一次性迁移：先备份原始数据 → 全量校验 → 全部通过才在同一个事务落库（失败零写入，可重试）
  async function migrateLegacy({ plans, checkins, points } = {}) {
    return enqueueWrite(() => transact(TRIP_STORES, async (tx) => {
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
      notify('migration', { plans: !!(planResult), checkins: !!(visitResult) });
      return { ...report, ran: true };
    }));
  }


  // 云端同步专用：批量写入远端实体状态（单事务，local revision 递增仅作本地锁，serverRevision 记录服务端版本）。
  // 使用独立的 'sync-remote' 通知：页面仓库据此刷新 UI，同步桥忽略该事件从而杜绝回声循环。
  async function applyRemoteChanges(changes = []) {
    if (!Array.isArray(changes) || !changes.length) return { ok: true, applied: 0 };
    return enqueueWrite(() => transact(['trips', 'visits'], async (tx) => {
      let applied = 0;
      for (const ch of changes) {
        if (!ch || (ch.entity !== 'trip' && ch.entity !== 'visit') || !ch.id) continue;
        const srvRev = Number.isInteger(ch.revision) ? ch.revision : (Number(ch.data && ch.data.serverRevision) || 0);
        if (ch.entity === 'trip') {
          const existing = await tx.get('trips', ch.id);
          if (existing && Number(existing.serverRevision || 0) > srvRev) continue; // 本地已知更新版本不回退
          const base = (ch.data && typeof ch.data === 'object') ? { ...ch.data } : { ...(existing || {}) };
          const rec = { ...base, id: ch.id, schemaVersion: TRIP_SCHEMA_VERSION, revision: (existing && existing.revision ? existing.revision : 0) + 1, serverRevision: srvRev };
          if (!rec.title) rec.title = '同步行程';
          if (!Array.isArray(rec.days)) rec.days = [];
          if (!Array.isArray(rec.cities)) rec.cities = [];
          if (!rec.status) rec.status = 'draft';
          if (!rec.dateMode) rec.dateMode = 'relative';
          const delAt = ch.deletedAt || (dataDeletedAt(ch.data));
          if (delAt) rec.deletedAt = delAt; else delete rec.deletedAt;
          const check = validateTrip(rec);
          if (!check.ok) continue;
          await tx.put('trips', rec);
          applied += 1;
        } else {
          const existing = await tx.get('visits', ch.id);
          if (existing && Number(existing.serverRevision || 0) > srvRev) continue;
          const base = (ch.data && typeof ch.data === 'object') ? { ...ch.data } : { ...(existing || {}) };
          const rec = { ...base, id: ch.id, placeId: base.placeId || '_sync_tombstone', serverRevision: srvRev, createdAt: base.createdAt || now() };
          const delAt = ch.deletedAt || (dataDeletedAt(ch.data));
          if (delAt) rec.deletedAt = delAt; else delete rec.deletedAt;
          const check = validateVisit(rec);
          if (!check.ok) continue;
          await tx.put('visits', rec);
          applied += 1;
        }
      }
      if (applied) notify('sync-remote', { count: applied });
      return { ok: true, applied };
    }));
  }

  // 本地成功 push 后仅更新 serverRevision（不动本地 revision、不触发 outbox 桥通知）
  async function setServerRevision(entity, id, serverRevision) {
    if (!Number.isInteger(serverRevision) || serverRevision < 0) return;
    const storeName = entity === 'trip' ? 'trips' : (entity === 'visit' ? 'visits' : null);
    if (!storeName) return;
    await enqueueWrite(() => transact([storeName], async (tx) => {
      const cur = await tx.get(storeName, id);
      if (!cur) return;
      await tx.put(storeName, { ...cur, serverRevision });
    }));
  }

  // Outbox 持久化原语（不触发 'trips'/'visits' 通知，Outbox 状态由 sync-engine 自己订阅广播）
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
    exportAll,
    importAll,
    migrateLegacy,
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
