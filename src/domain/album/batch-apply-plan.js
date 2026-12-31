// 相册「导入」本批照片批量设置纯逻辑（零 DOM/时钟副作用，Node 可直接单测）。
// 背景：旧导入页选中照片后立即上传，上传后再改表单只写内存变量且没有保存按钮 → 用户以为已保存实则未生效。
// 本模块提供：本批原生任务 id 累积收集、批量操作映射（未选默认不改，绝不误覆盖）、整批失败自动降级单张执行。

export const BATCH_VISIBILITY_OPTS = [
  { value: 'keep', label: '保持原可见性不变（默认）' },
  { value: 'private', label: '改为仅自己可见（私有）' },
  { value: 'team', label: '改为团队可见（登录团员）' },
  { value: 'public', label: '改为公开（所有人）' },
];

/** 从原生上传队列条目中累积收集本批（createdAt >= sinceMs）出现的任务 id（任务 id 即服务端照片 id = clientId） */
export function collectNativeBatchIds(prevIds, queueItems, sinceMs, maxIds = 500) {
  const out = [];
  const seen = new Set();
  for (const id of prevIds || []) {
    const s = String(id || '');
    if (s && !seen.has(s)) { seen.add(s); out.push(s); }
  }
  for (const it of queueItems || []) {
    if (!it || !it.id) continue;
    if (sinceMs > 0 && Number(it.createdAt || 0) < sinceMs) continue;
    const id = String(it.id);
    if (!seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out.slice(-Math.max(1, maxIds));
}

/** 将批量设置目标映射为 /photos/batch 操作列表；默认「保持原样」项不生成操作，避免误覆盖原值 */
export function buildBatchOperations(target = {}) {
  const ops = [];
  if (target.visibility && target.visibility !== 'keep' && ['private', 'team', 'public'].includes(target.visibility)) {
    ops.push({ action: 'set-visibility', visibility: target.visibility });
  }
  if (target.albumId) ops.push({ action: 'add-to-album', albumId: String(target.albumId) });
  if (target.placeId) ops.push({ action: 'link-place', placeId: String(target.placeId) });
  else if (target.unlinkPlace) ops.push({ action: 'unlink-place' });
  if (target.favorite || target.isFavorite) ops.push({ action: 'favorite' });
  return ops;
}

/**
 * 分批执行批量操作；某批失败（常见原因：个别照片仍在后台上传未落库导致整批 404 回滚）自动降级逐张执行，
 * 确保已落库照片全部成功、只有尚未落库的个别照片计入 failedIds，绝不因一张拖累整批。
 */
export async function applyBatchPlan({ ids, ops, batchPhotosFn, chunkSize = 100 }) {
  const uniqueIds = [...new Set((ids || []).map(String).filter(Boolean))];
  const okSet = new Set(uniqueIds);
  const failures = [];
  for (const op of ops || []) {
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize).filter((id) => okSet.has(id));
      if (!chunk.length) continue;
      try {
        await batchPhotosFn({ ids: chunk, ...op });
      } catch (batchErr) {
        for (const id of chunk) {
          try {
            await batchPhotosFn({ ids: [id], ...op });
          } catch (singleErr) {
            okSet.delete(id);
            failures.push({ id, action: op.action, error: String((singleErr && singleErr.message) || singleErr || '') });
          }
        }
      }
    }
  }
  return { succeededIds: uniqueIds.filter((id) => okSet.has(id)), failedIds: uniqueIds.filter((id) => !okSet.has(id)), failures };
}
