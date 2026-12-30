// 管理员运维工具：手动数据库备份（VACUUM INTO 原子一致性快照）+ 目录导入备选适配器。
// 目录导入红线：只允许在服务端配置 importRoot（默认 /srv/niuma/media-import）之内，realpath 解析符号链接后做前缀校验，
// 目录外的文件/软链接逃逸一律 403；仅导入 .jpg/.jpeg 且过 JPEG 魔数与 sha256 去重。
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { requireAdmin } from '../plugins/auth.js';
import { storeJpegFile, isJpegBuffer } from './media-store.js';

export function registerAdminToolRoutes(app, { db, config, mediaDir, blobStore }) {
  app.post('/api/v1/admin/backup', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    // 默认备份目录：数据库文件同级上级 backups/（生产 /srv/niuma/data/app.db → /srv/niuma/backups/）
    const backupDir = config.backupDir || join(dirname(config.dbPath), '..', 'backups');
    mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const fileName = `manual-${stamp}.db`;
    const target = join(backupDir, fileName);
    if (existsSync(target)) {
      // 同秒重复点击加随机后缀，避免覆盖已有备份
      return reply.code(409).send({ error: '同一秒内已生成过备份文件，请稍候再点' });
    }
    const escaped = target.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
    const sizeBytes = statSync(target).size;
    return { ok: true, file: fileName, sizeBytes };
  });

  app.post('/api/v1/admin/import-directory', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const b = req.body || {};
    const importRoot = config.importRoot || '/srv/niuma/media-import';
    mkdirSync(importRoot, { recursive: true });
    const realRoot = realpathSync(importRoot);

    const dirPath = String(b.dirPath || '').trim();
    if (!dirPath) return reply.code(400).send({ error: '请填写服务器上的目录路径' });
    let realDir = '';
    try { realDir = realpathSync(dirPath); } catch { return reply.code(400).send({ error: '目录不存在或服务器无法访问' }); }
    if (realDir !== realRoot && !realDir.startsWith(realRoot + sep)) {
      return reply.code(403).send({ error: `目录必须位于允许导入根目录内：${importRoot}` });
    }

    let albumId = String(b.albumId || '');
    if (albumId) {
      const a = db.prepare('SELECT id FROM albums WHERE id = ? AND owner_id = ?').get(albumId, req.user.id);
      if (!a) return reply.code(404).send({ error: '目标相册不存在' });
    } else {
      albumId = `dir-${Date.now().toString(36)}`;
      const title = String(b.albumTitle || '目录导入相册').trim().slice(0, 80) || '目录导入相册';
      const vis = ['public', 'team', 'private'].includes(b.visibility) ? b.visibility : 'private';
      const now = Date.now();
      db.prepare('INSERT INTO albums(id, owner_id, title, visibility, created_at_ms, updated_at_ms) VALUES(?,?,?,?,?,?)')
        .run(albumId, req.user.id, title, vis, now, now);
    }

    const entries = readdirSync(realDir, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.jpe?g$/i.test(e.name))
      .map((e) => e.name).sort().slice(0, 500);

    let imported = 0, skipped = 0;
    const errors = [];
    let coverId = db.prepare('SELECT cover_media_id FROM albums WHERE id = ?').get(albumId)?.cover_media_id || null;
    const now = Date.now();

    for (const name of entries) {
      try {
        const buf = readFileSync(join(realDir, name));
        if (!isJpegBuffer(buf)) { errors.push({ file: name, error: '非有效 JPEG 文件' }); continue; }
        const t = storeJpegFile({ mediaDir, buf, maxBytes: 20 * 1024 * 1024 });
        const dup = db.prepare('SELECT id FROM media WHERE album_id = ? AND sha256 = ?').get(albumId, t.sha256);
        if (dup) { skipped++; continue; }
        const id = `dir_${t.sha256.slice(0, 24)}`;
        const existsId = db.prepare('SELECT id FROM media WHERE id = ?').get(id);
        if (existsId) { skipped++; continue; }
        const mtime = Math.round(statSync(join(realDir, name)).mtimeMs);
        db.prepare(`
          INSERT INTO media(id, album_id, owner_id, origin, origin_ref, sha256, thumb_path, full_path, byte_size, taken_at_ms, note, created_at_ms)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
        `).run(id, albumId, req.user.id, 'dir', name.slice(0, 120), t.sha256, t.relPath, t.relPath, t.size, mtime, name, now);
        if (blobStore) blobStore.retain([t.relPath]);
        imported++;
        if (!coverId) coverId = id;
      } catch (e) {
        errors.push({ file: name, error: e.message });
      }
    }
    db.prepare('UPDATE albums SET cover_media_id = ?, updated_at_ms = ? WHERE id = ?').run(coverId, Date.now(), albumId);
    return { albumId, imported, skipped, failed: errors.length, errors: errors.slice(0, 10) };
  });
}
