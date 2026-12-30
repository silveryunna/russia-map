// 管理员运维工具：手动 SQLite 一致性备份（VACUUM INTO 原子快照）+ 照片库磁盘空间状态与手动孤儿回收
// （旧服务器目录导入与 Immich 配置接口已随 N1/V2 重构退役删除；照片统一由用户从设备上传走 ingestPhoto 单源入库。）
import { existsSync, mkdirSync, readdirSync, statSync, statfsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { requireAdmin } from '../plugins/auth.js';
import { sweepOrphanPhotoFiles } from './photo-service.js';

function dirSizeBytes(root) {
  if (!existsSync(root)) return 0;
  let total = 0;
  let stack = [root];
  while (stack.length) {
    const cur = stack.pop();
    let entries = [];
    try { entries = readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const p = join(cur, e.name);
      try {
        if (e.isDirectory()) stack.push(p);
        else if (e.isFile()) total += statSync(p).size;
      } catch { /* ignore */ }
    }
  }
  return total;
}

export function registerAdminToolRoutes(app, { db, config, mediaDir }) {
  app.get('/api/v1/admin/photo-storage', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const active = Number(db.prepare('SELECT COUNT(*) AS c FROM photos WHERE deleted_at IS NULL').get().c || 0);
    const trash = Number(db.prepare('SELECT COUNT(*) AS c FROM photos WHERE deleted_at IS NOT NULL').get().c || 0);
    const albums = Number(db.prepare('SELECT COUNT(*) AS c FROM albums').get().c || 0);
    let freeBytes = 0, totalBytes = 0;
    try {
      const st = statfsSync(mediaDir);
      freeBytes = Number(st.bavail) * Number(st.bsize);
      totalBytes = Number(st.blocks) * Number(st.bsize);
    } catch { /* ignore */ }
    return {
      activePhotos: active, trashPhotos: trash, albums,
      photoBytesOnDisk: dirSizeBytes(mediaDir),
      diskFreeBytes: freeBytes, diskTotalBytes: totalBytes,
      diskWarnBytes: config.photoMinFreeBytes ?? 2 * 1024 * 1024 * 1024,
    };
  });

  app.post('/api/v1/admin/photo-gc', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const r = sweepOrphanPhotoFiles({ db, mediaDir });
    return { ok: true, ...r };
  });

  app.post('/api/v1/admin/backup', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const backupDir = config.backupDir || join(dirname(config.dbPath), '..', 'backups');
    mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const fileName = `manual-${stamp}.db`;
    const target = join(backupDir, fileName);
    if (existsSync(target)) {
      return reply.code(409).send({ error: '同一秒内已生成过备份文件，请稍后再点' });
    }
    const escaped = target.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
    const sizeBytes = statSync(target).size;
    return { ok: true, file: fileName, sizeBytes };
  });
}
