// PTC1 标准 gzip 封装与防压缩炸弹流式解压（环境无关：使用标准 Web Streams，浏览器与 Node 22+ 通用）
// 三层防线：
//   1) 压缩包字节数上限 maxCompressedBytes + gzip 魔数 1F 8B 预检；
//   2) DecompressionStream 逐块读取时累计字节，超过 maxOutputBytes 立即 cancel 中断（不把巨型解压结果读进内存）；
//   3) 解压后交给纯 codec 校验版本/魔数/精确 body 字节长度与 pointCount 上限。
// 幂等约定：封口块压缩一次得到固定 gzip Uint8Array 后缓存并重传同一字节串（不同编码器的 gzip 头元数据可能不同，
//   因此跨端幂等 hash 应针对“上传的那份压缩字节”计算，而不是每次重编码再哈希）。提供 sha256HexOfBytes 计算内容寻址哈希。
import { encodeChunkBody, decodeChunkBody, PTC1_DEFAULT_MAX_POINTS, PTC1_HARD_MAX_POINTS } from '../../domain/track/chunk-codec.js';

export const DEFAULT_MAX_COMPRESSED_BYTES = 512 * 1024; // 单块压缩字节默认上限 512KB（正常 400 点块通常只有几 KB）

function toU8(input) {
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (ArrayBuffer.isView(input)) return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  throw new Error('gzip 数据必须是 Uint8Array / ArrayBuffer');
}

function defaultStreamPorts() {
  return {
    CompressionStream: globalThis.CompressionStream,
    DecompressionStream: globalThis.DecompressionStream,
    BlobRef: globalThis.Blob,
  };
}

async function readAllChunks(readableStream, maxTotalBytes, tooLargeMessage) {
  const reader = readableStream.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const len = value && value.byteLength ? value.byteLength : 0;
      total += len;
      if (maxTotalBytes && total > maxTotalBytes) {
        try { await reader.cancel(); } catch { /* 忽略取消异常 */ }
        throw new Error(tooLargeMessage);
      }
      if (len) chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* 已释放 */ }
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

export async function encodePtc1Gzip(points, { baseEpochMs, maxPoints = PTC1_DEFAULT_MAX_POINTS, ports } = {}) {
  const body = encodeChunkBody(points, { baseEpochMs, maxPoints });
  const { CompressionStream: CS, BlobRef: B } = { ...defaultStreamPorts(), ...(ports || {}) };
  if (typeof CS !== 'function' || typeof B !== 'function') throw new Error('当前环境缺少 CompressionStream，请注入原生 gzip ports');
  const cs = new CS('gzip');
  const stream = new B([body]).stream().pipeThrough(cs);
  const compressed = await readAllChunks(stream, 0, '');
  return compressed;
}

/** 便捷方法：直接压缩已编码好的 PTC1 body（测试跨端互解时使用） */
export async function gzipCompressBytes(rawBytes, { ports } = {}) {
  const body = toU8(rawBytes);
  const { CompressionStream: CS, BlobRef: B } = { ...defaultStreamPorts(), ...(ports || {}) };
  if (typeof CS !== 'function' || typeof B !== 'function') throw new Error('当前环境缺少 CompressionStream，请注入原生 gzip ports');
  const stream = new B([body]).stream().pipeThrough(new CS('gzip'));
  return readAllChunks(stream, 0, '');
}

export async function decodePtc1Gzip(compressedInput, {
  maxPoints = PTC1_DEFAULT_MAX_POINTS,
  maxCompressedBytes = DEFAULT_MAX_COMPRESSED_BYTES,
  maxOutputBytes,
  ports,
} = {}) {
  if (!Number.isInteger(maxPoints) || maxPoints < 1 || maxPoints > PTC1_HARD_MAX_POINTS) throw new Error('maxPoints 非法');
  const bytes = toU8(compressedInput);
  if (bytes.byteLength < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('输入不是标准 gzip 数据（缺少 1F 8B 魔数）');
  if (bytes.byteLength > maxCompressedBytes) throw new Error('gzip 压缩包体积超过上限');

  const bodyCap = maxOutputBytes !== undefined
    ? maxOutputBytes
    : (24 + maxPoints * 25); // 未压缩帧体的精确最大可能长度，超过即说明点声明造假或存在炸弹膨胀
  const { DecompressionStream: DS, BlobRef: B } = { ...defaultStreamPorts(), ...(ports || {}) };

  let uncompressed;
  if (typeof ports?.decompressGzip === 'function') {
    uncompressed = toU8(await ports.decompressGzip(bytes, { maxOutputBytes: bodyCap }));
    if (uncompressed.byteLength > bodyCap) throw new Error('解压后体积超过安全上限（疑似压缩炸弹）');
  } else {
    if (typeof DS !== 'function' || typeof B !== 'function') throw new Error('当前环境缺少 DecompressionStream，请注入原生 gzip ports');
    try {
      const stream = new B([bytes]).stream().pipeThrough(new DS('gzip'));
      uncompressed = await readAllChunks(stream, bodyCap, 'gzip 解压后体积超过安全上限（疑似压缩炸弹）');
    } catch (e) {
      if (e && e.message && e.message.includes('上限')) throw e;
      throw new Error('gzip 解压失败（流损坏或被截断）');
    }
  }
  return decodeChunkBody(uncompressed, { maxPoints });
}

export async function gunzipBytesSafe(compressedInput, { maxCompressedBytes = DEFAULT_MAX_COMPRESSED_BYTES, maxOutputBytes = 1024 * 1024 } = {}) {
  const bytes = toU8(compressedInput);
  if (bytes.byteLength < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('输入不是标准 gzip 数据');
  if (bytes.byteLength > maxCompressedBytes) throw new Error('gzip 压缩包体积超过上限');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return readAllChunks(stream, maxOutputBytes, 'gzip 解压后体积超过安全上限（疑似压缩炸弹）');
}

export async function sha256HexOfBytes(bytesInput, cryptoObj = globalThis.crypto) {
  if (!cryptoObj || !cryptoObj.subtle) throw new Error('当前环境缺少 crypto.subtle 以计算内容哈希');
  const b = toU8(bytesInput);
  const copy = new Uint8Array(b.byteLength);
  copy.set(b); // 独立连续切片，避免偏移视图歧义
  const digest = await cryptoObj.subtle.digest('SHA-256', copy.buffer);
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
