-- 015_personal_taxonomy_rows.sql · 个人分类从「单例 self 整表 JSON」重构为「一人一点位一行」行级同步实体
-- 与 place_ratings 同构：PRIMARY KEY (owner_id, id)（id 即 place_id），复用 SyncCore 默认行 storage（无需自定义 Handler/mergeData）。
-- 本文件在 openDb 的 BEGIN IMMEDIATE 事务内原子执行：
--   1) 建新表 personal_taxonomy_rows；
--   2) 把旧 member_taxonomy_overrides.data_json 中的草稿逐点位展开迁入（兼容纯 drafts 字典与 {drafts:{...}} 两种历史包装，ON CONFLICT 不重复）；
--   3) 清理 sync_ops 中旧的 taxonomy_personal / entity_id='self' 单例流水（含 011 历史播种），避免旧游标之后下发过期 self 桶；
--   4) 为新表全部存量行幂等播种新行级流水（新 AUTOINCREMENT seq 保证存量客户端游标增量 pull 必能拉到迁移后的完整个人分类）。

CREATE TABLE personal_taxonomy_rows (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id TEXT NOT NULL DEFAULT '',
  data_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX idx_personal_taxonomy_owner ON personal_taxonomy_rows(owner_id, deleted_at);

INSERT INTO personal_taxonomy_rows(owner_id, id, category_id, data_json, revision, deleted_at, created_at_ms, updated_at_ms)
SELECT
  m.owner_id,
  je.key,
  COALESCE(json_extract(je.value, '$.categoryId'), ''),
  json_set(je.value, '$.id', je.key),
  CASE WHEN m.revision >= 1 THEN m.revision ELSE 1 END,
  NULL,
  m.updated_at_ms,
  m.updated_at_ms
FROM member_taxonomy_overrides m
CROSS JOIN json_each(CASE WHEN json_type(m.data_json, '$.drafts') = 'object' THEN json_extract(m.data_json, '$.drafts') ELSE m.data_json END) AS je
WHERE je.type = 'object'
  AND json_type(je.value, '$.categoryId') = 'text'
  -- 与 registry.js 中 filterableInExplorer=true 的 23 个分类白名单一致：只迁移有效分类草稿，防脏分类值进新表毒化客户端校验
  AND json_extract(je.value, '$.categoryId') IN ('food.dining', 'stay.lodging', 'culture.museum', 'culture.religion', 'culture.palace', 'culture.memorial', 'culture.heritage-industry', 'culture.tech-heritage', 'sight.architecture', 'sight.landmark', 'sight.urban-memory', 'sight.neighborhood', 'sight.viewpoint', 'sight.library', 'nature.park', 'nature.beach', 'ent.performance', 'ent.shopping', 'transit.metro', 'transit.rail', 'transit.airport', 'transit.hub', 'transit.water')
  AND length(je.key) BETWEEN 1 AND 80
ON CONFLICT(owner_id, id) DO NOTHING;

DELETE FROM sync_ops WHERE entity_type = 'taxonomy_personal' AND entity_id = 'self';

INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms)
  SELECT r.owner_id, 'taxonomy_personal', r.id, CASE WHEN r.deleted_at IS NOT NULL THEN 'delete' ELSE 'upsert' END, r.revision, r.updated_at_ms
  FROM personal_taxonomy_rows r
  WHERE NOT EXISTS (
    SELECT 1 FROM sync_ops s WHERE s.user_id = r.owner_id AND s.entity_type = 'taxonomy_personal' AND s.entity_id = r.id
  );
