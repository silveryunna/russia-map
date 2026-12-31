// UploadBatch 上传批次实体与状态机（纯函数、不可变更新、零 DOM/时钟依赖，时间戳由调用方注入）。
// 取代旧「60 秒时间窗 + 2.5s 轮询猜 createdAt 水位线」猜测本批成员的做法：
//  1) 每次选图成功显式创建一个 UploadBatch（显式 batchId），成员 clientId 在入批时一次确定且终身不变（重试不换新 id）；
//  2) 单照片状态 selected → preparing → queued → uploading → uploaded（落库拿到 serverPhotoId），或 failed（可重试）；
//     只要拿到 serverPhotoId 即视为已落库可打补丁（重试成功后同样进入 uploaded）；
//  3) 批次级 targetPatch 目标补丁（带唯一 patchId）：item.appliedPatchId !== targetPatch.patchId 即代表「该照片还欠这份补丁」。
//     因此已落库的照片立即打补丁、还在传输中的照片一落库就被管理器自动补打同一 targetPatch，用户只点一次「应用到本批」即可全批闭环。

export const BATCH_ITEM_STATUS = Object.freeze({
  SELECTED: 'selected',
  PREPARING: 'preparing',
  QUEUED: 'queued',
  UPLOADING: 'uploading',
  UPLOADED: 'uploaded',
  FAILED: 'failed',
});

export function createBatchItem({ clientId, label = '照片', previewUrl = '', native = false, status } = {}) {
  const id = String(clientId || '').trim();
  if (!id) throw new Error('BatchItem 缺少 clientId');
  return {
    clientId: id,
    label: String(label || '照片'),
    status: status || (native ? BATCH_ITEM_STATUS.QUEUED : BATCH_ITEM_STATUS.SELECTED),
    serverPhotoId: '',
    error: '',
    attempts: 0,
    previewUrl: String(previewUrl || ''),
    native: !!native,
    appliedPatchId: '',
  };
}

export function createUploadBatch({ id, createdAt = 0, snapshot = {}, source = 'web', items = [] } = {}) {
  const key = String(id || '').trim();
  if (!key) throw new Error('UploadBatch 缺少 id');
  let batch = {
    id: key,
    createdAt: Number(createdAt) || 0,
    source: source === 'native' ? 'native' : 'web',
    snapshot: { ...(snapshot || {}) },
    items: [],
    targetPatch: null,
    targetPatchSeq: 0,
  };
  if (items && items.length) batch = addItemsToBatch(batch, items);
  return batch;
}

export function addItemsToBatch(batch, items = []) {
  const seen = new Set(batch.items.map((it) => it.clientId));
  const merged = [...batch.items];
  for (const it of items || []) {
    if (!it || !it.clientId || seen.has(it.clientId)) continue;
    seen.add(it.clientId);
    merged.push({ ...it });
  }
  return { ...batch, items: merged };
}

export function getBatchItem(batch, clientId) {
  return (batch.items || []).find((it) => it.clientId === String(clientId || '')) || null;
}

export function patchBatchItem(batch, clientId, patch = {}) {
  const id = String(clientId || '');
  return {
    ...batch,
    items: batch.items.map((it) => {
      if (it.clientId !== id) return it;
      const next = { ...it, ...patch };
      // 落库（有 serverPhotoId）即视为已上传，自动归一为 uploaded 状态
      if (next.serverPhotoId && !patch.status) next.status = BATCH_ITEM_STATUS.UPLOADED;
      return next;
    }),
  };
}

export function removeItemFromBatch(batch, clientId) {
  const id = String(clientId || '');
  return { ...batch, items: batch.items.filter((it) => it.clientId !== id) };
}

/** 记录一次新的「应用到本批」目标补丁（每次生成新的 patchId，旧补丁已被应用过的照片遇到新补丁也会重新应用） */
export function setBatchTargetPatch(batch, patchFields, patchId, createdAt = 0) {
  return {
    ...batch,
    targetPatch: { ...patchFields, patchId: String(patchId || ''), createdAt: Number(createdAt) || 0 },
    targetPatchSeq: Number(batch.targetPatchSeq || 0) + 1,
  };
}

