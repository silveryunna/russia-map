#!/usr/bin/env node
// PTC1 纯二进制分块编码 + 标准 gzip 适配测试（自造数据；含 Node zlib 双向互解、小端字节直验、炸弹与篡改防御）
import assert from 'node:assert/strict';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  PTC1_FORMAT_VERSION, PTC1_MAGIC, PTC1_HEADER_BYTES, PTC1_POINT_STRIDE, POINT_FLAGS, PTC1_HARD_MAX_POINTS,
  encodeChunkBody, decodeChunkBody, packTrackIntoChunks, mergeChunksForRender,
} from '../src/domain/track/chunk-codec.js';
import { encodePtc1Gzip, decodePtc1Gzip, gzipCompressBytes, gunzipBytesSafe, sha256HexOfBytes } from '../src/shared/track/ptc1-gzip.js';

const BASE = 1700000000000;
const i32BytesLE = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];

// ---- 1. 字节级布局与显式 little-endian 验证（不依赖宿主 CPU 字节序） ----
{
  const pts = [{ lat: 31.2345678, lon: 121.45, timeMs: BASE + 258 }, { lat: 31.2, lon: 121.5, timeMs: BASE }];
  const body = encodeChunkBody(pts, { baseEpochMs: BASE });
  assert.equal(body.byteLength, PTC1_HEADER_BYTES + 2 * PTC1_POINT_STRIDE);
  assert.equal(body[0], PTC1_FORMAT_VERSION);
  assert.deepEqual([...body.slice(1, 4)], PTC1_MAGIC);
  const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  assert.equal(dv.getUint16(4, true), PTC1_HEADER_BYTES);
  assert.equal(dv.getUint16(6, true), PTC1_POINT_STRIDE);
  assert.equal(dv.getFloat64(8, true), BASE);
  assert.equal(dv.getUint32(16, true), 2);
  assert.equal(dv.getUint32(20, true), 50);
  // relMs = 258 = 0x102 → 小端字节序列必须为 [02, 01, 00, 00]
  assert.deepEqual([...body.slice(24, 28)], i32BytesLE(258), 'relTimeMs 多字节必须按 little-endian 排在最低有效字节在前');
}

// ---- 2. 丰富可选字段与 NaN 哨兵往返：null 海拔/速度/精度、无时间点、合成标记、推算精度 ----
{
  const src = [];
  for (let i = 0; i < 300; i++) {
    src.push({
      lat: 31 + i * 0.000123456,
      lon: 121.4 + i * 0.000234567,
      ele: i % 5 === 0 ? null : 100.25 + i * 0.37,
      timeMs: i % 7 === 0 ? null : BASE + i * 5000, // 混无时间点（NO_TIME flag）
      speed: i % 4 === 0 ? null : 2.85 + i * 0.01,
      acc: i % 6 === 0 ? null : 6.5,
      ...(i % 3 === 0 ? { accEstimated: true } : {}),
      ...(i % 11 === 0 ? { synthetic: true } : {}),
    });
  }
  const body = encodeChunkBody(src, { baseEpochMs: BASE });
  const dec = decodeChunkBody(body, { maxPoints: 300 });
  assert.equal(dec.version, 1);
  assert.equal(dec.baseEpochMs, BASE);
  assert.equal(dec.pointCount, 300);
  for (let i = 0; i < 300; i++) {
    const a = src[i]; const b = dec.points[i];
    assert.ok(Math.abs(a.lat - b.lat) <= 5.01e-8 && Math.abs(a.lon - b.lon) <= 5.01e-8, '经纬度量化误差在半格 5e-8 度（约 5mm）以内');
    assert.equal(b.ele, a.ele === null ? null : Math.fround(a.ele));
    assert.equal(b.speed, a.speed === null ? null : Math.fround(a.speed));
    assert.equal(b.acc, a.acc === null ? null : Math.fround(a.acc));
    assert.equal(b.timeMs, a.timeMs, '无时间点 timeMs 仍为 null（NO_TIME 位保护）');
    assert.equal((b.flags & POINT_FLAGS.ACC_ESTIMATED) !== 0, !!a.accEstimated);
    assert.equal((b.flags & POINT_FLAGS.SYNTHETIC) !== 0, !!a.synthetic);
    assert.ok(!Object.values(b).some((v) => typeof v === 'number' && Number.isNaN(v)), '解码输出绝不泄漏 NaN 值');
  }
  // 相对 baseEpochMs 负偏移（早于基准时间的点）精确支持
  const neg = decodeChunkBody(encodeChunkBody([{ lat: 0, lon: 0, timeMs: BASE - 3600000 }], { baseEpochMs: BASE })).points[0];
  assert.equal(neg.timeMs, BASE - 3600000);
  // 非零 byteOffset 的 Uint8Array 视图（子切片）同样正确解码
  const padded = new Uint8Array(body.byteLength + 16);
  padded.set(body, 13);
  const subView = new Uint8Array(padded.buffer, 13, body.byteLength);
  assert.deepEqual(decodeChunkBody(subView, { maxPoints: 300 }), dec, '带 byteOffset 的 Uint8Array 视图零错位解码');
}

