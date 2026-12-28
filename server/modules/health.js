// 健康检查与版本握手（免登录；供负载自检、监控与未来原生 App 握手用）
import { readFileSync } from 'node:fs';

function resolveVersion(config) {
  if (config.version && config.version !== 'dev') return config.version;
  try {
    // release 布局：<rel>/server/modules/health.js → ../../public/version.json
    const j = JSON.parse(readFileSync(new URL('../../public/version.json', import.meta.url), 'utf8'));
    return String(j.sha || config.version || 'dev');
  } catch {
    return config.version || 'dev';
  }
}

export function registerHealthRoutes(app, { db, config }) {
  app.get('/api/v1/health', async () => {
    db.prepare('SELECT 1 AS ok').get();
    return {
      ok: true,
      app: 'niuma-travel',
      nativeApi: 1,
      minNativeApi: 1,
      version: resolveVersion(config),
      ts: new Date().toISOString(),
    };
  });
}
