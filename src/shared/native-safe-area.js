// 原生远程加载壳顶部状态栏安全区标记（纯 Web 热更生效，不依赖重装 APK）
// 背景：Android 15 强制 edge-to-edge，状态栏通知图标浮在 WebView 顶部之上，
// 若页面控件画在状态栏高度内，触摸会被系统状态栏窗口消费（表现为「顶端点不动」）。
// 这里只做检测并挂 CSS 变量 --native-status-top 与 html.is-native-shell 类，具体避让规则在 base.css。

export function isNativeAppShell(root = globalThis) {
  try {
    return !!(root && root.Capacitor && typeof root.Capacitor.isNativePlatform === 'function' && root.Capacitor.isNativePlatform());
  } catch { return false; }
}

export function applyNativeSafeArea(doc = globalThis.document) {
  if (!doc || !doc.documentElement || !isNativeAppShell()) return false;
  const html = doc.documentElement;
  html.classList.add('is-native-shell');
  const cap = globalThis.Capacitor;
  const ns = cap && cap.Plugins && cap.Plugins.NativeShell;
  const setTop = (px, src) => {
    html.style.setProperty('--native-status-top', `${px}px`);
    if (src) html.dataset.nativeInset = src;
  };
  // 新壳 NativeShell.getWindowInsets：直接返回原生 WindowInsets 换算好的 CSS px，加 4px 呼吸位即为精确避让
  // 旧壳无此方法时 reject/不存在则安静回退到 tokens.css 的 28px 默认值（不报错不弹窗）
  if (ns && typeof ns.getWindowInsets === 'function') {
    Promise.resolve(ns.getWindowInsets()).then((r) => {
      const top = Number(r && r.topCssPx);
      if (Number.isFinite(top) && top >= 18 && top <= 72) {
        setTop(Math.min(60, Math.max(24, Math.round(top) + 4)), 'native-exact');
      }
      const bottom = Number(r && r.bottomCssPx);
      if (Number.isFinite(bottom) && bottom >= 0 && bottom <= 64) {
        html.style.setProperty('--native-safe-bottom', `${Math.round(bottom)}px`);
      }
    }).catch(() => {});
    return true;
  }
  return true;
}
