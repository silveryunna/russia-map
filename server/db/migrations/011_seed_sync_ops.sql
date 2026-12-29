-- 011_seed_sync_ops.sql · 把已存在的存量偏好、个人分类覆盖、轨迹会话元数据一次性播种进统一变更流水 sync_ops
-- 背景：user_preferences / member_taxonomy_overrides / track_sessions 早于 SyncCore 建立，历史写入只落业务表未写 sync_ops；
-- 若不播种，其它设备走 /api/v1/sync/v2/pull 增量拉取将看不到迁移前的存量行。播种后由 pull 按 revision 下发并建立客户端基线。
-- 游标安全：AUTOINCREMENT seq 保证新插入行的 seq 大于此前所有流水，已推进过游标的客户端也能在后续 pull 收到这些增量。

INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms)
  SELECT user_id, 'prefs', 'self', 'upsert', revision, updated_at_ms FROM user_preferences;

INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms)
  SELECT owner_id, 'taxonomy_personal', 'self', 'upsert', revision, updated_at_ms FROM member_taxonomy_overrides;

INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms)
  SELECT owner_id, 'track_meta', id, CASE WHEN deleted_at IS NOT NULL THEN 'delete' ELSE 'upsert' END, revision, updated_at_ms
  FROM track_sessions;
