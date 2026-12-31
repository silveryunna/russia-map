#!/usr/bin/env node
// PhotoUploadManager（全站唯一上传管理器）端到端内存单测（注入 mock 传输与 API，不碰 DOM/网络）：
// 覆盖「先选后传快照隔离」「先传后改点一次自动补应用到所有晚落库照片」「原生按 batchId 确定性成员与 done 同步补应用」
// 「新建相册并发只建一次且回填」「清空点位/取消标星/未碰字段不动」「移出本批不波及」「失败重试固定 clientId」。
import assert from 'node:assert/strict';
import { createPhotoUploadManager } from '../src/client/media/upload-manager.js';

const tick = (ms = 8) => new Promise((r) => setTimeout(r, ms));
async function until(cond, msg = '条件超时未满足', timeoutMs = 2000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (cond()) return;
    await tick(5);
  }
  throw new Error(msg);
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const fakeFile = (name) => ({ name });

// ---------- 1. Web：先选后传快照隔离 + 冻结快照不被中途改表单串批 ----------
{
  const upCalls = [];
  const batchCalls = [];
  const gates = [deferred(), deferred(), deferred()];
  let i = 0;
  const m = createPhotoUploadManager({
    storage: null,
    isLoggedIn: () => true,
    nativeKit: false,
    webConcurrency: 3,
    uuid: (() => { let n = 0; return () => `u-${++n}`; })(),
    api: {
      batchApplyPhotos: async (body) => {
        batchCalls.push(JSON.parse(JSON.stringify(body)));
        return { ok: true, updatedIds: body.ids, skipped: [] };
      },
    },
    webTransport: {
      forget() {},
      async uploadOne({ item, snapshot, onStage }) {
        onStage('uploading');
        const idx = i++;
        upCalls.push({ clientId: item.clientId, snapshot: { ...snapshot } });
        await gates[idx].promise;
        return { serverPhotoId: `srv-${item.clientId}` };
      },
    },
  });
  m.updateField('visibility', 'team');
  m.updateField('placeId', 'p001');
  await m.enqueueWebFiles([fakeFile('a.jpg'), fakeFile('b.jpg'), fakeFile('c.jpg')]);
  const bid = m.getState().activeBatchId;

  // 上传途中改表单 visibility 为 public → 只影响之后新批，不影响已入批 3 张快照
  m.updateField('visibility', 'public');
  gates[0].resolve();
  await until(() => m.getState().summary.landed === 1, '第1张落库超时');

  assert.equal(upCalls.length, 3);
  assert.deepEqual(upCalls.map((x) => x.snapshot.visibility), ['team', 'team', 'team'], '同批所有照片都使用入批冻结快照 team');

  gates[1].resolve();
  gates[2].resolve();
  await until(() => m.getState().summary.landed === 3, '全部落库超时');
  // 上传入批快照落库参数验证：快照 visibility=team，表单后续改成 public 不串批
  assert.equal(m.getState().draft.values.visibility, 'public');
  assert.equal(m.getState().activeBatch.snapshot.visibility, 'team');
  void batchCalls;
  m.dispose();
}

