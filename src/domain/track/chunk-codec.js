// PTC1 不可变轨迹分块纯二进制编解码（未压缩帧体；零第三方依赖、零压缩库引用，gzip 由 shared/track/ptc1-gzip.js 端口层处理）
// 线格式契约（所有多字节字段一律由 DataView 显式 littleEndian=true 读写，绝不依赖宿主 CPU 字节序）：
//   固定 24 字节头：
//     [0]     u8    格式版本 = 1（首字节必须为 1）
//     [1..3]  u8×3  ASCII 魔数 'P','T','C'
//     [4..5]  u16   头字节数 headerBytes = 24
//     [6..7]  u16   单点字节步长 stride = 25
//     [8..15] f64   baseEpochMs（相对偏移基准毫秒，float64 对安全整数毫秒精确）
//     [16..19] u32  点数 pointCount
//     [20..23] u32  负载字节数 payloadBytes = pointCount * 25
//   每个点 25 字节（紧凑未对齐，DataView 原生支持任意偏移精确读写）：
//     [0..3]   i32  相对 baseEpochMs 的毫秒偏移（FLAG_NO_TIME 点写 0）
//     [4..7]   i32  纬度 × 1e7 四舍五入整数（WGS84，约厘米级量化）
//     [8..11]  i32  经度 × 1e7 四舍五入整数
//     [12..15] f32  海拔米 ele（null 写 NaN）
//     [16..19] f32  速度 m/s speed（null 写 NaN）
//     [20..23] f32  水平精度米 acc（null 写 NaN）
//     [24]     u8   flags 位掩码（bit0 合成 SYNTHETIC、bit1 推算精度 ACC_ESTIMATED、bit2 无时间 NO_TIME、bit3 段起点 SEGMENT_START、bit4 route 段 SEGMENT_ROUTE）
import { isValidLatLon } from './geo.js';

export const PTC1_FORMAT_VERSION = 1;
export const PTC1_MAGIC = Object.freeze([0x50, 0x54, 0x43]); // 'P','T','C'
export const PTC1_HEADER_BYTES = 24;
export const PTC1_POINT_STRIDE = 25;

export const POINT_FLAGS = Object.freeze({
  SYNTHETIC: 0x01,
  ACC_ESTIMATED: 0x02,
  NO_TIME: 0x04,
  SEGMENT_START: 0x08, // 云打包扁平化时标记原 TrackSession 新段首点；分块解码后据此无损还原段边界，防跨断段误连线
  SEGMENT_ROUTE: 0x10, // 标记该段 kind='route'（缺省为 'track'）
});

export const PTC1_DEFAULT_MAX_POINTS = 2000; // 常规分块建议 200–500 点；解码默认上限给 2000 防异常大包
export const PTC1_HARD_MAX_POINTS = 50000;

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
const f32nan = NaN;

function toUint8View(input) {
  if (input instanceof Uint8Array) return new Uint8Array(input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength));
  if (input instanceof ArrayBuffer) return new Uint8Array(input.slice(0));
  throw new Error('PTC1 输入必须是 Uint8Array 或 ArrayBuffer');
}

function resolveFlags(p) {
  const base = Number.isInteger(p.flags) ? p.flags : (
    (p.synthetic ? POINT_FLAGS.SYNTHETIC : 0)
    | (p.accEstimated ? POINT_FLAGS.ACC_ESTIMATED : 0)
  );
  if (base < 0 || base > 255) throw new Error('points.flags 必须在 0–255 整数范围内');
  // NO_TIME 位必须与 timeMs 是否为空严格一致，防止把 baseEpochMs 误读成伪造观测时间
  return base | (p.timeMs === null || p.timeMs === undefined ? POINT_FLAGS.NO_TIME : 0);
}

function assertOptionalFinite(v, label) {
  if (v !== null && v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) {
    throw new Error(label + ' 必须是有限数值或 null');
  }
}

