// V2 照片不可变二进制落盘与图片头解析（纯 JS，无原生 .node 图像库）
// 支持 JPEG / PNG / WebP 三种格式的魔数 + 尾签 + 真实像素宽高解析；sha256 内容寻址，原子 rename，落盘后永不覆盖。
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';

const REL_PATH_RE = /^sha\/[0-9a-f]{2}\/[0-9a-f]{64}\.(jpg|png|webp)$/;

export function mimeToExt(mime) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  return 'jpg';
}

export function extToMime(ext) {
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return 'image/jpeg';
}

const JPEG_SOF_MARKERS = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

function parseJpeg(buf) {
  if (buf.length < 32 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
  if (buf[buf.length - 2] !== 0xff || buf[buf.length - 1] !== 0xd9) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i += 1; continue; }
    while (i < buf.length && buf[i] === 0xff) i += 1;
    if (i >= buf.length) break;
    const marker = buf[i];
    i += 1;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) continue;
    if (i + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(i);
    if (segLen < 2 || i + segLen > buf.length) break;
    if (JPEG_SOF_MARKERS.has(marker)) {
      const height = buf.readUInt16BE(i + 3);
      const width = buf.readUInt16BE(i + 5);
      if (width > 0 && height > 0) return { mime: 'image/jpeg', ext: 'jpg', width, height };
      return null;
    }
    if (marker === 0xda) break; // SOS 后进入压缩熵流，正常不会还没遇到 SOF
    i += segLen;
  }
  return null;
}

function parsePng(buf) {
  if (buf.length < 40) return null;
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let k = 0; k < 8; k++) if (buf[k] !== sig[k]) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  if (buf.toString('ascii', buf.length - 8, buf.length - 4) !== 'IEND') return null;
  const width = buf.readUInt32BE(16), height = buf.readUInt32BE(20);
  if (!width || !height || width > 100000 || height > 100000) return null;
  return { mime: 'image/png', ext: 'png', width, height };
}

function parseWebp(buf) {
  if (buf.length < 32) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const fourcc = buf.toString('ascii', 12, 16);
  if (fourcc === 'VP8X') {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    if (width > 0 && height > 0) return { mime: 'image/webp', ext: 'webp', width, height };
    return null;
  }
  if (fourcc === 'VP8 ') {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    if (width > 0 && height > 0) return { mime: 'image/webp', ext: 'webp', width, height };
    return null;
  }
  if (fourcc === 'VP8L') {
    if (buf[20] !== 0x2f) return null;
    const v = buf.readUInt32LE(21);
    const width = (v & 0x3fff) + 1;
    const height = ((v >> 14) & 0x3fff) + 1;
    if (width > 0 && height > 0) return { mime: 'image/webp', ext: 'webp', width, height };
    return null;
  }
  return null;
}

/** 解析图片二进制头，返回 { mime, ext, width, height }；非法/不支持格式返回 null（绝不抛异常）。 */
export function parseImageHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
  return parseJpeg(buf) || parsePng(buf) || parseWebp(buf);
}

export function storePhotoBlob({ mediaDir, buf, maxBytes = 12 * 1024 * 1024, label = '图片' }) {
  if (!Buffer.isBuffer(buf)) throw Object.assign(new Error(`${label}内容不是二进制流`), { statusCode: 400 });
  if (buf.length < 24 || buf.length > maxBytes) {
    throw Object.assign(new Error(`${label}大小超出允许范围（上限 ${Math.round(maxBytes / 1024 / 1024)}MB）`), { statusCode: 400 });
  }
  const meta = parseImageHeader(buf);
  if (!meta) {
    throw Object.assign(new Error(`${label}格式不受支持或文件损坏（仅支持 JPEG / PNG / WebP）`), { statusCode: 415 });
  }
  const sha = createHash('sha256').update(buf).digest('hex');
  const relPath = `sha/${sha.slice(0, 2)}/${sha}.${meta.ext}`;
  const base = resolve(mediaDir);
  const abs = resolve(base, relPath);
  if (!abs.startsWith(base + sep)) throw new Error('非法照片存储路径');

  mkdirSync(dirname(abs), { recursive: true });
  const reused = existsSync(abs);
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
  return { sha256: sha, relPath, ext: meta.ext, mime: meta.mime, width: meta.width, height: meta.height, size: buf.length, reused };
}

export function absPhotoPath(mediaDir, relPath) {
  if (typeof relPath !== 'string' || !REL_PATH_RE.test(relPath)) return null;
  const base = resolve(mediaDir);
  const abs = resolve(base, relPath);
  return abs.startsWith(base + sep) ? abs : null;
}
