// 轨迹压缩块安全落盘（沿用 media-store 内容寻址与引用计数模式，并加私有 0o600 权限）：
// - 相对路径只由严格 sha256 生成 `sha/<前2位>/<sha256>.gz`，读写删前都过正则与 resolve 前缀检查，零路径穿越面；
// - 临时文件写完原子 rename；同内容跨会话/跨用户只存一份物理文件；
// - 物理删除前先查全局 track_chunks.blob_path 引用计数（跨 owner 也算引用），为 0 才删磁盘文件。
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, statSync, unlinkSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';

const REL_PATH_RE = /^sha\/[0-9a-f]{2}\/[0-9a-f]{64}\.gz$/;

export function trackRelPathForSha(sha256) {
  if (typeof sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(sha256)) throw new Error('非法 blob sha256');
  return `sha/${sha256.slice(0, 2)}/${sha256}.gz`;
}

export function absTrackBlobPath(trackDir, relPath) {
  if (typeof relPath !== 'string' || !REL_PATH_RE.test(relPath) || !trackDir) return null;
  const base = resolve(trackDir);
  const abs = resolve(base, relPath);
  return abs.startsWith(base + sep) ? abs : null;
}

export function storeTrackBlobFile({ trackDir, buf, sha256, maxBytes = 512 * 1024 }) {
  if (!Buffer.isBuffer(buf) || buf.length < 18 || buf.length > maxBytes) throw new Error('轨迹压缩块字节大小异常');
  if (buf[0] !== 0x1f || buf[1] !== 0x8b) throw new Error('轨迹块不是标准 gzip 内容');
  const relPath = trackRelPathForSha(sha256);
  const abs = absTrackBlobPath(trackDir, relPath);
  if (!abs) throw new Error('非法轨迹存储相对路径');
  mkdirSync(dirname(abs), { recursive: true });
  let reused = existsSync(abs);
  if (reused) {
    // 已存在同名内容寻址文件时校验字节数一致（不一致说明磁盘被异常改动，按新内容原子覆盖修复）
    try { if (statSync(abs).size !== buf.length) reused = false; } catch { reused = false; }
  }
  if (!reused) {
    const tmp = abs + '.tmp-' + randomBytes(6).toString('hex');
    try {
      writeFileSync(tmp, buf, { mode: 0o600 });
      renameSync(tmp, abs);
    } catch (e) {
      try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* 忽略临时文件清理失败 */ }
      throw e;
    }
  }
  return { relPath, sha256, size: buf.length, reused };
}

export function readTrackBlobFile({ trackDir, relPath, maxBytes = 2 * 1024 * 1024 }) {
  const abs = absTrackBlobPath(trackDir, relPath);
  if (!abs || !existsSync(abs)) return null;
  try {
    if (statSync(abs).size > maxBytes) return null;
    return readFileSync(abs);
  } catch { return null; }
}

export function reclaimUnreferencedTrackBlobs(db, trackDir, relPaths = []) {
  if (!trackDir) return 0;
  const uniq = [...new Set((relPaths || []).filter((r) => typeof r === 'string' && REL_PATH_RE.test(r)))];
  const countStmt = db.prepare('SELECT COUNT(*) AS c FROM track_chunks WHERE blob_path = ?');
  let removed = 0;
  for (const rel of uniq) {
    const c = Number(countStmt.get(rel).c || 0);
    if (c === 0) {
      const abs = absTrackBlobPath(trackDir, rel);
      if (abs && existsSync(abs)) {
        try { unlinkSync(abs); removed += 1; } catch { /* 文件占用时留给下次清理 */ }
      }
    }
  }
  return removed;
}
