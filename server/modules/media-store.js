// 媒体文件安全落盘（无图片解码原生库）：
// - 仅接受首尾魔数合法的 JPEG（FF D8 FF ... FF D9），文件大小上限校验；
// - 内容寻址存储 sha/<前2位>/<sha256>.jpg：同 sha256 跨相册只存一份（天然去重），临时文件写完原子 rename；
// - 相对路径只由 sha256 生成且读取/删除前再次过严格正则，绝不使用客户端文件名拼路径（零路径穿越面）；
// - 删除记录后先查引用计数（thumb_path 或 full_path 引用数为 0 才删磁盘文件，防共享去重文件误删）。
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

const REL_PATH_RE = /^sha\/[0-9a-f]{2}\/[0-9a-f]{64}\.jpg$/;

export function isJpegBuffer(buf) {
  return Buffer.isBuffer(buf)
    && buf.length >= 64
    && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
    && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
}

export function storeJpegFile({ mediaDir, buf, maxBytes = 12 * 1024 * 1024, minBytes = 64 }) {
  if (!Buffer.isBuffer(buf)) throw Object.assign(new Error('文件内容不是二进制流'), { statusCode: 400 });
  if (buf.length < minBytes || buf.length > maxBytes) {
    throw Object.assign(new Error(`图片大小超出允许范围（${minBytes}–${Math.round(maxBytes / 1024 / 1024 * 10) / 10}MB）`), { statusCode: 400 });
  }
  if (!isJpegBuffer(buf)) {
    throw Object.assign(new Error('仅支持 JPEG 图片（文件头尾校验未通过，请先转为 JPG/JPEG）'), { statusCode: 415 });
  }
  const sha = createHash('sha256').update(buf).digest('hex');
  const relPath = `sha/${sha.slice(0, 2)}/${sha}.jpg`;
  const base = resolve(mediaDir);
  const abs = resolve(base, relPath);
  if (!abs.startsWith(base + sep)) throw new Error('非法媒体存储路径');

  mkdirSync(dirname(abs), { recursive: true });
  let reused = existsSync(abs);
  if (!reused) {
    const tmp = abs + '.tmp-' + randomBytes(6).toString('hex');
    try {
      writeFileSync(tmp, buf, { mode: 0o644 });
      renameSync(tmp, abs);
    } catch (e) {
      try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
      throw e;
    }
  }
  return { sha256: sha, relPath, size: buf.length, reused };
}

export function absMediaPath(mediaDir, relPath) {
  if (typeof relPath !== 'string' || !REL_PATH_RE.test(relPath)) return null;
  const base = resolve(mediaDir);
  const abs = resolve(base, relPath);
  return abs.startsWith(base + sep) ? abs : null;
}

export function unlinkIfUnreferenced(db, mediaDir, relPaths = []) {
  const uniq = [...new Set(relPaths.filter((r) => typeof r === 'string' && REL_PATH_RE.test(r)))];
  let removed = 0;
  for (const rel of uniq) {
    const c = Number(db.prepare('SELECT COUNT(*) AS c FROM media WHERE thumb_path = ? OR full_path = ?').get(rel, rel).c || 0);
    if (c === 0) {
      const abs = absMediaPath(mediaDir, rel);
      if (abs && existsSync(abs)) {
        try { unlinkSync(abs); removed += 1; } catch { /* 文件被占用等下次清理 */ }
      }
    }
  }
  return removed;
}