// ---------- 2. 精确抓包验证「点一次保存 → 已落库立即写 + 晚落库自动补写 + 点位清空与取消标星」 ----------
{
  const batchReqs = [];
  const gates = { a: deferred(), b: deferred() };
  const files = { 'a.jpg': gates.a, 'b.jpg': gates.b };
  const m = createPhotoUploadManager({
    storage: null,
    isLoggedIn: () => true,
    nativeKit: false,
    webConcurrency: 2,
    api: {
      batchApplyPhotos: async (body) => {
        batchReqs.push(JSON.parse(JSON.stringify(body)));
        return { ok: true, updatedIds: body.ids, skipped: [], photos: [] };
      },
      createAlbum: async ({ title, visibility }) => ({ album: { id: 'alb-new-1', title, visibility } }),
    },
    webTransport: {
      forget() {},
      async uploadOne({ item, file }) {
        await files[file.name].promise;
        return { serverPhotoId: `srv-${item.clientId}` };
      },
    },
    uuid: (() => { let n = 100; return () => `cid-${++n}`; })(),
  });

  await m.enqueueWebFiles([fakeFile('a.jpg'), fakeFile('b.jpg')]);
  gates.a.resolve();
  await until(() => m.getState().summary.landed === 1);

  m.updateField('placeId', 'p777'); // 只标 dirty 点位
  const r = await m.applyToBatch();
  assert.equal(r.ok, true);
  assert.equal(batchReqs.length, 1, '已落库的 1 张立即发起 1 次原子补丁请求');
  assert.equal(batchReqs[0].ids.length, 1);
  assert.deepEqual(Object.keys(batchReqs[0]).filter((k) => k !== 'ids'), ['linkPlaceId'], '请求体只含 linkPlaceId，不误改 visibility');
  assert.equal(r.summary.inflight, 1);

  // b.jpg 之后落库 → 管理器自动补打补丁，无需用户再点
  gates.b.resolve();
  await until(() => batchReqs.length === 2 && m.getState().summary.patchApplied === 2, 'b.jpg 落库后未自动补应用补丁');
  assert.equal(batchReqs[1].ids.length, 1);
  assert.equal(batchReqs[1].linkPlaceId, 'p777');
  assert.equal(m.getState().summary.patchApplied, 2);

  // 清空点位与取消标星同时原子生效
  batchReqs.length = 0;
  m.updateField('placeId', '');
  m.updateField('isFavorite', false);
  const r2 = await m.applyToBatch();
  assert.equal(r2.ok, true);
  assert.equal(batchReqs.length, 1, '多字段补丁合并为一次请求');
  assert.equal(batchReqs[0].unlinkPlace, true);
  assert.equal(batchReqs[0].isFavorite, false);
  assert.equal(m.getState().summary.patchApplied, 2);

  // 未做任何 dirty 修改时点保存 → 友好提示且不发请求
  m.startNewBatchView();
  const rNoBatch = await m.applyToBatch();
  assert.equal(rNoBatch.ok, false);
  m.selectBatch(m.getState().batches[0].id);
  for (const k of ['visibility', 'placeId', 'isFavorite']) {
    if (m.getState().draft.dirty[k]) m.toggleField(k);
  }
  const before = batchReqs.length;
  const rNoDirty = await m.applyToBatch();
  assert.equal(rNoDirty.ok, false);
  assert.ok(rNoDirty.message.includes('将修改'));
  assert.equal(batchReqs.length, before, '无 dirty 项时不发空补丁请求');

  // 新建相册并发只建一次且回填 draft.albumId
  let createCount = 0;
  const m2api = {
    createAlbum: async ({ title }) => { createCount++; await tick(20); return { album: { id: 'alb-real-99', title } }; },
    batchApplyPhotos: async (body) => ({ ok: true, updatedIds: body.ids, skipped: [] }),
  };
  const m2 = createPhotoUploadManager({
    storage: null, isLoggedIn: () => true, nativeKit: false, api: m2api,
    webTransport: { forget() {}, async uploadOne({ item }) { return { serverPhotoId: item.clientId }; } },
    uuid: (() => { let n = 0; return () => `m2-${++n}`; })(),
  });
  await m2.enqueueWebFiles([fakeFile('x.jpg'), fakeFile('y.jpg')]);
  await until(() => m2.getState().summary.landed === 2);
  m2.updateField('albumId', '__new__');
  m2.updateField('newAlbumTitle', '东北行程精选');
  const [c1, c2] = await Promise.all([m2.applyToBatch(), m2.applyToBatch()]);
  assert.ok(c1.ok && c2.ok);
  assert.equal(createCount, 1, '并发点保存遇到 __new__ 也只创建一个相册');
  assert.equal(m2.getState().draft.values.albumId, 'alb-real-99', '新建相册真实 id 已回填表单下拉');
  m.dispose();
  m2.dispose();
}

