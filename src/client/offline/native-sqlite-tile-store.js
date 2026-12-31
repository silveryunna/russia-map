// 原生本地包 SQLite 瓦片仓库适配器（App 端统一 TileStore 实现）：
//  - 缓存命中检查走微批合并后的 hasTiles 轻量桥（只传坐标键，不传图片字节，一次桥往返查完一屏）；
//  - 命中后的图片 URL 指向本地虚拟域 https://tiles.niuma.local/<layerKey>/<z>/<x>/<y>，
//    由 NiumaWebViewClient 直接从原生 SQLite 流式返回图片字节（零 base64、不经过 JS 内存解码）；
//  - 浏览自动缓存写入由后台队列调 saveTileBytes 走 putCachedTile 薄桥（Java 只做魔数验货与 SQLite 写入，绝不联网代理）。
import { callNative } from '../../shared/native-bridge.js';
import { createMicroBatcher, parseTileKey } from '../../domain/offline/tile-store-port.js';
import { isValidTileBytes } from '../../domain/offline/tile-bytes.js';

export const NATIVE_TILE_HOST = 'tiles.niuma.local';

export function nativeTileDisplayUrl(layerKey, z, x, y) {
  return `https://${NATIVE_TILE_HOST}/${layerKey}/${z}/${x}/${y}`;
}

function toBase64Chunked(arr) {
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < arr.length; i += CH) bin += String.fromCharCode.apply(null, arr.subarray(i, i + CH));
  return btoa(bin);
}

export class NativeSqliteTileStore {
  constructor({ win = globalThis.window } = {}) {
    this.backendKind = 'native-sqlite';
    this.win = win;
    this._batchHas = createMicroBatcher((keys) => this._hasBatchNative(keys), { delayMs: 14 });
  }

  async _hasBatchNative(keys) {
    const hitSet = new Set();
    if (!keys.length) return hitSet;
    const items = [];
    const keyByIdx = [];
    for (const k of keys) {
      const p = parseTileKey(k);
      if (p) { items.push([p.layerKey, p.z, p.x, p.y]); keyByIdx.push(k); }
    }
    for (let i = 0; i < items.length; i += 400) {
      const slice = items.slice(i, i + 400);
      const sliceKeys = keyByIdx.slice(i, i + 400);
      try {
        const res = await callNative('NativeShell', 'hasTiles', { items: slice }, this.win);
        const hits = (res && Array.isArray(res.hits)) ? res.hits : [];
        const hitIdx = new Set(hits.map((h) => Array.isArray(h) ? h.join('|') : String(h)));
        slice.forEach((it, idx) => {
          const tag = it.join('|');
          if (hitIdx.has(tag)) hitSet.add(sliceKeys[idx]);
        });
      } catch { /* 单次桥失败按未命中处理，交由浏览器网络栈正常拉流 */ }
    }
    return hitSet;
  }

  async has(key) { return (await this._hasBatchNative([key])).has(key); }
  async hasBatch(keys) { return this._hasBatchNative(keys || []); }

  async resolveCachedUrl(key) {
    const hit = await this._batchHas(key);
    if (!hit) return null;
    const p = parseTileKey(key);
    if (!p) return null;
    return nativeTileDisplayUrl(p.layerKey, p.z, p.x, p.y);
  }

  releaseCachedUrl() { /* 原生流式图片由 WebView 管理，无需 revoke */ }

  async saveTileBytes(key, bytes) {
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (!isValidTileBytes(arr)) return false;
    const p = parseTileKey(key);
    if (!p) return false;
    try {
      const res = await callNative('NativeShell', 'putCachedTile', {
        layerKey: p.layerKey, z: p.z, x: p.x, y: p.y, dataBase64: toBase64Chunked(arr),
      }, this.win);
      return !!(res && res.ok !== false);
    } catch { return false; }
  }

  async stats() {
    try { return await callNative('NativeShell', 'getOfflineTileStats', {}, this.win) || { tileCount: 0, totalBytes: 0 }; }
    catch { return { tileCount: 0, totalBytes: 0 }; }
  }
}
