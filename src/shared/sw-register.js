// 全站 Service Worker 注册与原生壳启动壳级装配（所有 9 个页面入口统一显式调用）
// - 原生壳（含旧远程壳与新本地包）：禁用并注销 Service Worker、清理旧 tn-* 缓存，避免本地包/更新包读到旧 SW 拦截缓存；
//   同时同步原生鉴权 token、兜底安装安卓 backButton → OverlayStack 返回中枢、确认外部界面更新包正常启动（防白屏回滚安全网）。
// - 纯网页浏览器：正常注册 SW；新版本 SW 激活后提示「刷新后生效」（不自动 reload 打断正在编辑的数据）。
import { showTopBanner } from './top-banner.js';
import { applyNativeSafeArea, isNativeAppShell } from './native-safe-area.js';
import { installAppBackHandlers } from './ui/back-manager.js';
import { syncNativeAuthToken, syncServerOriginToNative } from './native-bridge.js';
import { isLocalBundleOrigin } from './native-env.js';

export function registerSW() {
  applyNativeSafeArea(); // 原生壳顶部/底部状态栏安全区标记（须在提前 return 前执行）
  try { installAppBackHandlers({ doc: document }); } catch { /* 无 DOM 环境忽略 */ }
  try { syncNativeAuthToken(); } catch { /* 原生桥未就绪忽略 */ }

  if (isNativeAppShell()) {
    // 同步前端自定义服务器源到原生 Preferences（保证原生照片/上传/瓦片/界面包下载与 apiFetch 同源）
    void syncServerOriginToNative().catch(() => {});
  }

  if (isLocalBundleOrigin()) {
    // 本地包彻底退出 Service Worker：注销注册 + 清全部 tn-* 缓存；
    // 若当前文档仍被历史 SW controller 控制（unregister 不会立即解除已打开页面的控制关系），
    // 在清理完成后用 sessionStorage 一次性标记安全重载一次脱离控制（绝不循环重载；C26 无 controller 不触发）。
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const sw = navigator.serviceWorker;
        const cleanAll = async () => {
          try {
            const list = await sw.getRegistrations();
            await Promise.all((list || []).map((reg) => reg.unregister().catch(() => false)));
          } catch { /* ignore */ }
          try {
            if (typeof caches !== 'undefined' && caches.keys) {
              const keys = await caches.keys();
              await Promise.all((keys || []).filter((k) => String(k).startsWith('tn-')).map((k) => caches.delete(k)));
            }
          } catch { /* ignore */ }
        };
        const hadController = !!sw.controller;
        Promise.resolve(cleanAll()).then(() => {
          if (!hadController) return;
          try {
            const FLAG = 'nm-sw-detach-reload-v1';
            if (window.sessionStorage && window.sessionStorage.getItem(FLAG) !== '1') {
              window.sessionStorage.setItem(FLAG, '1');
              window.location.reload();
            }
          } catch { /* ignore */ }
        }).catch(() => {});
      }
    } catch { /* 清理异常不影响页面运行 */ }
    return;
  }
  // 旧远程壳 v1.0.4（isLegacyRemoteShell）无原生瓦片离线库，保留网页 SW 与其 tn-* 缓存作为唯一离线能力，不清空。

  if (!('serviceWorker' in navigator)) return;
  if (import.meta.env.DEV) return; // 开发环境不注册，避免干扰调试

  // 首次安装也会走 activate/claim，不能把「第一次装 SW」误报成「有新版本」
  const hadController = !!navigator.serviceWorker.controller;

  navigator.serviceWorker.addEventListener('message', (e) => {
    const type = e.data && e.data.type;
    if (type === 'sw-activated') {
      // 不自动刷新（避免打断浏览）：派发 sw-update 事件，地图页亮更新红点；其余页面靠横幅
      window.__swUpdatePending__ = true;
      window.dispatchEvent(new Event('sw-update'));
      if (!hadController) return;
      showTopBanner({
        id: 'sw-update',
        tone: 'info',
        message: '站点已更新，刷新后生效（正在编辑的内容不会被自动丢弃）',
        actionLabel: '刷新',
        onAction: () => { window.location.reload(); },
        dismissible: true,
      });
      return;
    }
    if (type === 'sw-quota') {
      showTopBanner({
        id: 'sw-quota',
        tone: 'warn',
        message: '浏览器存储不足，离线缓存未能更新；请清理空间并导出备份。',
        dismissible: true,
      });
    }
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then(reg => reg.update())
      .catch(() => {});
  });
}
