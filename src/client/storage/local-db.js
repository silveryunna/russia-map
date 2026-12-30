// 本地统一主库唯一入口（按身份分区 IndexedDB 单例，合并原 travel-trips* 与 travel-tracks*）
// 架构红线：
//  - 同一身份在同一浏览器上下文永远返回**同一个 store 实例**（同一条写队列、同一套 syncOutbox 规则），
//    绝不出现「A 模块开库同事务入 Outbox、B 模块另开实例不入队」的规则分裂；
//  - 登录成员库 syncOutbox=true（业务写与 outbox 同 IDB 事务）；游客库 syncOutbox=false（零上云队列，
//    首次登录并入账号时由用户库 importAll 同事务写入用户 Outbox）；
//  - 首次打开主库自动把旧独立轨迹库（travel-tracks[-u-...]）迁移进主库 trackSessions（迁移前自动快照 + 同事务零丢失校验；
//    旧库只读、不删、不改）。
import { createIdbDriver, openTripStore, dbNameForUser } from './trip-store.js';
import { readUser } from '../../shared/auth-session.js';

export const TRACK_DB_BASE = 'travel-tracks'; // 仅用于定位并只读迁移旧库；新代码绝不写旧轨迹库

export function trackDbNameForUser(userId = null) {
  return userId ? `${TRACK_DB_BASE}-u-${encodeURIComponent(String(userId))}` : TRACK_DB_BASE;
}

const factoriesCache = new WeakMap(); // idb factory -> Map<dbName, Promise<store>>

/** 只读读取旧独立轨迹库 sessions 全部记录（绝不写入；不存在的库不强行新建表） */
export function readLegacyTrackRowsFromIdb(idb, userId = null) {
  if (!idb || typeof idb.open !== 'function') return Promise.resolve([]);
  const name = trackDbNameForUser(userId);
  const readOpen = () => new Promise((resolve) => {
    let req;
    try { req = idb.open(name); } catch { resolve([]); return; }
    req.onupgradeneeded = () => { /* 不为旧库创建任何 store（若库本不存在说明是新建空壳） */ };
    req.onsuccess = () => {
      const db = req.result;
      try {
        if (!db.objectStoreNames.contains('sessions')) { db.close(); resolve([]); return; }
        const tx = db.transaction('sessions', 'readonly');
        const getAll = tx.objectStore('sessions').getAll();
        getAll.onsuccess = () => {
          const rows = Array.isArray(getAll.result) ? getAll.result : [];
          try { db.close(); } catch { /* ignore */ }
          resolve(rows);
        };
        getAll.onerror = () => { try { db.close(); } catch { /* ignore */ } resolve([]); };
      } catch { try { db.close(); } catch { /* ignore */ } resolve([]); }
    };
    req.onerror = () => resolve([]);
    req.onblocked = () => resolve([]); // 其它标签页占着升级锁时不阻塞主库启动（下次启动再迁）
  });

  if (typeof idb.databases === 'function') {
    return idb.databases().then((list) => {
      if (!Array.isArray(list) || !list.some((d) => d && d.name === name)) return [];
      return readOpen();
    }).catch(() => readOpen());
  }
  return readOpen();
}

const PREF_KEYS = ['map.preferences.v1', 'map.theme.v1', 'map.ui.miniCards.v1'];
function personalSuffix(userId) {
  return userId ? `:u-${encodeURIComponent(String(userId))}` : ':guest';
}

/** 备份时收集偏好/隐私区 localStorage 原文快照（个人分类刀 1 起已入主库 personalTaxonomy 随 exportAll 走，不再收 localStorage 分类键） */
export function collectSyncLocalExtras(userId = null, storage = null) {
  const st = storage !== undefined ? storage : (() => { try { return globalThis.localStorage; } catch { return null; } })();
  if (!st) return null;
  const out = {};
  for (const k of PREF_KEYS) {
    try { const v = st.getItem(k); if (typeof v === 'string') out[k] = v; } catch { /* ignore */ }
  }
  const suffix = personalSuffix(userId);
  try {
    for (let i = 0; i < st.length; i++) {
      const k = st.key(i);
      if (!k) continue;
      if (k.startsWith('travel-privacy-zones-v1:') && k.endsWith(suffix)) {
        const v = st.getItem(k);
        if (typeof v === 'string') out[k] = v;
      }
    }
  } catch { /* 枚举受限时仅保留 Prefs 键 */ }
  return Object.keys(out).length ? out : null;
}

