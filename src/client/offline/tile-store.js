// 统一瓦片仓库单例门面（App 本地包 → 原生 SQLite 薄桥；纯网页浏览器 → IndexedDB；无 IDB 环境 → 内存降级）。
// 全站瓦片加载（OfflineTileLayer）与浏览自动缓存只通过本门面读写，绝不直接读写 SW 瓦片缓存。
import { isLocalBundleOrigin } from '../../shared/native-env.js';
import { callNative } from '../../shared/native-bridge.js';
import { MemoryTileStore } from './memory-tile-store.js';
import { IndexedDbTileStore } from './indexeddb-tile-store.js';
import { NativeSqliteTileStore } from './native-sqlite-tile-store.js';
import { createBrowseCacheQueue } from './browse-cache.js';

let singleton = null;
let browseQueue = null;

export async function isNativeTileStoreReady(win = globalThis.window) {
  if (!isLocalBundleOrigin(win)) return false;
  try {
    const info = await callNative('NativeShell', 'getRuntimeInfo', {}, win);
    return Number(info && info.nativeApi) >= 3;
  } catch { return false; }
}

export function createTileStoreForEnv({ localBundle = false, win = globalThis.window, idb = globalThis.indexedDB } = {}) {
  if (localBundle) return new NativeSqliteTileStore({ win });
  if (idb && typeof idb.open === 'function') return new IndexedDbTileStore({ idb });
  return new MemoryTileStore();
}

// 同步获取当前环境默认瓦片仓库（App 本地包原生接口级别须 >=3，build 12 原生满足；旧壳未装原生接口时回退 IndexedDB/Memory 安全可用）
export function getTileStore() {
  if (singleton) return singleton;
  const win = globalThis.window;
  const isLocal = isLocalBundleOrigin(win);
  // 同步探测原生桥方法存在性（hasNativeMethod 对 nativePromise 分发的判断在 native-bridge 里以 nativeApi 为准）
  let useNative = false;
  try {
    const cap = win && win.Capacitor;
    useNative = isLocal && !!(cap && typeof cap.nativePromise === 'function');
    // build 11 旧 APK 的桥也有 nativePromise 但无 hasTiles 方法——用 Plugins.NativeShell.hasTiles 函数存在性或同步能力缓存判定
    const ns = cap && cap.Plugins && cap.Plugins.NativeShell;
    if (ns && typeof ns.hasTiles !== 'function') {
      // Capacitor nativePromise 桥方法在插件实例上按 @PluginMethod 预挂：hasTiles 不存在即旧原生（build ≤11）
      useNative = false;
    }
  } catch { useNative = false; }
  singleton = createTileStoreForEnv({ localBundle: useNative, win });
  return singleton;
}

export function getBrowseCacheQueue() {
  if (!browseQueue) browseQueue = createBrowseCacheQueue({ store: getTileStore() });
  return browseQueue;
}

// 测试专用：注入自定义仓库单例（生产代码勿调）
export function __setTileStoreForTest(store) {
  singleton = store;
  browseQueue = null;
  return singleton;
}
