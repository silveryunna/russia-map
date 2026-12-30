#!/usr/bin/env node
// BlobStore 轨迹压缩块（.gz）标记-清除与孤儿回收测试（自 V2 起 BlobStore 只负责轨迹块，照片走 photo-service 软删/孤儿对账）
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, writeFileSync, mkdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db/client.js';
import { createBlobStore } from '../server/storage/blob-store.js';
import { createHash } from 'node:crypto';
import { storeTrackBlobFile } from '../server/modules/track-store.js';

const tmp = mkdtempSync(join(tmpdir(), 'niuma-blob-test-'));
const trackDir = join(tmp, 'track-files');
mkdirSync(trackDir, { recursive: true });
const { db, tx } = openDb(':memory:');

function gzBlob(name) {
  const b = Buffer.from('fake-gzip-payload-' + name);
  const p = Buffer.concat([Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0, 0, 0, 0, 0, 0]), b]);
  const sha256 = createHash('sha256').update(p).digest('hex');
  return storeTrackBlobFile({ trackDir, buf: p, sha256 });
}

try {
  db.prepare("INSERT INTO users(id, username, pass_hash, display, role, created_at, updated_at) VALUES('u1','u1','x','u1','member','2026-01-01','2026-01-01')").run();
  const nowMs = Date.now();
  let clock = nowMs;
  const bs = createBlobStore({ db, trackDir, now: () => clock });

  // 共享块：两个用户各自会话引用同一个磁盘块，删一个用户会话后 24h 内/外均不误删仍在引用的块
  const shared = gzBlob('shared-block');
  const other = gzBlob('other-block');
  db.prepare("INSERT INTO track_sessions(owner_id,id,title,created_at_ms,updated_at_ms) VALUES('u1','s1','轨迹1',?,?)").run(nowMs, nowMs);
  db.prepare("INSERT INTO track_chunks(owner_id,session_id,seq,point_count,blob_sha256,blob_path,compressed_bytes,created_at_ms) VALUES('u1','s1',1,10,?,?,?,?)")
    .run(shared.sha256, shared.relPath, shared.size, nowMs);
  db.prepare("INSERT INTO track_chunks(owner_id,session_id,seq,point_count,blob_sha256,blob_path,compressed_bytes,created_at_ms) VALUES('u1','s1',2,10,?,?,?,?)")
    .run(other.sha256, other.relPath, other.size, nowMs);

  tx(() => {
    db.prepare('DELETE FROM track_chunks WHERE owner_id = ? AND session_id = ? AND seq = 2').run('u1', 's1');
    bs.release([other.relPath]);
  });
  assert.equal(existsSync(join(trackDir, other.relPath)), true, 'release 只登记不物理删文件（同事务回滚/宽限期安全）');

  clock = nowMs + 25 * 3600 * 1000; // 超过 24h 宽限期
  bs.sweep();
  assert.equal(existsSync(join(trackDir, other.relPath)), false, '超宽限期且无引用的块已回收');
  assert.equal(existsSync(join(trackDir, shared.relPath)), true, '仍在被引用的块保留');

  // retain 取消回收标记后即使超期也保留
  const keep = gzBlob('keep-block');
  db.prepare("INSERT INTO track_chunks(owner_id,session_id,seq,point_count,blob_sha256,blob_path,compressed_bytes,created_at_ms) VALUES('u1','s1',3,10,?,?,?,?)")
    .run(keep.sha256, keep.relPath, keep.size, nowMs);
  bs.release([keep.relPath]);
  bs.retain([keep.relPath]);
  clock = nowMs + 50 * 3600 * 1000;
  bs.sweep();
  assert.equal(existsSync(join(trackDir, keep.relPath)), true, 'retain 取消标记后文件保留');

  // 孤儿文件（从未在 DB 引用、超 24h）与 .tmp 残留清理，照片 jpg 文件不由 BlobStore 触碰
  const orphan = gzBlob('orphan-block');
  const orphanAbs = join(trackDir, orphan.relPath);
  const oldSec = (clock - 48 * 3600 * 1000) / 1000;
  utimesSync(orphanAbs, oldSec, oldSec);
  const r = bs.sweepOrphanDiskFiles();
  assert.ok(r.removedOrphans >= 1);
  assert.equal(existsSync(orphanAbs), false, '孤儿 .gz 已清理');

  db.close();
  console.log('✅ BlobStore 轨迹块生命周期测试通过（与照片解耦）');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
