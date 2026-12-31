// 全站唯一 Content-Security-Policy 事实源（纯函数，零 DOM/外部依赖；由 vite.config.js 构建期统一注入全部 HTML）。
// 背景：此前 9 个 HTML 各自手写 <meta CSP> 产生漂移——唯独 map.html 的 connect-src 只有 'self' + nominatim，
// 在本地安装包（origin 为 https://localhost）里把跨源 https://julyyunna.art/api/v1/* 云端同步请求全部在浏览器本地拦截（status=0 误报网络失败）。
// 统一契约：
//  - script-src 'self'（构建产物零内联脚本，禁止内联脚本回潮）；
//  - connect-src 放行同源与 https:（含本地包跨源 https://julyyunna.art、瓦片反代 / fetch 缓存字节）与开发本机 http 调试源；
//  - img-src 覆盖本地 blob:/data:（IndexedDB/原生缓存图片）与各瓦片源、原生照片虚拟域。

export const CSP_DIRECTIVES = Object.freeze([
  ['default-src', ["'self'"]],
  ['script-src', ["'self'"]],
  ['style-src', ["'self'", "'unsafe-inline'"]],
  ['img-src', [
    "'self'", 'data:', 'blob:',
    'https://tile.openstreetmap.org', 'https://*.tile.openstreetmap.org', 'https://tile.openstreetmap.de',
    'https://server.arcgisonline.com', 'https://*.is.autonavi.com', 'https://*.map.gtimg.com',
    'https://julyyunna.art', 'https://media.niuma.local', 'https://tiles.niuma.local',
  ]],
  ['connect-src', ["'self'", 'https:', 'http://127.0.0.1:*', 'http://localhost:*', 'blob:']],
  ['font-src', ["'self'", 'data:']],
  ['object-src', ["'none'"]],
  ['base-uri', ["'self'"]],
  ['form-action', ["'self'"]],
]);

export function buildCspContent() {
  return CSP_DIRECTIVES.map(([k, vals]) => `${k} ${vals.join(' ')}`).join('; ') + ';';
}

export function cspMetaTagHtml() {
  return `<meta http-equiv="Content-Security-Policy" content="${buildCspContent()}" />`;
}

function hostMatches(patternHost, targetHost) {
  if (patternHost === targetHost) return true;
  if (patternHost.startsWith('*.')) return targetHost.endsWith(patternHost.slice(1));
  return false;
}

// 纯函数：判断 CSP 文本是否允许向 targetUrl 发起 connect（用于 apiFetch 连接前自检，防 CSP 拦截被误诊为「网络连接失败」）
export function cspAllowsConnect(cspText, targetUrl, selfOrigin = (globalThis.location ? globalThis.location.origin : '')) {
  const txt = String(cspText || '').trim();
  if (!txt) return true;
  let tokens = null;
  for (const seg of txt.split(';')) {
    const parts = seg.trim().split(/\s+/).filter(Boolean);
    if (parts[0] === 'connect-src') { tokens = parts.slice(1); break; }
  }
  if (!tokens) {
    for (const seg of txt.split(';')) {
      const parts = seg.trim().split(/\s+/).filter(Boolean);
      if (parts[0] === 'default-src') { tokens = parts.slice(1); break; }
    }
  }
  if (!tokens) return true;
  let u;
  try { u = new URL(targetUrl, selfOrigin || undefined); } catch { return false; }
  const scheme = u.protocol.replace(':', '') + ':';
  const origin = u.origin;
  for (const raw of tokens) {
    const t = raw.replace(/^['"]|['"]$/g, '');
    if (t === '*' || t === 'https:' || t === 'http:') { if (t === '*' || scheme === t) return true; continue; }
    if (t === 'self') { if (origin === selfOrigin) return true; continue; }
    try {
      const pu = new URL(t);
      if (pu.protocol === u.protocol && hostMatches(pu.hostname, u.hostname) && (pu.port || '') === (u.port || '')) return true;
    } catch {
      if (t === scheme) return true;
    }
  }
  return false;
}
