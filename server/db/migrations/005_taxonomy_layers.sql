-- 005_taxonomy_layers.sql · 点位分类双层覆盖（A+P2）：公共目录修正层（全员可见）与成员个人偏好层（owner_id 隔离）
-- 与 trips/visits 实体同步解耦：两者均为小字典整表乐观锁读写，不占用 Outbox / change_seq 流水。

CREATE TABLE catalog_taxonomy_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL DEFAULT 0,
  updated_at_ms INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO catalog_taxonomy_state(id, revision, updated_at_ms) VALUES(1, 0, 0);

CREATE TABLE catalog_category_overrides (
  place_id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL,
  facets_json TEXT NOT NULL DEFAULT '[]',
  updated_at_ms INTEGER NOT NULL
);

CREATE TABLE member_taxonomy_overrides (
  owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at_ms INTEGER NOT NULL
);
