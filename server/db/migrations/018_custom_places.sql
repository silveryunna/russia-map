-- 018_custom_places.sql · P4 私有自定义点位 CustomPlace（cp_<id>）行级同步表
-- 复用 SyncCore 默认预编译行 storage（与 013 place_ratings 同构）：PRIMARY KEY (owner_id, id)，列含 visibility/data_json/revision/deleted_at。
-- A1 边界：本期仅本人私有（adapter 强制 visibility='private'），但表结构预留 visibility 列供未来团队共享升级免迁移。
-- 幂等 IF NOT EXISTS（client.js 外层 BEGIN IMMEDIATE 事务执行）。

CREATE TABLE IF NOT EXISTS custom_places (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  visibility TEXT NOT NULL DEFAULT 'private',
  name TEXT NOT NULL DEFAULT '',
  lat REAL,
  lon REAL,
  data_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX IF NOT EXISTS idx_custom_places_owner ON custom_places(owner_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_custom_places_id ON custom_places(id, deleted_at);