export function encodeChunkBody(points, { baseEpochMs, maxPoints = PTC1_DEFAULT_MAX_POINTS } = {}) {
  if (!Number.isInteger(maxPoints) || maxPoints < 1 || maxPoints > PTC1_HARD_MAX_POINTS) throw new Error('maxPoints 必须在 1 到硬上限之间');
  if (!Array.isArray(points) || points.length < 1) throw new Error('PTC1 分块至少包含 1 个点');
  if (points.length > maxPoints || maxPoints > PTC1_HARD_MAX_POINTS) throw new Error('PTC1 点数超过单块上限: ' + maxPoints);

  // 默认基准取块内首个有效时间戳而非机械取首点：首点可能属于无时间几何段，取 0 会让同块后续真实 epoch 毫秒超出 int32 ±24.8 天偏移
  const firstTimed = points.find((pt) => pt && Number.isFinite(pt.timeMs));
  const resolvedBase = baseEpochMs !== undefined
    ? baseEpochMs
    : (firstTimed ? firstTimed.timeMs : 0);
  if (typeof resolvedBase !== 'number' || !Number.isFinite(resolvedBase) || Math.abs(resolvedBase) > Number.MAX_SAFE_INTEGER) {
    throw new Error('baseEpochMs 必须是有限安全整数毫秒');
  }

  // 先全量预检再分配缓冲区，失败不产半成品
  const records = points.map((p) => {
    if (!p || !isValidLatLon(p.lat, p.lon)) throw new Error('PTC1 点含非法 WGS84 坐标');
    const noTime = p.timeMs === null || p.timeMs === undefined;
    let relMs = 0;
    if (!noTime) {
      if (!Number.isFinite(p.timeMs)) throw new Error('PTC1 timeMs 必须为有限毫秒或 null');
      relMs = Math.round(p.timeMs - resolvedBase);
      if (relMs < INT32_MIN || relMs > INT32_MAX) throw new Error('PTC1 点相对时间偏移超出 int32（±24.8 天）范围');
    }
    assertOptionalFinite(p.ele, 'ele');
    assertOptionalFinite(p.speed, 'speed');
    assertOptionalFinite(p.acc, 'acc');
    return { latE7: Math.round(p.lat * 1e7), lonE7: Math.round(p.lon * 1e7), relMs, noTime, ele: p.ele, speed: p.speed, acc: p.acc, flags: resolveFlags(p) };
  });

  const totalBytes = PTC1_HEADER_BYTES + records.length * PTC1_POINT_STRIDE;
  const buf = new ArrayBuffer(totalBytes);
  const dv = new DataView(buf);
  const out = new Uint8Array(buf);

  dv.setUint8(0, PTC1_FORMAT_VERSION);
  dv.setUint8(1, PTC1_MAGIC[0]);
  dv.setUint8(2, PTC1_MAGIC[1]);
  dv.setUint8(3, PTC1_MAGIC[2]);
  dv.setUint16(4, PTC1_HEADER_BYTES, true); // little-endian 显式 true
  dv.setUint16(6, PTC1_POINT_STRIDE, true);
  dv.setFloat64(8, resolvedBase, true);
  dv.setUint32(16, records.length, true);
  dv.setUint32(20, records.length * PTC1_POINT_STRIDE, true);

  let off = PTC1_HEADER_BYTES;
  for (const r of records) {
    dv.setInt32(off, r.noTime ? 0 : r.relMs, true);
    dv.setInt32(off + 4, r.latE7, true);
    dv.setInt32(off + 8, r.lonE7, true);
    dv.setFloat32(off + 12, r.ele == null ? f32nan : r.ele, true);
    dv.setFloat32(off + 16, r.speed == null ? f32nan : r.speed, true);
    dv.setFloat32(off + 20, r.acc == null ? f32nan : r.acc, true);
    dv.setUint8(off + 24, r.flags);
    off += PTC1_POINT_STRIDE;
  }
  return out;
}

function readNullableFloat(dv, byteOffset) {
  const v = dv.getFloat32(byteOffset, true);
  if (Number.isNaN(v)) return null;
  if (!Number.isFinite(v)) throw new Error('PTC1 浮点字段含非法 Infinity 值');
  return v;
}

export function decodeChunkBody(input, { maxPoints = PTC1_DEFAULT_MAX_POINTS } = {}) {
  if (!Number.isInteger(maxPoints) || maxPoints < 1 || maxPoints > PTC1_HARD_MAX_POINTS) throw new Error('maxPoints 必须在 1 到硬上限之间');
  const bytes = toUint8View(input);
  if (bytes.byteLength < PTC1_HEADER_BYTES) throw new Error('PTC1 字节长度小于最小头长，数据被截断');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const version = dv.getUint8(0);
  if (version !== PTC1_FORMAT_VERSION) throw new Error('PTC1 不支持格式版本: ' + version);
  if (dv.getUint8(1) !== PTC1_MAGIC[0] || dv.getUint8(2) !== PTC1_MAGIC[1] || dv.getUint8(3) !== PTC1_MAGIC[2]) {
    throw new Error('PTC1 魔数不匹配（不是有效 PTC1 数据）');
  }
  const headerBytes = dv.getUint16(4, true);
  const stride = dv.getUint16(6, true);
  if (headerBytes !== PTC1_HEADER_BYTES || stride !== PTC1_POINT_STRIDE) {
    throw new Error('PTC1 头长或点步长字段异常，拒绝解析');
  }
  const baseEpochMs = dv.getFloat64(8, true);
  if (!Number.isFinite(baseEpochMs)) throw new Error('PTC1 baseEpochMs 非有限数值');
  const pointCount = dv.getUint32(16, true);
  const payloadBytes = dv.getUint32(20, true);

  // 任何数组分配之前先核上限与精确字节长度，防压缩炸弹/畸形长度声明
  if (pointCount > maxPoints || maxPoints > PTC1_HARD_MAX_POINTS) throw new Error('PTC1 声明点数超过允许上限');
  if (payloadBytes !== pointCount * stride || bytes.byteLength !== headerBytes + payloadBytes) {
    throw new Error('PTC1 字节长度与点数声明不一致（疑似截断或垃圾尾缀）');
  }

  const points = [];
  let off = headerBytes;
  for (let i = 0; i < pointCount; i++) {
    const relMs = dv.getInt32(off, true);
    const lat = dv.getInt32(off + 4, true) / 1e7;
    const lon = dv.getInt32(off + 8, true) / 1e7;
    const flags = dv.getUint8(off + 24);
    if (!isValidLatLon(lat, lon)) throw new Error('PTC1 解码坐标越界');
    const noTime = (flags & POINT_FLAGS.NO_TIME) !== 0;
    const timeMs = noTime ? null : baseEpochMs + relMs;
    if (noTime === false && !Number.isFinite(timeMs)) throw new Error('PTC1 解码时间戳溢出');
    points.push({
      lat,
      lon,
      ele: readNullableFloat(dv, off + 12),
      timeMs,
      speed: readNullableFloat(dv, off + 16),
      acc: readNullableFloat(dv, off + 20),
      flags,
    });
    off += stride;
  }
  return { version: PTC1_FORMAT_VERSION, baseEpochMs, pointCount, points };
}

