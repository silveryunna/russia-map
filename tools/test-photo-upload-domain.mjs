#!/usr/bin/env node
// 照片上传大一统纯领域层单测：upload-policy / settings-draft（脏标记小签与快照隔离）/ upload-batch（批次状态机与 targetPatch 对账）
import assert from 'node:assert/strict';
import { normalizeUploadSettings, withResolvedAlbumId } from '../src/domain/photo/upload-policy.js';
import {
  createSettingsDraft, setDraftField, toggleDraftFieldApply, setPatchableFieldsApply, resetDraftDirty,
  uploadSnapshotFromDraft, buildBatchPatch, PATCHABLE_DRAFT_FIELDS,
} from '../src/domain/photo/settings-draft.js';
import {
  createBatchItem, createUploadBatch, addItemsToBatch, patchBatchItem, removeItemFromBatch,
  setBatchTargetPatch, readyForTargetPatch, markItemsPatchApplied, syncNativeItemStatus, summarizeBatch,
} from '../src/domain/photo/upload-batch.js';

// 1) 全站统一上传策略默认值（keepOriginal 默认 false，不再原生 true / 网页 false 分裂）
{
  const n = normalizeUploadSettings({});
  assert.equal(n.visibility, 'private');
  assert.equal(n.keepOriginal, false);
  assert.equal(normalizeUploadSettings({ keepOriginal: true }).keepOriginal, true);
  assert.equal(normalizeUploadSettings({ visibility: 'bogus' }).visibility, 'private');
  assert.equal(withResolvedAlbumId({ albumId: '__new__', visibility: 'team' }, 'alb_9').albumId, 'alb_9');
}

// 2) 上传快照隔离：先选设置再上传，上传途中改表单绝不改变已冻结的 snapshot
{
  let d = createSettingsDraft({ visibility: 'team' });
  const snap = uploadSnapshotFromDraft(d);
  d = setDraftField(d, 'visibility', 'public');
  assert.equal(snap.visibility, 'team', '入批后改表单不串改已冻结的上传快照');
  assert.equal(uploadSnapshotFromDraft(d).visibility, 'public', '新上传采用新表单值');
}

// 3) dirty 小签语义：未碰字段不生成操作、点 toggle 可切回保持原值、清空点位与取消标星显式表达
{
  let d = createSettingsDraft({ visibility: 'private', isFavorite: false, placeId: 'p001' });
  assert.equal(buildBatchPatch(d).effectiveCount, 0, '未改动任何字段时不生成补丁');
  d = setDraftField(d, 'placeId', 'p050'); // 只改点位
  let bp = buildBatchPatch(d);
  assert.deepEqual(bp.body, { linkPlaceId: 'p050' }, '只改点位时绝不附带 visibility 等未碰字段');
  d = setDraftField(d, 'placeId', ''); // 清空点位
  bp = buildBatchPatch(d);
  assert.deepEqual(bp.body, { unlinkPlace: true }, '清空点位生成 unlinkPlace 补丁');
  d = setDraftField(d, 'isFavorite', false); // 取消标星
  bp = buildBatchPatch(d);
  assert.equal(bp.body.isFavorite, false);

  d = toggleDraftFieldApply(d, 'placeId'); // 点小签切回「保持原值」
  bp = buildBatchPatch(d);
  assert.deepEqual(bp.body, { isFavorite: false }, '点 toggle 切回保持原值后点位不再被发送');
  assert.equal(bp.touchedCount, 1);

  // 相册语义：选已有相册追加；__new__ 触发预建；选空串不改动相册并给提示
  d = setDraftField(d, 'albumId', 'alb_x');
  assert.equal(buildBatchPatch(d).body.addToAlbumId, 'alb_x');
  d = setDraftField(d, 'albumId', '__new__');
  assert.equal(buildBatchPatch(d).needsAlbumCreate, true, '__new__ 未解析时提示需先建相册');
  assert.equal(buildBatchPatch(d, 'alb_real_1').body.addToAlbumId, 'alb_real_1', '解析后写入真实相册 id');
  d = setDraftField(d, 'albumId', '');
  const bpEmptyAlb = buildBatchPatch(d);
  assert.equal(bpEmptyAlb.body.addToAlbumId, undefined);
  assert.ok(bpEmptyAlb.hint.includes('不改动照片原有相册归属'));

  d = setPatchableFieldsApply(d, true);
  assert.equal(PATCHABLE_DRAFT_FIELDS.filter((k) => d.dirty[k]).length, 4);
  assert.equal(d.dirty.keepOriginal, undefined, 'keepOriginal 不进入批保存补丁');
  d = resetDraftDirty(d);
  assert.equal(buildBatchPatch(d).touchedCount, 0);
}