// ---------- 3. Web 失败重试固定 clientId + 移出本批不被后续保存波及 ----------
{
  const seenClientIds = [];
  const batchBodies = [];
  let failFirst = true;
  const m = createPhotoUploadManager({
    storage: null, isLoggedIn: () => true, nativeKit: false,
    api: { batchApplyPhotos: async (body) => { batchBodies.push(body); return { updatedIds: body.ids, skipped: [] }; } },
    webTransport: {
      forget() {},
      async uploadOne({ item }) {
        seenClientIds.push(item.clientId);
        if (failFirst) { failFirst = false; throw new Error('模拟超时'); }
        return { serverPhotoId: item.clientId };
      },
    },
    uuid: (() => { let n = 500; return () => `keep-cid-${++n}`; })(),
  });
  await m.enqueueWebFiles([fakeFile('f1.jpg')]);
  await until(() => m.getState().summary.failed === 1, '首次失败状态超时');
  const cid = m.getState().activeBatch.items[0].clientId;
  m.updateField('visibility', 'public');
  await m.retryItem(m.getState().activeBatchId, cid);
  await until(() => m.getState().summary.landed === 1);
  assert.equal(seenClientIds.length, 2);
  assert.equal(seenClientIds[0], seenClientIds[1], '重试复用同一 clientId 幂等防重复照片');

  await m.removeItemFromBatch(m.getState().activeBatchId, cid);
  assert.equal(m.getState().activeBatch.items.length, 0);
  m.updateField('visibility', 'team');
  await m.enqueueWebFiles([fakeFile('f2.jpg')]);
  await until(() => m.getState().summary.landed === 1);
  await m.applyToBatch();
  assert.ok(batchBodies.length >= 1);
  for (const b of batchBodies) assert.ok(!b.ids.includes(cid), '移出本批的照片绝不再被后续本批保存修改');
  m.dispose();
}

