// 健康检查与版本握手（免登录；供负载自检、监控与未来原生 App 握手用）
export function registerHealthRoutes(app, { db, config }) {
  app.get('/api/v1/health', async () => {
    db.prepare('SELECT 1 AS ok').get();
    return {
      ok: true,
      app: 'niuma-travel',
      nativeApi: 1,
      minNativeApi: 1,
      version: config.version,
      ts: new Date().toISOString(),
    };
  });
}
