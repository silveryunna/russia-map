-- 004_albums_media.sql · 相册与统一媒体表（upload / immich / dir 三条来源同一模型）
-- 可见性计算：相册 public 且 照片 visibility='public' 才对外公开；任一为 private 即仅本人可读。
-- lat/lon 存原始 GPS，只有本人或 show_gps_public=1 时才在 API 下发；图片本身只经 HMAC 签名 URL 读取。

CREATE TABLE albums (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private')),
  cover_media_id TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);
CREATE INDEX idx_albums_owner ON albums(owner_id, updated_at_ms DESC);
CREATE INDEX idx_albums_vis ON albums(visibility, updated_at_ms DESC);

CREATE TABLE media (
  id TEXT PRIMARY KEY,
  album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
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
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  note TEXT NOT NULL DEFAULT '',
  created_at_ms INTEGER NOT NULL
);
CREATE INDEX idx_media_album ON media(album_id, created_at_ms DESC);
CREATE INDEX idx_media_owner ON media(owner_id);
CREATE INDEX idx_media_sha ON media(sha256);
