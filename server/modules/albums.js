// V2 相册合集路由（相册只是「收纳照片的合集」，不拥有照片生命周期）
// 权限口径（Q3=A）：
//  - 相册自身 visibility 决定「合集入口出现在谁的列表里」（本人全部、public 所有人、team 登录成员）；
//  - 相册详情里的照片列表只看照片自身 visibility（photoListWhere），与单图读取权限完全等价；
//  - 只有本人能改/删自己的相册、往自己的相册加自己的照片；删除相册只解除 album_items 关联，绝不删除照片。
import { randomUUID } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { requireUser } from '../plugins/auth.js';
import { VISIBILITIES, normalizeVisibility, photoListWhere, decoratePhotoList, albumReadableBy, groupPhotoDrafts } from './photo-service.js';

function getAlbumRow(db, id) {
  return db.prepare('SELECT a.*, u.display AS author_display, u.username AS author_username FROM albums a JOIN users u ON u.id = a.owner_id WHERE a.id = ?').get(String(id || ''));
}

function albumSummary(db, row, viewer) {
  const isMine = !!(viewer && row.owner_id === viewer.id);
  const vw = photoListWhere(viewer, 'p');
  const cnt = Number(db.prepare(`SELECT COUNT(*) AS c FROM album_items ai JOIN photos p ON p.id = ai.photo_id WHERE ai.album_id = ? AND ${vw.sql}`).get(row.id, ...vw.params).c || 0);
  const totalRaw = isMine
    ? Number(db.prepare('SELECT COUNT(*) AS c FROM album_items ai JOIN photos p ON p.id = ai.photo_id WHERE ai.album_id = ? AND p.deleted_at IS NULL').get(row.id).c || 0)
    : cnt;
  const nonPublicCnt = isMine
    ? Number(db.prepare("SELECT COUNT(*) AS c FROM album_items ai JOIN photos p ON p.id = ai.photo_id WHERE ai.album_id = ? AND p.deleted_at IS NULL AND p.visibility != 'public'").get(row.id).c || 0)
    : 0;

  let coverPhotoId = null;
  if (row.cover_photo_id) {
    const cov = db.prepare('SELECT p.id FROM photos p WHERE p.id = ? AND ' + vw.sql).get(row.cover_photo_id, ...vw.params);
    if (cov) {
      const inAlbum = db.prepare('SELECT 1 AS ok FROM album_items WHERE album_id = ? AND photo_id = ?').get(row.id, cov.id);
      if (inAlbum) coverPhotoId = cov.id;
    }
  }
  if (!coverPhotoId && cnt > 0) {
    const first = db.prepare(`SELECT p.id FROM album_items ai JOIN photos p ON p.id = ai.photo_id WHERE ai.album_id = ? AND ${vw.sql} ORDER BY COALESCE(p.taken_at_ms, p.created_at_ms) ASC, ai.position ASC LIMIT 1`).get(row.id, ...vw.params);
    if (first) coverPhotoId = first.id;
  }

  return {
    id: row.id,
    title: row.title,
    description: row.description || '',
    visibility: row.visibility,
    mine: isMine,
    author: row.author_display || row.author_username || '',
    count: isMine ? totalRaw : cnt,
    ...(isMine && nonPublicCnt > 0 ? { hiddenCount: nonPublicCnt } : {}),
    coverPhotoId,
    coverThumbUrl: coverPhotoId ? `/api/v1/photos/${encodeURIComponent(coverPhotoId)}/image?size=thumb` : null,
    sortMode: row.sort_mode || 'manual',
    createdAtMs: row.created_at_ms,
    updatedAtMs: row.updated_at_ms,
  };
}

function findAlbumItemsForViewer(db, albumId, viewer, sortMode = 'manual') {
  const vw = photoListWhere(viewer, 'p');
  const order = sortMode === 'taken'
    ? 'ORDER BY COALESCE(p.taken_at_ms, p.created_at_ms) ASC, ai.position ASC, ai.added_at_ms ASC'
    : 'ORDER BY ai.position ASC, ai.added_at_ms ASC';
  return db.prepare(`
    SELECT p.* FROM album_items ai JOIN photos p ON p.id = ai.photo_id
    WHERE ai.album_id = ? AND ${vw.sql}
    ${order} LIMIT 2000
  `).all(albumId, ...vw.params);
}

