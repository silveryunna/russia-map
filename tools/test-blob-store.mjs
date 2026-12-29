#!/usr/bin/env node
// BlobStore 标记-清除与 24h 宽限期专项测试（真实 SQLite 迁移库 + 真实临时目录文件 + 可注入时钟）：
// - release 纯 SQL 可随业务事务回滚，宽限期内绝不删物理文件；
// - 24h 边界精确生效，重复 release 不刷新首次无引用时间（防无限续期）；
// - 跨用户/跨表引用实时复查复活保护，retain 取消标记；
// - sweepOrphanDiskFiles 清理超期孤儿与 .tmp 残留，绝不误删 DB 引用中或宽限期内的文件；
// - 静态架构守卫：blob_gc 只允许在 blob-store.js 内读写，旧手写引用计数函数已彻底移除。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { readFileSync, readdirSync } from 'node:fs';
import { openDb } from '../server/db/client.js';
import { createBlobStore, BLOB_GC_GRACE_MS } from '../server/storage/blob-store.js';
import { storeJpegFile } from '../server/modules/media-store.js';
import { storeTrackBlobFile, trackRelPathForSha } from '../server/modules/track-store.js';

function makeJpeg(tag) {
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
  const tail = Buffer.from([0xff, 0xd9]);
  return Buffer.concat([head, Buffer.from(String(tag).padEnd(100, 'x')), tail]);
}

const rootTmp = mkdtempSync(join(tmpdir(), 'niuma-blobstore-test-'));
const mediaDir = join(rootTmp, 'media-files');
const trackDir = join(rootTmp, 'track-files');
mkdirSync(mediaDir, { recursive: true });
mkdirSync(trackDir, { recursive: true });

let nowMs = 1_800_000_000_000; // 可控时钟
const { db, tx, close } = openDb(':memory:');