// ---- 3. 篡改、截断、尾缀、越界坐标与硬上限拒绝 ----
{
  const baseBody = encodeChunkBody([{ lat: 31, lon: 121, timeMs: BASE }, { lat: 31.001, lon: 121.001, timeMs: BASE + 1000 }]);
  const clone = () => new Uint8Array(baseBody);

  const v2 = clone(); v2[0] = 2; assert.throws(() => decodeChunkBody(v2), /版本/);
  const mg = clone(); mg[1] = 0x58; assert.throws(() => decodeChunkBody(mg), /魔数/);
  const st = clone(); new DataView(st.buffer).setUint16(6, 24, true); assert.throws(() => decodeChunkBody(st), /步长|头长/);
  assert.throws(() => decodeChunkBody(clone().slice(0, clone().length - 1)), /长度/);
  const extra = new Uint8Array(clone().length + 5); extra.set(clone(), 0); assert.throws(() => decodeChunkBody(extra), /长度/);
  const badPay = clone(); new DataView(badPay.buffer).setUint32(20, 24, true); assert.throws(() => decodeChunkBody(badPay), /不一致|长度/);

  // 超大 pointCount 声明必须在校验长度/分配数组之前直接拒绝
  const hugeCnt = clone(); new DataView(hugeCnt.buffer).setUint32(16, 4000000000); assert.throws(() => decodeChunkBody(hugeCnt), /上限/);
  assert.throws(() => decodeChunkBody(baseBody, { maxPoints: 1e9 }), /上限/, '调用方传超大 maxPoints 也不能越过硬上限');
  assert.equal(PTC1_HARD_MAX_POINTS, 50000);

  const infF = clone(); new DataView(infF.buffer).setFloat32(24 + 12, Infinity, true); assert.throws(() => decodeChunkBody(infF), /Infinity|非法/);
  const latOut = clone(); new DataView(latOut.buffer).setInt32(24 + 4, 950000000, true); assert.throws(() => decodeChunkBody(latOut), /坐标/);

  assert.throws(() => encodeChunkBody([{ lat: 95, lon: 0, timeMs: BASE }]), /坐标/);
  assert.throws(() => encodeChunkBody([{ lat: 0, lon: 0, timeMs: BASE, speed: Infinity }]), /有限/);
  assert.throws(() => encodeChunkBody([{ lat: 0, lon: 0, timeMs: BASE, ele: NaN }]), /有限/);
  assert.throws(() => encodeChunkBody([{ lat: 0, lon: 0, timeMs: BASE + 30 * 86400000 }], { baseEpochMs: BASE }), /int32/);
}

// ---- 4. 分块规划：双阈值、相邻 carryOver 共享 1 点、深冻结不可变、合并还原不重复 ----
{
  const pts = [];
  for (let i = 0; i < 1000; i++) pts.push({ lat: 30 + i * 0.00005, lon: 120 + i * 0.00002, timeMs: BASE + i * 2000 }); // 每点间隔 2s，全长 2000s≈33 分钟
  const snapshot = JSON.stringify(pts);
  const chunks = packTrackIntoChunks(pts, { maxPoints: 120, maxSpanMs: 300 * 1000 }); // 100 点以内且单块 ≤5 分钟
  assert.ok(chunks.length > 5);
  assert.equal(chunks[0].carryOverFirst, false);
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    assert.ok(c.pointCount <= 120, '块点数不超 maxPoints');
    assert.ok(c.endMs - c.startMs <= 300 * 1000, '块时间跨度不超 maxSpanMs');
    assert.equal(Object.isFrozen(c) && Object.isFrozen(c.points) && Object.isFrozen(c.points[0]), true, '封口块与点深冻结');
    if (i > 0) {
      assert.equal(c.carryOverFirst, true);
      assert.deepEqual(c.points[0], chunks[i - 1].points[chunks[i - 1].pointCount - 1], '相邻块共享 1 个边界点');
      assert.ok(c.pointCount >= 2, '非首块至少含 1 个新点');
    }
  }
  const merged = mergeChunksForRender(chunks);
  assert.equal(merged.length, pts.length, '去掉相邻重复边界点后总点数与原始完全一致');
  assert.equal(JSON.stringify(merged), snapshot, '合并后坐标与时间序列与原始逐点一致');

  // 深拷贝验证：外部改原数组不影响已封口块
  pts[0].lat = 55;
  assert.equal(chunks[0].points[0].lat, 30);

  // 非相邻重访同地绝不被误去重（只去紧邻重复）
  const A = { lat: 10, lon: 10, timeMs: 1 }; const B = { lat: 11, lon: 11, timeMs: 2 }; const A2 = { lat: 10, lon: 10, timeMs: 3 };
  const mAdj = mergeChunksForRender([[A, B], [B, A2]]);
  assert.equal(mAdj.length, 3, '跨块相邻重复的 B 去掉 1 个');
  assert.equal(mAdj[0].lat, 10); assert.equal(mAdj[1].lat, 11); assert.equal(mAdj[2].lat, 10, '被 B 隔开、稍后重访的 A 保留');
}

