// 浏览自动缓存后台队列（把「屏幕看到瓦片」与「存离线缓存」彻底解耦）：
//  - 瓦片先由 <img> 原生网络栈快速显示，本队列只在后台低优先级、限速拉取字节 → 魔数验货 → 写统一仓库；
//  - 并发小（默认 2）、间隔可调（默认 90ms），绝不阻塞屏幕显示，绝不抢离线包下载线程；
//  - 队列有上限、去重，切底图可 clearPending() 取消未发出的任务。
import { BoundedLru } from '../../domain/offline/tile-store-port.js';

export function createBrowseCacheQueue({ store, fetchImpl = null, concurrency = 2, minIntervalMs = 90, maxQueue = 300, timeoutMs = 12000 } = {}) {
  const queue = [];
  const known = new Set();
  const recentlyDone = new BoundedLru(1500);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let active = 0;
  let stopped = false;

  const getFetch = () => fetchImpl || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);

  async function worker() {
    if (active >= concurrency || stopped) return;
    const item = queue.shift();
    if (!item) return;
    active += 1;
    try {
      const f = getFetch();
      if (f) {
        const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
        try {
          const r = await f(item.url, { mode: 'cors', ...(ac ? { signal: ac.signal } : {}) });
          if (r && r.ok) {
            const buf = new Uint8Array(await r.arrayBuffer());
            await store.saveTileBytes(item.key, buf);
          }
        } catch { /* 后台缓存失败静默，不影响已显示画面 */ } finally {
          if (timer) clearTimeout(timer);
        }
      }
    } finally {
      known.delete(item.key);
      recentlyDone.set(item.key, 1);
      active -= 1;
      if (minIntervalMs > 0) await sleep(minIntervalMs);
      pump();
    }
  }

  function pump() {
    while (active < concurrency && queue.length && !stopped) void worker();
  }

  return {
    enqueue(entry) {
      if (stopped || !entry || !entry.key || !entry.url) return false;
      if (known.has(entry.key) || recentlyDone.get(entry.key)) return false;
      if (queue.length >= maxQueue) queue.shift(); // 丢最旧未发的，保最新视野
      known.add(entry.key);
      queue.push(entry);
      pump();
      return true;
    },
    clearPending() { queue.length = 0; known.clear(); },
    stop() { stopped = true; queue.length = 0; known.clear(); },
    get pendingCount() { return queue.length + active; },
  };
}
