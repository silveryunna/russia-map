// 原生离线能力服务封装（运行时探测 NativeShell 新方法是否存在；旧远程壳 v1.0.4 与纯网页浏览器自动降级 false）
import { callNative, isNativeApp } from '../../shared/native-bridge.js';
import { readToken, readUser } from '../../shared/auth-session.js';
import { hasNativeMethod } from '../../shared/native-env.js';

export function hasNativeOfflineKit(win = globalThis.window) {
  return hasNativeMethod('NativeShell', 'startOfflinePack', win) && hasNativeMethod('NativeShell', 'getOfflineTileStats', win);
}

export function hasNativeUploadKit(win = globalThis.window) {
  return hasNativeMethod('NativeShell', 'pickAndUploadPhotos', win) && hasNativeMethod('NativeShell', 'getNativeUploadStatus', win);
}

export function hasNativeUiBundleKit(win = globalThis.window) {
  return hasNativeMethod('NativeShell', 'installUiBundle', win) && hasNativeMethod('NativeShell', 'getUiBundleStatus', win);
}

export async function getOfflineDashboard() {
  const [stats, packRes] = await Promise.all([
    callNative('NativeShell', 'getOfflineTileStats', {}),
    callNative('NativeShell', 'listOfflinePacks', {}),
  ]);
  return { stats: stats || {}, packs: (packRes && packRes.packs) || [] };
}

export function startOfflinePack(spec) { return callNative('NativeShell', 'startOfflinePack', spec); }
export function pauseOfflinePack(id) { return callNative('NativeShell', 'pauseOfflinePack', { id }); }
export function resumeOfflinePack(id, spec = null) { return callNative('NativeShell', 'resumeOfflinePack', spec ? { id, ...spec } : { id }); }
export function deleteOfflinePack(id) { return callNative('NativeShell', 'deleteOfflinePack', { id }); }
export function setOfflineTileSettings(s) { return callNative('NativeShell', 'setOfflineTileSettings', s); }
export function clearUnreferencedTiles() { return callNative('NativeShell', 'clearUnreferencedTiles', {}); }
export function clearLayerTileCache(layerKey) { return callNative('NativeShell', 'clearLayerTileCache', { layerKey: String(layerKey || '') }); }
export function clearPhotoCache() { return callNative('NativeShell', 'clearPhotoCache', {}); }

/** 原生选图并后台上传（HEIC 原图原生解码，后台队列持续上传；返回后通过轮询 getNativeUploadStatus 或 nativeUploadChanged 事件看进度） */
export function pickNativePhotosUpload(opts = {}, win = globalThis.window) {
  const user = readUser();
  return callNative('NativeShell', 'pickAndUploadPhotos', {
    token: readToken() || '',
    userId: user && user.id ? String(user.id) : '',
    visibility: opts.visibility || 'private',
    placeId: opts.placeId || '',
    albumId: opts.albumId || '',
    note: opts.note || '',
    isFavorite: !!opts.isFavorite,
    keepOriginal: opts.keepOriginal !== undefined ? !!opts.keepOriginal : true,
  }, win);
}

export function getNativeUploadStatus() { return callNative('NativeShell', 'getNativeUploadStatus', {}); }
export function retryNativeUpload(id) { return callNative('NativeShell', 'retryNativeUpload', { id }); }
export function retryAllNativeUploads() { return callNative('NativeShell', 'retryAllNativeUploads', {}); }
export function cancelNativeUpload(id) { return callNative('NativeShell', 'cancelNativeUpload', { id }); }

export function getUiBundleStatus() { return callNative('NativeShell', 'getUiBundleStatus', {}); }
export function checkUiBundleUpdate() { return callNative('NativeShell', 'checkUiBundleUpdate', {}); }
export function installUiBundle(spec) { return callNative('NativeShell', 'installUiBundle', spec); }
export function rollbackUiBundle() { return callNative('NativeShell', 'rollbackUiBundle', {}); }

export function onNativeUploadChanged(handler, win = globalThis.window) {
  try {
    const cap = win && win.Capacitor;
    const ns = cap && cap.Plugins && cap.Plugins.NativeShell;
    if (!ns || typeof ns.addListener !== 'function') return () => {};
    const sub = ns.addListener('nativeUploadChanged', handler);
    return () => { try { if (sub && sub.then) sub.then((h) => h && h.remove && h.remove()); else if (sub && sub.remove) sub.remove(); } catch { /* ignore */ } };
  } catch { return () => {}; }
}

/** 统一「离线地图」入口：原生套件可用打开原生全底图离线表盘，否则回退网页版行程离线瓦片打包页 */
export async function openOfflineMapManager({ map = null, points = [], onToast, doc = document, win = window } = {}) {
  if (hasNativeOfflineKit()) {
    try {
      const m = await import('./offline-pack-sheet.js');
      m.openOfflinePackSheet({ map, points, onToast, doc, win });
      return true;
    } catch (e) {
      if (onToast) onToast('离线地图面板打开失败：' + ((e && e.message) || ''));
      return false;
    }
  }
  win.location.href = './today.html#offline-pack';
  return false;
}
