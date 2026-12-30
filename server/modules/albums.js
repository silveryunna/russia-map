// 相册与媒体路由：
// - 可见性三态（014 起）：private（仅本人）/ team（登录团员可读）/ public（所有人，须显式指定）；默认 private。
//   组合规则取相册与照片更严格一级：非本人访问需相册可读且照片自身级别满足（游客仅 public 照片；团员可读 public/team 照片）。
// - PATCH/DELETE 相册与照片仅限本人（admin 不读他人 private 相册正文）。
// - 公开响应 GPS 剥离：仅本人或照片显式 show_gps_public=1 才下发 lat/lon；公开默认不带精确坐标。
// - 图片读取走 /api/v1/media/:id/raw?kind=&exp=&sig= HMAC 限时签名（签名先于查库校验；响应 Cache-Control 防缓存泄露）。
import { randomUUID, createHash } from 'node:crypto';
import { existsSync, statSync, createReadStream } from 'node:fs';
import { z } from 'zod';
import { AlbumVisibilitySchema } from '../../src/domain/contracts/api.js';
import { requireUser } from '../plugins/auth.js';
import { parseZod } from './auth.js';
import { storeJpegFile, absMediaPath, isJpegBuffer } from './media-store.js';

const AlbumCreateSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1, '相册标题不能为空').max(80, '相册标题最长 80 字'),
  visibility: AlbumVisibilitySchema.optional().default('private'),
});
const AlbumPatchSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  visibility: AlbumVisibilitySchema.optional(),
  coverMediaId: z.string().max(80).nullable().optional(),
});

const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
function parsePlaceIdInput(raw) {
  if (raw === undefined || raw === null || raw === '') return '';
  const v = String(raw).trim();
  return PLACE_ID_RE.test(v) ? v : null;
}
// 相册对 viewer 是否可读（private 仅本人；team 需登录成员；public 所有人）
function albumReadableBy(row, viewer) {
  if (viewer && viewer.id === row.owner_id) return true;
  if (row.visibility === 'public') return true;
  return !!(viewer && row.visibility === 'team');
}
// 非本人对某相册内照片可见性的 SQL 条件（调用前已确保相册对 viewer 可读）
function photoWhereForViewer(viewer, albumVis) {
  if (viewer) return "visibility IN ('public', 'team')";
  return albumVis === 'public' ? "visibility = 'public'" : '1 = 0';
}
function photoReadableBy(photoVis, albumVis, viewer) {
  if (albumVis === 'private') return false;
  if (viewer) return photoVis === 'public' || photoVis === 'team';
  return albumVis === 'public' && photoVis === 'public';
}
// 非公开资源签名 TTL 缩短为 10 分钟（公开 30 分钟），收敛改权限后的旧链接可用窗口
function signThumb(signer, id, isPub) { return signer.url(id, 'thumb', isPub ? 1800 : 600); }
function signFull(signer, id, isPub) { return signer.url(id, 'full', isPub ? 1800 : 600); }

function albumSummary(row, viewer, db, signer) {
  const isMine = !!(viewer && viewer.id === row.owner_id);
  const pWhere = isMine ? '' : ' AND ' + photoWhereForViewer(viewer, row.visibility);
  const cnt = Number(db.prepare('SELECT COUNT(*) AS c FROM media WHERE album_id = ?' + pWhere).get(row.id).c || 0);
  let coverId = null, coverPub = false;
  if (row.cover_media_id) {
    const cov = db.prepare('SELECT id, visibility FROM media WHERE id = ? AND album_id = ?').get(row.cover_media_id, row.id);
    if (cov && (isMine || photoReadableBy(cov.visibility, row.visibility, viewer))) {
      coverId = cov.id;
      coverPub = row.visibility === 'public' && cov.visibility === 'public';
    }
  }
  if (!coverId && cnt > 0) {
    const first = db.prepare('SELECT id, visibility FROM media WHERE album_id = ?' + pWhere + ' ORDER BY COALESCE(taken_at_ms, created_at_ms) ASC LIMIT 1').get(row.id);
    if (first) { coverId = first.id; coverPub = row.visibility === 'public' && first.visibility === 'public'; }
  }
  return {
    id: row.id,
    title: row.title,
    visibility: row.visibility,
    mine: isMine,
    author: row.author_display || row.author_username || '',
    count: cnt,
    coverThumbUrl: coverId ? signThumb(signer, coverId, coverPub) : null,
    createdAtMs: row.created_at_ms,
    updatedAtMs: row.updated_at_ms,
  };
}

