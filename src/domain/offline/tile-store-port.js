// 统一瓦片仓库端口与调度纯逻辑（零 DOM/时钟副作用可注入，Node 直接单测）。
// 覆盖：跨平台统一瓦片键编码、16ms 微批查询合并、MapLibre 式容量预算、C1 独占瓦片淘汰、带抖动的有限退避重试。

export function makeTileKey(layerKey, z, x, y) {
  return `${layerKey}|${z}|${x}|${y}`;
}

export function parseTileKey(key) {
  const parts = String(key).split('|');
  if (parts.length !== 4) return null;
  const [layerKey, zs, xs, ys] = parts;
  const z = Number(zs), x = Number(xs), y = Number(ys);
  if (!layerKey || !Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y) || z < 0 || x < 0 || y < 0) return null;
  return { layerKey, z, x, y };
}

// 微批合并：窗口内并发到达的多个键合并为一次批量底层查询，避免逐张过桥/逐次事务。
// schedule 可注入（默认 setTimeout），返回 Promise；同一键同窗口去重。
export function createMicroBatcher(loadBatch, { delayMs = 16, schedule = null } = {}) {
  const sched = schedule || ((fn, ms) => setTimeout(fn, ms));
  let pending = null;
  return (keys) => new Promise((resolve, reject) => {
    if (!pending) {
      pending = { map: new Map(), timer: null };
      pending.timer = sched(() => {
        const batch = pending;
        pending = null;
        const uniqueKeys = [...batch.map.keys()];
        Promise.resolve()
          .then(() => loadBatch(uniqueKeys))
          .then((result) => {
            const isMap = result instanceof Map;
            const isIterable = !isMap && result && typeof result[Symbol.iterator] === 'function';
            const setRes = isIterable ? new Set(result) : null;
            const mapRes = isMap ? result : (!isIterable && result ? new Map(Object.entries(result)) : null);
            for (const [k, rs] of batch.map) {
              let hit;
              if (setRes) hit = setRes.has(k) ? true : undefined;
              else if (mapRes) hit = mapRes.has(k) ? mapRes.get(k) : undefined;
              else hit = undefined;
              for (const r of rs) r.resolve(hit);
            }
          })
          .catch((err) => { for (const [, rs] of batch.map) for (const r of rs) r.reject(err); });
      }, delayMs);
    }
    const key = String(keys);
    const list = pending.map.get(key) || [];
    list.push({ resolve, reject });
    pending.map.set(key, list);
  });
}

// MapLibre Native 官方容量法则：离线包优先，离线包占用从浏览缓存可用额度中扣减，浏览缓存绝不挤死离线包下载。
// 返回浏览自动缓存当前可用字节上限（受用户设置的浏览缓存上限 maxAmbientBytes 与总预算共同约束）。
export function computeAmbientBudget({ totalBudgetBytes, packUsedBytes, maxAmbientBytes }) {
  const total = Math.max(0, Number(totalBudgetBytes) || 0);
  const packUsed = Math.max(0, Number(packUsedBytes) || 0);
  const capFromTotal = Math.max(0, total - packUsed);
  const userMax = Number(maxAmbientBytes);
  const ambientCap = Number.isFinite(userMax) && userMax > 0 ? Math.min(capFromTotal, userMax) : capFromTotal;
  return { ambientCap, packUsed, totalBudget: total, overBudget: packUsed > total };
}

// C1 删除离线包只驱逐「该包引用过、且不再被任何其它离线包引用」的瓦片键：
// 绝不触碰原本无包归属的浏览自动缓存，也绝不误删共享瓦片。
export function computeExclusiveEvictionKeys(targetPackKeys, otherReferencedKeysSet) {
  const other = otherReferencedKeysSet instanceof Set ? otherReferencedKeysSet : new Set(otherReferencedKeysSet || []);
  const seen = new Set();
  const out = [];
  for (const k of targetPackKeys || []) {
    if (seen.has(k) || other.has(k)) continue;
    seen.add(k);
    out.push(k);
  }
  return out;
}

// 有限退避重试 + 对称随机抖动（防一屏几十张同时失败后在同一毫秒惊群重发）。
export function computeRetryDelayMs(attemptIndex, delaysMs = [1200, 3500, 8000], random = Math.random) {
  const idx = Number(attemptIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= delaysMs.length) return null;
  const base = Math.max(0, Number(delaysMs[idx]) || 0);
  const jitter = 0.7 + Math.max(0, Math.min(1, Number(random()) || 0)) * 0.6; // 0.7x ~ 1.3x
  return Math.round(base * jitter);
}

// 有界内存 LRU（Map 保插入序），用于本地瓦片键存在性/短时令牌缓存，设容量上限防内存膨胀。
export class BoundedLru {
  constructor(maxEntries = 200) { this.max = Math.max(1, maxEntries); this.map = new Map(); }
  get(k) {
    if (!this.map.has(k)) return undefined;
    const v = this.map.get(k);
    this.map.delete(k); this.map.set(k, v);
    return v;
  }
  set(k, v) {
    if (this.map.has(k)) this.map.delete(k);
    this.map.set(k, v);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }
  delete(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
  get size() { return this.map.size; }
}
