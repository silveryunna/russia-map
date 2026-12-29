// 分端外壳画像服务（App 原生壳 / 手机网页 H5 / 桌面）与密度策略的唯一出处
// 替代散落在组件里的 innerWidth 魔法数与 window.Capacitor 判断。

export function computeShellProfile({ native = false, width = 1280 } = {}) {
  const w = Number(width) || 1280;
  const shell = native ? 'app-native' : w < 768 ? 'mobile-h5' : 'desktop';
  const maxCallouts = w < 640 ? (native ? 5 : 4) : w < 1200 ? 6 : 8;
  const cardDetailMode = w < 768 || native ? 'sheet' : 'inspector';
  return { shell, native: !!native, width: w, maxCallouts, cardDetailMode };
}

export function createShellProfile(root = globalThis) {
  let snap = computeShellProfile({
    native: !!(root.Capacitor && typeof root.Capacitor.isNativePlatform === 'function' && root.Capacitor.isNativePlatform()),
    width: (root.innerWidth || 1280),
  });
  const subs = new Set();

  const refresh = () => {
    const next = computeShellProfile({
      native: !!(root.Capacitor && typeof root.Capacitor.isNativePlatform === 'function' && root.Capacitor.isNativePlatform()),
      width: root.innerWidth || 1280,
    });
    if (JSON.stringify(next) !== JSON.stringify(snap)) {
      snap = next;
      for (const fn of Array.from(subs)) { try { fn(snap); } catch { /* 忽略 */ } }
    }
  };
  if (root && typeof root.addEventListener === 'function') root.addEventListener('resize', refresh);

  return {
    get: () => snap,
    refresh,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}

let singleton = null;
export function getShellProfile() {
  if (!singleton) singleton = createShellProfile(globalThis);
  return singleton;
}
