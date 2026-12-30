-- 016_photo_library_v2.sql · V2 统一照片库重构（N1 去在线 NAS 耦合 + 去 HMAC 签名 URL）
-- 前置事实（2026-12-30 已只读核验线上生产库）：旧 albums / media / blob_gc(jpeg) 均为 0 行、media-files 目录 0 文件。
-- 因此直接 DROP 空旧表重建干净模型，零数据迁移负担；先 DROP 子表 media 再 DROP 父表 albums 满足 foreign_keys=ON。
DROP TABLE IF EXISTS media;
DROP TABLE IF EXISTS albums;
DELETE FROM blob_gc WHERE kind = 'jpeg';

-- 照片资产主表：照片是独立资产，不属于任何单一相册，也不把点位 id 写死在列上（引用关系走关联表）。
CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  origin TEXT NOT NULL DEFAULT 'upload' CHECK (origin IN ('upload')),
  thumb_sha TEXT NOT NULL,
  view_sha TEXT NOT NULL,
  orig_sha TEXT NOT NULL DEFAULT '',
  thumb_ext TEXT NOT NULL DEFAULT 'jpg',
  view_ext TEXT NOT NULL DEFAULT 'jpg',
  orig_ext TEXT NOT NULL DEFAULT '',
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  byte_size INTEGER NOT NULL DEFAULT 0,
  orig_size INTEGER NOT NULL DEFAULT 0,
  taken_at_ms INTEGER,
  lat REAL,
  lon REAL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'team', 'public')),
  show_gps_public INTEGER NOT NULL DEFAULT 0 CHECK (show_gps_public IN (0, 1)),
  is_favorite INTEGER NOT NULL DEFAULT 0 CHECK (is_favorite IN (0, 1)),
  note TEXT NOT NULL DEFAULT '',
  deleted_at INTEGER,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);
CREATE INDEX idx_photos_owner_active ON photos(owner_id, deleted_at, taken_at_ms DESC, created_at_ms DESC);
CREATE INDEX idx_photos_vis ON photos(visibility, deleted_at);
CREATE INDEX idx_photos_fav ON photos(owner_id, is_favorite, deleted_at);
CREATE INDEX idx_photos_trash ON photos(deleted_at);

-- 相册合集表：相册只是「收纳照片的合集容器」。相册 visibility 控制合集入口出现在谁的列表里；
-- 照片能否被看只看照片自身的 visibility（Q3=A 单一权威），删相册只级联清 album_items 关联、绝不删照片。
CREATE TABLE albums (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'team', 'private')),
  cover_photo_id TEXT,
  sort_mode TEXT NOT NULL DEFAULT 'manual' CHECK (sort_mode IN ('manual', 'taken')),
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);
CREATE INDEX idx_albums_owner ON albums(owner_id, updated_at_ms DESC);
CREATE INDEX idx_albums_vis ON albums(visibility, updated_at_ms DESC);

-- 相册 ↔ 照片 多对多关联：一图可进多个相册，关联行 CASCADE 仅解绑，不动照片资产。
CREATE TABLE album_items (
  album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  added_at_ms INTEGER NOT NULL,
  PRIMARY KEY (album_id, photo_id)
);
CREATE INDEX idx_album_items_photo ON album_items(photo_id);

-- 点位 ↔ 照片 关联：挂点完全独立于相册（无需建相册也可给点位传图/挂图）。
CREATE TABLE place_photos (
  place_id TEXT NOT NULL,
  photo_id TEXT NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  is_cover INTEGER NOT NULL DEFAULT 0 CHECK (is_cover IN (0, 1)),
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY (place_id, photo_id)
);
CREATE INDEX idx_place_photos_photo ON place_photos(photo_id);
CREATE INDEX idx_place_photos_owner ON place_photos(owner_id, place_id);
-- 每人对每个点位最多一张显式封面（部分唯一索引，SQLite 原生支持）
CREATE UNIQUE INDEX idx_place_photos_user_cover ON place_photos(place_id, owner_id) WHERE is_cover = 1;
