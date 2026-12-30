// 服务端运行配置：全部来自环境变量，绝不把密钥写进代码或数据库明文配置表。
export function readConfig(env = process.env) {
  const tokenhubModel = (env.TOKENHUB_MODEL || 'deepseek-v4-pro').trim() || 'deepseek-v4-pro';
  const models = (env.TOKENHUB_MODELS || '')
    .split(',')
    .map((s) => s.trim().replace(/[^\w./-]/g, ''))
    .filter(Boolean);
  const defaultOrigins = [
    'https://julyyunna.art',
    'https://www.julyyunna.art',
    'https://localhost',
    'http://localhost',
    'http://127.0.0.1',
    'capacitor://localhost',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ];
  const extraOrigins = (env.APP_CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return {
    host: env.APP_HOST || '127.0.0.1',
    port: Number(env.PORT || 8787),
    dbPath: env.APP_DB_PATH || new URL('./data/app.db', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
    version: (env.APP_VERSION_SHA || env.APP_VERSION || 'dev').slice(0, 40),
    sessionDays: Math.max(1, Math.min(90, Number(env.SESSION_DAYS || 30))),
    corsOrigins: [...new Set([...defaultOrigins, ...extraOrigins])],
    adminUsername: (env.ADMIN_USERNAME || 'admin').trim() || 'admin',
    adminInitialPassword: env.ADMIN_INITIAL_PASSWORD || '',
    tokenhubKey: env.TOKENHUB_API_KEY || '',
    tokenhubModel: models[0] || tokenhubModel,
    tokenhubModels: models.length ? [...new Set([tokenhubModel, ...models])] : [...new Set([tokenhubModel])],
    aiDailyQuota: Math.max(1, Math.min(1000, Number(env.AI_DAILY_QUOTA || 10))),
    aiTimeoutMs: Math.max(5000, Math.min(180000, Number(env.AI_TIMEOUT_MS || 90000))),
    // 相册媒体与连接器（mediaDir 留空则由 app.js 解析为 <db目录>/media-files；测试可注入临时目录）
    mediaDir: env.MEDIA_DIR || '',
    trackDir: env.TRACK_DIR || '',
    publicDataDir: env.PUBLIC_DATA_DIR || '',
    // 照片磁盘水位保护闸（默认剩余 <2GB 拒绝新上传）与上传限流（每用户每分钟 60 次）
    photoMinFreeBytes: Number(env.PHOTO_MIN_FREE_BYTES || 2 * 1024 * 1024 * 1024),
    photoUploadPerMin: Number(env.PHOTO_UPLOAD_PER_MIN || 60),
    // 点位外部搜索代理（K1）：高德 Web 服务 Key 只存服务端环境变量（不进前端/数据库），未配置时自动降级 OSM/Overpass
    amapWebServiceKey: (env.AMAP_WEB_SERVICE_KEY || env.AMAP_WEB_KEY || '').trim(),
    placeLookupTimeoutMs: Math.max(1500, Math.min(10000, Number(env.PLACE_LOOKUP_TIMEOUT_MS || 4500))),
    amapPlaceDailyCap: Math.max(20, Number(env.AMAP_PLACE_DAILY_CAP || 500)),
  };
}
