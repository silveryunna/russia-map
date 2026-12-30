// 浏览器图片压缩与上传预处理（EXIF 在 Canvas 重绘前从原图 File 读取）
// V2 规格：view 长边 2560px JPEG(0.88)，thumb 480px JPEG(0.82)；可选附带未压缩原图 origBlob（勾选保留原图时）。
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
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片解码失败：HEIC 格式请在牛马旅行 App 内直接选图上传（App 自动转码），或先在系统相册导出为 JPG 后上传'));
    };
    img.src = url;
  });
}

function drawScaled(source, w, h, maxEdge, quality) {
  const k = Math.min(1, maxEdge / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k));
  const ch = Math.max(1, Math.round(h * k));
  const cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = 'white'; // 防透明 PNG 转 JPEG 出现黑底
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(source, 0, 0, cw, ch);
  return new Promise((resolve, reject) => {
    cv.toBlob((b) => (b ? resolve({ blob: b, width: cw, height: ch }) : reject(new Error('JPEG 压缩失败'))), 'image/jpeg', quality);
  });
}

export async function preparePhotoBlobsForUpload(file, { keepOriginal = false } = {}) {
  const ab = await file.arrayBuffer();
  const exif = parseExifMetadata(ab); // 必须先于 Canvas 重绘读取
  const img = await loadBitmapOrImg(file);
  try {
    const view = await drawScaled(img.source, img.width, img.height, 2560, 0.88);
    const thumb = await drawScaled(img.source, img.width, img.height, 480, 0.82);
    return {
      viewBlob: view.blob,
      thumbBlob: thumb.blob,
      origBlob: keepOriginal ? file : null,
      width: view.width,
      height: view.height,
      lat: exif.lat,
      lon: exif.lon,
      takenAtMs: exif.takenAtMs,
    };
  } finally {
    img.close();
  }
}

/** 兼容旧签名（fullBlob 即新的 viewBlob） */
export async function prepareImageForUpload(file) {
  const r = await preparePhotoBlobsForUpload(file, { keepOriginal: false });
  return { fullBlob: r.viewBlob, thumbBlob: r.thumbBlob, width: r.width, height: r.height, lat: r.lat, lon: r.lon, takenAtMs: r.takenAtMs };
}
