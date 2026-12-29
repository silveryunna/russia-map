-- 013_place_ratings.sql · 第一方个人评分独立表（评分与 Visit 到访事实、Post 心得文字彻底分离）
-- 一人一点位永远一行：PRIMARY KEY (owner_id, id) 且 UNIQUE (owner_id, place_id) 且 CHECK (id = place_id)。
-- 天然防刷票（同一人对同一点位多次评分只更新同一行）、支持乐观锁改分、独立三态可见性（默认 private）、软删墓碑。
-- 复用 SyncCore 默认预编译 storage（owner_id, id, place_id, visibility, overall, dims_json, note, data_json, revision, deleted_at, created_at_ms, updated_at_ms）。

CREATE TABLE place_ratings (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  place_id TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'team', 'private')),
  overall REAL,
  dims_json TEXT NOT NULL DEFAULT '{}',
  note TEXT NOT NULL DEFAULT '',
  data_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, id),
  UNIQUE (owner_id, place_id),
  CHECK (id = place_id)
);
CREATE INDEX idx_place_ratings_place_vis ON place_ratings(place_id, visibility, deleted_at);
CREATE INDEX idx_place_ratings_owner ON place_ratings(owner_id, deleted_at);

CREATE TABLE data_migrations (
  name TEXT PRIMARY KEY,
  applied_at_ms INTEGER NOT NULL
);