/** 当前拥有 serverPhotoId 且尚未应用最新 targetPatch 的成员（manager 立刻对这批调用服务端原子接口） */
export function readyForTargetPatch(batch) {
  if (!batch || !batch.targetPatch || !batch.targetPatch.patchId) return [];
  const pid = batch.targetPatch.patchId;
  return batch.items.filter((it) => it.serverPhotoId && it.appliedPatchId !== pid);
}

/** 将一批 serverPhotoId 标记为已成功应用（或已明确跳过不再重试）当前 targetPatch */
export function markItemsPatchApplied(batch, serverPhotoIds, markFailedNote = null) {
  const set = new Set((serverPhotoIds || []).map(String));
  if (!set.size || !batch.targetPatch) return batch;
  const pid = batch.targetPatch.patchId;
  return {
    ...batch,
    items: batch.items.map((it) => {
      if (!set.has(String(it.serverPhotoId))) return it;
      return { ...it, appliedPatchId: pid, ...(markFailedNote ? { patchError: markFailedNote } : { patchError: '' }) };
    }),
  };
}

/** 根据原生后台队列返回的单条任务状态同步到批次成员（按 clientId 对齐，done 优先取 serverPhotoId） */
export function syncNativeItemStatus(batch, nativeItem = {}) {
  const clientId = String(nativeItem.id || nativeItem.clientId || '');
  if (!clientId) return batch;
  const cur = getBatchItem(batch, clientId);
  if (!cur) return batch;
  const ns = String(nativeItem.status || '');
  const serverPhotoId = String(nativeItem.serverPhotoId || '');
  const patch = { native: true };
  if (nativeItem.label) patch.label = String(nativeItem.label);
  if (serverPhotoId) {
    patch.serverPhotoId = serverPhotoId;
    patch.status = BATCH_ITEM_STATUS.UPLOADED;
    patch.error = '';
  } else if (ns === 'done') {
    // done 正常必带 serverPhotoId；若极端缺 serverPhotoId 时仅在确知旧版行为时才回退 clientId，新壳一定带
    patch.status = BATCH_ITEM_STATUS.UPLOADED;
    patch.error = '';
  } else if (ns === 'failed') {
    patch.status = BATCH_ITEM_STATUS.FAILED;
    patch.error = String(nativeItem.error || '上传失败');
  } else if (ns === 'preparing') {
    patch.status = BATCH_ITEM_STATUS.PREPARING;
    patch.error = '';
  } else if (ns === 'uploading') {
    patch.status = BATCH_ITEM_STATUS.UPLOADING;
  } else {
    patch.status = BATCH_ITEM_STATUS.QUEUED;
  }
  return patchBatchItem(batch, clientId, patch);
}

/** 由原生后台返回的 done 记录且本地成员因故漏建时兜底补齐（防御式；新协议入队即同步返回全量 clientId 正常不会触发） */
export function summarizeBatch(batch) {
  const items = (batch && batch.items) || [];
  const targetPid = batch && batch.targetPatch ? batch.targetPatch.patchId : '';
  let landed = 0, inflight = 0, failed = 0, patchApplied = 0;
  for (const it of items) {
    if (it.serverPhotoId) landed++;
    else if (it.status === BATCH_ITEM_STATUS.FAILED) failed++;
    else inflight++;
    if (targetPid && it.appliedPatchId === targetPid && it.serverPhotoId) patchApplied++;
  }
  return {
    total: items.length,
    landed,
    inflight, // 未落库且未失败（排队/预处理/上传中），存在 targetPatch 时这些就是「传完后自动补应用」的待办
    failed,   // 未落库失败，需重试；重试成功后落库同样会自动补应用 targetPatch
    patchApplied,
    hasTargetPatch: !!targetPid,
  };
}
