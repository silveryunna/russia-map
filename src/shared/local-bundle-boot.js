// 旧远程壳 v1.0.4 冷启动开屏跳地图（只被 src/entries/home.js 引入；新本地包原生 appStartPath 已直达 map.html，不再 JS 跳转）：
// sessionStorage 一次性标记保证旧远程壳首次进 index 时跳 ./map.html，且不挡用户后续主动进首页。
import { shouldRedirectHomeToMap, bootMapTargetUrl } from './native-env.js';

if (shouldRedirectHomeToMap(globalThis.window)) {
  try { globalThis.window.location.replace(bootMapTargetUrl(globalThis.window)); } catch { /* 忽略跳转异常 */ }
}
