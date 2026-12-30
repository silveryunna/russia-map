// 极简 KMZ（ZIP 容器）条目读取（纯 Node 标准库 node:zlib，零新增依赖）
// 支持 store(method=0) 与 deflate(method=8) 两种标准 ZIP 条目；拒绝 Zip Slip 与越界偏移。
import { inflateRawSync } from 'node:zlib';

export function listZipEntries(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('ZIP 文件过小或不是有效 ZIP');
  // 从尾部搜索 End of Central Directory (0x06054b50)，最多回看 65557 字节
  const minPos = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('ZIP 缺少中央目录结束记录（EOCD）');
  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (offset + 46 > buf.length || buf.readUInt32LE(offset) !== 0x02014b50) throw new Error('ZIP 中央目录损坏');
    const method = buf.readUInt16LE(offset + 10);
    const compSize = buf.readUInt32LE(offset + 20);
    const uncompSize = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');
    out.push({ name, method, compSize, uncompSize, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

export function readZipEntry(buf, entry) {
  if (!entry) throw new Error('ZIP 条目不存在');
  // 防 Zip Slip（本函数只解压到内存，但同样拒绝可疑路径）
  if (entry.name.includes('..') || entry.name.startsWith('/') || /^[A-Za-z]:/.test(entry.name)) throw new Error('ZIP 包含非法路径条目');
  const lo = entry.localOffset;
  if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) throw new Error('ZIP local header 损坏');
  const nameLen = buf.readUInt16LE(lo + 26);
  const extraLen = buf.readUInt16LE(lo + 28);
  const start = lo + 30 + nameLen + extraLen;
  const end = start + entry.compSize;
  if (end > buf.length) throw new Error('ZIP 数据越界');
  if (entry.uncompSize > 64 * 1024 * 1024) throw new Error('KMZ 解压后超过 64MB 安全上限');
  const raw = buf.subarray(start, end);
  if (entry.method === 0) return Buffer.from(raw);
  if (entry.method === 8) return inflateRawSync(raw, { maxOutputLength: 64 * 1024 * 1024 });
  throw new Error(`不支持的 ZIP 压缩方式：${entry.method}`);
}

export function extractFirstKmlFromKmz(buf) {
  const entries = listZipEntries(buf);
  const kmlEntry = entries.find((e) => /\.kml$/i.test(e.name) && !e.name.startsWith('__MACOSX/'));
  if (!kmlEntry) throw new Error('KMZ 内未找到 .kml 文件');
  return readZipEntry(buf, kmlEntry).toString('utf8');
}
