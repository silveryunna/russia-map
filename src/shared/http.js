// 统一 API v1 HTTP 客户端（浏览器与未来 Capacitor WebView 共用）
// - 默认同源（路径以 /api/v1/ 开头）；跨域壳环境通过 globalThis.__NUMA_API_BASE__ 指定后端源
// - 自动附带 Bearer token（niuma-token-v1），服务端鉴权，不依赖 Cookie
// - 超时与网络错误统一转为带 .status 的 Error（HTTP 错误 .status = 状态码，网络/超时 .status = 0）
import { readToken } from './auth-session.js';
import { isLocalBundleOrigin, getServerOrigin } from './native-env.js';
import { cspAllowsConnect } from '../domain/security/csp-policy.js';

export function apiBase() {
  const b = globalThis.__NUMA_API_BASE__;
  if (b) return String(b).replace(/\/+$/, '');
  // 新本地包前端跑在 https://localhost 源下，API 必须指向远端服务器绝对源（CORS 白名单含 https://localhost，Bearer 鉴权）；
  // 网页版与旧远程加载壳页面 origin 就是服务器源，保持同源相对路径 ''。
  if (isLocalBundleOrigin()) return getServerOrigin();
  return '';
}

export async function apiFetch(path, { method = 'GET', body, timeoutMs = 20000, token, fetchImpl } = {}) {
  // CSP 连接前自检：若页面 meta CSP 显式拦截了目标服务器源，直接给出准确错误码，绝不误报为「网络连接失败」（须在下方改写错误的 try 之外抛出）
  try {
    if (typeof document !== 'undefined' && document && typeof document.querySelector === 'function') {
      const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
      const csp = meta && typeof meta.getAttribute === 'function' ? (meta.getAttribute('content') || '') : '';
      const target = `${apiBase()}${path}`;
      if (csp && !cspAllowsConnect(csp, target)) {
        throw Object.assign(new Error('页面安全策略（CSP）拦截了到服务器的连接，请刷新页面或更新界面版本'), { status: -1, code: 'csp-connect-blocked' });
      }
    }
  } catch (preErr) {
    if (preErr && preErr.code === 'csp-connect-blocked') throw preErr;
  }
  const f = fetchImpl || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  if (!f) throw Object.assign(new Error('当前环境不支持网络请求'), { status: 0 });
  const tok = token !== undefined ? token : readToken();
  const headers = {
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
  };
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ac && timeoutMs > 0 ? setTimeout(() => ac.abort(), timeoutMs) : null;
  try {
    const r = await f(`${apiBase()}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(ac ? { signal: ac.signal } : {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || (j && j.error)) {
      const err = new Error((j && j.error) || `请求失败（HTTP ${r.status}）`);
      err.status = r.status || 0;
      if (j && typeof j.code === 'string') err.code = j.code;
      err.data = j || null;
      throw err;
    }
    return j;
  } catch (e) {
    if (e && typeof e.status === 'number' && e.status !== 0) throw e;
    const err = new Error(e && e.name === 'AbortError' ? '请求超时，请稍后重试' : '网络连接失败，请检查网络后重试');
    err.status = 0;
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
