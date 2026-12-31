// 全站唯一瓦片图层类型 OfflineTileLayer（继承 Leaflet L.TileLayer 重写 createTile）：
//  - 先查统一瓦片仓库（App 原生 SQLite 微批查键 + tiles.niuma.local 流式供图；网页 IndexedDB Blob URL）；
//    命中给本地缓存 URL，未命中直接把真实公网 URL 交给 <img> 由浏览器原生网络栈拉流（不依赖 shouldInterceptRequest 代理网络、不依赖 SW）；
//  - 加载成败严格走 Leaflet 官方 _tileOnLoad / _tileOnError：真图成功才 fire tileload，失败自动替换本地 errorTileUrl 占位图并 fire tileerror；
//  - 失败退避重试带随机抖动（参数可调，切走图层/瓦片卸载自动清定时器）；浏览自动缓存异步低优先级进行，绝不挡屏幕。
import * as L from 'leaflet';
import errorTileAsset from '../../assets/error-tile.svg';
import { makeTileKey, computeRetryDelayMs } from '../../domain/offline/tile-store-port.js';
import { getTileStore, getBrowseCacheQueue } from '../../client/offline/tile-store.js';

export const DEFAULT_RETRY_DELAYS_MS = Object.freeze([1200, 3500, 8000]);

export class OfflineTileLayer extends L.TileLayer {
  initialize(url, options) {
    super.initialize(url, options);
    this._createTokens = new Map();
    this._retryTimers = new Map();
    this._retryAttempts = new Map();
    this._boundUnload = (e) => this._onTileUnloadInternal(e);
    this._boundTileLoad = (e) => this._onTileLoadedInternal(e);
    this._boundTileError = (e) => this._onTileErrorInternal(e);
    this.on('tileunload', this._boundUnload);
    this.on('tileload', this._boundTileLoad);
    this.on('tileerror', this._boundTileError);
  }

  _coordKey(coords) {
    return makeTileKey(this.options.tileLayerKey, this._getZoomForUrl(), coords.x, coords.y);
  }

  createTile(coords, done) {
    const store = this.options.tileStore || getTileStore();
    const key = this._coordKey(coords);
    const remoteUrl = this.getTileUrl(coords);
    const tile = document.createElement('img');

    L.DomEvent.on(tile, 'load', L.Util.bind(this._tileOnLoad, this, done, tile));
    L.DomEvent.on(tile, 'error', L.Util.bind(this._tileOnError, this, done, tile));
    tile.alt = '';
    tile.setAttribute('role', 'presentation');

    const token = { cancelled: false };
    const prev = this._createTokens.get(key);
    if (prev) prev.cancelled = true;
    this._createTokens.set(key, token);

    Promise.resolve(store.resolveCachedUrl(key))
      .then((cachedUrl) => {
        if (token.cancelled) return;
        if (cachedUrl && !tile.__niumaForceRemote) {
          tile.__niumaUsedCache = true;
          if (typeof globalThis.__tileLayerTrace === 'function') globalThis.__tileLayerTrace({ key, source: 'cache', url: cachedUrl });
          tile.src = cachedUrl;
        } else {
          tile.__niumaUsedCache = false;
          if (typeof globalThis.__tileLayerTrace === 'function') globalThis.__tileLayerTrace({ key, source: 'remote', url: remoteUrl });
          tile.src = remoteUrl;
        }
      })
      .catch(() => {
        if (token.cancelled) return;
        tile.__niumaUsedCache = false;
        tile.src = remoteUrl;
      });

    return tile;
  }

  _onTileLoadedInternal(e) {
    const key = this._coordKey(e.coords);
    const timer = this._retryTimers.get(key);
    if (timer) { clearTimeout(timer); this._retryTimers.delete(key); }
    this._retryAttempts.delete(key);

    // 远端真图加载成功且允许自动缓存 → 后台低优先级验货入库（本地缓存命中不再重复入库）
    if (!e.tile.__niumaUsedCache) {
      const enabled = typeof this.options.isAutoCacheEnabled === 'function' ? !!this.options.isAutoCacheEnabled() : true;
      if (enabled && this.options.autoCacheQueue !== null) {
        const q = this.options.autoCacheQueue || getBrowseCacheQueue();
        const cleanUrl = this.getTileUrl(e.coords);
        q.enqueue({ key, url: cleanUrl, layerKey: this.options.tileLayerKey });
      }
    }
  }

  _onTileErrorInternal(e) {
    const tile = e.tile;
    const coords = e.coords;
    const key = this._coordKey(coords);
    const delays = this.options.retryDelaysMs || DEFAULT_RETRY_DELAYS_MS;
    const n = this._retryAttempts.get(key) || 0;
    if (n >= delays.length) return;
    this._retryAttempts.set(key, n + 1);
    const random = this.options.random || Math.random;
    const delay = computeRetryDelayMs(n, delays, random);
    if (delay == null) return;

    const prevTimer = this._retryTimers.get(key);
    if (prevTimer) clearTimeout(prevTimer);
    const t = setTimeout(() => {
      this._retryTimers.delete(key);
      // 瓦片已被平移/缩放移除或切底图卸载时不重试（避免拉无用瓦片与孤儿 DOM）
      if (!this._map || !tile || !tile.parentNode) return;
      tile.__niumaUsedCache = false;
      tile.__niumaForceRemote = true; // 重试直接打远端，避免死循环读坏缓存
      tile.src = this.getTileUrl(coords); // 原版 URL（nginx 缓存不缓存错误码，会重新拉上游）
      if (typeof globalThis.__tileLayerTrace === 'function') globalThis.__tileLayerTrace({ key, source: 'retry', url: tile.src, attempt: n + 1 });
    }, delay);
    this._retryTimers.set(key, t);
  }

  _onTileUnloadInternal(e) {
    const key = this._coordKey(e.coords);
    const token = this._createTokens.get(key);
    if (token) { token.cancelled = true; this._createTokens.delete(key); }
    const timer = this._retryTimers.get(key);
    if (timer) { clearTimeout(timer); this._retryTimers.delete(key); }
    this._retryAttempts.delete(key);
    const store = this.options.tileStore || getTileStore();
    if (e.tile && e.tile.src && typeof store.releaseCachedUrl === 'function') {
      try { store.releaseCachedUrl(e.tile.src); } catch { /* ignore */ }
    }
  }

  onRemove(map) {
    for (const t of this._retryTimers.values()) clearTimeout(t);
    this._retryTimers.clear();
    for (const tk of this._createTokens.values()) tk.cancelled = true;
    this._createTokens.clear();
    super.onRemove(map);
  }
}

export function createOfflineTileLayer(layer, leafletUrl, spec, options = {}) {
  return new OfflineTileLayer(leafletUrl, {
    ...options,
    maxZoom: spec.maxZoom || 19,
    maxNativeZoom: spec.maxNativeZoom || spec.maxZoom || 19,
    tms: !!layer.tms,
    subdomains: (layer.subdomains && layer.subdomains.length) ? layer.subdomains : '123',
    tileLayerKey: layer.layerKey,
    errorTileUrl: errorTileAsset,
    attribution: spec.attribution || '',
  });
}
