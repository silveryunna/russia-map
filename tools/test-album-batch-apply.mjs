#!/usr/bin/env node
// 相册本批照片批量设置纯逻辑单测（进 npm test）
import assert from 'node:assert/strict';
import { collectNativeBatchIds, buildBatchOperations, applyBatchPlan, BATCH_VISIBILITY_OPTS } from '../src/domain/album/batch-apply-plan.js';

// 1) 原生批次 id 累积：按时间锚点过滤旧任务，去重且不因后续队列变空而丢失
{
  const first = collectNativeBatchIds([], [
    { id: 'task-old', createdAt: 1000 },
    { id: 'task-a', createdAt: 5000 },
    { id: 'task-b', createdAt: 5200 },
  ], 4900);
  assert.deepEqual(first, ['task-a', 'task-b'], '早于锚点的历史任务不计入本批');
  const second = collectNativeBatchIds(first, [{ id: 'task-b', createdAt: 5200 }, { id: 'task-c', createdAt: 5600 }], 4900);
  assert.deepEqual(second, ['task-a', 'task-b', 'task-c'], '后续新增任务去重追加');
  const afterQueueEmpty = collectNativeBatchIds(second, [], 4900);
  assert.deepEqual(afterQueueEmpty, second, '任务传完从队列消失后已收集的本批 id 不丢失');
}

// 2) 默认不改动不生成操作；各字段映射准确且点位互斥
{
  assert.deepEqual(buildBatchOperations({ visibility: 'keep' }), [], '默认保持原样不生成任何批量写操作');
  assert.equal(BATCH_VISIBILITY_OPTS[0].value, 'keep');
  const ops = buildBatchOperations({ visibility: 'team', albumId: 'alb1', placeId: 'p001', unlinkPlace: true, favorite: true });
  assert.deepEqual(ops, [
    { action: 'set-visibility', visibility: 'team' },
    { action: 'add-to-album', albumId: 'alb1' },
    { action: 'link-place', placeId: 'p001' },
    { action: 'favorite' },
  ], '选了新点位时不重复生成 unlink-place（互斥优先）');
  assert.deepEqual(buildBatchOperations({ visibility: 'keep', unlinkPlace: true }), [{ action: 'unlink-place' }]);
  assert.deepEqual(buildBatchOperations({ visibility: 'private', placeId: '', isFavorite: true }), [{ action: 'set-visibility', visibility: 'private' }, { action: 'favorite' }], '兼容 uploadTarget 的 isFavorite 字段');
}

// 3) 整批失败自动降级单张：个别未落库（404）只剔除它自己，绝不拖累其它正常照片
{
  const calls = [];
  const validServerIds = new Set(['p-good-1', 'p-good-2', 'p-good-3']);
  const mockBatch = async (body) => {
    calls.push(body);
    if (body.ids.some((id) => !validServerIds.has(id))) {
      const err = new Error('照片不存在或无权限'); err.status = 404; throw err;
    }
    return { ok: true };
  };
  const ops = buildBatchOperations({ visibility: 'public', favorite: true });
  const res = await applyBatchPlan({ ids: ['p-good-1', 'p-not-ready', 'p-good-2', 'p-good-3'], ops, batchPhotosFn: mockBatch, chunkSize: 4 });
  assert.deepEqual(res.succeededIds.sort(), ['p-good-1', 'p-good-2', 'p-good-3'].sort(), '三张已落库照片全部成功应用');
  assert.deepEqual(res.failedIds, ['p-not-ready'], '唯一未落库照片单独记入失败列表');
  assert.ok(calls.some((c) => c.ids.length === 4) && calls.some((c) => c.ids.length === 1), '先整批尝试，失败后降级单张');
}

console.log('✅ 相册本批照片批量设置纯逻辑单测全部通过');
