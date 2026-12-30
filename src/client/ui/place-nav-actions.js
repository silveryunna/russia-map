// 点位导航的客户端副作用适配（剪贴板复制、原生壳地图 App 拉起）——与纯函数 src/domain/place/navigation.js 严格分层
import { mapAppLaunchFor } from '../../domain/place/navigation.js';

export async function copyTextToClipboard(text, doc = globalThis.document) {
  const t = String(text ?? '');
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(t);
      return true;
    }
  } catch { /* 尝试回退 */ }
  try {
    const ta = doc.createElement('textarea');
    ta.value = t;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    doc.body.appendChild(ta);
    ta.select();
    const ok = doc.execCommand ? doc.execCommand('copy') : false;
    ta.remove();
    return !!ok;
  } catch { return false; }
}

/** 原生壳优先直拉对应地图 App（原生方法存在时拦截返回 true；否则返回 false 让 <a> 网页链接兜底） */
export function tryOpenMapAppNative(p) {
  try {
    const cap = globalThis.Capacitor;
    if (!cap || typeof cap.isNativePlatform !== 'function' || !cap.isNativePlatform()) return Promise.resolve(false);
    const ns = cap.Plugins && cap.Plugins.NativeShell;
    if (!ns || typeof ns.openExternalUrl !== 'function') return Promise.resolve(false);
    const spec = mapAppLaunchFor(p);
    return Promise.resolve(ns.openExternalUrl({
      schemeUrl: spec.schemeUrl, webUrl: spec.webUrl, packageName: spec.packageName, label: spec.label,
    })).then(() => true).catch(() => false);
  } catch { return Promise.resolve(false); }
}

export function canNativeOpenMap() {
  try {
    const cap = globalThis.Capacitor;
    return !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()
      && cap.Plugins && cap.Plugins.NativeShell && typeof cap.Plugins.NativeShell.openExternalUrl === 'function');
  } catch { return false; }
}
