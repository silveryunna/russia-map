-- 007_track_share_snapshots.sql · 轨迹只读脱敏分享快照（GPX-2）
-- 只存分享时一次性裁剪并清洗后的自包含几何快照，绝不引用原始私有 track_chunks、绝不存航点与隐私区坐标；
-- token 为 144 位随机 URL-safe 串（不可枚举），撤销即整行 DELETE（公开链接立刻 404），删号 ON DELETE CASCADE 自动清理。

CREATE TABLE track_share_snapshots (
  token TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_session_id TEXT NOT NULL,
  title TEXT NOT NULL,
  activity TEXT NOT NULL DEFAULT 'unknown',
  time_zone TEXT NOT NULL DEFAULT 'UTC',
  distance_m REAL NOT NULL DEFAULT 0,
  point_count INTEGER NOT NULL DEFAULT 0,
  segment_count INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL
);
CREATE INDEX idx_track_shares_owner_created ON track_share_snapshots(owner_id, created_at_ms DESC);
CREATE INDEX idx_track_shares_owner_source ON track_share_snapshots(owner_id, source_session_id);
