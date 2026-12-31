// 全站照片上传参数唯一策略与默认值（纯函数，零 DOM/时钟，Node 可直接单测）。
// 导入页、详情卡传图、笔记插图、Web 传输适配器与 App 原生后台入队参数全部共用这一份口径，杜绝默认值打架。

export const PHOTO_VISIBILITIES = Object.freeze(['private', 'team', 'public']);

export const DEFAULT_UPLOAD_SETTINGS = Object.freeze({
  visibility: 'private',
  albumId: '',
  placeId: '',
  isFavorite: false,
  keepOriginal: false, // 全站统一默认不保留未压缩原图（用户显式勾选才保留）
  note: '',
});

export function normalizeVisibilityInput(raw, fallback = 'private') {
  const v = String(raw == null ? '' : raw).trim();
  return PHOTO_VISIBILITIES.includes(v) ? v : fallback;
}

/** 把任意来源（表单草稿、外部预填）归一化为干净的上传参数对象 */
export function normalizeUploadSettings(raw = {}) {
  const s = raw || {};
  return {
    visibility: normalizeVisibilityInput(s.visibility, DEFAULT_UPLOAD_SETTINGS.visibility),
    albumId: s.albumId ? String(s.albumId).trim() : '',
    placeId: s.placeId ? String(s.placeId).trim() : '',
    isFavorite: s.isFavorite === true,
    keepOriginal: s.keepOriginal === true,
    note: s.note != null ? String(s.note).slice(0, 300) : '',
  };
}

/** 用真实解析出的相册 id 替换快照中的占位（如 '__new__'），返回新快照不改原对象 */
export function withResolvedAlbumId(snapshot, albumId) {
  return { ...snapshot, albumId: String(albumId || '').trim() };
}
