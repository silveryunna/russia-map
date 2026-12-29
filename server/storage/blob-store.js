// BlobStore 统一内容寻址 Blob 生命周期管理（替代分散的手写引用计数与立即 unlink）
// 覆盖对象：相册/照片 JPEG（mediaDir/sha/ab/<sha>.jpg）与轨迹压缩块（trackDir/sha/ab/<sha>.gz）。
// 架构原则：
//  1) 标记-清除（Mark-Sweep）+ 24 小时宽限期：
//     - retain(relPaths) 与 release(relPaths) **只做 SQLite 操作、绝不碰磁盘**，因此可安全放进业务 `tx()` 同事务提交；
//     - 删除业务引用行时调 release：只把路径登记进 blob_gc（保留首次无引用时间 unreferenced_since_ms），文件**继续留在磁盘**；
//     - 在宽限期内若同一内容被新记录引用（去重命中/跨用户共享），retain 或 sweep 的实时引用检查都会让它立即复活出队；
//     - 只有超过 24h 宽限期、sweep 实时复查 media/track_chunks 引用仍为 0 的文件，才真正 unlink。
//  2) 崩溃孤儿兜底（sweepOrphanDiskFiles）：上传先落盘、DB 事务未提交进程即崩时，磁盘会有「从未进过 blob_gc 也不在引用表」的孤儿文件；
//     定期扫描 sha/ 目录，凡不在 DB 引用集合且 mtime 早于宽限期（24h）的文件与 *.tmp-* 残留一并清除。
//  3) 路径安全：rel_path 只认严格 sha 正则，绝对路径必须落在对应根目录 resolve 前缀之内，零路径穿越。

import { existsSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { absMediaPath } from '../modules/media-store.js';
import { absTrackBlobPath } from '../modules/track-store.js';

export const BLOB_GC_GRACE_MS = 24 * 60 * 60 * 1000; // 24 小时宽限期

const JPG_RE = /^sha\/[0-9a-f]{2}\/[0-9a-f]{64}\.jpg$/;
const GZ_RE = /^sha\/[0-9a-f]{2}\/[0-9a-f]{64}\.gz$/;

function kindOfRel(relPath) {
  if (typeof relPath !== 'string') return null;
  if (JPG_RE.test(relPath)) return 'jpeg';
  if (GZ_RE.test(relPath)) return 'gzip';
  return null;
}

export function createBlobStore({ db, mediaDir, trackDir, now = () => Date.now(), graceMs = BLOB_GC_GRACE_MS }) {
  const stmts = {
    clearOne: db.prepare('DELETE FROM blob_gc WHERE rel_path = ?'),
    markOne: db.prepare(`
      INSERT INTO blob_gc(rel_path, kind, unreferenced_since_ms, last_checked_ms) VALUES (?, ?, ?, ?)
      ON CONFLICT(rel_path) DO UPDATE SET last_checked_ms = excluded.last_checked_ms
    `),
    mediaRefs: db.prepare('SELECT COUNT(*) AS c FROM media WHERE thumb_path = ? OR full_path = ?'),
    trackRefs: db.prepare('SELECT COUNT(*) AS c FROM track_chunks WHERE blob_path = ?'),
    dueRows: db.prepare('SELECT rel_path, kind FROM blob_gc WHERE unreferenced_since_ms <= ? ORDER BY unreferenced_since_ms ASC LIMIT 2000'),
    allGcPaths: db.prepare('SELECT rel_path FROM blob_gc'),
    dbReferenced: db.prepare(`
      SELECT thumb_path AS p FROM media WHERE thumb_path IS NOT NULL AND thumb_path != ''
      UNION
      SELECT full_path AS p FROM media WHERE full_path IS NOT NULL AND full_path != ''
      UNION
      SELECT blob_path AS p FROM track_chunks WHERE blob_path IS NOT NULL AND blob_path != ''
    `),
  };

  function absFor(kind, relPath) {
    if (kindOfRel(relPath) !== kind) return null;
    if (kind === 'jpeg') return mediaDir ? absMediaPath(mediaDir, relPath) : null;
    return trackDir ? absTrackBlobPath(trackDir, relPath) : null;
  }

  function refCount(relPath) {
    const kind = kindOfRel(relPath);
    if (kind === 'jpeg') return Number(stmts.mediaRefs.get(relPath, relPath)?.c || 0);
    if (kind === 'gzip') return Number(stmts.trackRefs.get(relPath)?.c || 0);
    return 0;
  }

  /** 取消回收标记（新引用产生时调用；纯 SQL，可在业务 tx() 内调用） */
  function retain(relPaths = []) {
    const list = [...new Set((Array.isArray(relPaths) ? relPaths : []).filter((r) => kindOfRel(r)))];
    let cleared = 0;
    for (const rel of list) cleared += Number(stmts.clearOne.run(rel).changes || 0);
    return { cleared };
  }

  /** 登记无引用候选（引用删除时调用；纯 SQL 不碰磁盘，保留首次 unreferenced_since_ms 不重置宽限期） */
  function release(relPaths = []) {
    const list = [...new Set((Array.isArray(relPaths) ? relPaths : []).filter((r) => kindOfRel(r)))];
    const t = now();
    for (const rel of list) stmts.markOne.run(rel, kindOfRel(rel), t, t);
    return { marked: list.length };
  }

  /** 宽限期到期后的标记清除：实时复查 DB 引用，仍被引用立即出队保护，真 0 引用才删磁盘文件 */
  function sweep({ force = false } = {}) {
    const t = now();
    const rows = force
      ? db.prepare('SELECT rel_path, kind FROM blob_gc ORDER BY unreferenced_since_ms ASC LIMIT 5000').all()
      : stmts.dueRows.all(t - graceMs);
    let removedCount = 0, revivedCount = 0, failedCount = 0, clearedMissing = 0;

    for (const row of rows) {
      const kind = kindOfRel(row.rel_path);
      if (!kind) { stmts.clearOne.run(row.rel_path); continue; }
      if (refCount(row.rel_path) > 0) {
        stmts.clearOne.run(row.rel_path);
        revivedCount++;
        continue;
      }
      const abs = absFor(kind, row.rel_path);
      if (!abs || !existsSync(abs)) {
        stmts.clearOne.run(row.rel_path);
        clearedMissing++;
        continue;
      }
      try {
        unlinkSync(abs);
        stmts.clearOne.run(row.rel_path);
        removedCount++;
      } catch {
        failedCount++; // 文件占用/权限异常：保留 blob_gc 行，下轮继续重试
      }
    }
    return { checkedCount: rows.length, removedCount, revivedCount, failedCount, clearedMissing };
  }

  /** 清理从未进引用表、也从未进 blob_gc 的磁盘孤儿（如上传落盘后进程崩溃）与残留 .tmp-* 临时文件 */
  function sweepOrphanDiskFiles() {
    const t = now();
    const referenced = new Set(stmts.dbReferenced.all().map((r) => r.p));
    const inQueue = new Set(stmts.allGcPaths.all().map((r) => r.rel_path));
    let removedOrphans = 0;

    for (const [rootDir, ext] of [[mediaDir, '.jpg'], [trackDir, '.gz']]) {
      if (!rootDir) continue;
      const shaDir = resolve(rootDir, 'sha');
      if (!existsSync(shaDir)) continue;
      let subDirs = [];
      try { subDirs = readdirSync(shaDir, { withFileTypes: true }); } catch { continue; }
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
              if (!f.endsWith(ext) || referenced.has(rel) || inQueue.has(rel)) continue;
            }
            unlinkSync(abs);
            removedOrphans++;
          } catch { /* 单个文件异常不中断整轮 */ }
        }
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
    pendingCount: () => Number(db.prepare('SELECT COUNT(*) AS c FROM blob_gc').get().c || 0),
  };
}
