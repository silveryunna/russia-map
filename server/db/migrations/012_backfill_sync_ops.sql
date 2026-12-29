-- 012_backfill_sync_ops.sql · 补齐 trip/visit/leg 历史存量行到统一变更流水 sync_ops
-- 背景：P1.1 迁移 009 建 sync_ops 时未回填旧业务表存量（生产库曾出现 visits 有历史行、change_seq 有记录而 sync_ops 为空），
--       导致新设备/新浏览器游标 cursor=0 走增量 pull 永远拉不到这些历史数据。
-- 幂等：NOT EXISTS 保证已有任一 sync_ops 记录的 (user_id, entity_type, entity_id) 不重复播种；pull 按当前业务行状态/删除时间下发。
-- 附带：清理 011 可能对「块已传但元数据未推」内部占位行（revision=0）误播种的 track_meta 流水（不碰正式行 revision>=1 与物理删行后的墓碑流水）。

INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms)
  SELECT t.owner_id, 'trip', t.id, CASE WHEN t.deleted_at IS NOT NULL THEN 'delete' ELSE 'upsert' END, t.revision, t.updated_at_ms
  FROM trips t
  WHERE NOT EXISTS (SELECT 1 FROM sync_ops s WHERE s.user_id = t.owner_id AND s.entity_type = 'trip' AND s.entity_id = t.id);

INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms)
  SELECT v.owner_id, 'visit', v.id, CASE WHEN v.deleted_at IS NOT NULL THEN 'delete' ELSE 'upsert' END, v.revision, v.updated_at_ms
  FROM visits v
  WHERE NOT EXISTS (SELECT 1 FROM sync_ops s WHERE s.user_id = v.owner_id AND s.entity_type = 'visit' AND s.entity_id = v.id);

INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms)
  SELECT l.owner_id, 'leg', l.id, CASE WHEN l.deleted_at IS NOT NULL THEN 'delete' ELSE 'upsert' END, l.revision, l.updated_at_ms
  FROM transit_legs l
  WHERE NOT EXISTS (SELECT 1 FROM sync_ops s WHERE s.user_id = l.owner_id AND s.entity_type = 'leg' AND s.entity_id = l.id);

DELETE FROM sync_ops
  WHERE entity_type = 'track_meta'
    AND EXISTS (SELECT 1 FROM track_sessions t WHERE t.owner_id = sync_ops.user_id AND t.id = sync_ops.entity_id AND t.revision = 0);
