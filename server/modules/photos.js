// V2 照片路由（统一照片库 API，替代旧 albums/:id/photos 与 HMAC 签名 /media/:id/raw）
// 规则：
//  - 上传只走 POST /api/v1/photos（view 必传、thumb 可选、orig 可选），不强制建相册，可同时挂点与入相册；
//  - 图片读取固定路径 GET /api/v1/photos/:id/image?size=thumb|view|orig：每次实时鉴权、ETag 304、分级缓存头（绝不 no-store）；
//  - 可见性单一权威：未删照片只看照片自身 visibility（public 所有人 / team 登录成员 / private 仅本人），列表与单图同规则；
//  - 删除为软删进回收站（30 天），恢复保留原相册/挂点关系，彻底删除/到期才物理删行。
import { existsSync, statSync, createReadStream } from 'node:fs';
import { requireUser } from '../plugins/auth.js';
import { extToMime, absPhotoPath } from './photo-store.js';
import {
  canViewPhoto, photoListWhere, assertDiskHasSpace, normalizeVisibility, parsePlaceId,
  ingestPhoto, photoDto, decoratePhotoList, setPlaceCover, placePhotoSummaries,
  createWindowLimiter, shaToRel, touchAlbumStmt,
} from './photo-service.js';

const MIME_EXT_OK = ['jpg', 'png', 'webp'];

function guard(reply, fn) {
  try {
    const r = fn();
    return r;
  } catch (e) {
    const code = e && e.statusCode ? e.statusCode : 500;
    return reply.code(code).send({ error: (e && e.message) || '操作失败', ...(e && e.code && !String(e.code).startsWith('SQLITE') ? { code: e.code } : {}) });
  }
}

