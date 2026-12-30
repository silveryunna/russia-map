// 原生壳冷启动开屏跳地图（只被 src/entries/home.js 第一行引入）：
// sessionStorage 一次性标记保证只在冷启动首次进入 index 时跳 ./map.html；用户在 App 内主动点「首页」仍可正常看首页。
import { shouldRedirectHomeToMap, bootMapTargetUrl } from './native-env.js';

if (shouldRedirectHomeToMap(globalThis.window)) {
  try { globalThis.window.location.replace(bootMapTargetUrl(globalThis.window)); } catch { /* 忽略跳转异常 */ }
}
