// 瓦片图片字节魔数与完整性纯校验（与 Java TileImageValidator 同规则，零 DOM 依赖，Node/浏览器通用）。
// 为什么不能用 Content-Type 判断：实测腾讯瓦片返回 Content-Type: application/octet-stream，Esri 是 image/jpeg，
// 而 WAF/CDN 错误页常伪装 200——只有字节签名与尾块/EOI 不会骗人。

function readIntBE(b, off) {
  return ((b[off] & 0xff) << 24) | ((b[off + 1] & 0xff) << 16) | ((b[off + 2] & 0xff) << 8) | (b[off + 3] & 0xff);
}

export function isPngTileBytes(b) {
  if (!b || b.length < 33) return false;
  const sig = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
  for (let i = 0; i < 8; i++) if (b[i] !== sig[i]) return false;
  if (b[8] !== 0 || b[9] !== 0 || b[10] !== 0 || b[11] !== 13) return false;
  if (b[12] !== 0x49 || b[13] !== 0x48 || b[14] !== 0x44 || b[15] !== 0x52) return false;
  const w = readIntBE(b, 16) >>> 0, h = readIntBE(b, 20) >>> 0;
  if (w < 16 || h < 16 || w > 4096 || h > 4096) return false;
  const n = b.length;
  return b[n - 8] === 0x49 && b[n - 7] === 0x45 && b[n - 6] === 0x4E && b[n - 5] === 0x44;
}

export function isJpegTileBytes(b) {
  if (!b || b.length < 64 || b[0] !== 0xFF || b[1] !== 0xD8) return false;
  const from = Math.max(2, b.length - 32);
  for (let i = b.length - 2; i >= from; i--) if (b[i] === 0xFF && b[i + 1] === 0xD9) return true;
  return false;
}

export function isWebpTileBytes(b) {
  if (!b || b.length < 32) return false;
  if (b[0] !== 0x52 || b[1] !== 0x49 || b[2] !== 0x46 || b[3] !== 0x46) return false;
  if (b[8] !== 0x57 || b[9] !== 0x45 || b[10] !== 0x42 || b[11] !== 0x50) return false;
  const riffSize = ((b[4] & 0xff) | ((b[5] & 0xff) << 8) | ((b[6] & 0xff) << 16) | (b[7] << 24)) >>> 0;
  return riffSize > 0 && riffSize + 8 <= b.length + 1;
}

export function isValidTileBytes(b) {
  if (!b || b.byteLength === undefined) return false;
  if (b.length < 24 || b.length > 2_000_000) return false;
  return isPngTileBytes(b) || isJpegTileBytes(b) || isWebpTileBytes(b);
}

export function sniffTileMimeFromBytes(b) {
  if (isPngTileBytes(b)) return 'image/png';
  if (isJpegTileBytes(b)) return 'image/jpeg';
  if (isWebpTileBytes(b)) return 'image/webp';
  return 'application/octet-stream';
}