// 4) 批次与 targetPatch 状态机：clientId 固定去重、targetPatch 落库先后自动对齐、原生状态同步、summary 计数准确
{
  let b = createUploadBatch({ id: 'batch-1', createdAt: 1000, snapshot: { visibility: 'team' }, source: 'web' });
  b = addItemsToBatch(b, [createBatchItem({ clientId: 'c1', label: '1.jpg' }), createBatchItem({ clientId: 'c2', label: '2.jpg' })]);
  b = addItemsToBatch(b, [createBatchItem({ clientId: 'c1', label: '重复' })]);
  assert.equal(b.items.length, 2, '同 clientId 重复入批去重');

  // c1 已落库，c2 仍在传；用户此时点「应用到本批」改可见性
  b = patchBatchItem(b, 'c1', { serverPhotoId: 'srv-1' });
  assert.equal(b.items[0].status, 'uploaded');
  b = setBatchTargetPatch(b, { visibility: 'public' }, 'patch-1', 2000);
  assert.deepEqual(readyForTargetPatch(b).map((x) => x.serverPhotoId), ['srv-1'], '只有已落库的 c1 立即进入打补丁队列');
  let s = summarizeBatch(b);
  assert.deepEqual([s.total, s.landed, s.inflight], [2, 1, 1]);
  assert.equal(s.patchApplied, 0);

  b = markItemsPatchApplied(b, ['srv-1']);
  assert.equal(summarizeBatch(b).patchApplied, 1);
  assert.equal(readyForTargetPatch(b).length, 0);

  // c2 稍后落库（模拟原生 done 回报 serverPhotoId），自动进入 readyForTargetPatch 等待补应用
  b = syncNativeItemStatus(b, { id: 'c2', status: 'done', serverPhotoId: 'srv-2', label: '2.jpg' });
  assert.equal(b.items[1].serverPhotoId, 'srv-2');
  assert.deepEqual(readyForTargetPatch(b).map((x) => x.serverPhotoId), ['srv-2'], '晚落库的 c2 自动进入待补应用列表（无需用户二次点击）');

  // 用户再次点保存一份新补丁 → 旧已应用照片也要重新应用新 patchId
  b = markItemsPatchApplied(b, ['srv-2']);
  assert.equal(summarizeBatch(b).patchApplied, 2);
  b = setBatchTargetPatch(b, { linkPlaceId: 'p001' }, 'patch-2', 3000);
  assert.equal(readyForTargetPatch(b).length, 2, '新 targetPatch 对全批所有已落库成员都待应用');

  // 失败与重试路径：c3 失败，重试成功落库后同样进入补丁队列
  b = addItemsToBatch(b, [createBatchItem({ clientId: 'c3' })]);
  b = patchBatchItem(b, 'c3', { status: 'failed', error: '网络超时' });
  assert.equal(summarizeBatch(b).failed, 1);
  assert.equal(readyForTargetPatch(b).length, 2, '失败未落库的 c3 不会被误发去批量接口');
  b = patchBatchItem(b, 'c3', { serverPhotoId: 'srv-3' });
  assert.equal(summarizeBatch(b).failed, 0);
  assert.equal(readyForTargetPatch(b).length, 3);

  b = removeItemFromBatch(b, 'c3');
  assert.equal(b.items.length, 2);
  console.log('✅ 照片上传纯领域层（policy / settings-draft / upload-batch）全部单测通过');
}