// ---------- 4. 原生批次引擎：入队同步拿成员 + done/serverPhotoId 自动补应用 + 失败不发送、重试落库自动补 ----------
{
  const nativeCalls = [];
  const batchBodies = [];
  let queueItems = [
    { id: 'nat-1', label: '1.jpg', status: 'preparing', batchId: 'b-1', createdAt: 1 },
    { id: 'nat-2', label: '2.jpg', status: 'preparing', batchId: 'b-1', createdAt: 2 },
    { id: 'nat-3', label: '3.jpg', status: 'failed', error: '解码失败', batchId: 'b-1', createdAt: 3 },
  ];
  const bridge = {
    async pickNativePhotoBatchUpload(opts) {
      nativeCalls.push({ method: 'pick', opts });
      return { ok: true, batchId: opts.batchId, items: queueItems.map((x) => ({ ...x })) };
    },
    async getNativeUploadStatus() { return { ok: true, items: queueItems.map((x) => ({ ...x })) }; },
    async retryNativeUpload(id) { queueItems = queueItems.map((x) => x.id === id ? { ...x, status: 'pending', error: '' } : x); return { ok: true }; },
    async cancelNativeUpload(id) { queueItems = queueItems.filter((x) => x.id !== id); return { ok: true }; },
    onNativeUploadChanged() { return () => {}; },
  };
  const m = createPhotoUploadManager({
    storage: null, isLoggedIn: () => true, nativeKit: true,
    nativeTransport: {
      kind: 'native',
      pickAndEnqueue: (p) => bridge.pickNativePhotoBatchUpload({ ...p.snapshot, batchId: p.batchId }),
      fetchStatus: (o) => bridge.getNativeUploadStatus(o),
      retryOne: (id) => bridge.retryNativeUpload(id),
      cancelOne: (id) => bridge.cancelNativeUpload(id),
      onChanged: (fn) => bridge.onNativeUploadChanged(fn),
    },
    api: { batchApplyPhotos: async (body) => { batchBodies.push(JSON.parse(JSON.stringify(body))); return { updatedIds: body.ids, skipped: [] }; } },
    uuid: (() => { let n = 0; return () => `b-${++n}`; })(),
  });

  m.updateField('keepOriginal', false);
  const pr = await m.startNativePickAndUpload();
  assert.equal(pr.ok, true);
  assert.equal(pr.count, 3);
  assert.equal(nativeCalls[0].opts.batchId, pr.batchId);
  assert.equal(m.getState().activeBatch.items.length, 3, '选图返回瞬间即拿到 3 个确定成员，不靠轮询猜 id');

  m.updateField('visibility', 'public');
  const rA = await m.applyToBatch();
  assert.equal(batchBodies.length, 0, '未落库（含 failed）原生照片绝不提前发补丁导致 404');
  assert.equal(rA.summary.inflight, 2);
  assert.equal(rA.summary.failed, 1);

  queueItems = [
    { id: 'nat-1', label: '1.jpg', status: 'done', serverPhotoId: 'nat-1', batchId: 'b-1', createdAt: 1 },
    { id: 'nat-2', label: '2.jpg', status: 'uploading', batchId: 'b-1', createdAt: 2 },
    { id: 'nat-3', label: '3.jpg', status: 'failed', error: '解码失败', batchId: 'b-1', createdAt: 3 },
  ];
  await m.syncFromNative();
  await until(() => batchBodies.length === 1, '第1张 done 后未自动补应用');
  assert.deepEqual(batchBodies[0].ids, ['nat-1']);
  assert.equal(batchBodies[0].visibility, 'public');
  assert.equal(m.getState().summary.patchApplied, 1);

  queueItems[1] = { ...queueItems[1], status: 'done', serverPhotoId: 'nat-2' };
  await m.syncFromNative();
  await until(() => m.getState().summary.patchApplied === 2, '第2张 done 后未自动补应用');
  assert.deepEqual(batchBodies[1].ids, ['nat-2']);

  // nat-3 原先 failed 被跳过；点重试后它落库，同样自动获得当前 targetPatch（public）
  const retryRes = await m.retryItem(pr.batchId, 'nat-3');
  assert.equal(retryRes.ok, true);
  queueItems = queueItems.map((x) => x.id === 'nat-3' ? { ...x, status: 'done', serverPhotoId: 'nat-3' } : x);
  await m.syncFromNative();
  await until(() => m.getState().summary.patchApplied === 3, '失败重试落库后未自动补应用');
  assert.deepEqual(batchBodies[batchBodies.length - 1].ids, ['nat-3']);
  assert.equal(m.getState().summary.failed, 0);
  m.dispose();
}


// ---------- 5. 静态架构守卫：详情卡传图已收口到统一 PhotoUploadManager，无第二套上传参数与重复上传 API ----------
{
  const fs = await import('node:fs');
  const panelsSrc = fs.readFileSync(new URL('../src/client/ui/place-sections/sections-panels.js', import.meta.url), 'utf8');
  assert.ok(panelsSrc.includes('getPhotoUploadManager') && panelsSrc.includes('uploadFilesWithSettings') && panelsSrc.includes('quickPickForPlace'), '详情卡传图必须走统一 PhotoUploadManager');
  assert.ok(!panelsSrc.includes('uploadPhotoFile') && !panelsSrc.includes('pickNativePhotosUpload') && !panelsSrc.includes('keepOriginal: true'), '详情卡不得残留旧独立上传实现或私有 keepOriginal=true 分叉');
  const albumJsSrc = fs.readFileSync(new URL('../src/pages/album.js', import.meta.url), 'utf8');
  assert.ok(!albumJsSrc.includes('batchNativeSince') && !albumJsSrc.includes('lastBatchStartMs') && !albumJsSrc.includes('uploadPhotoFile'), 'album.js 不再残留 60s 时间窗批次猜测逻辑');
}

console.log('✅ PhotoUploadManager 端到端单测全部通过（快照隔离、自动补应用、幂等重试、原子多字段补丁、原生批次对账）');