export function mediaDto(m, viewer, signer) {
  const isMine = !!(viewer && viewer.id === m.owner_id);
  return {
    id: m.id,
    albumId: m.album_id,
    note: m.note,
    takenAtMs: m.taken_at_ms,
    width: m.width,
    height: m.height,
    origin: m.origin,
    placeId: m.place_id || '',
    lat: isMine || m.show_gps_public ? m.lat : null,
    lon: isMine || m.show_gps_public ? m.lon : null,
    thumbUrl: signThumb(signer, m.id, m.visibility === 'public'),
    fullUrl: signFull(signer, m.id, m.visibility === 'public'),
    ...(isMine ? { visibility: m.visibility, showGpsPublic: !!m.show_gps_public } : {}),
  };
}

export function registerAlbumRoutes(app, { db, tx, mediaDir, signer, immichCtx, blobStore }) {
  const getAlbumRow = (id) => db.prepare(`
    SELECT a.*, u.display AS author_display, u.username AS author_username
    FROM albums a JOIN users u ON u.id = a.owner_id WHERE a.id = ?
  `).get(id);
  const touchAlbum = (id) => db.prepare('UPDATE albums SET updated_at_ms = ? WHERE id = ?').run(Date.now(), id);

  app.get('/api/v1/albums', async (req, reply) => {
    const scope = String(req.query?.scope || '');
    let rows;
    if (scope === 'mine') {
      if (!requireUser(req, reply)) return;
      rows = db.prepare(`
        SELECT a.*, u.display AS author_display, u.username AS author_username
        FROM albums a JOIN users u ON u.id = a.owner_id
        WHERE a.owner_id = ? ORDER BY a.updated_at_ms DESC LIMIT 200
      `).all(req.user.id);
    } else if (scope === 'public') {
      rows = db.prepare(`
        SELECT a.*, u.display AS author_display, u.username AS author_username
        FROM albums a JOIN users u ON u.id = a.owner_id
        WHERE a.visibility = 'public' ORDER BY a.updated_at_ms DESC LIMIT 200
      `).all();
    } else if (req.user) {
      rows = db.prepare(`
        SELECT a.*, u.display AS author_display, u.username AS author_username
        FROM albums a JOIN users u ON u.id = a.owner_id
        WHERE a.owner_id = ? OR a.visibility IN ('public', 'team')
        ORDER BY CASE WHEN a.owner_id = ? THEN 0 ELSE 1 END, a.updated_at_ms DESC LIMIT 200
      `).all(req.user.id, req.user.id);
    } else {
      rows = db.prepare(`
        SELECT a.*, u.display AS author_display, u.username AS author_username
        FROM albums a JOIN users u ON u.id = a.owner_id
        WHERE a.visibility = 'public' ORDER BY a.updated_at_ms DESC LIMIT 200
      `).all();
    }
    return { albums: rows.map((r) => albumSummary(r, req.user, db, signer)) };
  });

  app.post('/api/v1/albums', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const body = parseZod(AlbumCreateSchema, req.body, reply);
    if (!body) return;
    const id = body.id || randomUUID();
    const existing = db.prepare('SELECT * FROM albums WHERE id = ?').get(id);
    if (existing) {
      if (existing.owner_id === req.user.id) return { album: albumSummary(getAlbumRow(id), req.user, db, signer), duplicate: true };
      return reply.code(409).send({ error: '相册 id 冲突，请重试' });
    }
    const now = Date.now();
    db.prepare('INSERT INTO albums(id, owner_id, title, visibility, created_at_ms, updated_at_ms) VALUES(?,?,?,?,?,?)')
      .run(id, req.user.id, body.title, body.visibility, now, now);
    return reply.code(201).send({ album: albumSummary(getAlbumRow(id), req.user, db, signer) });
  });

  app.get('/api/v1/albums/:id', async (req, reply) => {
    const a = getAlbumRow(req.params.id);
    if (!a) return reply.code(404).send({ error: '相册不存在' });
    const isMine = !!(req.user && req.user.id === a.owner_id);
    if (!albumReadableBy(a, req.user)) return reply.code(404).send({ error: '相册不存在' });
    const pWhere = isMine ? '' : ' AND ' + photoWhereForViewer(req.user, a.visibility);
    const photos = db.prepare('SELECT * FROM media WHERE album_id = ?' + pWhere + ' ORDER BY COALESCE(taken_at_ms, created_at_ms) DESC, created_at_ms DESC').all(a.id);
    return {
      album: { ...albumSummary(a, req.user, db, signer), coverMediaId: a.cover_media_id || null },
      photos: photos.map((m) => mediaDto(m, req.user, signer)),
    };
  });

  app.patch('/api/v1/albums/:id', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const body = parseZod(AlbumPatchSchema, req.body, reply);
    if (!body) return;
    const a = db.prepare('SELECT * FROM albums WHERE id = ?').get(req.params.id);
    if (!a || a.owner_id !== req.user.id) return reply.code(404).send({ error: '相册不存在或无权限' });
    if (body.coverMediaId !== undefined && body.coverMediaId !== null) {
      const m = db.prepare('SELECT id FROM media WHERE id = ? AND album_id = ?').get(body.coverMediaId, a.id);
      if (!m) return reply.code(400).send({ error: '封面照片不在该相册内' });
    }
    const title = body.title !== undefined ? body.title : a.title;
    const vis = body.visibility ?? a.visibility;
    const cov = body.coverMediaId !== undefined ? body.coverMediaId : a.cover_media_id;
    db.prepare('UPDATE albums SET title = ?, visibility = ?, cover_media_id = ?, updated_at_ms = ? WHERE id = ?')
      .run(title, vis, cov, Date.now(), a.id);
    return { album: albumSummary(getAlbumRow(a.id), req.user, db, signer) };
  });

  app.delete('/api/v1/albums/:id', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const a = db.prepare('SELECT id FROM albums WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
    if (!a) return reply.code(404).send({ error: '相册不存在或无权限' });
    const paths = tx(() => {
      const rels = db.prepare('SELECT thumb_path, full_path FROM media WHERE album_id = ?').all(a.id)
        .flatMap((r) => [r.thumb_path, r.full_path]);
      db.prepare('DELETE FROM albums WHERE id = ?').run(a.id);
      if (blobStore) blobStore.release(rels);
      return rels;
    });
    return { ok: true, releasedCount: paths.length };
  });

  // 单张照片上传（同一 multipart 携带 thumb 与 full 两个文件 + 字段；sha256 去重与客户端幂等键）
  app.post('/api/v1/albums/:id/photos', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const album = db.prepare('SELECT * FROM albums WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
    if (!album) return reply.code(404).send({ error: '相册不存在或无上传权限' });
    if (typeof req.parts !== 'function') return reply.code(500).send({ error: 'multipart 解析器未就绪' });

    const fields = {};
    let thumbBuf = null;
    let fullBuf = null;
    try {
      for await (const part of req.parts()) {
        if (part.type === 'file') {
          const chunks = [];
          for await (const chunk of part.file) chunks.push(chunk);
          const buf = Buffer.concat(chunks);
          if (part.file.truncated) return reply.code(413).send({ error: '上传文件超过大小限制' });
          if (part.fieldname === 'thumb') thumbBuf = buf;
          else if (part.fieldname === 'full') fullBuf = buf;
        } else {
          fields[part.fieldname] = String(part.value ?? '').slice(0, 300);
        }
      }
    } catch (e) {
      return reply.code(e.statusCode === 413 ? 413 : 400).send({ error: e.statusCode === 413 ? '上传文件过大' : '上传表单解析失败' });
    }

    if (!fullBuf) return reply.code(400).send({ error: '缺少 full 原图文件字段' });
    const sha = createHash('sha256').update(fullBuf).digest('hex');

    // 相册内同内容去重：同一张图重复上传直接返回已有照片（磁盘与记录都不重复）
    const dup = db.prepare("SELECT * FROM media WHERE album_id = ? AND origin = 'upload' AND sha256 = ?").get(album.id, sha);
    if (dup) {
      return { media: mediaDto(dup, req.user, signer), duplicate: true };
    }

    const clientId = fields.clientId || '';
    if (clientId) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clientId)) return reply.code(400).send({ error: 'clientId 需为 UUID' });
      const existById = db.prepare('SELECT * FROM media WHERE id = ?').get(clientId);
      if (existById) {
        if (existById.owner_id === req.user.id && existById.album_id === album.id) return { media: mediaDto(existById, req.user, signer), duplicate: true };
        return reply.code(409).send({ error: '照片 id 冲突，请重试' });
      }
    }

    let lat = null, lon = null;
    if (fields.lat !== undefined && fields.lat !== '' && fields.lon !== undefined && fields.lon !== '') {
      const la = Number(fields.lat), lo = Number(fields.lon);
      if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) {
        return reply.code(400).send({ error: '经纬度超出合法范围' });
      }
      lat = la; lon = lo;
    }
    const takenAtMs = fields.takenAtMs && /^\d{9,15}$/.test(fields.takenAtMs) ? Number(fields.takenAtMs) : null;
    const width = fields.width && /^\d{1,6}$/.test(fields.width) ? Number(fields.width) : 0;
    const height = fields.height && /^\d{1,6}$/.test(fields.height) ? Number(fields.height) : 0;
    const note = String(fields.note || '').slice(0, 300);
    const visRaw = fields.visibility === undefined || fields.visibility === '' ? 'private' : fields.visibility;
    if (!['private', 'team', 'public'].includes(visRaw)) return reply.code(400).send({ error: 'visibility 需为 private / team / public' });
    const vis = visRaw;
    const placeId = parsePlaceIdInput(fields.placeId);
    if (placeId === null) return reply.code(400).send({ error: 'placeId 格式非法' });
    const showGps = fields.showGpsPublic === '1' || fields.showGpsPublic === 'true' ? 1 : 0;

    let tFile, fFile;
    try {
      fFile = storeJpegFile({ mediaDir, buf: fullBuf, maxBytes: 12 * 1024 * 1024 });
      tFile = thumbBuf ? storeJpegFile({ mediaDir, buf: thumbBuf, maxBytes: 2 * 1024 * 1024 }) : fFile;
    } catch (e) {
      return reply.code(e.statusCode || 400).send({ error: e.message });
    }

    const id = clientId || randomUUID();
    const now = Date.now();
    db.prepare(`
      INSERT INTO media(id, album_id, owner_id, origin, origin_ref, sha256, thumb_path, full_path, byte_size, width, height, taken_at_ms, lat, lon, show_gps_public, visibility, place_id, note, created_at_ms)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      id, album.id, req.user.id, 'upload', '', fFile.sha256, tFile.relPath, fFile.relPath,
      fFile.size, width, height, takenAtMs, lat, lon, showGps, vis, placeId, note, now,
    );
    if (blobStore) blobStore.retain([tFile.relPath, fFile.relPath]); // 新引用取消任何待回收标记
    db.prepare('UPDATE albums SET cover_media_id = COALESCE(cover_media_id, ?), updated_at_ms = ? WHERE id = ?').run(id, now, album.id);

    const row = db.prepare('SELECT * FROM media WHERE id = ?').get(id);
    return reply.code(201).send({ media: mediaDto(row, req.user, signer), duplicate: false });
  });

  // 批量挂点：仅本人照片可挂/解挂（placeId 为 '' 时清除挂点），任一无权限整批回滚零部分写入
  app.post('/api/v1/media/place-link', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const b = req.body || {};
    const rawIds = Array.isArray(b.mediaIds) ? b.mediaIds : [];
    const ids = [...new Set(rawIds.map((x) => String(x || '')).filter(Boolean))];
    if (!ids.length || ids.length > 200) return reply.code(400).send({ error: 'mediaIds 需为 1~200 个照片 id' });
    const placeId = parsePlaceIdInput(b.placeId);
    if (placeId === null) return reply.code(400).send({ error: 'placeId 格式非法' });
    try {
      tx(() => {
        for (const mid of ids) {
          const m = db.prepare('SELECT id, owner_id FROM media WHERE id = ?').get(mid);
          if (!m || m.owner_id !== req.user.id) throw Object.assign(new Error('照片不存在或无权限'), { statusCode: 404 });
        }
        const stmt = db.prepare('UPDATE media SET place_id = ? WHERE id = ?');
        for (const mid of ids) stmt.run(placeId, mid);
        db.prepare('UPDATE albums SET updated_at_ms = ? WHERE id IN (SELECT DISTINCT album_id FROM media WHERE place_id = ? AND owner_id = ?)')
          .run(Date.now(), placeId, req.user.id);
      });
    } catch (e) {
      return reply.code(e.statusCode || 500).send({ error: e.message || '批量挂点失败' });
    }
    return { ok: true, updated: ids.length, placeId };
  });

  // 批量点位封面：本人上传且挂到该点的照片优先（本人私有照片也只发给本人）；否则取双重 public 照片；均无则不返回该项
  app.get('/api/v1/media/place-covers', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const rawIds = Array.isArray(req.query?.ids) ? req.query.ids.join(',') : String(req.query?.ids || '');
    const ids = [...new Set(rawIds.split(',').map((x) => x.trim()).filter((x) => PLACE_ID_RE.test(x)))].slice(0, 50);
    const covers = {};
    const uid = req.user ? req.user.id : null;
    for (const pid of ids) {
      let row = null;
      if (uid) {
        row = db.prepare(`
          SELECT m.id, m.visibility AS mvis, a.visibility AS avis, 1 AS mine
          FROM media m JOIN albums a ON a.id = m.album_id
          WHERE m.place_id = ? AND m.owner_id = ?
          ORDER BY COALESCE(m.taken_at_ms, m.created_at_ms) DESC, m.created_at_ms DESC LIMIT 1
        `).get(pid, uid);
      }
      if (!row) {
        row = db.prepare(`
          SELECT m.id, m.visibility AS mvis, a.visibility AS avis, 0 AS mine
          FROM media m JOIN albums a ON a.id = m.album_id
          WHERE m.place_id = ? AND m.visibility = 'public' AND a.visibility = 'public'
          ORDER BY COALESCE(m.taken_at_ms, m.created_at_ms) DESC, m.created_at_ms DESC LIMIT 1
        `).get(pid);
      }
      if (row) covers[pid] = { thumbUrl: signThumb(signer, row.id, row.mvis === 'public' && row.avis === 'public'), photoId: row.id, mine: !!row.mine };
    }
    return { covers };
  });

  app.patch('/api/v1/media/:id', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const m = db.prepare('SELECT * FROM media WHERE id = ?').get(req.params.id);
    if (!m || m.owner_id !== req.user.id) return reply.code(404).send({ error: '照片不存在或无权限' });
    const b = req.body || {};
    let { lat, lon, taken_at_ms, note, visibility, show_gps_public, album_id, place_id } = {
      lat: m.lat, lon: m.lon, taken_at_ms: m.taken_at_ms, note: m.note,
      visibility: m.visibility, show_gps_public: m.show_gps_public, album_id: m.album_id, place_id: m.place_id || '',
    };
    if (b.placeId !== undefined) {
      const np = parsePlaceIdInput(b.placeId);
      if (np === null) return reply.code(400).send({ error: 'placeId 格式非法' });
      place_id = np;
    }
    if (b.lat !== undefined || b.lon !== undefined) {
      if (b.lat === null || b.lon === null || b.lat === '' || b.lon === '') { lat = null; lon = null; }
      else {
        const la = Number(b.lat), lo = Number(b.lon);
        if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return reply.code(400).send({ error: '经纬度超出合法范围' });
        lat = la; lon = lo;
      }
    }
    if (b.note !== undefined) note = String(b.note).slice(0, 300);
    if (b.visibility !== undefined) {
      if (!['public', 'team', 'private'].includes(b.visibility)) return reply.code(400).send({ error: 'visibility 非法' });
      visibility = b.visibility;
    }
    if (b.showGpsPublic !== undefined) show_gps_public = b.showGpsPublic ? 1 : 0;
    if (b.takenAtMs !== undefined) taken_at_ms = (b.takenAtMs === null ? null : (Number.isInteger(Number(b.takenAtMs)) ? Number(b.takenAtMs) : taken_at_ms));
    if (b.albumId !== undefined && b.albumId !== m.album_id) {
      const target = db.prepare('SELECT id FROM albums WHERE id = ? AND owner_id = ?').get(String(b.albumId), req.user.id);
      if (!target) return reply.code(404).send({ error: '目标相册不存在或无权限' });
      album_id = target.id;
    }
    db.prepare(`UPDATE media SET lat=?, lon=?, note=?, visibility=?, show_gps_public=?, taken_at_ms=?, album_id=?, place_id=? WHERE id=?`)
      .run(lat, lon, note, visibility, show_gps_public, taken_at_ms, album_id, place_id, m.id);
    touchAlbum(album_id);
    const updated = db.prepare('SELECT * FROM media WHERE id = ?').get(m.id);
    return { media: mediaDto(updated, req.user, signer) };
  });

  app.delete('/api/v1/media/:id', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const m = db.prepare('SELECT * FROM media WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
    if (!m) return reply.code(404).send({ error: '照片不存在或无权限' });
    const paths = [m.thumb_path, m.full_path];
    tx(() => {
      db.prepare('DELETE FROM media WHERE id = ?').run(m.id);
      const a = db.prepare('SELECT cover_media_id FROM albums WHERE id = ?').get(m.album_id);
      if (a && a.cover_media_id === m.id) {
        const next = db.prepare('SELECT id FROM media WHERE album_id = ? LIMIT 1').get(m.album_id);
        db.prepare('UPDATE albums SET cover_media_id = ? WHERE id = ?').run(next ? next.id : null, m.album_id);
      }
      if (blobStore) blobStore.release(paths); // 纯 SQL 登记，满 24h 宽限期才物理回收
      touchAlbum(m.album_id);
    });
    return { ok: true, releasedCount: paths.length };
  });

  // 签名 URL 读取图片（无需登录头：签名即凭证，30 分钟过期；私有图 no-store 防浏览器共享缓存泄露）
  app.get('/api/v1/media/:id/raw', async (req, reply) => {
    const kind = req.query?.kind === 'full' ? 'full' : (req.query?.kind === 'thumb' ? 'thumb' : '');
    if (!signer.verify(req.params.id, kind, req.query?.exp, req.query?.sig)) {
      return reply.code(403).send({ error: '图片链接签名无效或已过期' });
    }
    const m = db.prepare('SELECT * FROM media WHERE id = ?').get(req.params.id);
    if (!m) return reply.code(404).send({ error: '照片不存在' });

    let rel = kind === 'thumb' ? m.thumb_path : (m.full_path || '');
    // Immich 未缓存 full 时：尝试实时拉一次 preview 落盘缓存；NAS 离线则回退已缓存缩略图，绝不白图
    if (kind === 'full' && !rel && m.origin === 'immich' && m.origin_ref && immichCtx) {
      try {
        const r = await immichCtx.apiCall(`/api/assets/${encodeURIComponent(m.origin_ref)}/thumbnail?size=preview`, { binary: true, maxBytes: 12 * 1024 * 1024, timeoutMs: 20000 });
        if (isJpegBuffer(r.buf)) {
          const f = storeJpegFile({ mediaDir, buf: r.buf, maxBytes: 12 * 1024 * 1024 });
          db.prepare('UPDATE media SET full_path = ? WHERE id = ?').run(f.relPath, m.id);
          if (blobStore) blobStore.retain([f.relPath]);
          rel = f.relPath;
        }
      } catch { /* NAS 断开：回退 thumb_path */ }
      if (!rel) rel = m.thumb_path;
    }

    const abs = absMediaPath(mediaDir, rel);
    if (!abs || !existsSync(abs)) return reply.code(404).send({ error: '图片文件不存在' });
    const st = statSync(abs);
    reply.header('Content-Type', 'image/jpeg');
    reply.header('Cache-Control', 'private, no-store');
    reply.header('Content-Length', String(st.size));
    return reply.send(createReadStream(abs));
  });
}
