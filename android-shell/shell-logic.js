// 原生壳启动页纯逻辑（在 Node 质量门中直接单测；在 android-shell/index.html 中由 ES Module 引入）
// 注意：android/ 构建前 cap sync 会把 webDir 整个拷进 APK，shell-logic.js 不依赖 Node API。

export const DEFAULT_SERVER_URL = 'https://julyyunna.art';
export const CLIENT_NATIVE_API = 1; // 本壳支持的原生接口版本（与后端 nativeApi/minNativeApi 区间握手）

/** 规范化服务器地址：仅允许 https://，去掉尾部斜杠；拒绝带路径查询/内嵌账号密码 */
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

/** 原生接口版本区间握手：服务器支持区间 [minNativeApi, nativeApi] 与客户端 [CLIENT_NATIVE_API] 必须有交集 */
export function evaluateHandshake(health, { clientNativeApi = CLIENT_NATIVE_API } = {}) {
  if (!health || typeof health !== 'object') return { ok: false, error: '服务器返回了无法识别的响应' };
  if (health.ok !== true || health.app !== 'niuma-travel') return { ok: false, error: '该地址不是牛马旅行服务器（未通过应用标识校验）' };
  const minApi = Number(health.minNativeApi ?? 1);
  const maxApi = Number(health.nativeApi ?? 1);
  if (!Number.isFinite(minApi) || !Number.isFinite(maxApi)) return { ok: false, error: '服务器缺少原生接口版本信息' };
  if (clientNativeApi < minApi || clientNativeApi > maxApi) {
    return {
      ok: false,
      error: `客户端原生接口版本（${clientNativeApi}）与服务器支持范围（${minApi}–${maxApi}）不匹配，请更新 App 或服务器`,
    };
  }
  return { ok: true, version: String(health.version || ''), nativeApi: maxApi };
}
