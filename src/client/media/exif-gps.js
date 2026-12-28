// 纯 JS JPEG EXIF 读取器（只读 DataView/Buffer 兼容 Uint8Array，无第三方依赖）：
// 在上传前于客户端压缩重绘之前调用——Canvas 重绘会剥离 EXIF，而原图里的 GPS 与拍摄时间正藏在这里。
// 提取失败（非 JPEG、无 APP1 EXIF、字段缺失）一律安全返回 null，绝不抛错阻断上传。

function readAscii(view, start, len) {
  let s = '';
  for (let i = 0; i < len; i++) {
    const c = view.getUint8(start + i);
    if (!c) break;
    s += String.fromCharCode(c);
  }
  return s.trim();
}

function parseTiff(view, tiffStart, tiffEnd) {
  if (tiffStart + 8 > tiffEnd) return {};
  const bo = view.getUint16(tiffStart, true);
  const little = bo === 0x4949; // 'II'
  const big = bo === 0x4d4d; // 'MM'
  if (!little && !big) return {};
  const le = little;
  const u16 = (o) => view.getUint16(o, le);
  const u32 = (o) => view.getUint32(o, le);

  const ifd0 = u32(tiffStart + 4);
  const safeOffset = (rel) => {
    const abs = tiffStart + rel;
    return abs >= tiffStart && abs + 4 <= tiffEnd ? abs : -1;
  };

  const readEntries = (ifdRel) => {
    const base = safeOffset(ifdRel);
    if (base < 0) return new Map();
    const n = u16(base);
    const map = new Map();
    for (let i = 0; i < n; i++) {
      const p = base + 2 + i * 12;
      if (p + 12 > tiffEnd) break;
      const tag = u16(p);
      const type = u16(p + 2);
      const count = u32(p + 4);
      const valOff = u32(p + 8);
      let dataPos = p + 8;
      const typeBytes = type === 2 || type === 7 ? 1 : (type === 1 || type === 6 ? 1 : (type === 3 || type === 8 ? 2 : (type === 5 || type === 10 ? 8 : 4)));
      const totalBytes = typeBytes * count;
      if (totalBytes > 4) dataPos = safeOffset(valOff);
      if (dataPos < 0 || dataPos + totalBytes > tiffEnd) continue;
      map.set(tag, { type, count, dataPos, readU32: (k) => u32(dataPos + k * typeBytes) });
    }
    return map;
  };

  const out = {};
  const ifd0Tags = readEntries(ifd0);
  // DateTimeOriginal：优先 Exif SubIFD (tag 0x8769 → tag 0x9003)，退回 IFD0 0x0132 DateTime
  let dtStr = '';
  const exifPtr = ifd0Tags.get(0x8769);
  if (exifPtr) {
    const exTags = readEntries(exifPtr.readU32(0));
    const dto = exTags.get(0x9003);
    if (dto && dto.type === 2) dtStr = readAscii(view, dto.dataPos, Math.min(dto.count, 32));
  }
  if (!dtStr && ifd0Tags.get(0x0132)) {
    const dt = ifd0Tags.get(0x0132);
    dtStr = readAscii(view, dt.dataPos, Math.min(dt.count, 32));
  }
  if (/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}/.test(dtStr)) out.dateTimeOriginal = dtStr.slice(0, 19);

  // GPS IFD：tag 0x8825 → 0x0001 纬度参照 / 0x0002 纬度三元组 / 0x0003 经度参照 / 0x0004 经度三元组
  const gpsPtr = ifd0Tags.get(0x8825);
  if (gpsPtr) {
    const gpsBase = safeOffset(gpsPtr.readU32(0));
    if (gpsBase >= 0 && gpsBase + 2 <= tiffEnd) {
      const n = u16(gpsBase);
      const entries = {};
      for (let i = 0; i < n; i++) {
        const p = gpsBase + 2 + i * 12;
        if (p + 12 > tiffEnd) break;
        const tag = u16(p), type = u16(p + 2), count = u32(p + 4);
        const typeSize = type === 5 || type === 10 ? 8 : (type === 2 ? 1 : 4);
        let dp = p + 8;
        if (typeSize * count > 4) {
          const voff = u32(p + 8);
          dp = tiffStart + voff;
        }
        entries[tag] = { type, count, dp };
      }
      const refOf = (e) => e && e.dp < tiffEnd ? readAscii(view, e.dp, Math.min(e.count, 4)).toUpperCase() : '';
      const rat3 = (e) => {
        if (!e || e.type !== 5 || e.count < 3 || e.dp < 0 || e.dp + 24 > tiffEnd) return null;
        const parts = [];
        for (let k = 0; k < 3; k++) {
          const num = view.getUint32(e.dp + k * 8, le);
          const den = view.getUint32(e.dp + k * 8 + 4, le);
          parts.push(den === 0 ? 0 : num / den);
        }
        return parts[0] + parts[1] / 60 + parts[2] / 3600;
      };
      const latRef = refOf(entries[1]), lonRef = refOf(entries[3]);
      let lat = rat3(entries[2]), lon = rat3(entries[4]);
      if (lat !== null && lon !== null) {
        if (latRef === 'S') lat = -Math.abs(lat);
        if (lonRef === 'W') lon = -Math.abs(lon);
        if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)) {
          out.lat = Math.round(lat * 1e6) / 1e6;
          out.lon = Math.round(lon * 1e6) / 1e6;
        }
      }
    }
  }
  return out;
}

/** @param {ArrayBuffer|Uint8Array} input 原始 JPEG 文件的二进制内容（未压缩前） */
export function parseExifMetadata(input) {
  const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!u8 || u8.length < 32 || u8[0] !== 0xff || u8[1] !== 0xd8) return { lat: null, lon: null, takenAtMs: null };
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let pos = 2;
  while (pos + 4 <= u8.length) {
    if (u8[pos] !== 0xff) break;
    // 跳过填充 FF
    let markerPos = pos;
    while (markerPos < u8.length && u8[markerPos] === 0xff) markerPos++;
    if (markerPos >= u8.length) break;
    const marker = u8[markerPos];
    pos = markerPos + 1;
    if (marker === 0xd9 || marker === 0xda) break; // EOI 或 SOS 图像数据开始后不再解析段
    if (pos + 2 > u8.length) break;
    const segLen = view.getUint16(pos, false);
    if (segLen < 2 || pos + segLen > u8.length) break;
    const segStart = pos + 2;
    const segEnd = pos + segLen;

    if (marker === 0xe1 && segEnd - segStart >= 8) {
      // 'Exif\0\0'
      const hdr = String.fromCharCode(u8[segStart], u8[segStart + 1], u8[segStart + 2], u8[segStart + 3]);
      if (hdr === 'Exif' && u8[segStart + 4] === 0 && u8[segStart + 5] === 0) {
        try {
          const r = parseTiff(view, segStart + 6, segEnd);
          const takenAtMs = r.dateTimeOriginal ? exifDateToMs(r.dateTimeOriginal) : null;
          return { lat: r.lat ?? null, lon: r.lon ?? null, takenAtMs };
        } catch {
          return { lat: null, lon: null, takenAtMs: null };
        }
      }
    }
    pos = segEnd;
  }
  return { lat: null, lon: null, takenAtMs: null };
}

function exifDateToMs(s) {
  // EXIF 是本地拍摄时间无时区：按本地日历日构造（避免跨日偏一天；显示以日期为主）
  const m = s.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return Number.isFinite(d.getTime()) ? d.getTime() : null;
}