/** 恢复 localExtras（只放行白名单键名，绝不恢复任意注入键） */
export function applySyncLocalExtras(extras, userId = null, storage = null) {
  const st = storage !== undefined ? storage : (() => { try { return globalThis.localStorage; } catch { return null; } })();
  if (!st || !extras || typeof extras !== 'object') return { restored: 0 };
  const suffix = personalSuffix(userId);
  let restored = 0;
  for (const [k, v] of Object.entries(extras)) {
    const okKey = PREF_KEYS.includes(k) || (k.startsWith('travel-privacy-zones-v1:') && k.endsWith(suffix));
    if (!okKey || typeof v !== 'string') continue;
    try { st.setItem(k, v); restored++; } catch { /* 配额满跳过单项 */ }
  }
  return { restored };
}

/**
 * 打开当前身份的本地主库（按 idb factory + dbName 单例缓存；失败不缓存 rejected Promise 允许下次重试）。
 * @param {object} [opts]
 * @param {string|null} [opts.userId] 不传则取当前登录用户（游客为 null）
 * @param {IDBFactory} [opts.idb]
 * @param {boolean} [opts.skipLegacyTracksMigration] 测试注入自定义旧轨迹数据时手动调 migrateTracksIntoMain 用
 */
export function openLocalDatabase(opts = {}) {
  const userId = opts.userId !== undefined ? opts.userId : ((readUser() || {}).id || null);
  const idb = opts.idb !== undefined ? opts.idb : globalThis.indexedDB;
  const dbName = dbNameForUser(userId);
  const canCache = idb && (typeof idb === 'object' || typeof idb === 'function');

  if (canCache) {
    let m = factoriesCache.get(idb);
    if (!m) { m = new Map(); factoriesCache.set(idb, m); }
    if (m.has(dbName)) return m.get(dbName);

    const p = buildAndOpen({ ...opts, userId, idb, dbName }).catch((err) => {
      m.delete(dbName);
      throw err;
    });
    m.set(dbName, p);
    return p;
  }
  return buildAndOpen({ ...opts, userId, idb, dbName });
}

async function buildAndOpen({ userId, idb, now, idFn, skipLegacyTracksMigration = false }) {
  const syncOutbox = !!userId; // 登录成员主库开启同事务 Outbox；游客零上传队列
  const driver = createIdbDriver(idb, dbNameForUser(userId));
  const store = await openTripStore({
    driver, now, idFn, syncOutbox,
    extrasCollector: () => collectSyncLocalExtras(userId),
    applyExtras: (extras) => applySyncLocalExtras(extras, userId),
  });
  store.dbName = dbNameForUser(userId);
  store.degraded = false;
  if (!skipLegacyTracksMigration) {
    const legacyRows = await readLegacyTrackRowsFromIdb(idb, userId);
    if (legacyRows.length || !(await store.getMeta('migrate:tracks-into-main-v1'))) {
      await store.migrateTracksIntoMain(legacyRows, { nowMs: (now || (() => Date.now()))() });
    }
  }
  // P2.1 评分三分离：把旧存在 Visit 上的 rating 一次性迁入 placeRatings（含同事务 Outbox），并从 visits 剥离
  if (typeof store.migrateVisitRatingsIntoPlaceRatings === 'function') {
    await store.migrateVisitRatingsIntoPlaceRatings();
  }
  // 刀 1：个人分类从 localStorage 草稿迁入主库 personalTaxonomy 表（一次性事务 + 清理旧单例 Outbox 队列 + 删旧 localStorage 键）
  if (typeof store.migrateLegacyPersonalTaxonomy === 'function') {
    const legacyKey = 'travel-taxonomy-drafts-v1' + personalSuffix(userId);
    const st = (() => { try { return globalThis.localStorage; } catch { return null; } })();
    let legacyDrafts = {};
    if (st) {
      try {
        const raw = JSON.parse(st.getItem(legacyKey) || 'null');
        if (raw && typeof raw === 'object') legacyDrafts = (raw.drafts && typeof raw.drafts === 'object') ? raw.drafts : raw;
      } catch { legacyDrafts = {}; }
    }
    await store.migrateLegacyPersonalTaxonomy(legacyDrafts || {});
    if (st) { try { st.removeItem(legacyKey); } catch { /* ignore */ } }
  }
  return store;
}
