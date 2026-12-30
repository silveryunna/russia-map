// 公共目录只读快照接口 GET /api/v1/catalog/snapshot（供本地打包 APK 在线拉取最新公共点位数据）
// 为什么走 /api/v1/：nginx 只对 /api/ 走 Fastify 反代（自带 CORS 白名单头），静态 /data/*.json 由 nginx 直出不带 CORS 头，
// 本地包 origin（https://localhost）跨源 fetch /data/*.json 会被 CORS 拦截，因此由本接口输出同源快照并支持 ETag 304 零流量复用。
import { readFileSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';

const FILES = [
  ['points', 'points.json', []],
  ['meta', 'meta.json', {}],
  ['routes', 'routes.json', []],
  ['ratings', 'ratings.json', { items: {} }],
  ['regions', 'regions.json', null],
  ['overlays', 'overlays.json', []],
  ['transitMatrix', 'transit-matrix.json', null],
  ['chinaBoundary', 'china-boundary.json', null],
  ['chinaLandMask', 'china-land-mask.json', null],
  ['chinaBorderLines', 'china-border-lines.json', null],
];

export function resolvePublicDataDir(opts = {}) {
  if (opts.publicDataDir) return opts.publicDataDir;
  if (process.env.PUBLIC_DATA_DIR) return process.env.PUBLIC_DATA_DIR;
  const candidates = [
    new URL('../../public/data/', import.meta.url), // release 根 server/modules/ → <rel>/public/data/（nginx 同份目录）
    new URL('../../data/', import.meta.url),       // <rel>/data/（仓库根布局）
  ];
  for (const u of candidates) {
    try {
      const p = u.pathname.replace(/^\/([A-Za-z]:)/, '$1');
      if (existsSync(`${p}points.json`)) return p;
    } catch { /* next */ }
  }
  return null;
}

export function registerCatalogSnapshotRoutes(app, { config, opts = {} } = {}) {
  const dataDir = resolvePublicDataDir(opts);
  let cache = null; // { sig, etag, body }

  function buildSnapshot() {
    if (!dataDir || !existsSync(`${dataDir}/points.json`)) {
      const err = new Error('公共目录数据文件未就绪');
      err.statusCode = 503;
      throw err;
    }
    let versionSha = String(config.version || 'dev');
    try {
      const vj = `${dataDir}/../version.json`;
      if (existsSync(vj)) versionSha = String(JSON.parse(readFileSync(vj, 'utf8')).sha || versionSha);
    } catch { /* 使用 config.version */ }

    let sig = versionSha + '|';
    for (const [, file] of FILES) {
      const p = `${dataDir}/${file}`;
      if (existsSync(p)) sig += `${file}:${statSync(p).mtimeMs}:${statSync(p).size};`;
    }
    if (cache && cache.sig === sig) return cache;

    const snapshot = { versionSha, generatedAt: new Date().toISOString() };
    for (const [key, file, fallback] of FILES) {
      const p = `${dataDir}/${file}`;
      try { snapshot[key] = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : fallback; }
      catch { snapshot[key] = fallback; }
    }
    if (!snapshot.pointAliases) {
      snapshot.pointAliases = existsSync(`${dataDir}/point-aliases.json`)
        ? JSON.parse(readFileSync(`${dataDir}/point-aliases.json`, 'utf8'))
        : {};
    }
    const body = JSON.stringify(snapshot);
    const etag = `"cs-${createHash('sha1').update(body).digest('hex').slice(0, 24)}"`;
    cache = { sig, etag, body, snapshot };
    return cache;
  }

  app.get('/api/v1/catalog/snapshot', async (req, reply) => {
    reply.header('Cache-Control', 'public, max-age=60');
    try {
      const s = buildSnapshot();
      reply.header('ETag', s.etag);
      if (req.headers['if-none-match'] && String(req.headers['if-none-match']).includes(s.etag)) {
        return reply.code(304).send();
      }
      // 预序列化字符串直接回传，避免每次请求 1.4MB 对象 stringify 开销
      reply.header('Content-Type', 'application/json; charset=utf-8');
      return reply.send(s.body);
    } catch (e) {
      return reply.code(e.statusCode || 500).send({ error: e.message || '公共目录快照读取失败' });
    }
  });
}