function defaultPointsCityMap() {
  const candidates = [
    new URL('../../data/points.json', import.meta.url),
    new URL('../../public/data/points.json', import.meta.url),
  ];
  for (const u of candidates) {
    try {
      if (existsSync(u)) {
        const raw = JSON.parse(readFileSync(u, 'utf8'));
        const arr = Array.isArray(raw) ? raw : (raw.points || []);
        return new Map(arr.map((p) => [p.id, p.city || '']));
      }
    } catch { /* 尝试下一候选 */ }
  }
  return new Map();
}

export function registerAlbumRoutes(app, { db, tx }) {
  app.get('/api/v1/albums', async (req, reply) => {
    const scope = String(req.query?.scope || '');
    let rows;
    if (scope === 'mine') {
      if (!requireUser(req, reply)) return;
      rows = db.prepare(`
        SELECT a.*, u.display AS author_display, u.username AS author_username FROM albums a JOIN users u ON u.id = a.owner_id
        WHERE a.owner_id = ? ORDER BY a.updated_at_ms DESC LIMIT 200
      `).all(req.user.id);
    } else if (scope === 'public') {
      rows = db.prepare(`
        SELECT a.*, u.display AS author_display, u.username AS author_username FROM albums a JOIN users u ON u.id = a.owner_id
        WHERE a.visibility = 'public' ORDER BY a.updated_at_ms DESC LIMIT 200
      `).all();
    } else if (req.user) {
      rows = db.prepare(`
        SELECT a.*, u.display AS author_display, u.username AS author_username FROM albums a JOIN users u ON u.id = a.owner_id
        WHERE a.owner_id = ? OR a.visibility IN ('public', 'team')
        ORDER BY CASE WHEN a.owner_id = ? THEN 0 ELSE 1 END, a.updated_at_ms DESC LIMIT 200
      `).all(req.user.id, req.user.id);
    } else {
      rows = db.prepare(`
        SELECT a.*, u.display AS author_display, u.username AS author_username FROM albums a JOIN users u ON u.id = a.owner_id
        WHERE a.visibility = 'public' ORDER BY a.updated_at_ms DESC LIMIT 200
      `).all();
    }
    return { albums: rows.map((r) => albumSummary(db, r, req.user)) };
  });

  app.post('/api/v1/albums', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    try {
      const b = req.body || {};
      const title = String(b.title || '').trim();
      if (!title || title.length > 80) return reply.code(400).send({ error: '相册标题需为 1–80 字' });
      const visibility = normalizeVisibility(b.visibility, 'private');
      const sortMode = b.sortMode === 'taken' ? 'taken' : 'manual';
      const id = b.id ? String(b.id) : randomUUID();
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) return reply.code(400).send({ error: '相册 id 格式非法' });
      const existing = getAlbumRow(db, id);
      if (existing) {
        if (existing.owner_id === req.user.id) return { album: albumSummary(db, getAlbumRow(db, id), req.user), duplicate: true };
        return reply.code(409).send({ error: '相册 id 冲突' });
      }
      const now = Date.now();
      tx(() => {
        db.prepare('INSERT INTO albums(id, owner_id, title, description, visibility, sort_mode, created_at_ms, updated_at_ms) VALUES(?,?,?,?,?,?,?,?)')
          .run(id, req.user.id, title, String(b.description || '').slice(0, 200), visibility, sortMode, now, now);
        const photoIds = Array.isArray(b.photoIds) ? [...new Set(b.photoIds.map(String))].slice(0, 2000) : [];
        let pos = 0;
        for (const pid of photoIds) {
          const p = db.prepare('SELECT id, owner_id, deleted_at FROM photos WHERE id = ?').get(pid);
          if (!p || p.owner_id !== req.user.id || p.deleted_at) continue;
          pos += 1;
          db.prepare('INSERT OR IGNORE INTO album_items(album_id, photo_id, position, added_at_ms) VALUES(?,?,?,?)').run(id, pid, pos, now);
        }
      });
      return reply.code(201).send({ album: albumSummary(db, getAlbumRow(db, id), req.user), duplicate: false });
    } catch (e) {
      return reply.code(e.statusCode || 500).send({ error: e.message || '创建相册失败' });
    }
  });

  app.get('/api/v1/albums/:id', async (req, reply) => {
    const a = getAlbumRow(db, req.params.id);
    if (!albumReadableBy(a, req.user)) return reply.code(404).send({ error: '相册不存在' });
    const rows = findAlbumItemsForViewer(db, a.id, req.user, a.sort_mode);
    return { album: { ...albumSummary(db, a, req.user), coverPhotoId: a.cover_photo_id || null }, photos: decoratePhotoList(rows, req.user, db) };
  });

  app.patch('/api/v1/albums/:id', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    try {
      const a = getAlbumRow(db, req.params.id);
      if (!a || a.owner_id !== req.user.id) return reply.code(404).send({ error: '相册不存在或无权限' });
      const b = req.body || {};
      const title = b.title !== undefined ? String(b.title).trim() : a.title;
      if (!title || title.length > 80) return reply.code(400).send({ error: '相册标题需为 1–80 字' });
      const description = b.description !== undefined ? String(b.description).slice(0, 200) : (a.description || '');
      const visibility = b.visibility !== undefined ? normalizeVisibility(b.visibility, a.visibility) : a.visibility;
      const sortMode = b.sortMode !== undefined ? (b.sortMode === 'taken' ? 'taken' : 'manual') : (a.sort_mode || 'manual');
      let coverPhotoId = b.coverPhotoId !== undefined ? (b.coverPhotoId || null) : a.cover_photo_id;
      if (coverPhotoId) {
        const inA = db.prepare('SELECT 1 AS ok FROM album_items WHERE album_id = ? AND photo_id = ?').get(a.id, coverPhotoId);
        if (!inA) return reply.code(400).send({ error: '封面照片不在该相册内' });
      }
      db.prepare('UPDATE albums SET title=?, description=?, visibility=?, sort_mode=?, cover_photo_id=?, updated_at_ms=? WHERE id=?')
        .run(title, description, visibility, sortMode, coverPhotoId, Date.now(), a.id);
      return { album: albumSummary(db, getAlbumRow(db, a.id), req.user) };
    } catch (e) {
      return reply.code(e.statusCode || 500).send({ error: e.message || '更新相册失败' });
    }
  });

  // 删除相册：只删合集定义并级联删除 album_items 关联行，绝不删除 photos 照片或点位挂图！
  app.delete('/api/v1/albums/:id', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const a = getAlbumRow(db, req.params.id);
    if (!a || a.owner_id !== req.user.id) return reply.code(404).send({ error: '相册不存在或无权限' });
    db.prepare('DELETE FROM albums WHERE id = ?').run(a.id);
    return { ok: true };
  });

  // 往相册添加已有照片（只插关联，零文件拷贝；仅本人相册 + 本人未删照片）
  app.post('/api/v1/albums/:id/items', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const a = getAlbumRow(db, req.params.id);
    if (!a || a.owner_id !== req.user.id) return reply.code(404).send({ error: '相册不存在或无权限' });
    const ids = [...new Set((Array.isArray(req.body?.photoIds) ? req.body.photoIds : []).map(String))].slice(0, 500);
    if (!ids.length) return reply.code(400).send({ error: 'photoIds 不能为空' });
    let added = 0;
    tx(() => {
      let pos = Number(db.prepare('SELECT COALESCE(MAX(position), 0) AS m FROM album_items WHERE album_id = ?').get(a.id).m || 0);
      const now = Date.now();
      const ins = db.prepare('INSERT OR IGNORE INTO album_items(album_id, photo_id, position, added_at_ms) VALUES(?,?,?,?)');
      for (const pid of ids) {
        const p = db.prepare('SELECT id, owner_id, deleted_at FROM photos WHERE id = ?').get(pid);
        if (!p || p.owner_id !== req.user.id || p.deleted_at) continue; // 静默跳过非本人/回收站照片
        pos += 1;
        const r = ins.run(a.id, pid, pos, now);
        if (r.changes) added += 1;
      }
      db.prepare('UPDATE albums SET updated_at_ms = ? WHERE id = ?').run(now, a.id);
    });
    return { ok: true, added };
  });

  // 手动调整相册内照片顺序（传全量有序 photoIds）
  app.post('/api/v1/albums/:id/order', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const a = getAlbumRow(db, req.params.id);
    if (!a || a.owner_id !== req.user.id) return reply.code(404).send({ error: '相册不存在或无权限' });
    const ids = Array.isArray(req.body?.photoIds) ? req.body.photoIds.map(String) : [];
    tx(() => {
      ids.forEach((pid, i) => {
        db.prepare('UPDATE album_items SET position = ? WHERE album_id = ? AND photo_id = ?').run(i + 1, a.id, pid);
      });
      db.prepare("UPDATE albums SET sort_mode = 'manual', updated_at_ms = ? WHERE id = ?").run(Date.now(), a.id);
    });
    return { ok: true };
  });

  // 显式「将相册内全部照片同步为该可见性」（仅作者主动点击调用，绝不静默暗改）
  app.post('/api/v1/albums/:id/sync-visibility', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const a = getAlbumRow(db, req.params.id);
    if (!a || a.owner_id !== req.user.id) return reply.code(404).send({ error: '相册不存在或无权限' });
    const targetVis = normalizeVisibility(req.body?.visibility, a.visibility);
    const now = Date.now();
    const changed = tx(() => {
      const r = db.prepare(`
        UPDATE photos SET visibility = ?, updated_at_ms = ?
        WHERE deleted_at IS NULL AND owner_id = ? AND id IN (SELECT photo_id FROM album_items WHERE album_id = ?)
      `).run(targetVis, now, req.user.id, a.id);
      db.prepare('UPDATE albums SET updated_at_ms = ? WHERE id = ?').run(now, a.id);
      return Number(r.changes || 0);
    });
    return { ok: true, updated: changed, visibility: targetVis };
  });

  // 一键按拍摄日期 + 城市生成「相册草稿候选」（只计算不落库，前端勾选后再调 POST /albums 正式创建）
  app.post('/api/v1/albums/auto-draft', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const rows = db.prepare(`
      SELECT p.id, p.taken_at_ms, p.created_at_ms, p.lat, p.lon,
        (SELECT pp.place_id FROM place_photos pp WHERE pp.photo_id = p.id LIMIT 1) AS place_id
      FROM photos p WHERE p.owner_id = ? AND p.deleted_at IS NULL
      ORDER BY COALESCE(p.taken_at_ms, p.created_at_ms) DESC LIMIT 3000
    `).all(req.user.id);
    const placeCity = defaultPointsCityMap();
    const drafts = groupPhotoDrafts(rows.map((r) => ({ ...r, place_city: r.place_id ? placeCity.get(r.place_id) || '' : '' })), placeCity, []);
    return { drafts: drafts.filter((d) => d.count >= 1).slice(0, 60) };
  });

  // 移出相册（只删关联，不删照片）
  app.delete('/api/v1/albums/:id/items/:photoId', async (req, reply) => {
    if (!requireUser(req, reply)) return;
    const a = getAlbumRow(db, req.params.id);
    if (!a || a.owner_id !== req.user.id) return reply.code(404).send({ error: '相册不存在或无权限' });
    db.prepare('DELETE FROM album_items WHERE album_id = ? AND photo_id = ?').run(a.id, req.params.photoId);
    db.prepare('UPDATE albums SET updated_at_ms = ? WHERE id = ?').run(Date.now(), a.id);
    return { ok: true };
  });
}

export { VISIBILITIES };
