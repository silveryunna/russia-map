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
  // 默认 38px 覆盖常见挖孔屏状态栏；若环境能拿到官方 StatusBar 插件高度则自适应（钳制 32–72px 含呼吸位）
  const sb = globalThis.Capacitor && globalThis.Capacitor.Plugins && globalThis.Capacitor.Plugins.StatusBar;
  if (sb && typeof sb.getInfo === 'function') {
    Promise.resolve(sb.getInfo()).then((info) => {
      const h = Number(info && info.height);
      if (!Number.isFinite(h) || h <= 0) return;
      const rawCss = h > 96 ? h / (Number(globalThis.devicePixelRatio) || 2) : h;
      const px = Math.min(72, Math.max(32, Math.round(rawCss) + 8));
      html.style.setProperty('--native-status-top', `${px}px`);
    }).catch(() => {});
  }
  return true;
}
