// 网页浏览器 IndexedDB 瓦片仓库（独立库 niuma-tile-store-v1，绝不占用或修改 travel-trips 主库 schema）。
// 与 App 原生 SQLite 仓库实现同一 TileStore 接口：浏览图层与离线包读写同一处，彻底替代旧 SW tn-trip-tiles 双轨缓存。
import { createMicroBatcher, parseTileKey, computeAmbientBudget, BoundedLru } from '../../domain/offline/tile-store-port.js';
import { isValidTileBytes } from '../../domain/offline/tile-bytes.js';

const DB_NAME = 'niuma-tile-store-v1';
const STORE_TILES = 'tiles';

export class IndexedDbTileStore {
  constructor({ idb = globalThis.indexedDB, dbName = DB_NAME, maxAutoBytes = 300 * 1024 * 1024, packResolver = null } = {}) {
    this.backendKind = 'indexeddb';
    this.idb = idb;
    this.dbName = dbName;
    this.maxAutoBytes = maxAutoBytes;
    this._packResolver = packResolver; // 可选：返回属于离线包的键 Set，防浏览缓存清理误删离线包瓦片
    this._dbPromise = null;
    this._objUrls = new Map(); // url -> key
    this._existsLru = new BoundedLru(2000);
    this._batchLoad = createMicroBatcher((keys) => this._hasBatchInner(keys), { delayMs: 12 });
  }

  _open() {
    if (this._dbPromise) return this._dbPromise;
    this._dbPromise = new Promise((resolve, reject) => {
      const req = this.idb.open(this.dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_TILES)) {
          const os = db.createObjectStore(STORE_TILES, { keyPath: 'key' });
          os.createIndex('layerKey', 'layerKey', { unique: false });
          os.createIndex('lastAccess', 'lastAccess', { unique: false });
        }
      };
      req.onsuccess = () => { try { req.result.onversionchange = () => req.result.close(); } catch {} resolve(req.result); };
      req.onerror = () => reject(req.error || new Error('IndexedDB 瓦片库打开失败'));
      req.onblocked = () => { /* 等待其它标签页释放 */ };
    }).catch((e) => { this._dbPromise = null; throw e; });
    return this._dbPromise;
  }

  async _tx(mode, fn) {
    const db = await this._open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_TILES, mode);
      const os = tx.objectStore(STORE_TILES);
      let out;
      try { out = fn(os, tx); } catch (e) { try { tx.abort(); } catch {} reject(e); return; }
      tx.oncomplete = () => resolve(out && out.__result !== undefined ? out.__result : out);
      tx.onerror = () => reject(tx.error || new Error('瓦片事务失败'));
      tx.onabort = () => reject(tx.error || new Error('瓦片事务中止'));
    });
  }

  async has(key) {
    const cached = this._existsLru.get(key);
    if (cached !== undefined) return cached;
    const ok = await this._hasBatchInner([key]).then((s) => s.has(key));
    this._existsLru.set(key, ok);
    return ok;
  }

  _hasBatchInner(keys) {
    if (!keys.length) return Promise.resolve(new Set());
    return this._open().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_TILES, 'readonly');
      const os = tx.objectStore(STORE_TILES);
      const out = new Set();
      let left = keys.length;
      for (const k of keys) {
        // getKey 只读主键，绝不把图片 BLOB 读进内存（借鉴 leaflet.offline 的 hasTile 原则）
        const r = os.getKey(k);
        r.onsuccess = () => {
          if (r.result !== undefined) out.add(k);
          if (--left === 0) resolve(out);
        };
        r.onerror = () => { if (--left === 0) resolve(out); };
      }
    }));
  }

  hasBatch(keys) {
    return Promise.all((keys || []).map((k) => this.has(k))).then((bools) => {
      const s = new Set();
      (keys || []).forEach((k, i) => { if (bools[i]) s.add(k); });
      return s;
    });
  }

  async resolveCachedUrl(key) {
    const hit = await this._batchLoad(key);
    if (!hit) return null;
    const blob = await this._open().then((db) => new Promise((resolve) => {
      const tx = db.transaction(STORE_TILES, 'readonly');
      const r = tx.objectStore(STORE_TILES).get(key);
      r.onsuccess = () => {
        const row = r.result;
        if (row) {
          row.lastAccess = Date.now();
          try { tx.objectStore(STORE_TILES).put(row); } catch { /* ignore */ }
          resolve(row.blob || null);
        } else resolve(null);
      };
      r.onerror = () => resolve(null);
    }));
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    this._objUrls.set(url, key);
    return url;
  }

  releaseCachedUrl(url) {
    if (this._objUrls.has(url)) {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      this._objUrls.delete(url);
    }
  }

  async saveTileBytes(key, bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (!isValidTileBytes(arr)) return false;
    const parsed = parseTileKey(key);
    if (!parsed) return false;
    const blob = arr instanceof Blob ? arr : new Blob([arr], { type: 'image/png' });
    const row = { key, layerKey: parsed.layerKey, z: parsed.z, x: parsed.x, y: parsed.y, blob, size: arr.length, lastAccess: Date.now() };
    await this._tx('readwrite', (os) => { os.put(row); return row; });
    this._existsLru.set(key, true);
    this._trimAmbient().catch(() => {});
    return true;
  }

  // 浏览自动缓存预算：MapLibre 法则，不挤占离线包键（若配置了 packResolver）
  async _trimAmbient() {
    const packKeys = this._packResolver ? await this._packResolver() : new Set();
    const rowsMeta = await this._open().then((db) => new Promise((resolve) => {
      const tx = db.transaction(STORE_TILES, 'readonly');
      const r = tx.objectStore(STORE_TILES).index('lastAccess').openCursor();
      const list = [];
      r.onsuccess = () => {
        const cur = r.result;
        if (!cur) { resolve(list); return; }
        const v = cur.value;
        list.push({ key: v.key, size: v.size || 0 });
        cur.continue();
      };
      r.onerror = () => resolve(list);
    }));
    let total = 0, packBytes = 0;
    for (const r of rowsMeta) { total += r.size; if (packKeys.has(r.key)) packBytes += r.size; }
    const { ambientCap } = computeAmbientBudget({ totalBudgetBytes: total, packUsedBytes: packBytes, maxAmbientBytes: this.maxAutoBytes });
    let autoBytes = Math.max(0, total - packBytes);
    if (autoBytes <= ambientCap) return;
    const victims = rowsMeta.filter((r) => !packKeys.has(r.key)).slice(0, 2000).map((r) => r.key);
    if (!victims.length) return;
    await this._tx('readwrite', (os) => { for (const k of victims) os.delete(k); return null; });
    for (const k of victims) this._existsLru.delete(k);
  }

  async stats() {
    const list = await this._open().then((db) => new Promise((resolve) => {
      const tx = db.transaction(STORE_TILES, 'readonly');
      const r = tx.objectStore(STORE_TILES).openCursor();
      const arr = [];
      r.onsuccess = () => { const c = r.result; if (!c) { resolve(arr); return; } arr.push(c.value.size || 0); c.continue(); };
      r.onerror = () => resolve(arr);
    }));
    const totalBytes = list.reduce((a, b) => a + b, 0);
    return { tileCount: list.length, totalBytes, packBytes: 0, autoBytes: totalBytes };
  }
}
