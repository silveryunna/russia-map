// 界面更新包启动健康证明（严格限定只服务于「手动安装的外部界面更新包 + 待确认 pendingConfirm」场景）：
// - 铁律前置闸：先读原生 getUiBundleStatus，只有 mode === 'external' && pendingConfirm === true 才启动健康监控；
//   内置界面（bundled）或已确认过的外部界面一律直接返回 active=false，绝不挂计时器、绝不 confirm、绝不 rollback（根绝内置页无限重载闪烁）；
// - 监控期间：ready 完成且 isHealthy 通过才 confirmUiBundle；ready reject、报错页或前端超时主动回滚一次；
// - 原生侧另有 10s 看门狗与 rollbackToBundled 自身「内置模式绝不重载 + 60s 重载保险丝」多重兜底。
import { isLocalBundleOrigin } from './native-env.js';

export function installUiBundleHealth(opts = {}) {
  const win = opts.win || globalThis.window;
  const doc = opts.doc || (win && win.document) || globalThis.document;
  const isBundle = opts.localBundle !== undefined ? opts.localBundle : isLocalBundleOrigin(win);

  const ns = win && win.Capacitor && win.Capacitor.Plugins && win.Capacitor.Plugins.NativeShell;
  const confirmFn = opts.confirmFn || (() => {
    if (ns && typeof ns.confirmUiBundle === 'function') return Promise.resolve(ns.confirmUiBundle({}));
    return Promise.resolve();
  });
  const rollbackFn = opts.rollbackFn || (() => {
    if (ns && typeof ns.rollbackUiBundle === 'function') return Promise.resolve(ns.rollbackUiBundle({}));
    return Promise.resolve();
  });
  const getStatusFn = opts.getStatus || (() => {
    if (ns && typeof ns.getUiBundleStatus === 'function') return Promise.resolve(ns.getUiBundleStatus({}));
    return Promise.resolve(null);
  });

  const handle = { active: false, ready: Promise.resolve(), dispose() {} };

  if (!isBundle || (!opts.confirmFn && (!ns || typeof ns.confirmUiBundle !== 'function'))) {
    return handle;
  }

  let disposed = false;
  let done = false;
  let timer = null;
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : 8000;
  const settleDelayMs = Number.isFinite(opts.settleDelayMs) ? opts.settleDelayMs : 600;
  const scheduleTimer = (fn, ms) => (opts.setTimeoutImpl ? opts.setTimeoutImpl(fn, ms) : setTimeout(fn, ms));
  const clearTimer = (id) => (opts.clearTimeoutImpl ? opts.clearTimeoutImpl(id) : clearTimeout(id));

  const finishOk = () => {
    if (done || disposed) return false;
    done = true;
    if (timer) { clearTimer(timer); timer = null; }
    Promise.resolve(confirmFn()).catch(() => {});
    return true;
  };
  const finishRollback = () => {
    if (done || disposed) return false;
    done = true;
    if (timer) { clearTimer(timer); timer = null; }
    Promise.resolve(rollbackFn()).catch(() => {});
    return true;
  };

  function startMonitoring() {
    if (disposed) return;
    handle.active = true;
    const checkHealthy = () => {
      if (done || disposed) return;
      let ok = false;
      try { ok = typeof opts.isHealthy === 'function' ? !!opts.isHealthy(doc) : false; } catch { ok = false; }
      if (ok) finishOk();
      else finishRollback();
    };

    if (opts.ready && typeof opts.ready.then === 'function') {
      Promise.resolve(opts.ready).then(() => {
        if (done || disposed) return;
        scheduleTimer(checkHealthy, settleDelayMs); // 给瓦片/首屏落位充足时间再判健康
      }).catch(() => finishRollback());
    } else {
      scheduleTimer(checkHealthy, settleDelayMs);
    }

    timer = scheduleTimer(() => {
      finishRollback();
    }, timeoutMs);
  }

  handle.dispose = () => { disposed = true; if (timer) { clearTimer(timer); timer = null; } };

  handle.ready = (async () => {
    let st = null;
    try { st = await getStatusFn(); } catch { st = null; }
    if (disposed) return;
    const needConfirm = !!(st && st.mode === 'external' && st.pendingConfirm === true);
    if (opts.skipStatusGate === true || needConfirm) startMonitoring();
    // 非外部待确认状态：直接结束，不做任何监控动作（内置界面绝不能 rollback）
  })().catch(() => {});

  return handle;
}
