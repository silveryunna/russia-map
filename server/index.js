// 生产入口：node server/index.js
// systemd 通过 EnvironmentFile=/etc/niuma-api.env 注入 APP_DB_PATH / TOKENHUB_API_KEY / ADMIN_INITIAL_PASSWORD 等。
import { createApp } from './app.js';

const app = createApp({
  env: process.env,
  logger: { level: process.env.LOG_LEVEL || 'info' },
});

const { config } = app.niuma;

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}

let closing = false;
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, async () => {
    if (closing) return;
    closing = true;
    try {
      await app.close();
    } finally {
      process.exit(0);
    }
  });
}
