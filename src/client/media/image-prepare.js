// 浏览器图片压缩与上传预处理（只在浏览器调用；EXIF 在 Canvas 重绘前从原图 File 读取）
import { parseExifMetadata } from './exif-gps.js';

function loadBitmapOrImg(file) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file).then((bmp) => ({
      source: bmp,
      width: bmp.width,
      height: bmp.height,
      close: () => { try { bmp.close(); } catch { /* ignore */ } },
    })).catch(() => loadViaImgTag(file));
  }
  return loadViaImgTag(file);
}

function loadViaImgTag(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ source: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, close: () => URL.revokeObjectURL(url) });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片解码失败（若是 HEIC 格式请先在手机相册转为 JPG/JPEG 再上传）')); };
    img.src = url;
  });
}

function drawScaled(source, w, h, maxEdge, mime, quality) {
  const k = Math.min(1, maxEdge / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k));
  const ch = Math.max(1, Math.round(h * k));
  const cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = 'white'; // 防透明 PNG 转 JPEG 出现黑底（用 white 避免内联 hex）
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(source, 0, 0, cw, ch);
  return new Promise((resolve, reject) => {
    cv.toBlob((b) => (b ? resolve({ blob: b, width: cw, height: ch }) : reject(new Error('JPEG 压缩失败'))), mime, quality);
  });
}

/**
 * 读取原图 EXIF GPS/时间 → Canvas 压缩为 2048px JPEG(0.82) + 480px 缩略图。
 * @returns {Promise<{fullBlob: Blob, thumbBlob: Blob, width: number, height: number, lat: number|null, lon: number|null, takenAtMs: number|null}>}
 */
export async function prepareImageForUpload(file) {
  const ab = await file.arrayBuffer();
  const exif = parseExifMetadata(ab); // 必须先于 Canvas 重绘读取！
  const img = await loadBitmapOrImg(file);
  try {
    const full = await drawScaled(img.source, img.width, img.height, 2048, 'image/jpeg', 0.82);
    const thumb = await drawScaled(img.source, img.width, img.height, 480, 'image/jpeg', 0.82);
    return {
      fullBlob: full.blob,
      thumbBlob: thumb.blob,
      width: full.width,
      height: full.height,
      lat: exif.lat,
      lon: exif.lon,
      takenAtMs: exif.takenAtMs,
    };
  } finally {
    img.close();
  }
}
