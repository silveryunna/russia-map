// HTTP 安全层：CORS 白名单（Bearer 为主，预置 Capacitor 源）、Cookie 请求 Origin 校验、
// 统一 JSON 错误格式、API 永不缓存响应头（配合 SW 的 /api/ 不缓存规则双保险）。
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function applyCorsHeaders(req, reply, config) {
  const origin = req.headers.origin;
  if (origin && config.corsOrigins.includes(origin)) {
    reply.header('Access-Control-Allow-Origin', origin);
    reply.header('Vary', 'Origin');
    reply.header('Access-Control-Allow-Credentials', 'true');
  }
  reply.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  reply.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  reply.header('Access-Control-Max-Age', '86400');
}

export function installSecurity(app, { config }) {
  app.addHook('onRequest', async (req, reply) => {
    applyCorsHeaders(req, reply, config);
    if (req.method === 'OPTIONS') {
      return reply.code(204).send();
    }
  });

  app.addHook('onSend', async (req, reply, payload) => {
    applyCorsHeaders(req, reply, config);
    reply.header('X-Content-Type-Options', 'nosniff');
    if (req.url.startsWith('/api/') && !reply.hasHeader('Cache-Control')) {
      // 默认 JSON API 防缓存；显式设置了 Cache-Control 的路由（如照片图片分级缓存、公共目录快照 ETag 缓存）尊重其设置
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    const code = err.statusCode || 500;
    if (code === 413) return reply.code(413).send({ error: '请求体过大' });
    if (err.code === 'FST_ERR_CTP_INVALID_JSON' || err.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' || err instanceof SyntaxError) {
      return reply.code(400).send({ error: '请求体必须是合法 JSON' });
    }
    if (code >= 500) {
      req.log.error({ err: err.message, url: req.url }, 'unhandled route error');
      return reply.code(500).send({ error: '服务器内部错误' });
    }
    return reply.code(code).send({ error: err.message || '请求错误' });
  });
}

/** 校验 Cookie 会话的非安全方法是否来自可信 Origin（防 CSRF）。Bearer 会话由调用方另行放行。 */
export function isAllowedOrigin(req, config) {
  const origin = req.headers.origin;
  if (!origin) return false;
  if (config.corsOrigins.includes(origin)) return true;
  const host = req.headers.host;
  return origin === `https://${host}` || origin === `http://${host}`;
}

export { SAFE_METHODS };
