-- 006_tracks_storage.sql · 成员私有轨迹库（GPX-2 服务端持久化）
-- 原则：所有主键按 (owner_id, ...) 隔离防跨用户撞键；不可变封口 chunk 绝不覆盖（内容不同返回 conflict）；
-- 轨迹库只存 visibility='private'（公开分享另建隐私裁剪后的只读快照表，绝不直接公开原始轨迹块）；
-- 物理压缩块以内容寻址 sha256 存 webroot 之外，删除/墓碑到期按全局引用计数回收磁盘文件。

CREATE TABLE track_sessions (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '轨迹',
  activity TEXT NOT NULL DEFAULT 'unknown',
  source TEXT NOT NULL DEFAULT 'gpx',
  start_ms INTEGER,
  end_ms INTEGER,
  time_zone TEXT NOT NULL DEFAULT 'UTC',
  distance_m REAL NOT NULL DEFAULT 0,
  moving_ms INTEGER NOT NULL DEFAULT 0,
  elevation_gain_m REAL NOT NULL DEFAULT 0,
  bbox_json TEXT,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility = 'private'),
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX idx_track_sessions_owner_active ON track_sessions(owner_id, deleted_at, updated_at_ms DESC);

CREATE TABLE track_chunks (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  start_ms INTEGER,
  end_ms INTEGER,
  point_count INTEGER NOT NULL,
  blob_sha256 TEXT NOT NULL,
  blob_path TEXT NOT NULL,
  compressed_bytes INTEGER NOT NULL,
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, session_id, seq),
  FOREIGN KEY (owner_id, session_id) REFERENCES track_sessions(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX idx_track_chunks_blob_path ON track_chunks(blob_path);

CREATE TABLE track_import_keys (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fingerprint_sha256 TEXT NOT NULL,
  session_id TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, fingerprint_sha256)
);
