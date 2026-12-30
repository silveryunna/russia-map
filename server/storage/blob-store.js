// BlobStore 轨迹压缩块 Blob 生命周期管理（自照片库 V2 起只管轨迹 .gz，与照片解耦）
// 照片的磁盘生命周期由 photo-service.js 的「回收站软删 + 24h 孤儿对账清理」独立负责，本模块不再引用 photos/media 表。
//  1) 标记-清除（Mark-Sweep）+ 24h 宽限期：retain/release 只做 SQLite 操作、绝不碰磁盘，可放进业务 tx() 同事务提交；
//  2) sweep 到期前复查 track_chunks 实时引用，仍为 0 才 unlink；sweepOrphanDiskFiles 清理崩溃残留的孤儿 .gz 与 .tmp- 文件；
//  3) 路径安全：rel_path 只认严格 sha 正则，绝对路径必须落在 trackDir 前缀内，零路径穿越。

import { existsSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { absTrackBlobPath } from '../modules/track-store.js';

export const BLOB_GC_GRACE_MS = 24 * 60 * 60 * 1000; // 24 小时宽限期
const GZ_RE = /^sha\/[0-9a-f]{2}\/[0-9a-f]{64}\.gz$/;

export function createBlobStore({ db, trackDir, now = () => Date.now(), graceMs = BLOB_GC_GRACE_MS }) {
  const stmts = {
    clearOne: db.prepare('DELETE FROM blob_gc WHERE rel_path = ?'),
    markOne: db.prepare(`
      INSERT INTO blob_gc(rel_path, kind, unreferenced_since_ms, last_checked_ms) VALUES (?, 'gzip', ?, ?)
      ON CONFLICT(rel_path) DO UPDATE SET last_checked_ms = excluded.last_checked_ms
    `),
    trackRefs: db.prepare('SELECT COUNT(*) AS c FROM track_chunks WHERE blob_path = ?'),
    dueRows: db.prepare("SELECT rel_path, kind FROM blob_gc WHERE kind = 'gzip' AND unreferenced_since_ms <= ? ORDER BY unreferenced_since_ms ASC LIMIT 2000"),
    allGcPaths: db.prepare('SELECT rel_path FROM blob_gc'),
    dbReferenced: db.prepare("SELECT DISTINCT blob_path AS p FROM track_chunks WHERE blob_path IS NOT NULL AND blob_path != ''"),
  };

  function absFor(relPath) {
    return trackDir ? absTrackBlobPath(trackDir, relPath) : null;
  }

  function refCount(relPath) {
    if (!GZ_RE.test(String(relPath || ''))) return 0;
    return Number(stmts.trackRefs.get(relPath)?.c || 0);
  }

  function retain(relPaths = []) {
    const list = [...new Set((Array.isArray(relPaths) ? relPaths : []).filter((r) => GZ_RE.test(String(r || ''))))];
    let cleared = 0;
    for (const rel of list) cleared += Number(stmts.clearOne.run(rel).changes || 0);
    return { cleared };
  }

  function release(relPaths = []) {
    const list = [...new Set((Array.isArray(relPaths) ? relPaths : []).filter((r) => GZ_RE.test(String(r || ''))))];
    const t = now();
    for (const rel of list) stmts.markOne.run(rel, t, t);
    return { marked: list.length };
  }

  function sweep({ force = false } = {}) {
    const t = now();
    const rows = force
      ? db.prepare("SELECT rel_path, kind FROM blob_gc WHERE kind = 'gzip' ORDER BY unreferenced_since_ms ASC LIMIT 5000").all()
      : stmts.dueRows.all(t - graceMs);
    let removedCount = 0, revivedCount = 0, failedCount = 0, clearedMissing = 0;

    for (const row of rows) {
      if (!GZ_RE.test(String(row.rel_path || ''))) { stmts.clearOne.run(row.rel_path); continue; }
      if (refCount(row.rel_path) > 0) { stmts.clearOne.run(row.rel_path); revivedCount++; continue; }
      const abs = absFor(row.rel_path);
      if (!abs || !existsSync(abs)) { stmts.clearOne.run(row.rel_path); clearedMissing++; continue; }
      try {
        unlinkSync(abs);
        stmts.clearOne.run(row.rel_path);
        removedCount++;
      } catch {
        failedCount++;
      }
    }
    return { checkedCount: rows.length, removedCount, revivedCount, failedCount, clearedMissing };
  }

  function sweepOrphanDiskFiles() {
    const t = now();
    if (!trackDir) return { removedOrphans: 0 };
    const referenced = new Set(stmts.dbReferenced.all().map((r) => r.p));
    const inQueue = new Set(stmts.allGcPaths.all().map((r) => r.rel_path));
    let removedOrphans = 0;

    const shaDir = resolve(trackDir, 'sha');
    if (!existsSync(shaDir)) return { removedOrphans: 0 };
    let subDirs = [];
    try { subDirs = readdirSync(shaDir, { withFileTypes: true }); } catch { return { removedOrphans: 0 }; }
    for (const d of subDirs) {
      if (!d.isDirectory() || !/^[0-9a-f]{2}$/.test(d.name)) continue;
      const dirAbs = join(shaDir, d.name);
      let files = [];
      try { files = readdirSync(dirAbs); } catch { continue; }
      for (const f of files) {
        const abs = join(dirAbs, f);
        try {
          const st = statSync(abs);
          if (!st.isFile() || t - st.mtimeMs < graceMs) continue;
          const isTmp = f.includes('.tmp-');
          const rel = `sha/${d.name}/${f}`;
          if (!isTmp) {
            if (!GZ_RE.test(rel) || referenced.has(rel) || inQueue.has(rel)) continue;
          }
          unlinkSync(abs);
          removedOrphans++;
        } catch { /* 单个文件异常不中断整轮 */ }
      }
    }
    return { removedOrphans };
  }

  return {
    retain,
    release,
    refCount,
    sweep,
    sweepOrphanDiskFiles,
    pendingCount: () => Number(db.prepare("SELECT COUNT(*) AS c FROM blob_gc WHERE kind = 'gzip'").get().c || 0),
  };
}
