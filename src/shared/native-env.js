// 原生运行形态与本地包源判定（纯函数优先，不 import @capacitor/*，浏览器/Node 安全执行）
// 三种运行形态严格区分，避免共用 src/ 时互相误伤：
//  1) 纯网页浏览器（isNativePlatform=false）：origin 为公网站点，API 走同源相对路径，照片走同源 URL，SW 正常注册；
//  2) 旧远程加载壳 v1.0.4（isNativePlatform=true，但页面 location.origin 是 https://julyyunna.art）：
//     API 仍走同源相对路径、照片仍走同源相对 URL（绝不返回原生虚拟媒体域导致旧壳裂图），开屏默认进地图但可正常回首页；
//  3) 新本地包 APK（isNativePlatform=true 且 location.origin 为 https://localhost / http://localhost / capacitor://localhost）：
//     前端资源全部来自本地包（内置 assets/public 或手动界面更新包外部目录），API 走绝对服务器源（跨源 CORS + Bearer），
//     瓦片与照片 GET 由原生 WebViewClient 透明拦截（离线瓦片库/照片磁盘缓存/补 Referer 与 Bearer），禁 SW，原生地图 App 直拉。

export const DEFAULT_SERVER_ORIGIN = 'https://julyyunna.art';
export const LOCAL_BUNDLE_ORIGINS = new Set(['https://localhost', 'http://localhost', 'capacitor://localhost']);

export function isCapacitorNative(win = globalThis.window) {
  try {
    return !!(win && win.Capacitor && typeof win.Capacitor.isNativePlatform === 'function' && win.Capacitor.isNativePlatform());
  } catch { return false; }
}

export function isLocalBundleOrigin(win = globalThis.window) {
  try {
    if (!isCapacitorNative(win) || !win.location) return false;
    return LOCAL_BUNDLE_ORIGINS.has(String(win.location.origin || ''));
  } catch { return false; }
}

export function isLegacyRemoteShell(win = globalThis.window) {
  return isCapacitorNative(win) && !isLocalBundleOrigin(win);
}

/** 原生壳 API 服务器源（本地包跨源绝对地址；可用 localStorage['niuma-api-origin'] 覆盖用于调试，校验 https） */
export function getServerOrigin(win = globalThis.window) {
  let custom = '';
  try {
    if (win && win.localStorage) custom = (win.localStorage.getItem('niuma-api-origin') || '').trim();
  } catch { /* ignore */ }
  const raw = custom || DEFAULT_SERVER_ORIGIN;
  const norm = normalizeServerUrl(raw);
  return norm.ok ? norm.url : DEFAULT_SERVER_ORIGIN;
}

export const CLIENT_NATIVE_API = 1; // 客户端↔后端 HTTP 握手协议版本轴（与 server/modules/health.js 的 nativeApi 同轴，由 test-native-bridge 机检）
export const NATIVE_BRIDGE_API = 4; // 安卓原生插件桥接口版本轴（与 Java UiBundleManager.RUNTIME_NATIVE_API 同轴；v4 新增相册批次上传 pickPhotoBatchUpload、done 凭据与 serverPhotoId 保留、getNativeUploadStatus batchId 过滤）
export const UI_BUNDLE_MIN_NATIVE_API = 3; // 手动推送的界面资源更新包 minNativeApi 保持 3（build 12 可装）：新界面通过特性探测 pickPhotoBatchUpload 区分引擎，旧壳 nativeApi=3 自动用 WebTransport，新壳 nativeApi≥4 才走原生批次后台引擎

/** 规范化服务器地址：仅允许 https://，拒绝带 query/hash 与内嵌账号密码 */
export function normalizeServerUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return { ok: false, error: '请填写服务器地址' };
  let u;
  try { u = new URL(s); } catch { return { ok: false, error: '服务器地址格式不正确（示例：https://julyyunna.art）' }; }
  if (u.protocol !== 'https:') return { ok: false, error: '服务器地址必须以 https:// 开头（安全策略不允许明文 HTTP）' };
  if (u.username || u.password) return { ok: false, error: '服务器地址不能包含用户名或密码' };
  if (u.search || u.hash) return { ok: false, error: '服务器地址不要带 ? 参数或 # 锚点' };
  return { ok: true, url: `https://${u.host}${u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '')}` };
}

/** 原生接口版本区间握手：服务器支持区间 [minNativeApi, nativeApi] 与客户端区间必须有交集 */
export function evaluateHandshake(health, { clientNativeApi = CLIENT_NATIVE_API } = {}) {
  if (!health || typeof health !== 'object') return { ok: false, error: '服务器返回了无法识别的响应' };
  if (health.ok !== true || health.app !== 'niuma-travel') return { ok: false, error: '该地址不是牛马旅行服务器（未通过应用标识校验）' };
  const minApi = Number(health.minNativeApi ?? 1);
  const maxApi = Number(health.nativeApi ?? 1);
  if (!Number.isFinite(minApi) || !Number.isFinite(maxApi)) return { ok: false, error: '服务器缺少原生接口版本信息' };
  if (clientNativeApi < minApi || clientNativeApi > maxApi) {
    return { ok: false, error: `客户端原生接口版本（${clientNativeApi}）与服务器支持范围（${minApi}–${maxApi}）不匹配，请更新 App 或服务器` };
  }
  return { ok: true, version: String(health.version || ''), nativeApi: maxApi };
}

/** 旧远程壳 v1.0.4 开屏 JS 跳地图（新本地包由原生 server.appStartPath=/map.html 直接加载地图，本地包内手动点「首页」必须能正常停留首页） */
export function shouldRedirectHomeToMap(win = globalThis.window) {
  try {
    if (!isLegacyRemoteShell(win)) return false;
    const path = String(win.location.pathname || '');
    if (!(path === '/' || path.endsWith('/index.html'))) return false;
    const KEY = 'niuma-boot-map-redirected';
    if (win.sessionStorage && win.sessionStorage.getItem(KEY) === '1') return false;
    if (win.sessionStorage) win.sessionStorage.setItem(KEY, '1');
    return true;
  } catch { return false; }
}

export function bootMapTargetUrl(win = globalThis.window) {
  const search = (win && win.location && win.location.search) || '';
  const params = new URLSearchParams(search);
  // 本地包启动器无业务参数时干净跳 map.html；若带 ?pid= 深链参数则透传给地图页消费
  const keep = params.get('pid') ? ('?pid=' + encodeURIComponent(params.get('pid'))) : '';
  return './map.html' + keep;
}

/** 探测新本地包原生能力集是否可用（旧远程壳 v1.0.4 原生插件无这些方法，自动安全回退） */
export function hasNativeMethod(pluginName, methodName, win = globalThis.window) {
  try {
    if (!isCapacitorNative(win)) return false;
    const cap = win.Capacitor;
    const p = cap.Plugins && cap.Plugins[pluginName];
    if (p && typeof p[methodName] === 'function') return true;
    // 部分壳 nativePromise 直接分发桥但不预挂插件方法对象：若 getRuntimeInfo 可证明是新版本地包原生桥则允许走 nativePromise
    return false;
  } catch { return false; }
}