// ---- 5. gzip 标准容器与 Node zlib 双向互解、哈希稳定性 ----
{
  const pts = [];
  for (let i = 0; i < 400; i++) pts.push({ lat: 39.9 + i * 0.0001, lon: 116.4 + i * 0.00005, ele: 50, timeMs: BASE + i * 3000 });

  // 方向 1：我们的 CompressionStream 编码 → Node zlib 解压
  const gz = await encodePtc1Gzip(pts, { baseEpochMs: BASE });
  assert.equal(gz[0], 0x1f); assert.equal(gz[1], 0x8b, '标准 gzip 魔数 1F 8B');
  const nodeUnzipped = gunzipSync(Buffer.from(gz));
  const expectedBody = encodeChunkBody(pts, { baseEpochMs: BASE });
  assert.ok(Buffer.compare(Buffer.from(expectedBody), nodeUnzipped) === 0, '流式压缩产物经 zlib 解压后字节与纯帧体逐字节相同');
  assert.equal(decodeChunkBody(nodeUnzipped).pointCount, 400);

  // 方向 2：Node zlib 压缩帧体 → 我们的 DecompressionStream 解码
  const nodeGz = gzipSync(Buffer.from(expectedBody));
  const decFromNode = await decodePtc1Gzip(new Uint8Array(nodeGz), { maxPoints: 500 });
  assert.equal(decFromNode.pointCount, 400);
  assert.equal(decFromNode.points[123].timeMs, pts[123].timeMs);
  assert.ok(Math.abs(decFromNode.points[123].lat - pts[123].lat) <= 5.01e-8);

  // 默认自往返与内容哈希稳定
  const selfRt = await decodePtc1Gzip(gz, { maxPoints: 500 });
  assert.equal(selfRt.pointCount, 400);
  const h1 = await sha256HexOfBytes(gz); const h2 = await sha256HexOfBytes(gz);
  assert.equal(h1, h2); assert.match(h1, /^[0-9a-f]{64}$/);

  // 直接字节压缩辅助接口互解
  const gzBytes = await gzipCompressBytes(expectedBody);
  assert.ok(Buffer.compare(Buffer.from(gunzipSync(Buffer.from(gzBytes))), Buffer.from(expectedBody)) === 0);
}

// ---- 6. 防压缩炸弹与损坏流：4MB 零数据压成几 KB 必须在流式读取层被截停 ----
{
  const bomb = new Uint8Array(gzipSync(Buffer.alloc(4 * 1024 * 1024, 0)));
  assert.ok(bomb.byteLength < 64 * 1024, '炸弹压缩包本身只有几十 KB');
  await assert.rejects(() => decodePtc1Gzip(bomb), /上限/, 'PTC1 解码在解压过程中超限即中断');
  await assert.rejects(() => gunzipBytesSafe(bomb, { maxOutputBytes: 65536 }), /上限/, '通用防爆弹解压同样截停');
  await assert.rejects(() => decodePtc1Gzip(new Uint8Array([1, 2, 3, 4])), /gzip/);
  const corrupt = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xff]);
  await assert.rejects(() => decodePtc1Gzip(corrupt), /解压失败|损坏/);

  // 注入自定义原生解压 ports 时同样受字节上限约束（不能绕过防爆弹检查）
  await assert.rejects(() => decodePtc1Gzip(new Uint8Array([0x1f, 0x8b, 8, 0]), {
    ports: { decompressGzip: async () => new Uint8Array(200000) },
  }), /上限/, '注入原生解压端口也强制二次检查解压字节上限');
}

console.log('PTC1 二进制分块编解码与 gzip 安全互解测试全部通过（6 大组）');
