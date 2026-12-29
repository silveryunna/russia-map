// P1.3 扩展 EntityAdapter：prefs（fieldMerge）、taxonomy_personal（drafts+deletedKeys fieldMerge）、track_meta（baseRevision + 自定义表存储）
// 它们复用现有业务表（user_preferences / member_taxonomy_overrides / track_sessions），通过自定义 storage 钩子接入
// 同一个 SyncCore 内核与唯一 sync_ops 流水（不写独立流水、不另开同步轨）。

import { sanitizeCloudPayload, mergeAccountPayloads } from '../../src/domain/prefs/model.js';
import { validateDraftsMap } from '../../src/domain/taxonomy/model.js';
import { validateSessionMeta, rowToDto } from '../modules/tracks.js';

function checkJsonBytes(obj, maxBytes, label) {
  const n = Buffer.byteLength(JSON.stringify(obj || {}), 'utf8');
  return n > maxBytes ? `${label} 超过 ${Math.round(maxBytes / 1024)}KB 上限` : '';
}

function toStdRow(row, userId) {
  if (!row) return null;
  return {
    id: row.id !== undefined ? row.id : 'self',
    owner_id: userId,
    revision: row.revision,
    deleted_at: row.deleted_at || null,
    created_at_ms: row.created_at_ms || row.updated_at_ms || 0,
    updated_at_ms: row.updated_at_ms,
    data_json: row.data_json,
    _raw: row,
  };
}

export function createPrefsAdapter(db) {
  const selectSql = db.prepare('SELECT data_json, revision, updated_at_ms FROM user_preferences WHERE user_id = ?');
  const upsertSql = db.prepare(`
    INSERT INTO user_preferences(user_id, data_json, revision, updated_at_ms) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET data_json = excluded.data_json, revision = excluded.revision, updated_at_ms = excluded.updated_at_ms
  `);
  return {
    entityType: 'prefs',
    singleton: true,
    singletonId: 'self',
    maxBytes: 8192,
    storage: {
      select: (ownerId, id) => toStdRow(selectSql.get(ownerId), ownerId),
      upsert: ({ ownerId, clean, rev, nowMs }) => upsertSql.run(ownerId, JSON.stringify(clean), rev, nowMs),
      softDelete: ({ ownerId, rev, nowMs }) => {
        // 偏好软删语义：重置为默认空对象（字段时钟归零在 merge 侧由客户端重新编辑覆盖），仍保留行结构不破坏主键
        upsertSql.run(ownerId, '{}', rev, nowMs);
      },
      rowClean: (row) => {
        try { return JSON.parse(row.data_json) || {}; } catch { return {}; }
      },
    },
    validate(data, id) {
      if (id !== 'self') return 'prefs 的 id 必须为 self';
      const v = sanitizeCloudPayload(data, Date.now());
      if (!v.ok) return v.error;
      return checkJsonBytes(v.value, 8192, '偏好数据');
    },
    mergeData(existingDto, incoming, nowMs) {
      const cleanIncoming = sanitizeCloudPayload(incoming, nowMs).value;
      return mergeAccountPayloads(cleanIncoming, existingDto || {}, nowMs).merged;
    },
    cleanData(data) {
      const v = sanitizeCloudPayload(data, Date.now());
      return v.ok ? v.value : { version: 1, appearance: { preset: 'lemon', params: {} }, sublineMode: 'smart', clusterSummary: true, clocks: {} };
    },
    toDto(row) {
      const v = sanitizeCloudPayload(row ? JSON.parse(row.data_json) : null, Date.now());
      return v.ok ? v.value : {};
    },
  };
}

