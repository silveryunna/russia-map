-- 014_album_team_place.sql · 相册/照片三态可见性（private/team/public）+ media.place_id 点位挂点
-- 默认私有：新表列默认均为 'private'（只影响未来未显式指定 visibility 的新插入行，绝不暗改存量行原值）。
-- SQLite 外键安全表重建顺序（本文件在 openDb 的 BEGIN IMMEDIATE 事务内执行，PRAGMA foreign_keys=ON 全程有效）：
--   1) 建 *_new 表（media_new 外键引用 albums_new，而非旧 albums）；
--   2) 先拷父表 albums_new 再拷子表 media_new（满足外键引用完整性）；
--   3) 先 DROP 旧子表 media（无其它表引用它），再 DROP 旧父表 albums（此时已无表引用旧 albums，绝不触发 ON DELETE CASCADE 删子表）；
--   4) RENAME 两张新表（SQLite 3.26+ 自动把 media 的外键目标名同步为 albums）并重建全部索引。

CREATE TABLE albums_new (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'team', 'private')),
  cover_media_id TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE TABLE media_new (
  id TEXT PRIMARY KEY,
  album_id TEXT NOT NULL REFERENCES albums_new(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  origin TEXT NOT NULL CHECK (origin IN ('upload', 'immich', 'dir')),
  origin_ref TEXT NOT NULL DEFAULT '',
  sha256 TEXT NOT NULL DEFAULT '',
  thumb_path TEXT NOT NULL,
  full_path TEXT NOT NULL DEFAULT '',
  byte_size INTEGER NOT NULL DEFAULT 0,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  taken_at_ms INTEGER,
  lat REAL,
  lon REAL,
  show_gps_public INTEGER NOT NULL DEFAULT 0 CHECK (show_gps_public IN (0, 1)),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'team', 'private')),
  place_id TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at_ms INTEGER NOT NULL
);

INSERT INTO albums_new(id, owner_id, title, visibility, cover_media_id, created_at_ms, updated_at_ms)
  SELECT id, owner_id, title, visibility, cover_media_id, created_at_ms, updated_at_ms FROM albums;

INSERT INTO media_new(id, album_id, owner_id, origin, origin_ref, sha256, thumb_path, full_path, byte_size, width, height, taken_at_ms, lat, lon, show_gps_public, visibility, place_id, note, created_at_ms)
  SELECT id, album_id, owner_id, origin, origin_ref, sha256, thumb_path, full_path, byte_size, width, height, taken_at_ms, lat, lon, show_gps_public, visibility, '', note, created_at_ms FROM media;

DROP TABLE media;
DROP TABLE albums;

ALTER TABLE albums_new RENAME TO albums;
ALTER TABLE media_new RENAME TO media;

CREATE INDEX idx_albums_owner ON albums(owner_id, updated_at_ms DESC);
CREATE INDEX idx_albums_vis ON albums(visibility, updated_at_ms DESC);

CREATE INDEX idx_media_album ON media(album_id, created_at_ms DESC);
CREATE INDEX idx_media_owner ON media(owner_id);
CREATE INDEX idx_media_sha ON media(sha256);
CREATE INDEX idx_media_place ON media(place_id, owner_id, visibility);
CREATE INDEX idx_media_album_vis ON media(album_id, visibility);
