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
    mediaSignSecret: env.MEDIA_SIGN_SECRET || '',
    importRoot: env.IMPORT_ROOT || '/srv/niuma/media-import',
    immichAllowedHosts: (env.IMMICH_ALLOWED_HOSTS || 'nas.julyyunna.art,127.0.0.1,localhost')
      .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  };
}
