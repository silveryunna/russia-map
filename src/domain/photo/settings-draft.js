// 相册导入单表单的草稿与字段级脏标记（dirty）纯模型（不可变更新，零 DOM/时钟副作用）。
// 解决「先选后传」与「先传后改」共用一张表单时的两类老毛病：
//  1) 上传模式：uploadSnapshotFromDraft 输出完整上传默认值，入批时冻结，之后改表单绝不串改正在传的这一批；
//  2) 补丁模式：buildBatchPatch 只把用户标记为「将修改」（dirty=true）的字段转成修改补丁，未碰字段绝不覆盖照片原值；
//     并支持清空点位（unlinkPlace）、取消标星（isFavorite:false）、追加进新相册（含 '__new__' 占位解析）。
// 相册归属按拍板口径：选中相册则「追加」进去（不删原有相册）；选「不放进相册」(albumId='') 时不改动相册归属并给出提示。
// keepOriginal 是上传时的文件字节属性，只能随新照片上传生效，事后补丁无法补传原图，故不进入批保存 dirty 项。

import { DEFAULT_UPLOAD_SETTINGS, normalizeUploadSettings } from './upload-policy.js';

export const PATCHABLE_DRAFT_FIELDS = Object.freeze(['visibility', 'albumId', 'placeId', 'isFavorite']);

export function createSettingsDraft(initial = {}) {
  const norm = normalizeUploadSettings({ ...DEFAULT_UPLOAD_SETTINGS, ...initial });
  return {
    values: {
      ...norm,
      newAlbumTitle: String(initial.newAlbumTitle || '').slice(0, 80),
      placeName: String(initial.placeName || ''),
    },
    dirty: {},
  };
}

export function setDraftField(draft, key, value) {
  const cur = draft && draft.values ? draft : createSettingsDraft();
  const nextValues = { ...cur.values, [key]: value };
  const nextDirty = { ...cur.dirty, [key]: true };
  // 改「新相册名称」意味着要把本批放进这个新相册，自动联动相册项为「将修改」
  if (key === 'newAlbumTitle' && String(nextValues.albumId || '') === '__new__') nextDirty.albumId = true;
  return { values: nextValues, dirty: nextDirty };
}

export function withDraftValuesSilently(draft, patchValues = {}) {
  const cur = draft && draft.values ? draft : createSettingsDraft();
  return { values: { ...cur.values, ...patchValues }, dirty: { ...cur.dirty } };
}

export function toggleDraftFieldApply(draft, key) {
  const cur = draft && draft.values ? draft : createSettingsDraft();
  return { values: { ...cur.values }, dirty: { ...cur.dirty, [key]: !cur.dirty[key] } };
}

export function setPatchableFieldsApply(draft, flag) {
  const cur = draft && draft.values ? draft : createSettingsDraft();
  const nextDirty = { ...cur.dirty };
  for (const k of PATCHABLE_DRAFT_FIELDS) nextDirty[k] = flag === true;
  return { values: { ...cur.values }, dirty: nextDirty };
}

export function resetDraftDirty(draft) {
  const cur = draft && draft.values ? draft : createSettingsDraft();
  return { values: { ...cur.values }, dirty: {} };
}

/** 上传快照（纯上传参数 + 新建相册标题）：入批那一刻冻结，与后续表单编辑隔离 */
export function uploadSnapshotFromDraft(draft) {
  const cur = draft && draft.values ? draft : createSettingsDraft();
  const norm = normalizeUploadSettings(cur.values);
  return {
    ...norm,
    newAlbumTitle: String(cur.values.newAlbumTitle || '').trim(),
  };
}

export function newAlbumTitleFor(snapshotOrDraftValues, fallbackDateLabel = '') {
  const t = String((snapshotOrDraftValues && snapshotOrDraftValues.newAlbumTitle) || '').trim();
  return t || `相册 ${fallbackDateLabel || '新建'}`; // 纯函数不读时钟：日期文案由调用方格式化后传入
}

/**
 * 由当前草稿 dirty 标记构造「应用到本批」补丁输入：
 * resolvedNewAlbumId：当需要新建相册时由管理器提前建好后传入的真实 albumId（传 null 表示尚未解析，由返回 needsAlbumCreate 提示调用方先建）。
 * 返回 { body, touchedCount, effectiveCount, needsAlbumCreate, newAlbumTitle, hint }。
 *  body 即 POST /api/v1/photos/batch-apply 除 ids 外的请求字段。
 */
export function buildBatchPatch(draft, resolvedNewAlbumId = '') {
  const cur = draft && draft.values ? draft : createSettingsDraft();
  const d = cur.dirty || {};
  const v = cur.values || {};
  const touchedCount = PATCHABLE_DRAFT_FIELDS.filter((k) => !!d[k]).length;
  const body = {};
  const hints = [];

  if (d.visibility) {
    body.visibility = normalizeUploadSettings({ visibility: v.visibility }).visibility;
  }
  if (d.isFavorite) {
    body.isFavorite = v.isFavorite === true; // false 即显式取消标星
  }

  let needsAlbumCreate = false;
  let newAlbumTitle = '';
  if (d.albumId) {
    const aid = String(v.albumId || '').trim();
    if (aid === '__new__') {
      newAlbumTitle = newAlbumTitleFor(v);
      if (resolvedNewAlbumId) body.addToAlbumId = String(resolvedNewAlbumId);
      else needsAlbumCreate = true;
    } else if (aid) {
      body.addToAlbumId = aid;
    } else {
      // 按拍板：albumId 清空（不放进相册）时不做相册归属改动，只给出明示提示
      hints.push('已选「不放进相册」：按当前规则不改动照片原有相册归属，请选择要追加进的相册后应用');
    }
  }

  if (d.placeId) {
    const pid = String(v.placeId || '').trim();
    if (pid) body.linkPlaceId = pid;
    else body.unlinkPlace = true; // 显式清空点位挂接
  }

  return {
    body,
    touchedCount,
    effectiveCount: Object.keys(body).length + (needsAlbumCreate ? 1 : 0),
    needsAlbumCreate,
    newAlbumTitle,
    hint: hints.join('；'),
  };
}
