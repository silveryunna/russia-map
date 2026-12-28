-- 002_trips_visits_sync.sql · 行程 Trip 与打卡 Visit 云端同步、幂等表与单调游标流水
-- 注意：主键是 (owner_id, id) 复合主键——本地打卡 id 形如 v_p001_1（按点位确定性生成），
-- 不同用户打卡同一景点会产生相同 id，绝不能把 id 做成全库单列主键导致跨用户撞键！

CREATE TABLE trips (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private')),
  data_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX idx_trips_owner ON trips(owner_id, deleted_at);
CREATE INDEX idx_trips_public ON trips(visibility, deleted_at, updated_at_ms DESC);

CREATE TABLE visits (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  deleted_at INTEGER,
  place_id TEXT NOT NULL DEFAULT '',
  trip_id TEXT,
  data_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX idx_visits_owner ON visits(owner_id, deleted_at);

CREATE TABLE processed_mutations (
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mutation_id TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  PRIMARY KEY (owner_id, mutation_id)
);

CREATE TABLE change_seq (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  entity TEXT NOT NULL CHECK (entity IN ('trip', 'visit')),
  entity_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at_ms INTEGER NOT NULL
);
CREATE INDEX idx_change_seq_user ON change_seq(user_id, seq);