try {
  const bs = createBlobStore({ db, mediaDir, trackDir, now: () => nowMs });
  assert.equal(BLOB_GC_GRACE_MS, 24 * 3600 * 1000);

  // 准备两个用户与相册（真实外键与表结构）
  const uidA = 'u-blob-a', uidB = 'u-blob-b';
  db.prepare("INSERT INTO users(id, username, pass_hash, display, role, disabled, created_at, updated_at) VALUES (?, ?, 'x', 'A', 'member', 0, 'now', 'now')").run(uidA, 'blobua');
  db.prepare("INSERT INTO users(id, username, pass_hash, display, role, disabled, created_at, updated_at) VALUES (?, ?, 'x', 'B', 'member', 0, 'now', 'now')").run(uidB, 'blobub');
  const albA = 'alb-blob-a', albB = 'alb-blob-b';
  db.prepare('INSERT INTO albums(id, owner_id, title, visibility, created_at_ms, updated_at_ms) VALUES (?,?,?,?,?,?)').run(albA, uidA, 'A相册', 'private', nowMs, nowMs);
  db.prepare('INSERT INTO albums(id, owner_id, title, visibility, created_at_ms, updated_at_ms) VALUES (?,?,?,?,?,?)').run(albB, uidB, 'B相册', 'private', nowMs, nowMs);

  // 1) release 是纯 SQL：放在会抛错回滚的 tx() 里 → blob_gc 回滚无残留、物理文件不动
  const f1 = storeJpegFile({ mediaDir, buf: makeJpeg('file-one') });
  assert.throws(() => tx(() => {
    bs.release([f1.relPath]);
    assert.equal(bs.pendingCount(), 1);
    throw new Error('simulate business failure');
  }));
  assert.equal(bs.pendingCount(), 0, '业务事务回滚后 blob_gc 标记一并回滚');
  assert.equal(existsSync(join(mediaDir, f1.relPath)), true, '回滚未产生物理删除副作用');

  // 2) 24h 宽限期精确边界：23h59m 不删、24h+1s 删；中途重复 release 不刷新首次无引用时间
  bs.release([f1.relPath]);
  const firstSince = db.prepare('SELECT unreferenced_since_ms FROM blob_gc WHERE rel_path = ?').get(f1.relPath).unreferenced_since_ms;
  assert.equal(firstSince, nowMs);
  nowMs += 23 * 3600 * 1000; // +23h
  bs.release([f1.relPath]); // 第 23h 又触发一次 release
  assert.equal(db.prepare('SELECT unreferenced_since_ms FROM blob_gc WHERE rel_path = ?').get(f1.relPath).unreferenced_since_ms, firstSince, '重复 release 不刷新首次无引用时间');
  assert.equal(bs.sweep().removedCount, 0, '23h 时 sweep 不删任何宽限期内文件');
  nowMs += (59 * 60 + 30) * 1000; // 总计 23h59m30s
  assert.equal(bs.sweep().removedCount, 0, '未满 24h 绝不删');
  nowMs += 2 * 60 * 1000; // 24h01m30s
  const sw1 = bs.sweep();
  assert.equal(sw1.removedCount, 1, '超过 24h 且无引用，sweep 物理删除文件');
  assert.equal(existsSync(join(mediaDir, f1.relPath)), false);
  assert.equal(bs.pendingCount(), 0);

  // 3) 跨用户共享引用保护：B 仍引用同一 sha 文件，A 删除自己的引用并 release 后，即使超 24h sweep 也只复活出队不删文件
  const shared = storeJpegFile({ mediaDir, buf: makeJpeg('shared-across-users') });
  db.prepare("INSERT INTO media(id, album_id, owner_id, origin, thumb_path, full_path, created_at_ms) VALUES ('m_a1', ?, ?, 'upload', ?, ?, ?)").run(albA, uidA, shared.relPath, shared.relPath, nowMs);
  db.prepare("INSERT INTO media(id, album_id, owner_id, origin, thumb_path, full_path, created_at_ms) VALUES ('m_b1', ?, ?, 'upload', ?, ?, ?)").run(albB, uidB, shared.relPath, shared.relPath, nowMs);
  tx(() => {
    db.prepare("DELETE FROM media WHERE id = 'm_a1'").run();
    bs.release([shared.relPath]);
  });
  nowMs += 25 * 3600 * 1000;
  const swShared = bs.sweep();
  assert.equal(swShared.removedCount, 0);
  assert.ok(swShared.revivedCount >= 1, 'sweep 实时复查到 B 仍引用，自动出队保护');
  assert.equal(existsSync(join(mediaDir, shared.relPath)), true, '共享去重文件在仍有他人引用时绝不删');

  // 4) retain 取消标记：B 的引用也删除并 release 后，在 24h 内重新 retain → 不再回收
  tx(() => {
    db.prepare("DELETE FROM media WHERE id = 'm_b1'").run();
    bs.release([shared.relPath]);
  });
  nowMs += 10 * 3600 * 1000; // 10h 内
  const ret = bs.retain([shared.relPath]);
  assert.ok(ret.cleared >= 1, 'retain 清除了待回收标记');
  nowMs += 20 * 3600 * 1000; // 距首次 release 已 30h
  bs.sweep();
  assert.equal(existsSync(join(mediaDir, shared.relPath)), true, 'retain 取消标记后即使超 24h 也不删');

  // 5) 轨迹 gzip blob 与 jpeg 走同一套 BlobStore 逻辑
  const gzBuf = gzipSync(Buffer.from('track-chunk-payload-test'));
  const gzSha = 'a'.repeat(64);
  // storeTrackBlobFile 按传入 sha 落盘（先确保调用方传内容真实 sha；测试用固定 64 hex 验证路径正则）
  const tf = storeTrackBlobFile({ trackDir, buf: gzBuf, sha256: gzSha });
  assert.equal(trackRelPathForSha(gzSha), tf.relPath);
  bs.release([tf.relPath]);
  nowMs += 25 * 3600 * 1000;
  const swGz = bs.sweep();
  assert.ok(swGz.removedCount >= 1);
  assert.equal(existsSync(join(trackDir, tf.relPath)), false);

  // 6) 路径穿越拒绝：非法路径绝不写入 blob_gc
  bs.release(['../../etc/passwd', 'sha/zz/nothex.jpg', null]);
  assert.equal(bs.pendingCount(), 0);

  // 7) sweepOrphanDiskFiles：清理超期孤儿与 .tmp 残留，保护 DB 引用文件与宽限期内新文件
  const keepDb = storeJpegFile({ mediaDir, buf: makeJpeg('keep-in-db-ref') });
  db.prepare("INSERT INTO media(id, album_id, owner_id, origin, thumb_path, full_path, created_at_ms) VALUES ('m_keep', ?, ?, 'upload', ?, ?, ?)").run(albA, uidA, keepDb.relPath, keepDb.relPath, nowMs);
  const orphanOld = storeJpegFile({ mediaDir, buf: makeJpeg('orphan-old-never-in-db') });
  const orphanFresh = storeJpegFile({ mediaDir, buf: makeJpeg('orphan-fresh-grace') });
  const oldSec = Math.floor((nowMs - 25 * 3600 * 1000) / 1000);
  utimesSync(join(mediaDir, orphanOld.relPath), oldSec, oldSec); // mtime 拨到 25h 前
  const nowSec = Math.floor(nowMs / 1000);
  utimesSync(join(mediaDir, orphanFresh.relPath), nowSec, nowSec); // 新孤儿 mtime 对齐当前时钟（宽限期内）
  // 模拟临时文件残留（文件名含 .tmp- 前缀）
  const tmpRel = orphanOld.relPath + '.tmp-deadbeef';
  writeFileSync(join(mediaDir, tmpRel), 'partial-tmp');
  utimesSync(join(mediaDir, tmpRel), oldSec, oldSec);

  const orphanRes = bs.sweepOrphanDiskFiles();
  assert.ok(orphanRes.removedOrphans >= 2, '清除了超期孤儿 blob 与超期 .tmp 临时文件');
  assert.equal(existsSync(join(mediaDir, orphanOld.relPath)), false, '超期孤儿已删');
  assert.equal(existsSync(join(mediaDir, tmpRel)), false, '超期 .tmp 已删');
  assert.equal(existsSync(join(mediaDir, orphanFresh.relPath)), true, '宽限期内的孤儿不立即删（可能正在上传事务中）');
  assert.equal(existsSync(join(mediaDir, keepDb.relPath)), true, 'DB 引用中的文件绝不按孤儿误删');

  // 8) 静态架构守卫：blob_gc 表只在 blob-store.js 内直接操作；旧手写引用计数函数彻底不存在
  const { fileURLToPath } = await import('node:url');
  const serverDir = fileURLToPath(new URL('../server/', import.meta.url));
  const walkJs = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? walkJs(p) : (e.name.endsWith('.js') ? [p] : []);
  });
  const serverFiles = walkJs(serverDir);
  for (const f of serverFiles) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!src.includes('unlinkIfUnreferenced') && !src.includes('reclaimUnreferencedTrackBlobs'), `旧手写引用计数残留于 ${f}`);
    const normalized = f.replace(/\\/g, '/');
    if (!normalized.endsWith('/server/storage/blob-store.js')) {
      assert.ok(!/\b(?:FROM|INTO|UPDATE|JOIN|TABLE)\s+blob_gc\b/i.test(src), `绕过 BlobStore 直接用 SQL 操作 blob_gc 表的文件：${f}`);
    }
  }

  console.log('BlobStore 测试通过（事务回滚原子性/24h精确边界/重复release不续期/跨用户引用复活/retain保护/孤儿与tmp清理/单模块封装守卫）');
} finally {
  close();
  try { rmSync(rootTmp, { recursive: true, force: true }); } catch { /* ignore */ }
}
