// 本地轨迹库（IndexedDB 按身份物理分区，对照 Trip 库 dbNameForUser 规范；不可用退回内存驱动并置 degraded=true 显式告警）
// 当前 GPX-1 本地持久化口径：游客与成员的本机库严格隔离；游客永不上云。成员云端轨迹同步（ptc1+gzip chunk）留 GPX-2 端口。
import { canonicalFingerprintInput } from '../../domain/track/model.js';

export const TRACK_DB_BASE = 'travel-tracks';
const STORE_NAME = 'sessions';
const INDEX_FP = 'by_fingerprint';
export const PRIVACY_ZONES_KEY_BASE = 'travel-privacy-zones-v1';

export function privacyZonesStorageKey(userId = null) {
  return userId ? `${PRIVACY_ZONES_KEY_BASE}:u-${encodeURIComponent(String(userId))}` : `${PRIVACY_ZONES_KEY_BASE}:guest`;
}

export function trackDbNameForUser(userId = null) {
  return userId ? `${TRACK_DB_BASE}-u-${encodeURIComponent(String(userId))}` : TRACK_DB_BASE;
}

export async function computeTrackFingerprint(session, cryptoObj = globalThis.crypto) {
  const text = canonicalFingerprintInput(session);
  if (cryptoObj && cryptoObj.subtle && typeof TextEncoder !== 'undefined') {
    try {
      const buf = await cryptoObj.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch { /* 回退纯 FNV 摘要 */ }
  }
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 16777619) >>> 0;
    h2 = Math.imul(h2 + text.charCodeAt(i) + (h1 >>> 8), 2246822519) >>> 0;
  }
  return `fnv:${h1.toString(16)}${h2.toString(16)}`;
}

function reqPromise(req) {
  return new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
}

function openIdbDatabase(idb, dbName) {
  return new Promise((res, rej) => {
    const req = idb.open(dbName, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex(INDEX_FP, 'fingerprint', { unique: false });
      }
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error || new Error('本机数据库打开失败'));
    req.onblocked = () => rej(new Error('本机数据库被其它页面占用'));
  });
}

function createMemoryStore({ userId, reason }) {
  const map = new Map();
  const sortOut = (recs) => recs.map((r) => r.session).sort((a, b) => (a.startMs ?? a.createdAtMs ?? 0) - (b.startMs ?? b.createdAtMs ?? 0));
  return {
    mode: 'memory', degraded: true, userId, reason: reason || '本机 IndexedDB 不可用',
    async put(session, fingerprint) { map.set(session.id, { id: session.id, fingerprint, session }); return { ok: true }; },
    async getSession(id) { const r = map.get(id); return r ? r.session : null; },
    async listSessions() { return sortOut([...map.values()]); },
    async findByFingerprint(fp) { const hit = [...map.values()].find((r) => r.fingerprint === fp); return hit ? hit.session : null; },
    async deleteSession(id) { map.delete(id); return { ok: true }; },
  };
}

export async function openLocalTrackStore({ userId = null, idb = globalThis.indexedDB } = {}) {
  const dbName = trackDbNameForUser(userId);
  if (!idb || typeof idb.open !== 'function') return createMemoryStore({ userId, reason: '当前环境不支持 IndexedDB' });

  let db;
  try { db = await openIdbDatabase(idb, dbName); }
  catch (e) { return createMemoryStore({ userId, reason: String(e && e.message || e) }); }

  const txStore = (mode) => db.transaction(STORE_NAME, mode).objectStore(STORE_NAME);

  return {
    mode: 'indexeddb', degraded: false, userId, dbName,
    async put(session, fingerprint) {
      await reqPromise(txStore('readwrite').put({ id: session.id, fingerprint, session }));
      return { ok: true };
    },
    async getSession(id) {
      const r = await reqPromise(txStore('readonly').get(id));
      return r ? r.session : null;
    },
    async listSessions() {
      const rows = await reqPromise(txStore('readonly').getAll());
      return rows.map((r) => r.session).sort((a, b) => (a.startMs ?? a.createdAtMs ?? 0) - (b.startMs ?? b.createdAtMs ?? 0));
    },
    async findByFingerprint(fp) {
      const r = await reqPromise(txStore('readonly').index(INDEX_FP).get(fp));
      return r ? r.session : null;
    },
    async deleteSession(id) {
      await reqPromise(txStore('readwrite').delete(id));
      return { ok: true };
    },
  };
}
