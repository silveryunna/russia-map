// getUserSyncEngine() 返回 Promise<{ engine, store } | null> 包装对象；
// 消费方统一经本纯函数取出引擎本体，兼容历史直传引擎或空值，杜绝把包装对象当引擎调 .subscribe()。
export function unwrapSyncEngine(ref) {
  if (!ref || typeof ref !== 'object') return null;
  const cand = ref.engine && typeof ref.engine === 'object' ? ref.engine : ref;
  if (!cand || typeof cand !== 'object') return null;
  if (typeof cand.subscribe !== 'function' && typeof cand.enqueueOfflineMoment !== 'function') return null;
  return cand;
}
