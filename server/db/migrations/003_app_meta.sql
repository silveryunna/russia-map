-- 003_app_meta.sql · 轻量服务端标记表（种子执行标记、Immich 配置版本等元数据；不存密钥明文）
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