export function createTaxonomyPersonalAdapter(db) {
  const selectSql = db.prepare('SELECT data_json, revision, updated_at_ms FROM member_taxonomy_overrides WHERE owner_id = ?');
  const upsertSql = db.prepare(`
    INSERT INTO member_taxonomy_overrides(owner_id, data_json, revision, updated_at_ms) VALUES (?, ?, ?, ?)
    ON CONFLICT(owner_id) DO UPDATE SET data_json = excluded.data_json, revision = excluded.revision, updated_at_ms = excluded.updated_at_ms
  `);
  const cleanDrafts = (raw) => {
    const v = validateDraftsMap(raw || {});
    return v.ok ? v.value : {};
  };
  return {
    entityType: 'taxonomy_personal',
    singleton: true,
    singletonId: 'self',
    maxBytes: 256 * 1024,
    storage: {
      select: (ownerId) => toStdRow(selectSql.get(ownerId), ownerId),
      upsert: ({ ownerId, clean, rev, nowMs }) => upsertSql.run(ownerId, JSON.stringify(clean.drafts || {}), rev, nowMs),
      softDelete: ({ ownerId, rev, nowMs }) => upsertSql.run(ownerId, '{}', rev, nowMs),
      rowClean: (row) => ({ drafts: cleanDrafts(JSON.parse(row.data_json || '{}')) }),
    },
    validate(data, id) {
      if (id !== 'self') return 'taxonomy_personal 的 id 必须为 self';
      if (!data || typeof data !== 'object' || Array.isArray(data)) return 'data 必须是 { drafts, deletedKeys? } 对象';
      const v = validateDraftsMap(data.drafts || {});
      if (!v.ok) return '个人分类覆盖校验失败：' + v.errors.join('；');
      const sizeErr = checkJsonBytes({ drafts: v.value }, 256 * 1024, '个人分类覆盖数据');
      if (sizeErr) return sizeErr;
      if (data.deletedKeys !== undefined) {
        if (!Array.isArray(data.deletedKeys) || data.deletedKeys.length > 3000 || data.deletedKeys.some((k) => typeof k !== 'string' || !k || k.length > 80)) {
          return 'deletedKeys 必须是不超过 3000 个合法点位 id 的字符串数组';
        }
      }
      return '';
    },
    // 合并语义：以服务端现有 drafts 为底，先删除 incoming.deletedKeys（客户端本地「恢复默认」删除意图），再覆盖 incoming.drafts 同名项
    mergeData(existingDto, incoming) {
      const merged = { ...(existingDto?.drafts || {}) };
      for (const k of (incoming.deletedKeys || [])) delete merged[k];
      Object.assign(merged, cleanDrafts(incoming.drafts || {}));
      return { drafts: merged };
    },
    cleanData(source) {
      // 注意：source 在 mergeData 后是 { drafts: merged }；兼容直接传纯 drafts 的情况
      if (source && source.drafts && typeof source.drafts === 'object') return { drafts: cleanDrafts(source.drafts) };
      return { drafts: cleanDrafts(source || {}) };
    },
    toDto(row) {
      let drafts = {};
      try { drafts = JSON.parse(row.data_json || '{}') || {}; } catch { drafts = {}; }
      return { drafts: cleanDrafts(drafts) };
    },
  };
}