export const DEFAULT_CHUNK_PLAN = Object.freeze({ maxPoints: 400, maxSpanMs: 20 * 60 * 1000 });

/**
 * 轨迹点序列分块规划（纯函数，产出深冻结不可变 chunk 计划）：
 *  - 每块满足 maxPoints（默认 400）与 maxSpanMs（默认 20 分钟）双阈值；
 *  - 相邻块共享前一块最后 1 个点作为首点（carryOverFirst=true），保证单独拉取某块时线条不断；
 *  - 每块至少含 1 个新点，绝不产纯重复块或死循环；点对象深拷贝后冻结，外部后续改动原数组不影响封口块。
 */
export function packTrackIntoChunks(inputPoints, { maxPoints = DEFAULT_CHUNK_PLAN.maxPoints, maxSpanMs = DEFAULT_CHUNK_PLAN.maxSpanMs } = {}) {
  if (!Array.isArray(inputPoints) || !inputPoints.length) return [];
  if (maxPoints < 2) throw new Error('maxPoints 至少为 2（含 1 个共享边界点时仍有新点可装）');
  const src = inputPoints.map((p) => ({ ...p }));

  const chunks = [];
  let cursor = 0;
  while (cursor < src.length) {
    const isFirst = chunks.length === 0;
    const startIdx = isFirst ? cursor : cursor - 1; // 后续块带上一块末点做 carryOver
    const seq = chunks.length;
    const pts = [{ ...src[startIdx] }];
    let idx = startIdx + 1;
    let uniqueAdded = 0;

    // 计算基准时间用于块跨度判断（取本块首点的有效时间）
    const baseT = Number.isFinite(pts[0].timeMs) ? pts[0].timeMs : null;
    while (idx < src.length) {
      if (pts.length >= maxPoints && uniqueAdded >= 1) break;
      const next = src[idx];
      if (baseT !== null && Number.isFinite(next.timeMs) && uniqueAdded >= 1 && (next.timeMs - baseT) > maxSpanMs) break;
      pts.push({ ...next });
      uniqueAdded++;
      idx++;
    }

    // 若循环因点数上限提前退出，cursor 指向下一块应消费的位置（避免 carryOver 重复消费同一点导致跳点）
    // 注意：idx 指向下一个未装入的点；下一块 startIdx 为本块最后一个输入点索引 idx-1，因此下一轮 cursor 应设为 idx。
    cursor = idx;

    const frozenPts = pts.map((p) => Object.freeze(p));
    const times = frozenPts.map((p) => p.timeMs).filter((t) => Number.isFinite(t));
    const chunk = {
      seq,
      pointCount: frozenPts.length,
      carryOverFirst: !isFirst,
      startMs: times.length ? Math.min(...times) : null,
      endMs: times.length ? Math.max(...times) : null,
      points: Object.freeze(frozenPts),
    };
    chunks.push(Object.freeze(chunk));

    // 终止防护：若 idx 未前进则强制前进（正常逻辑已保证 uniqueAdded>=1，此处双保险）
    if (cursor <= startIdx) cursor = startIdx + 1;
  }
  return chunks;
}

/**
 * 渲染前合并相邻块：只去掉“紧邻重复”的边界共享点（两者都有相同 timeMs，或无时间但经纬度完全相等），
 * 绝不把非相邻的再次到访同地错误去重。
 */
export function mergeChunksForRender(chunksOrPointArrays = []) {
  const out = [];
  for (const item of chunksOrPointArrays) {
    const list = Array.isArray(item) ? item : (item && item.points) || [];
    for (const p of list) {
      const prev = out[out.length - 1];
      if (prev) {
        const sameTime = Number.isFinite(prev.timeMs) && Number.isFinite(p.timeMs) && prev.timeMs === p.timeMs;
        const sameCoordsNoTime = prev.timeMs == null && p.timeMs == null && prev.lat === p.lat && prev.lon === p.lon;
        if (sameTime || sameCoordsNoTime) continue;
      }
      out.push(p);
    }
  }
  return out;
}
