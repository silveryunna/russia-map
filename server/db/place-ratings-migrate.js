// 013 后的幂等数据迁移（JS 执行复杂 JSON 解析与跨表合并，单事务完成；经 data_migrations 只跑一次）：
//  1) posts.rating_json → place_ratings（保留原帖 visibility，同一人同一点位已有行/墓碑则不覆盖防复活；迁完清 rating_json=NULL）；
//     无法归属点位（point_id 为空）或 JSON 完全非法的帖不迁移也不清空，绝不丢历史数据；
//  2) visits.data_json.rating → place_ratings（个人 Visit 评分默认 private；剥离 visits.data_json.rating、bump revision 并写 sync_ops 同步各端）；
//  3) Git 静态账本 data/michelin-manual.json（原误混在第三方 ratings.json 里）作为站长本人 place_ratings 公开种子导入（幂等、已存在不覆盖）。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cleanRatingDims, legacyRatingToPlaceFields, normRatingOverall, normalizePlaceRatingVisibility } from '../../src/domain/place-rating.js';

export const PLACE_RATING_MIGRATION_KEY = 'place_ratings_split_v1';

export function readMichelinManualSeed() {
  const candidates = [
    fileURLToPath(new URL('../../data/michelin-manual.json', import.meta.url)),
    fileURLToPath(new URL('../../public/data/michelin-manual.json', import.meta.url)),
    '/srv/niuma/current/public/data/michelin-manual.json',
  ];
  for (const p of candidates) {
    try {
      const obj = JSON.parse(readFileSync(p, 'utf8'));
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
    } catch { /* 尝试下一候选路径 */ }
  }
  return {};
}

export function migrateLegacyRatingsToPlaceRatings({ db, tx, nowMs = Date.now(), michelinManual = undefined }) {
  const hasRun = db.prepare('SELECT 1 AS x FROM data_migrations WHERE name = ?').get(PLACE_RATING_MIGRATION_KEY);
  if (hasRun) return { ran: false, fromPosts: 0, fromVisits: 0, fromManual: 0 };

  return tx(() => {
    const insertPr = db.prepare(`
      INSERT INTO place_ratings(id, owner_id, place_id, visibility, overall, dims_json, note, data_json, revision, deleted_at, created_at_ms, updated_at_ms)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)
    `);
    const findPr = db.prepare('SELECT id, deleted_at FROM place_ratings WHERE owner_id = ? AND place_id = ?');
    const insertOp = db.prepare('INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)');
    const clearPostRating = db.prepare('UPDATE posts SET rating_json = NULL WHERE id = ?');
    const updateVisitData = db.prepare('UPDATE visits SET data_json = ?, revision = ?, updated_at_ms = ? WHERE owner_id = ? AND id = ?');

    const stats = { ran: true, fromPosts: 0, fromVisits: 0, fromManual: 0 };

    // 仅在 place_ratings 完全无该 (owner_id, place_id) 行（含墓碑）时插入并写流水；返回是否新建
    const seedIfAbsent = (ownerId, placeId, fields, visibility, rev = 1) => {
      if (!ownerId || !placeId) return false;
      if (findPr.get(ownerId, placeId)) return false;
      const clean = { id: placeId, placeId, overall: fields.overall, dims: fields.dims || {}, note: fields.note || '', visibility: normalizePlaceRatingVisibility(visibility, 'private') };
      insertPr.run(placeId, ownerId, placeId, clean.visibility, clean.overall, JSON.stringify(clean.dims), clean.note, JSON.stringify(clean), nowMs, nowMs);
      insertOp.run(ownerId, 'place_rating', placeId, 'upsert', rev, nowMs);
      return true;
    };

    // 1) posts.rating_json 迁移
    const postRows = db.prepare("SELECT id, owner_id, visibility, point_id, rating_json FROM posts WHERE rating_json IS NOT NULL AND rating_json != ''").all();
    for (const r of postRows) {
      let parsed = null;
      try { parsed = JSON.parse(r.rating_json); } catch { continue; } // 完全非 JSON 原文保留不碰
      const fields = legacyRatingToPlaceFields(parsed);
      const valid = fields.overall !== null || Object.keys(fields.dims).length > 0;
      if (valid && r.point_id && String(r.point_id).trim()) {
        if (seedIfAbsent(r.owner_id, String(r.point_id), fields, r.visibility)) stats.fromPosts += 1;
        clearPostRating.run(r.id); // 已成功归属迁移（或已有该人该点评分/墓碑）才清除原帖评分列
      } else if (!valid) {
        clearPostRating.run(r.id); // 原值是无效空评分（如 0 分或空字典），直接清掉脏列
      }
    }

    // 2) visits.data_json.rating 迁移并从 Visit 剥离
    const visitRows = db.prepare("SELECT owner_id, id, place_id, revision, deleted_at, data_json FROM visits WHERE data_json LIKE '%\"rating\"%'").all();
    for (const r of visitRows) {
      let v = null;
      try { v = JSON.parse(r.data_json); } catch { continue; }
      if (!v || v.rating === undefined || v.rating === null) continue;
      const fields = legacyRatingToPlaceFields(v.rating);
      const placeId = String(v.placeId || r.place_id || '');
      if (!r.deleted_at && (fields.overall !== null || Object.keys(fields.dims).length > 0)) {
        if (seedIfAbsent(r.owner_id, placeId, fields, 'private')) stats.fromVisits += 1;
      }
      const nextV = { ...v };
      delete nextV.rating;
      const nextRev = (Number(r.revision) || 1) + 1;
      const nextJson = JSON.stringify(nextV);
      updateVisitData.run(nextJson, nextRev, nowMs, r.owner_id, r.id);
      insertOp.run(r.owner_id, 'visit', r.id, r.deleted_at ? 'delete' : 'upsert', nextRev, nowMs);
    }

    // 3) michelin-manual.json 静态种子 → 站长（首位可用 admin）本人 place_ratings（public）
    const manual = michelinManual !== undefined ? michelinManual : readMichelinManualSeed();
    if (manual && typeof manual === 'object' && Object.keys(manual).length) {
      const admin = db.prepare("SELECT id FROM users WHERE role = 'admin' AND disabled = 0 ORDER BY created_at ASC LIMIT 1").get();
      if (admin) {
        for (const [pid, m] of Object.entries(manual)) {
          if (!m || typeof m !== 'object') continue;
          const placeId = String(pid).trim();
          if (!placeId) continue;
          const dims = cleanRatingDims(m.dims || {});
          const overall = normRatingOverall(m.overall);
          if (overall === null && !Object.keys(dims).length) continue;
          const note = typeof m.note === 'string' ? m.note.slice(0, 200) : '';
          if (seedIfAbsent(admin.id, placeId, { overall, dims, note }, 'public')) stats.fromManual += 1;
        }
      }
    }

    db.prepare('INSERT OR REPLACE INTO data_migrations(name, applied_at_ms) VALUES (?, ?)').run(PLACE_RATING_MIGRATION_KEY, nowMs);
    return stats;
  });
}
