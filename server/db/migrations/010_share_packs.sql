-- 010_share_packs.sql · 统一只读脱敏分享快照 SharePack（支持 trip / track / note，默认私有体系下的显式只读链接快照）
-- 原则：
-- - token 为 24 字符（144 位熵）base64url 随机串主键，撤销即物理 DELETE 立即失效，支持可选 expires_at_ms 到期失效；
-- - payload_json 自包含白名单快照（绝不引用私有行外键，轨迹不含航点/隐私区，行程白名单骨架+内嵌最小点位几何名称）；
-- - 迁移现有 track_share_snapshots：token 保持不变（已发出的旧分享链接 token 继续有效！），并用 json_set 把统计字段内嵌进 payload_json，
--   迁移后服务端代码只读写 share_packs 一张表（单一数据源，无双写）；撤销时顺手清理旧表残留行兜底。

CREATE TABLE share_packs (
  token TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('trip', 'track', 'note')),
  title TEXT NOT NULL DEFAULT '',
  source_ref TEXT NOT NULL DEFAULT '',
  payload_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  expires_at_ms INTEGER
);
CREATE INDEX idx_share_packs_owner_created ON share_packs(owner_id, created_at_ms DESC);
CREATE INDEX idx_share_packs_kind ON share_packs(owner_id, kind, created_at_ms DESC);

INSERT OR IGNORE INTO share_packs(token, owner_id, kind, title, source_ref, payload_json, created_at_ms, expires_at_ms)
  SELECT token, owner_id, 'track', title, source_session_id,
         json_set(payload_json,
           '$.activity', activity,
           '$.timeZone', time_zone,
           '$.distanceM', distance_m,
           '$.pointCount', point_count,
           '$.segmentCount', segment_count),
         created_at_ms, NULL
  FROM track_share_snapshots;
