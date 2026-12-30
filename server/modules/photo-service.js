// V2 照片领域服务：权限单一权威、统一入库 ingestPhoto、回收站软删/恢复、孤儿文件清理、点位封面与自动成集草稿（纯函数/SQL，不含 HTTP）
import { randomUUID, createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync, unlinkSync, statfsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { absPhotoPath, storePhotoBlob } from './photo-store.js';

export const VISIBILITIES = ['private', 'team', 'public'];
export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // 回收站保留 30 天
export const PHOTO_ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000; // 孤儿文件 24h 宽限期（防上传落盘后事务未提交被误扫）
export const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * 照片是否可被 viewer 查看（Q3=A 单一权威：未删照片只看照片自身 visibility，与相册可见性无关）。
 * 回收站中的照片（deleted_at 非空）仅本人可见（供本人查看回收站预览），恢复后回到三态规则。
 */
export function canViewPhoto(row, viewer) {
  if (!row) return false;
  if (row.deleted_at) return !!(viewer && row.owner_id === viewer.id);
  if (viewer && row.owner_id === viewer.id) return true;
  if (row.visibility === 'public') return true;
  if (row.visibility === 'team') return !!viewer;
  return false;
}

/** 与 canViewPhoto 等价的 SQL 片段（普通未删列表口径：回收站照片不出现在普通列表/封面里，只允许本人出现在 ?scope=trash） */
export function photoListWhere(viewer, alias = 'p') {
  if (viewer) {
    return { sql: `(${alias}.deleted_at IS NULL AND (${alias}.owner_id = ? OR ${alias}.visibility IN ('public', 'team')))`, params: [viewer.id] };
  }
  return { sql: `(${alias}.deleted_at IS NULL AND ${alias}.visibility = 'public')`, params: [] };
}

export function assertDiskHasSpace(mediaDir, minFreeBytes) {
  if (!minFreeBytes || minFreeBytes <= 0) return;
  try {
    const st = statfsSync(mediaDir);
    const free = Number(st.bavail) * Number(st.bsize);
    if (free < minFreeBytes) {
      throw Object.assign(new Error('服务器存储空间不足，照片上传已保护性暂停（请联系管理员清理存储）'), { statusCode: 503, code: 'insufficient-storage' });
    }
  } catch (e) {
    if (e && e.code === 'insufficient-storage') throw e;
    // statfs 不可用时不阻断正常上传
  }
}

export function normalizeVisibility(raw, fallback = 'private') {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const v = String(raw).trim();
  if (!VISIBILITIES.includes(v)) throw Object.assign(new Error('visibility 需为 private / team / public'), { statusCode: 400 });
  return v;
}

export function parsePlaceId(raw, { allowEmpty = true } = {}) {
  if (raw === undefined || raw === null || raw === '') {
    if (allowEmpty) return '';
    throw Object.assign(new Error('缺少 placeId'), { statusCode: 400 });
  }
  const v = String(raw).trim();
  if (!PLACE_ID_RE.test(v)) throw Object.assign(new Error('placeId 格式非法'), { statusCode: 400 });
  return v;
}

export function shaToRel(sha, ext) {
  return `sha/${String(sha).slice(0, 2)}/${sha}.${ext}`;
}

export function touchAlbumStmt(db) {
  return db.prepare('UPDATE albums SET updated_at_ms = ? WHERE id = ?');
}

/**
 * 全站唯一照片入库函数（网页上传 / 原生队列上传共用；统一 UUID 幂等、默认 private、真实头宽高、同事务写相册与挂点关联）。
 */
export function ingestPhoto({ db, tx, mediaDir, input }) {
  const ownerId = String(input.ownerId || '');
  if (!ownerId) throw Object.assign(new Error('缺少上传者'), { statusCode: 401 });
  const visibility = normalizeVisibility(input.visibility, 'private');
  const showGps = input.showGpsPublic ? 1 : 0;
  const isFav = input.isFavorite ? 1 : 0;
  const note = String(input.note || '').slice(0, 300);
  const placeId = parsePlaceId(input.placeId, { allowEmpty: true });
  const albumId = String(input.albumId || '').trim();

  if (albumId) {
    const a = db.prepare('SELECT id, owner_id FROM albums WHERE id = ?').get(albumId);
    if (!a || a.owner_id !== ownerId) throw Object.assign(new Error('目标相册不存在或无权限'), { statusCode: 404 });
  }

  const id = input.clientId ? String(input.clientId) : randomUUID();
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) throw Object.assign(new Error('clientId/id 格式非法'), { statusCode: 400 });

  const existing = db.prepare('SELECT * FROM photos WHERE id = ?').get(id);
  if (existing) {
    const vSha = requireShaOfBuf(input.viewBuf);
    if (existing.owner_id === ownerId && existing.view_sha === vSha) {
      return { row: existing, duplicate: true };
    }
    throw Object.assign(new Error('照片 id 冲突（同一 clientId 对应不同内容）'), { statusCode: 409 });
  }

  const lat = input.lat === undefined || input.lat === null || input.lat === '' ? null : Number(input.lat);
  const lon = input.lon === undefined || input.lon === null || input.lon === '' ? null : Number(input.lon);
  if ((lat !== null && (!Number.isFinite(lat) || Math.abs(lat) > 90)) || (lon !== null && (!Number.isFinite(lon) || Math.abs(lon) > 180))) {
    throw Object.assign(new Error('经纬度超出合法范围'), { statusCode: 400 });
  }
  const takenAtMs = input.takenAtMs ? Number(input.takenAtMs) : null;
  if (takenAtMs !== null && (!Number.isFinite(takenAtMs) || takenAtMs < 0 || takenAtMs > 4e15)) {
    throw Object.assign(new Error('takenAtMs 非法'), { statusCode: 400 });
  }

  // 先落盘（不可变 sha 原子写），再在单事务内写业务行；若事务失败，24h 孤儿扫描兜底清理无引用文件。
  const viewBlob = storePhotoBlob({ mediaDir, buf: input.viewBuf, maxBytes: input.viewMaxBytes || 12 * 1024 * 1024, label: '展示图' });
  const thumbBlob = input.thumbBuf
    ? storePhotoBlob({ mediaDir, buf: input.thumbBuf, maxBytes: 2 * 1024 * 1024, label: '缩略图' })
    : viewBlob;
  const origBlob = input.origBuf
    ? storePhotoBlob({ mediaDir, buf: input.origBuf, maxBytes: 18 * 1024 * 1024, label: '原图' })
    : null;

  const now = Date.now();
  tx(() => {
    const cols = [
      'id', 'owner_id', 'origin', 'thumb_sha', 'view_sha', 'orig_sha', 'thumb_ext', 'view_ext', 'orig_ext',
      'width', 'height', 'byte_size', 'orig_size', 'taken_at_ms', 'lat', 'lon', 'visibility',
      'show_gps_public', 'is_favorite', 'note', 'created_at_ms', 'updated_at_ms',
    ];
    const vals = [
      id, ownerId, 'upload',
      thumbBlob.sha256, viewBlob.sha256, origBlob ? origBlob.sha256 : '',
      thumbBlob.ext, viewBlob.ext, origBlob ? origBlob.ext : '',
      viewBlob.width, viewBlob.height, viewBlob.size, origBlob ? origBlob.size : 0,
      takenAtMs, lat, lon, visibility, showGps, isFav, note, now, now,
    ];
    db.prepare(`INSERT INTO photos(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...vals);
    if (albumId) {
      const maxPos = Number(db.prepare('SELECT COALESCE(MAX(position), 0) AS m FROM album_items WHERE album_id = ?').get(albumId).m || 0);
      db.prepare('INSERT OR IGNORE INTO album_items(album_id, photo_id, position, added_at_ms) VALUES(?,?,?,?)').run(albumId, id, maxPos + 1, now);
      touchAlbumStmt(db).run(now, albumId);
    }
    if (placeId) {
      db.prepare('INSERT OR IGNORE INTO place_photos(place_id, photo_id, owner_id, is_cover, created_at_ms) VALUES(?,?,?,0,?)').run(placeId, id, ownerId, now);
    }
  });

  const row = db.prepare('SELECT * FROM photos WHERE id = ?').get(id);
  return { row, duplicate: false };
}

function requireShaOfBuf(buf) {
  return createHash('sha256').update(buf || Buffer.alloc(0)).digest('hex');
}

/** 组装 DTO：固定永久图片路径（无签名参数），URL 工厂在前端按平台转换；绝不返回 owner_id 内部字段。 */
export function photoDto(row, viewer, { placeIds = undefined } = {}) {
  const isMine = !!(viewer && row.owner_id === viewer.id);
  return {
    id: row.id,
    mine: isMine,
    visibility: row.visibility, // 对 viewer 可见的照片返回其级别不泄露隐私（公开/团队可见时别人看到级别有助于理解），便于三态徽标统一显示
    origin: row.origin,
    width: row.width,
    height: row.height,
    byteSize: row.byte_size,
    hasOrig: !!row.orig_sha,
    takenAtMs: row.taken_at_ms,
    lat: isMine || row.show_gps_public ? row.lat : null,
    lon: isMine || row.show_gps_public ? row.lon : null,
    note: row.note || '',
    ...(isMine ? { showGpsPublic: !!row.show_gps_public, isFavorite: !!row.is_favorite, deletedAt: row.deleted_at || null } : {}),
    thumbUrl: `/api/v1/photos/${encodeURIComponent(row.id)}/image?size=thumb`,
    viewUrl: `/api/v1/photos/${encodeURIComponent(row.id)}/image?size=view`,
    origUrl: row.orig_sha ? `/api/v1/photos/${encodeURIComponent(row.id)}/image?size=orig` : '',
    ...(placeIds !== undefined ? { placeIds } : {}),
  };
}

/** 批量给一组照片 DTO 附上 placeIds（一次 IN 查询，零 N+1） */
export function decoratePhotoList(rows, viewer, db) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const marks = ids.map(() => '?').join(',');
  const byPid = new Map();
  for (const r of db.prepare(`SELECT photo_id, place_id FROM place_photos WHERE photo_id IN (${marks}) ORDER BY created_at_ms ASC`).all(...ids)) {
    if (!byPid.has(r.photo_id)) byPid.set(r.photo_id, []);
    byPid.get(r.photo_id).push(r.place_id);
  }
  return rows.map((r) => photoDto(r, viewer, { placeIds: byPid.get(r.id) || [] }));
}

export function albumReadableBy(row, viewer) {
  if (!row) return false;
  if (viewer && row.owner_id === viewer.id) return true;
  if (row.visibility === 'public') return true;
  return !!(viewer && row.visibility === 'team');
}

/** 设置某用户在某点位的封面（原子清除本人在该点其它封面标记） */
export function setPlaceCover(db, ownerId, placeId, photoId) {
  if (photoId) {
    const own = db.prepare('SELECT photo_id FROM place_photos WHERE place_id = ? AND photo_id = ? AND owner_id = ?').get(placeId, photoId, ownerId);
    if (!own) throw Object.assign(new Error('该照片未挂在此点位'), { statusCode: 400 });
  }
  db.prepare('UPDATE place_photos SET is_cover = 0 WHERE place_id = ? AND owner_id = ?').run(placeId, ownerId);
  if (photoId) db.prepare('UPDATE place_photos SET is_cover = 1 WHERE place_id = ? AND photo_id = ? AND owner_id = ?').run(placeId, photoId, ownerId);
}

/**
 * 点位批量封面与照片数（单一 SQL 规则，公开聚合绝不混入 team/private）。
 * 优先级：本人指定封面(本人可读) > 公开指定封面 > 本人最新挂点(仅本人) > 其它 viewer 可读最新照片。
 */
export function placePhotoSummaries(db, viewer, placeIds) {
  const list = [...new Set((Array.isArray(placeIds) ? placeIds : []).map((x) => String(x || '').trim()).filter((x) => PLACE_ID_RE.test(x)))].slice(0, 200);
  const covers = {};
  if (!list.length) return covers;
  const uid = viewer ? viewer.id : null;
  const visClause = uid ? "(p.visibility IN ('public','team') OR p.owner_id = ?)" : "p.visibility = 'public'";
  const visParams = uid ? [uid] : [];
  for (const pid of list) {
    const cnt = Number(db.prepare(`
      SELECT COUNT(*) AS c FROM place_photos pp JOIN photos p ON p.id = pp.photo_id
      WHERE pp.place_id = ? AND p.deleted_at IS NULL AND ${visClause}
    `).get(pid, ...visParams).c || 0);
    if (!cnt) continue;
    const row = db.prepare(`
      SELECT p.id, p.owner_id, p.thumb_sha, p.thumb_ext, p.visibility, pp.is_cover, p.taken_at_ms, p.created_at_ms
      FROM place_photos pp JOIN photos p ON p.id = pp.photo_id
      WHERE pp.place_id = ? AND p.deleted_at IS NULL AND ${visClause}
      ORDER BY
        CASE
          WHEN pp.is_cover = 1 AND p.owner_id = ? THEN 0
          WHEN pp.is_cover = 1 AND p.visibility = 'public' THEN 1
          WHEN p.owner_id = ? THEN 2
          ELSE 3
        END,
        COALESCE(p.taken_at_ms, p.created_at_ms) DESC, p.created_at_ms DESC
      LIMIT 1
    `).get(pid, ...visParams, uid || '', uid || '');
    if (row) {
      covers[pid] = {
        photoId: row.id,
        thumbUrl: `/api/v1/photos/${encodeURIComponent(row.id)}/image?size=thumb`,
        mine: !!(uid && row.owner_id === uid),
        count: cnt,
      };
    }
  }
  return covers;
}

/** 回收站到期彻底物理删行（关联行 FK CASCADE 清理），磁盘文件统一交孤儿扫描在 24h 宽限期后回收 */
export function purgeExpiredTrash(db, now = Date.now()) {
  const cutoff = now - TRASH_RETENTION_MS;
  return db.prepare('DELETE FROM photos WHERE deleted_at IS NOT NULL AND deleted_at <= ?').run(cutoff).changes || 0;
}

/** 照片文件孤儿清理：只删除「全库 photos（含回收站中照片）均未引用」且落盘超过 24h 宽限期的 sha 文件与临时文件 */
export function sweepOrphanPhotoFiles({ db, mediaDir, now = Date.now(), graceMs = PHOTO_ORPHAN_GRACE_MS }) {
  const inUse = new Set();
  for (const r of db.prepare('SELECT thumb_sha, view_sha, orig_sha FROM photos').all()) {
    if (r.thumb_sha) inUse.add(r.thumb_sha);
    if (r.view_sha) inUse.add(r.view_sha);
    if (r.orig_sha) inUse.add(r.orig_sha);
  }
  const shaRoot = resolve(mediaDir, 'sha');
  if (!existsSync(shaRoot)) return { removedFiles: 0, checkedDirs: 0 };
  let removedFiles = 0, checkedDirs = 0;
  let subs = [];
  try { subs = readdirSync(shaRoot, { withFileTypes: true }); } catch { return { removedFiles: 0, checkedDirs: 0 }; }
  for (const d of subs) {
    if (!d.isDirectory() || !/^[0-9a-f]{2}$/.test(d.name)) continue;
    checkedDirs++;
    const dirAbs = join(shaRoot, d.name);
    let files = [];
    try { files = readdirSync(dirAbs); } catch { continue; }
    for (const name of files) {
      const abs = join(dirAbs, name);
      try {
        const st = statSync(abs);
        if (!st.isFile() || now - st.mtimeMs < graceMs) continue;
        if (name.includes('.tmp-')) { unlinkSync(abs); removedFiles++; continue; }
        const m = name.match(/^([0-9a-f]{64})\.(jpg|png|webp)$/);
        if (!m) continue; // 非照片命名文件绝不乱动
        if (!inUse.has(m[1])) { unlinkSync(abs); removedFiles++; }
      } catch { /* 单文件异常下轮再试 */ }
    }
  }
  return { removedFiles, checkedDirs };
}

export function relToAbs(mediaDir, rel) {
  return absPhotoPath(mediaDir, rel);
}

/** 相册一键成集草稿分组（纯计算不落库）：按拍摄日期（UTC+8 日历日）+ 城市（优先挂点点位城市，其次主要城市就近匹配） */
export function groupPhotoDrafts(photoRows, placeCityMap = new Map(), cityCenters = []) {
  const groups = new Map();
  const fmtDay = (ms) => {
    const d = new Date(Number(ms) + 8 * 3600 * 1000); // UTC+8 手账日历口径
    return d.toISOString().slice(0, 10);
  };
  const nearestCity = (lat, lon) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !cityCenters.length) return '';
    let best = '', bestD = Infinity;
    for (const c of cityCenters) {
      const dLat = (Number(c.lat) - lat) * Math.PI / 180, dLon = (Number(c.lon) - lon) * Math.PI / 180;
      const la1 = lat * Math.PI / 180, la2 = Number(c.lat) * Math.PI / 180;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
      const km = 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
      if (km < bestD) { bestD = km; best = c.city || c.name || ''; }
    }
    return bestD <= 120 ? best : '';
  };

  for (const p of photoRows) {
    const dayMs = p.taken_at_ms || p.created_at_ms;
    const day = fmtDay(dayMs);
    let city = p.place_city || (p.place_id && placeCityMap.get(p.place_id)) || '';
    if (!city && p.lat !== null && p.lon !== null) city = nearestCity(Number(p.lat), Number(p.lon));
    const key = `${day}|${city || '日常随拍'}`;
    if (!groups.has(key)) groups.set(key, { key, date: day, city: city || '', title: city ? `${day} · ${city}` : `${day} · 日常随拍`, photoIds: [] });
    groups.get(key).photoIds.push(p.id);
  }
  return [...groups.values()].map((g) => ({ ...g, count: g.photoIds.length })).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.count - a.count));
}

/** 内存滑动窗口限流器（可注入时钟，测试友好；超过 max 抛 429） */
export function createWindowLimiter({ windowMs = 60000, max = 60, now = () => Date.now() } = {}) {
  const hits = new Map();
  function check(key) {
    const t = now();
    let arr = hits.get(key) || [];
    arr = arr.filter((ts) => t - ts < windowMs);
    if (arr.length >= max) {
      hits.set(key, arr);
      throw Object.assign(new Error('上传太频繁，请稍后再试'), { statusCode: 429, code: 'rate-limited' });
    }
    arr.push(t);
    hits.set(key, arr);
    if (hits.size > 5000) {
      for (const [k, v] of hits) if (!v.length || t - v[v.length - 1] >= windowMs) hits.delete(k);
    }
  }
  return { check };
}
