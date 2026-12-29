// BackManager 统一返回中枢门面（P3.2）：**不另造平行栈**，直接复用全页面唯一的共享 OverlayStack 实例。
// 合并原生 Capacitor backButton、Escape（由 OverlayStack.installBackHandlers 幂等只绑一次）与 beforeClose 钩子；
// 详情、波轮、主题弹窗、快捷键帮助、相册大图、工具栈全部进同一个栈按 LIFO 逐层关闭，避免多栈同时响应 Esc/返回。
import { createOverlayStack } from './overlay-stack.js';

let appStack = null;

export function getAppOverlayStack(doc = globalThis.document) {
  if (!appStack) appStack = createOverlayStack({ doc });
  return appStack;
}

/** 幂等安装全站返回/Escape 监听；重复调用只更新 onBeforeClose 钩子，绝不重复挂监听器 */
export function installAppBackHandlers(opts = {}) {
  const stack = getAppOverlayStack(opts.doc || globalThis.document);
  return stack.installBackHandlers(opts);
}

/** 语义别名：BackManager 即共享 OverlayStack 返回中枢 */
export function getBackManager(doc = globalThis.document) {
  return getAppOverlayStack(doc);
}
