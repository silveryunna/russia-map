// 界面更新包启动健康证明（取代旧版「1.5s 后 body 字数 > 10 就确认」的假阳性逻辑——错误兜底文案也超过 10 字）：
// - 只有页面挂载器 ready 真正完成、且页面自定义健康函数通过（核心锚点在、无致命错误横幅），才调 confirmUiBundle；
// - ready reject、超时未 ready、或健康检查不通过：前端立即主动调原生 rollbackUiBundle 回退内置界面（不必等杀 App 冷启动）；
// - 原生侧另有独立 10s 看门狗兜底（即使 JS 死循环/崩溃未执行任何回调，原生到点也自动回退内置界面）。
import { isLocalBundleOrigin } from './native-env.js';

/**
 * @param {object} opts
 * @param {Promise|any} opts.ready 页面挂载器返回的 ready Promise
 * @param {() => boolean} opts.isHealthy 返回 true 表示核心业务内容已正常渲染
 * @param {object} [opts.win] 注入窗口（测试用）
 * @param {() => Promise<any>} [opts.confirmFn] 注入确认函数（测试用）
 * @param {() => Promise<any>} [opts.rollbackFn] 注入回滚函数（测试用）
 * @param {number} [opts.timeoutMs] 前端主动判定超时（默认 8000ms，早于原生 10s 看门狗）
 */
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

  // 非本地包环境或未装界面更新管理器的旧壳直接不工作
  if (!isBundle || (!opts.confirmFn && (!ns || typeof ns.confirmUiBundle !== 'function'))) {
    return { dispose() {}, active: false };
  }

  const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : 8000;
  let done = false;
  let timer = null;

  const finishOk = () => {
    if (done) return false;
    done = true;
    if (timer) clearTimeout(timer);
    Promise.resolve(confirmFn()).catch(() => {});
    return true;
  };
  const finishRollback = () => {
    if (done) return false;
    done = true;
    if (timer) clearTimeout(timer);
    Promise.resolve(rollbackFn()).catch(() => {});
    return true;
  };

  const checkHealthy = () => {
    if (done) return;
    let ok = false;
    try { ok = typeof opts.isHealthy === 'function' ? !!opts.isHealthy(doc) : true; } catch { ok = false; }
    if (ok) finishOk();
    else finishRollback();
  };

  if (opts.ready && typeof opts.ready.then === 'function') {
    Promise.resolve(opts.ready).then(() => {
      if (done) return;
      // 给 DOM 一帧落位时间再做锚点与错误文本检查
      const schedule = (win && typeof win.requestAnimationFrame === 'function') ? win.requestAnimationFrame : ((fn) => setTimeout(fn, 60));
      schedule(() => checkHealthy());
    }).catch(() => finishRollback());
  } else {
    setTimeout(() => checkHealthy(), 120);
  }

  timer = setTimeout(() => {
    // 超时仍未确认（JS 卡住或挂载迟迟未完成）→ 前端主动回滚（原生 10s 看门狗再兜最后一道）
    finishRollback();
  }, timeoutMs);

  return {
    active: true,
    dispose() { done = true; if (timer) clearTimeout(timer); },
  };
}
