-- 009_sync_core.sql · P1 SyncCore 单一流水、通行段（Leg）同步、三态可见性与 BlobStore 宽限期回收队列
-- 1) sync_ops：通用变更流水。entity_type 由服务端应用层 EntityAdapter 注册表校验，SQL 层不设枚举 CHECK，
--    避免以后每加一种同步实体都要重建流水表（旧 change_seq 有 CHECK (entity IN ('trip','visit'))，本迁移后不再写入）。
-- 2) transit_legs：行中实测通行段（D1 个人时间先验跨设备同步数据源），与 trips/visits 一致用 (owner_id, id) 复合主键防跨用户撞键。
-- 3) posts / trips 表重建（SQLite 不能 ALTER COLUMN 改 CHECK 与 DEFAULT）：
--    - visibility 支持三态 'private'（仅本人）/ 'team'（登录团队成员）/ 'public'（所有人），DEFAULT 统一收紧为 'private'；
--    - 存量行 visibility 原样保留（不偷偷改动用户已公开的既有内容；新内容不传 visibility 才落默认 'private'）。
-- 4) blob_gc：内容寻址 Blob 的「标记-清除」待回收队列。删引用只在此表登记首次无引用时间，满 24h 宽限期且实时复查仍为 0 引用才删物理文件。

CREATE TABLE sync_ops (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL,
  revision INTEGER NOT NULL,
  created_at_ms INTEGER NOT NULL
);
CREATE INDEX idx_sync_ops_user_seq ON sync_ops(user_id, seq);
CREATE INDEX idx_sync_ops_entity ON sync_ops(user_id, entity_type, entity_id, seq);

CREATE TABLE transit_legs (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  trip_id TEXT NOT NULL DEFAULT '',
  day_id TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT 'other',
  actual_minutes INTEGER,
  data_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX idx_transit_legs_owner ON transit_legs(owner_id, deleted_at);
CREATE INDEX idx_transit_legs_trip ON transit_legs(owner_id, trip_id);

CREATE TABLE posts_new (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('note', 'moment')),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'team', 'private')),
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  point_id TEXT NOT NULL DEFAULT '',
  rating_json TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT INTO posts_new(id, owner_id, kind, visibility, title, body, point_id, rating_json, tags_json, created_at, updated_at)
  SELECT id, owner_id, kind, visibility, title, body, point_id, rating_json, tags_json, created_at, updated_at FROM posts;
DROP TABLE posts;
ALTER TABLE posts_new RENAME TO posts;
CREATE INDEX idx_posts_vis_created ON posts(visibility, created_at DESC);
CREATE INDEX idx_posts_owner_created ON posts(owner_id, created_at DESC);
CREATE INDEX idx_posts_point ON posts(point_id, visibility, kind, created_at DESC);

CREATE TABLE trips_new (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'team', 'private')),
  data_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, id)
);
INSERT INTO trips_new(id, owner_id, revision, deleted_at, visibility, data_json, created_at_ms, updated_at_ms)
  SELECT id, owner_id, revision, deleted_at, visibility, data_json, created_at_ms, updated_at_ms FROM trips;
DROP TABLE trips;
ALTER TABLE trips_new RENAME TO trips;
CREATE INDEX idx_trips_owner ON trips(owner_id, deleted_at);
CREATE INDEX idx_trips_public ON trips(visibility, deleted_at, updated_at_ms DESC);

CREATE TABLE blob_gc (
  rel_path TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('jpeg', 'gzip')),
  unreferenced_since_ms INTEGER NOT NULL,
  last_checked_ms INTEGER NOT NULL
);
CREATE INDEX idx_blob_gc_since ON blob_gc(unreferenced_since_ms);
