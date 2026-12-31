// 纯内存瓦片仓库（实现统一 TileStore 接口；用于 Node 单测与极端无 IndexedDB 环境的优雅降级）。
import { parseTileKey } from '../../domain/offline/tile-store-port.js';
import { isValidTileBytes, sniffTileMimeFromBytes } from '../../domain/offline/tile-bytes.js';

export class MemoryTileStore {
  constructor() {
    this.backendKind = 'memory';
    this.rows = new Map(); // key -> { bytes, size }
    this.urls = new Map(); // url -> key
  }

  async has(key) { return this.rows.has(key); }

  async hasBatch(keys) {
    const out = new Set();
    for (const k of keys || []) if (this.rows.has(k)) out.add(k);
    return out;
  }

  async resolveCachedUrl(key) {
    const row = this.rows.get(key);
    if (!row) return null;
    const url = `blob:memory-tile/${encodeURIComponent(key)}/${Math.random().toString(36).slice(2)}`;
    this.urls.set(url, key);
    return url;
  }

  releaseCachedUrl(url) { this.urls.delete(url); }

  async saveTileBytes(key, bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (!isValidTileBytes(arr)) return false;
    const parsed = parseTileKey(key);
    if (!parsed) return false;
    this.rows.set(key, { bytes: arr, size: arr.length, layerKey: parsed.layerKey });
    return true;
  }

  async stats() {
    let totalBytes = 0;
    for (const r of this.rows.values()) totalBytes += r.size;
    return { tileCount: this.rows.size, totalBytes, packBytes: 0, autoBytes: totalBytes };
  }
}