export function registerPhotoRoutes(app, { db, tx, mediaDir, config, opts = {} }) {
  const minFreeBytes = opts.photoMinFreeBytes !== undefined ? opts.photoMinFreeBytes : (config.photoMinFreeBytes ?? 2 * 1024 * 1024 * 1024);
  const limiter = opts.photoUploadLimiter || createWindowLimiter({ windowMs: 60_000, max: config.photoUploadPerMin || 60 });

  const getPhotoRow = (id) => db.prepare('SELECT * FROM photos WHERE id = ?').get(String(id || ''));
  const getAlbumRow = (id) => db.prepare('SELECT * FROM albums WHERE id = ?').get(String(id || ''));

  function placeIdsOf(photoId) {
    return db.prepare('SELECT place_id FROM place_photos WHERE photo_id = ? ORDER BY created_at_ms ASC').all(photoId).map((r) => r.place_id);
  }

  // 上传一张照片（multipart：view 必传；thumb / orig 可选；字段 clientId/visibility/showGpsPublic/isFavorite/note/lat/lon/takenAtMs/placeId/albumId）
  app.post('/api/v1/photos', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    try { limiter.check(req.user.id); } catch (e) { return reply.code(429).send({ error: e.message, code: 'rate-limited' }); }
    try { assertDiskHasSpace(mediaDir, minFreeBytes); } catch (e) { return reply.code(e.statusCode || 503).send({ error: e.message, code: e.code || 'insufficient-storage' }); }
    if (typeof req.parts !== 'function') return reply.code(500).send({ error: 'multipart 解析器未就绪' });

    const fields = {};
    const files = {};
    try {
      for await (const part of req.parts()) {
        if (part.type === 'file') {
          const chunks = [];
          for await (const chunk of part.file) chunks.push(chunk);
          if (part.file.truncated) return reply.code(413).send({ error: '上传文件超过单文件大小限制' });
          const buf = Buffer.concat(chunks);
          if (part.fieldname === 'view' || part.fieldname === 'thumb' || part.fieldname === 'orig') {
            // 若同字段意外重复传，保留首个非空文件避免拼接混乱
            if (!files[part.fieldname]) files[part.fieldname] = buf;
          }
        } else if (part.fieldname) {
          fields[part.fieldname] = String(part.value ?? '').slice(0, 500);
        }
      }
    } catch (e) {
      return reply.code(e.statusCode === 413 ? 413 : 400).send({ error: '上传表单解析失败或文件过大' });
    }

    if (!files.view) return reply.code(400).send({ error: '缺少 view 图片文件字段' });
    try {
      const visibility = normalizeVisibility(fields.visibility, 'private');
      const { row, duplicate } = ingestPhoto({
        db, tx, mediaDir,
        input: {
          ownerId: req.user.id,
          clientId: fields.clientId || undefined,
          viewBuf: files.view,
          thumbBuf: files.thumb || null,
          origBuf: files.orig || null,
          visibility,
          showGpsPublic: fields.showGpsPublic === '1' || fields.showGpsPublic === 'true',
          isFavorite: fields.isFavorite === '1' || fields.isFavorite === 'true',
          note: fields.note || '',
          lat: fields.lat === '' || fields.lat === undefined ? null : Number(fields.lat),
          lon: fields.lon === '' || fields.lon === undefined ? null : Number(fields.lon),
          takenAtMs: fields.takenAtMs ? Number(fields.takenAtMs) : null,
          placeId: parsePlaceId(fields.placeId, { allowEmpty: true }),
          albumId: fields.albumId ? String(fields.albumId).trim() : '',
        },
      });
      const dto = photoDto(row, req.user, { placeIds: placeIdsOf(row.id) });
      if (!duplicate) return reply.code(201).send({ photo: dto, duplicate: false });
      return { photo: dto, duplicate: true };
    } catch (e) {
      const code = e && e.statusCode ? e.statusCode : 500;
      return reply.code(code).send({ error: (e && e.message) || '上传失败', ...(e && e.code && !String(e.code).startsWith('SQLITE') ? { code: e.code } : {}) });
    }
  });

  // 照片列表（游标外的轻量 limit/offset 分页，按权限单一权威过滤）
  // scope: 'mine'(默认登录本人) | 'all'(viewer 可见的全部) | 'place'(指定 placeId) | 'trash'(本人回收站)
  app.get('/api/v1/photos', async (req, reply) => {
    const q = req.query || {};
    const scope = String(q.scope || (req.user ? 'mine' : 'all'));
    const limit = Math.max(1, Math.min(120, Number(q.limit) || 60));
    const offset = Math.max(0, Math.min(100000, Number(q.offset) || 0));
    const orderBy = 'ORDER BY COALESCE(p.taken_at_ms, p.created_at_ms) DESC, p.created_at_ms DESC, p.id DESC';

    let where = '', params = [];
    if (scope === 'trash') {
      if (!requireUser(req, reply)) return;
      where = 'p.owner_id = ? AND p.deleted_at IS NOT NULL';
      params = [req.user.id];
    } else if (scope === 'mine') {
      if (!requireUser(req, reply)) return;
      const parts = ['p.owner_id = ?', 'p.deleted_at IS NULL'];
      params = [req.user.id];
      if (q.visibility && ['private', 'team', 'public'].includes(String(q.visibility))) { parts.push('p.visibility = ?'); params.push(String(q.visibility)); }
      if (q.favorite === '1' || q.favorite === 'true') parts.push('p.is_favorite = 1');
      if (q.placeId) { parts.push('EXISTS (SELECT 1 FROM place_photos pp WHERE pp.photo_id = p.id AND pp.place_id = ?)'); params.push(String(q.placeId)); }
      if (q.albumId) { parts.push('EXISTS (SELECT 1 FROM album_items ai WHERE ai.photo_id = p.id AND ai.album_id = ?)'); params.push(String(q.albumId)); }
      where = parts.join(' AND ');
    } else if (scope === 'place') {
      const pid = String(q.placeId || '').trim();
      if (!pid) return reply.code(400).send({ error: 'scope=place 需要 placeId 参数' });
      const vw = photoListWhere(req.user, 'p');
      where = `pp.place_id = ? AND ${vw.sql}`;
      params = [pid, ...vw.params];
      const rows = db.prepare(`
        SELECT p.* FROM place_photos pp JOIN photos p ON p.id = pp.photo_id
        WHERE ${where}
        ORDER BY CASE WHEN pp.is_cover = 1 THEN 0 ELSE 1 END, COALESCE(p.taken_at_ms, p.created_at_ms) DESC, p.created_at_ms DESC
        LIMIT ? OFFSET ?
      `).all(...params, limit, offset);
      const total = Number(db.prepare(`SELECT COUNT(*) AS c FROM place_photos pp JOIN photos p ON p.id = pp.photo_id WHERE ${where}`).get(...params).c || 0);
      return { photos: decoratePhotoList(rows, req.user, db), total, limit, offset };
    } else {
      const vw = photoListWhere(req.user, 'p');
      where = vw.sql;
      params = vw.params;
    }

    const rows = db.prepare(`SELECT p.* FROM photos p WHERE ${where} ${orderBy} LIMIT ? OFFSET ?`).all(...params, limit, offset);
    const total = Number(db.prepare(`SELECT COUNT(*) AS c FROM photos p WHERE ${where}`).get(...params).c || 0);
    return { photos: decoratePhotoList(rows, req.user, db), total, limit, offset };
  });

  // 批量点位封面与照片数汇总（POST body 传 ids，支持 1~200 个点位，URL 永久固定无签名过期）
  app.post('/api/v1/photos/place-summaries', async (req, reply) => {
    const raw = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = [...new Set(raw.map((x) => String(x || '').trim()).filter(Boolean))];
    if (ids.length > 200) return reply.code(400).send({ error: '单次最多查询 200 个点位封面' });
    return { covers: placePhotoSummaries(db, req.user, ids) };
  });

  // 单张照片详情（含本人全部 placeIds / albumIds）
  app.get('/api/v1/photos/:id', async (req, reply) => {
    const row = getPhotoRow(req.params.id);
    if (!canViewPhoto(row, req.user)) return reply.code(404).send({ error: '照片不存在' });
    const albumIds = db.prepare('SELECT album_id FROM album_items WHERE photo_id = ?').all(row.id).map((r) => r.album_id);
    return { photo: photoDto(row, req.user, { placeIds: placeIdsOf(row.id) }), albumIds };
  });

  // 固定路径图片读取（无签名参数，每次实时权限鉴权，ETag 304 + 分级 Cache-Control）
  app.get('/api/v1/photos/:id/image', async (req, reply) => {
    const row = getPhotoRow(req.params.id);
    if (!canViewPhoto(row, req.user)) return reply.code(404).send({ error: '照片不存在或无权访问' });
    const kindRaw = String(req.query?.size || 'view');
    const kind = kindRaw === 'thumb' ? 'thumb' : (kindRaw === 'orig' ? 'orig' : 'view');
    let sha = kind === 'thumb' ? row.thumb_sha : (kind === 'orig' ? row.orig_sha : row.view_sha);
    let ext = kind === 'thumb' ? row.thumb_ext : (kind === 'orig' ? row.orig_ext : row.view_ext);
    if (!sha) { sha = row.view_sha; ext = row.view_ext; } // orig 缺失时回退 view，绝不白图
    const rel = shaToRel(sha, ext || 'jpg');
    const abs = absPhotoPath(mediaDir, rel);
    if (!abs || !existsSync(abs) || !statSync(abs).isFile()) return reply.code(404).send({ error: '图片文件不存在' });

    reply.header('ETag', `"${sha}-${kind}"`);
    reply.header('Cache-Control', row.visibility === 'public' && !row.deleted_at ? 'public, max-age=86400' : 'private, max-age=3600');
    reply.header('X-Content-Type-Options', 'nosniff');
    const inm = req.headers['if-none-match'];
    if (inm && String(inm).includes(`"${sha}-${kind}"`)) return reply.code(304).send();
    const st = statSync(abs);
    reply.header('Content-Type', extToMime(ext || 'jpg'));
    reply.header('Content-Length', String(st.size));
    return reply.send(createReadStream(abs));
  });

  // 编辑单张照片元数据 / 权限 / 标星 / 封面（仅本人）
  app.patch('/api/v1/photos/:id', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    return guard(reply, () => {
      const row = getPhotoRow(req.params.id);
      if (!row || row.owner_id !== req.user.id) return reply.code(404).send({ error: '照片不存在或无权限' });
      const b = req.body || {};
      const visibility = b.visibility !== undefined ? normalizeVisibility(b.visibility, row.visibility) : row.visibility;
      const note = b.note !== undefined ? String(b.note).slice(0, 300) : row.note;
      const showGps = b.showGpsPublic !== undefined ? (b.showGpsPublic ? 1 : 0) : row.show_gps_public;
      const fav = b.isFavorite !== undefined ? (b.isFavorite ? 1 : 0) : row.is_favorite;
      let lat = b.lat !== undefined ? (b.lat === null || b.lat === '' ? null : Number(b.lat)) : row.lat;
      let lon = b.lon !== undefined ? (b.lon === null || b.lon === '' ? null : Number(b.lon)) : row.lon;
      if ((lat !== null && !Number.isFinite(lat)) || (lon !== null && !Number.isFinite(lon))) throw Object.assign(new Error('经纬度非法'), { statusCode: 400 });
      const takenAtMs = b.takenAtMs !== undefined ? (b.takenAtMs === null ? null : Number(b.takenAtMs)) : row.taken_at_ms;

      tx(() => {
        db.prepare(`UPDATE photos SET visibility=?, note=?, show_gps_public=?, is_favorite=?, lat=?, lon=?, taken_at_ms=?, updated_at_ms=? WHERE id=?`)
          .run(visibility, note, showGps, fav, lat, lon, takenAtMs, Date.now(), row.id);
        if (b.placeId !== undefined) {
          const np = parsePlaceId(b.placeId, { allowEmpty: true });
          const prev = db.prepare('SELECT place_id FROM place_photos WHERE photo_id = ? AND owner_id = ?').all(row.id, req.user.id).map((r) => r.place_id);
          for (const p of prev) if (p !== np) db.prepare('DELETE FROM place_photos WHERE place_id = ? AND photo_id = ? AND owner_id = ?').run(p, row.id, req.user.id);
          if (np) db.prepare('INSERT OR IGNORE INTO place_photos(place_id, photo_id, owner_id, is_cover, created_at_ms) VALUES(?,?,?,0,?)').run(np, row.id, req.user.id, Date.now());
        }
        if (b.isCover === true) {
          const pid = b.placeId !== undefined ? String(b.placeId || '') : (placeIdsOf(row.id)[0] || '');
          if (pid) setPlaceCover(db, req.user.id, pid, row.id);
        }
      });
      const updated = getPhotoRow(row.id);
      return { photo: photoDto(updated, req.user, { placeIds: placeIdsOf(row.id) }) };
    });
  });

  // 批量操作（所有 id 必须属于本人，任一无权限整批回滚零部分写入）
  app.post('/api/v1/photos/batch', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    return guard(reply, () => {
      const b = req.body || {};
      const action = String(b.action || '');
      const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map((x) => String(x || '').trim()).filter(Boolean))];
      if (!ids.length || ids.length > 200) throw Object.assign(new Error('ids 需为 1~200 个照片 id'), { statusCode: 400 });

      const placeId = b.placeId !== undefined ? parsePlaceId(b.placeId, { allowEmpty: action !== 'link-place' }) : '';
      const vis = b.visibility !== undefined ? normalizeVisibility(b.visibility) : null;
      const albumId = b.albumId ? String(b.albumId).trim() : '';

      tx(() => {
        for (const id of ids) {
          const r = db.prepare('SELECT id, owner_id FROM photos WHERE id = ?').get(id);
          if (!r || r.owner_id !== req.user.id) throw Object.assign(new Error('照片不存在或无权限'), { statusCode: 404 });
        }
        const now = Date.now();
        if (albumId && (action === 'add-to-album' || action === 'remove-from-album')) {
          const a = getAlbumRow(albumId);
          if (!a || a.owner_id !== req.user.id) throw Object.assign(new Error('目标相册不存在或无权限'), { statusCode: 404 });
        }

        if (action === 'link-place') {
          const ins = db.prepare('INSERT OR IGNORE INTO place_photos(place_id, photo_id, owner_id, is_cover, created_at_ms) VALUES(?,?,?,0,?)');
          for (const id of ids) ins.run(placeId, id, req.user.id, now);
        } else if (action === 'unlink-place') {
          db.prepare(`DELETE FROM place_photos WHERE owner_id = ? AND photo_id IN (${ids.map(() => '?').join(',')})${placeId ? ' AND place_id = ?' : ''}`)
            .run(req.user.id, ...ids, ...(placeId ? [placeId] : []));
        } else if (action === 'set-visibility') {
          if (!vis) throw Object.assign(new Error('缺少 visibility'), { statusCode: 400 });
          const st = db.prepare('UPDATE photos SET visibility = ?, updated_at_ms = ? WHERE id = ?');
          for (const id of ids) st.run(vis, now, id);
        } else if (action === 'favorite' || action === 'unfavorite') {
          const st = db.prepare('UPDATE photos SET is_favorite = ?, updated_at_ms = ? WHERE id = ?');
          for (const id of ids) st.run(action === 'favorite' ? 1 : 0, now, id);
        } else if (action === 'add-to-album') {
          const maxPosRow = db.prepare('SELECT COALESCE(MAX(position), 0) AS m FROM album_items WHERE album_id = ?').get(albumId);
          let pos = Number(maxPosRow.m || 0);
          const ins = db.prepare('INSERT OR IGNORE INTO album_items(album_id, photo_id, position, added_at_ms) VALUES(?,?,?,?)');
          for (const id of ids) { pos += 1; ins.run(albumId, id, pos, now); }
          touchAlbumStmt(db).run(now, albumId);
        } else if (action === 'remove-from-album') {
          if (!albumId) throw Object.assign(new Error('缺少 albumId'), { statusCode: 400 });
          const del = db.prepare('DELETE FROM album_items WHERE album_id = ? AND photo_id = ?');
          for (const id of ids) del.run(albumId, id);
          touchAlbumStmt(db).run(now, albumId);
        } else if (action === 'delete') {
          const st = db.prepare('UPDATE photos SET deleted_at = ?, updated_at_ms = ? WHERE id = ? AND owner_id = ?');
          for (const id of ids) st.run(now, now, id, req.user.id);
        } else if (action === 'restore') {
          const st = db.prepare('UPDATE photos SET deleted_at = NULL, updated_at_ms = ? WHERE id = ? AND owner_id = ?');
          for (const id of ids) st.run(now, id, req.user.id);
        } else if (action === 'purge') {
          const st = db.prepare('DELETE FROM photos WHERE id = ? AND owner_id = ? AND deleted_at IS NOT NULL');
          for (const id of ids) st.run(id, req.user.id);
        } else {
          throw Object.assign(new Error('不支持的批量操作 action'), { statusCode: 400 });
        }
      });
      return { ok: true, updated: ids.length, action };
    });
  });

  // 删除单张照片（软删进回收站，恢复时原相册与点位挂点关系自动恢复）
  app.delete('/api/v1/photos/:id', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const now = Date.now();
    const r = db.prepare('UPDATE photos SET deleted_at = ?, updated_at_ms = ? WHERE id = ? AND owner_id = ? AND deleted_at IS NULL').run(now, now, req.params.id, req.user.id);
    if (!r.changes) return reply.code(404).send({ error: '照片不存在或无权限' });
    return { ok: true, deletedAt: now };
  });
}

export { MIME_EXT_OK };