export function createTrackMetaAdapter(db) {
  const selectSql = db.prepare('SELECT * FROM track_sessions WHERE owner_id = ? AND id = ?');
  const insertSql = db.prepare(`
    INSERT INTO track_sessions(owner_id, id, title, activity, source, start_ms, end_ms, time_zone, distance_m, moving_ms, elevation_gain_m, bbox_json, visibility, revision, deleted_at, created_at_ms, updated_at_ms)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'private',?,NULL,?,?)
  `);
  const updateSql = db.prepare(`
    UPDATE track_sessions SET title=?, activity=?, source=?, start_ms=?, end_ms=?, time_zone=?, distance_m=?, moving_ms=?, elevation_gain_m=?, bbox_json=?, revision=?, deleted_at=NULL, updated_at_ms=?
    WHERE owner_id=? AND id=?
  `);
  const delSql = db.prepare(`
    UPDATE track_sessions SET deleted_at=?, revision=?, bbox_json=NULL, start_ms=NULL, end_ms=NULL, updated_at_ms=? WHERE owner_id=? AND id=?
  `);

  const fromClean = (c) => ({
    title: c.title, activity: c.activity, source: c.source, timeZone: c.timeZone,
    startMs: c.startMs, endMs: c.endMs, distanceM: c.distanceM, movingMs: c.movingMs, elevationGainM: c.elevationGainM, bbox: c.bbox,
  });

  return {
    entityType: 'track_meta',
    maxBytes: 64 * 1024,
    ignoreVisibilityInRow: true,
    storage: {
      select: (ownerId, id) => {
        const r = selectSql.get(ownerId, id);
        return r ? { ...r, data_json: JSON.stringify(fromRow(r)) } : null;
      },
      upsert: ({ row, clean, raw, rev, createdMs, nowMs, ownerId, id }) => {
        const c = clean;
        const vals = [c.title, c.activity, c.source, c.startMs, c.endMs, c.timeZone, c.distanceM, c.movingMs, c.elevationGainM, c.bbox ? JSON.stringify(c.bbox) : null];
        if (row) updateSql.run(...vals, rev, nowMs, ownerId, id);
        else insertSql.run(ownerId, id, ...vals, rev, createdMs, nowMs);
        // 维护指纹防重复导入索引（与 tracks.js 同一表，同事务原子）
        const fp = raw && typeof raw.fingerprintSha256 === 'string' ? raw.fingerprintSha256 : '';
        if (/^[0-9a-f]{64}$/.test(fp)) {
          db.prepare('INSERT OR IGNORE INTO track_import_keys(owner_id, fingerprint_sha256, session_id, created_at_ms) VALUES (?, ?, ?, ?)')
            .run(ownerId, fp, id, nowMs);
        }
      },
      softDelete: ({ ownerId, id, rev, nowMs }) => delSql.run(nowMs, rev, nowMs, ownerId, id), // 与 tracks.js 软删一致：抹精确 bbox/起止防泄露
      rowClean: (row) => (row.revision === 0 || row.updated_at_ms === 0 ? { __internalPlaceholder: true } : JSON.parse(row.data_json)), // revision=0 / updated_at_ms=0 占位哨兵永不等于正式 clean
    },
    validate(data, id) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return 'track_meta data 必须是对象';
      if (data.id !== id) return 'data.id 必须与变更 id 一致';
      return validateSessionMeta(data);
    },
    cleanData(data) {
      return {
        id: data.id,
        title: (typeof data.title === 'string' && data.title.trim() ? data.title.trim() : '轨迹').slice(0, 160),
        activity: data.activity || 'unknown',
        source: data.source || 'gpx',
        startMs: Number.isInteger(data.startMs) ? data.startMs : null,
        endMs: Number.isInteger(data.endMs) ? data.endMs : null,
        timeZone: data.timeZone || 'UTC',
        distanceM: Number.isFinite(data.distanceM) && data.distanceM >= 0 ? data.distanceM : 0,
        movingMs: Number.isFinite(data.movingMs) && data.movingMs >= 0 ? Math.round(data.movingMs) : 0,
        elevationGainM: Number.isFinite(data.elevationGainM) && data.elevationGainM >= 0 ? data.elevationGainM : 0,
        bbox: data.bbox || null,
      };
    },
    toDto(row) {
      return { ...rowToDto(row), serverRevision: row.revision };
    },
  };
}

function fromRow(r) {
  let bbox = null;
  try { if (r.bbox_json) bbox = JSON.parse(r.bbox_json); } catch { bbox = null; }
  return {
    id: r.id, title: r.title, activity: r.activity, source: r.source, timeZone: r.time_zone,
    startMs: r.start_ms, endMs: r.end_ms, distanceM: r.distance_m, movingMs: r.moving_ms, elevationGainM: r.elevation_gain_m, bbox,
  };
}
