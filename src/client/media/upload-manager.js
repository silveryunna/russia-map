// 全站唯一照片上传与批次管理器 PhotoUploadManager（与 DOM 解耦的服务层单例，工厂函数便于 Node 注入 mock 单测）。
// 大一统职责收口：
//  1) 唯一一份表单草稿 + dirty 小签（委托 settings-draft 纯模型）；所有上传默认参数走 upload-policy；
//  2) 每次选图成功显式创建一个 UploadBatch（显式 batchId），成员 clientId 入批即生成终身不变（重试不换新 id）；
//     上传参数用入批那一刻冻结的 snapshot（绝不读实时表单值导致同批参数撕裂）；
//  3) 传输引擎可插拔：App 新壳（特性探测有 pickPhotoBatchUpload）自动走 NativePhotoTransport 后台续传；
//     其它环境（纯网页、build≤12 旧壳）自动走 WebPhotoTransport（并发池、固定 clientId 幂等）——UI 永远只有一个「选择照片」按钮；
//  4) 「应用到本批」走批次级 targetPatch（patchId）+ 服务端原子接口 batch-apply：
//     已落库照片立即打补丁；仍在传输中的照片一旦落库由管理器自动补打同一 targetPatch，用户只点一次保存即可全批闭环；
//  5) 新建相册 '__new__' 由 ensureAlbumResolved 统一解析（防并发重复建），解析后把真实 albumId 回填表单草稿。

import { createPhotosApi } from '../api/modules/photos.js';
import { createWebPhotoTransport, createNativePhotoTransport } from './upload-transports.js';
import { hasNativeBatchUploadKit } from '../offline/native-offline-service.js';
import { readToken } from '../../shared/auth-session.js';
import {
  DEFAULT_UPLOAD_SETTINGS, normalizeUploadSettings, withResolvedAlbumId,
} from '../../domain/photo/upload-policy.js';
import {
  createSettingsDraft, setDraftField, withDraftValuesSilently, toggleDraftFieldApply, setPatchableFieldsApply,
  resetDraftDirty, uploadSnapshotFromDraft, buildBatchPatch, PATCHABLE_DRAFT_FIELDS,
} from '../../domain/photo/settings-draft.js';
import {
  createBatchItem, createUploadBatch, addItemsToBatch, patchBatchItem, removeItemFromBatch as removeBatchItemModel,
  setBatchTargetPatch, readyForTargetPatch, markItemsPatchApplied, syncNativeItemStatus, summarizeBatch,
} from '../../domain/photo/upload-batch.js';

export const DRAFT_STORAGE_KEY = 'album.import.draft.v1';
const MAX_KEPT_BATCHES = 12;
const PATCH_CHUNK_SIZE = 150;

function defaultUuid() {
  return globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export function createPhotoUploadManager(opts = {}) {
  const api = opts.api || createPhotosApi();
  const win = opts.win || (typeof window !== 'undefined' ? window : null);
  const storage = opts.storage !== undefined ? opts.storage : (win && win.localStorage ? win.localStorage : null);
  const now = opts.now || (() => Date.now());
  const uuid = opts.uuid || defaultUuid;
  const isLoggedInFn = opts.isLoggedIn || (() => {
    try { return !!readToken(); } catch { return false; }
  });

  const nativeKit = opts.nativeKit !== undefined ? !!opts.nativeKit : hasNativeBatchUploadKit(win || undefined);
  const mode = nativeKit ? 'native' : 'web';
  const webTransport = opts.webTransport || createWebPhotoTransport({ api, prepareImpl: opts.prepareImpl || null });
  const nativeTransport = mode === 'native'
    ? (opts.nativeTransport || createNativePhotoTransport(opts.nativeBridge ? { bridge: opts.nativeBridge } : {}))
    : (opts.nativeTransport || null);
  const webConcurrency = Math.max(1, Math.min(4, Number(opts.webConcurrency) || 2));

  // 读取持久化的上传默认表单值（仅 values，不恢复 dirty）
  let savedInit = {};
  try {
    const raw = storage && storage.getItem(DRAFT_STORAGE_KEY);
    if (raw) {
      const j = JSON.parse(raw);
      if (j && typeof j === 'object') savedInit = j;
    }
  } catch { savedInit = {}; }

  const state = {
    draft: createSettingsDraft({ ...DEFAULT_UPLOAD_SETTINGS, ...savedInit }),
    batches: new Map(), // batchId -> batch
    batchOrder: [],     // 按创建先后排列的 batchId
    batchSeq: 0,
    activeBatchId: '',
    applying: new Set(), // 正在执行补丁循环的 batchId 集合（防并发重复发同一批次补丁）
    lastSettledAt: 0,
  };

  const webFiles = new Map();     // clientId -> File（web 重试复用原 File 引用）
  const webQueue = [];            // 待执行 web 任务 [{ batchId, clientId }]
  let webActive = 0;
  let nativeTimer = null;
  let nativeUnsub = null;
  let nativeSyncRunning = false;
  let nativeSyncAgain = false;
  let notifyQueued = false;
  const subs = new Set();
  const callbacks = { onPhotosSettled: opts.onPhotosSettled || null, onAlbumsChanged: opts.onAlbumsChanged || null };
  let disposed = false;
  let albumCreateLock = null;

  function persistDraftValues() {
    if (!storage) return;
    try {
      const v = state.draft.values;
      storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({
        visibility: v.visibility, albumId: v.albumId === '__new__' ? '' : v.albumId,
        newAlbumTitle: v.newAlbumTitle || '', placeId: v.placeId || '', isFavorite: !!v.isFavorite, keepOriginal: !!v.keepOriginal,
      }));
    } catch { /* 存储满忽略 */ }
  }

  function emitNow() {
    if (disposed) return;
    notifyQueued = false;
    for (const fn of [...subs]) { try { fn(getState()); } catch { /* 单个订阅方异常不影响其它 */ } }
  }

  function notify() {
    if (disposed || notifyQueued) return;
    notifyQueued = true;
    // 微任务合并：一次操作里的多处变更只触发一次订阅刷新
    Promise.resolve().then(emitNow);
  }

  function getBatch(batchId = state.activeBatchId) {
    return (batchId && state.batches.get(batchId)) || null;
  }

  function putBatch(nextBatch) {
    if (!nextBatch) return;
    const id = nextBatch.id;
    if (!state.batches.has(id)) state.batchOrder.push(id);
    state.batches.set(id, nextBatch);
    // 控制内存：最多保留最近 MAX_KEPT_BATCHES 批，淘汰最老且无传输中项的批次
    while (state.batchOrder.length > MAX_KEPT_BATCHES) {
      const idx = state.batchOrder.findIndex((bid) => {
        if (bid === state.activeBatchId) return false;
        const b = state.batches.get(bid);
        const s = b ? summarizeBatch(b) : { inflight: 0 };
        return s.inflight === 0;
      });
      if (idx < 0) break;
      const [rmId] = state.batchOrder.splice(idx, 1);
      const old = state.batches.get(rmId);
      state.batches.delete(rmId);
      if (old) for (const it of old.items) releaseItemResources(it);
    }
  }

  function releaseItemResources(it) {
    if (!it) return;
    if (it.previewUrl && String(it.previewUrl).startsWith('blob:') && win && win.URL && typeof win.URL.revokeObjectURL === 'function') {
      try { win.URL.revokeObjectURL(it.previewUrl); } catch { /* ignore */ }
    }
    webFiles.delete(it.clientId);
    if (webTransport && webTransport.forget) webTransport.forget(it.clientId);
  }

  function getState() {
    const list = state.batchOrder.map((id) => state.batches.get(id)).filter(Boolean);
    const active = getBatch();
    return {
      mode,
      nativeBatchKit: mode === 'native',
      draft: state.draft,
      batches: list,
      activeBatchId: state.activeBatchId,
      activeBatch: active || null,
      summary: active ? summarizeBatch(active) : null,
    };
  }

  function subscribe(fn) {
    subs.add(fn);
    return () => subs.delete(fn);
  }

  function updateField(key, value) {
    state.draft = setDraftField(state.draft, key, value);
    persistDraftValues();
    notify();
  }

  function toggleField(key) {
    state.draft = toggleDraftFieldApply(state.draft, key);
    notify();
  }

  function setAllPatchable(flag) {
    state.draft = setPatchableFieldsApply(state.draft, flag);
    notify();
  }

  /** 外部预填（例如从相册详情点「上传到此相册」）：设为新的上传默认值，不把已有批次误标 dirty */
  function prefillUploadDefaults(patch = {}) {
    state.draft = withDraftValuesSilently(state.draft, patch);
    if (patch.placeId !== undefined || patch.albumId !== undefined) {
      state.draft = { values: { ...state.draft.values }, dirty: { ...state.draft.dirty, ...(patch.placeId !== undefined ? { placeId: false } : {}), ...(patch.albumId !== undefined ? { albumId: false } : {}) } };
    }
    persistDraftValues();
    notify();
  }

  function dateLabel() {
    try { return new Date(now()).toLocaleDateString('zh-CN'); } catch { return ''; }
  }

  /** 统一解析 '__new__' 相册（防并发重复建、建完回填真实 id 到 draft.values.albumId，不动 dirty 标记） */
  async function ensureAlbumResolved(valuesLike) {
    const curAlb = String((valuesLike && valuesLike.albumId) || '');
    if (curAlb !== '__new__') return curAlb;
    if (albumCreateLock) return albumCreateLock;
    albumCreateLock = (async () => {
      try {
        const title = String((valuesLike && valuesLike.newAlbumTitle) || '').trim() || `相册 ${dateLabel()}`;
        const vis = normalizeUploadSettings(valuesLike).visibility;
        const created = await api.createAlbum({ title, visibility: vis });
        const realId = String(created && created.album && created.album.id || '');
        if (!realId) throw new Error('服务端未返回新相册 id');
        state.draft = withDraftValuesSilently(state.draft, { albumId: realId });
        persistDraftValues();
        notify();
        if (typeof callbacks.onAlbumsChanged === 'function') { try { callbacks.onAlbumsChanged(realId); } catch { /* ignore */ } }
        return realId;
      } finally {
        albumCreateLock = null;
      }
    })();
    return albumCreateLock;
  }

  /** 通知上层有新照片落库或本批补丁已生效（用于刷新照片库与相册列表，1s 内合并防刷屏） */
  let settleTimer = null;
  function setCallbacks(next = {}) {
    if ('onPhotosSettled' in next) callbacks.onPhotosSettled = next.onPhotosSettled;
    if ('onAlbumsChanged' in next) callbacks.onAlbumsChanged = next.onAlbumsChanged;
  }

  function notifyPhotosSettled(force = false) {
    const cb = callbacks.onPhotosSettled;
    if (typeof cb !== 'function') return;
    const t = now();
    if (force || t - state.lastSettledAt > 1200) {
      state.lastSettledAt = t;
      try { cb(); } catch { /* ignore */ }
    } else if (!settleTimer) {
      settleTimer = setTimeout(() => {
        settleTimer = null;
        if (disposed) return;
        state.lastSettledAt = now();
        try { cb(); } catch { /* ignore */ }
      }, 1250);
    }
  }

  /**
   * 执行批次当前 targetPatch 的补应用循环：把「已落库且 appliedPatchId 落后于 targetPatch.patchId」的成员
   * 分块调用服务端原子接口 batch-apply；循环直到没有立即可应用项（传输中的项在之后落库时会再次触发本函数自动补齐）。
   */
  async function flushTargetPatch(batchId) {
    const bid = batchId || state.activeBatchId;
    if (!bid || state.applying.has(bid)) return { skippedLock: true };
    const first = state.batches.get(bid);
    if (!first || !first.targetPatch || !first.targetPatch.patchId) return { ok: true, applied: 0 };

    state.applying.add(bid);
    let totalAppliedNow = 0;
    let skippedNow = 0;
    let hadNetworkError = false;
    try {
      for (let round = 0; round < 12; round++) {
        const cur = state.batches.get(bid);
        if (!cur || !cur.targetPatch) break;
        const pid = cur.targetPatch.patchId;
        const body = { ...cur.targetPatch };
        delete body.patchId;
        delete body.createdAt;
        const ready = readyForTargetPatch(cur);
        if (!ready.length) break;

        for (let i = 0; i < ready.length; i += PATCH_CHUNK_SIZE) {
          const slice = ready.slice(i, i + PATCH_CHUNK_SIZE);
          const sids = slice.map((it) => String(it.serverPhotoId));
          try {
            const res = await api.batchApplyPhotos({ ids: sids, ...body });
            const okIds = Array.isArray(res && res.updatedIds) && res.updatedIds.length
              ? res.updatedIds.map(String)
              : (res && res.updated > 0 ? sids : []);
            const skipIds = Array.isArray(res && res.skipped) ? res.skipped.map((s) => String(s.id)) : [];
            // 若服务端 updatedIds 为空但 updated>0 兼容兜底：上面已处理；正常接口总返回 updatedIds
            const doneIds = okIds.length ? [...new Set([...okIds, ...skipIds])] : (sids.length && res && res.ok ? sids : skipIds);
            let next = state.batches.get(bid);
            if (next) {
              next = markItemsPatchApplied(next, doneIds.length ? doneIds : sids);
              // 给 skipped 项标注跳过原因供 UI 展示
              if (skipIds.length) {
                const skipSet = new Set(skipIds);
                next = { ...next, items: next.items.map((it) => skipSet.has(String(it.serverPhotoId)) ? { ...it, patchError: '该照片未落库或已删除，已跳过' } : it) };
              }
              putBatch(next);
            }
            totalAppliedNow += (okIds.length ? okIds.length : (res && res.updated ? sids.length : 0));
            skippedNow += skipIds.length;
          } catch (e) {
            hadNetworkError = true;
            let next = state.batches.get(bid);
            if (next) putBatch({ ...next, lastPatchError: String((e && e.message) || '网络异常，补丁暂未全部写入') });
            break; // 网络异常不盲目连发，保留 targetPatch，下次落库或用户再点保存自动重试
          }
        }
      }
      const after = state.batches.get(bid);
      if (after) {
        const s = summarizeBatch(after);
        putBatch({ ...after, lastPatchError: hadNetworkError ? (after.lastPatchError || '部分设置暂未写入，点「应用到本批照片」可重试') : '', lastPatchSummary: s });
      }
    } finally {
      state.applying.delete(bid);
      notify();
    }
    if (totalAppliedNow > 0) notifyPhotosSettled(true);
    return { ok: !hadNetworkError, appliedNow: totalAppliedNow, skipped: skippedNow, networkError: hadNetworkError };
  }

  // ===== Web 传输并发池 =====
  function pumpWebQueue() {
    if (disposed) return;
    while (webActive < webConcurrency && webQueue.length) {
      const task = webQueue.shift();
      const batch = state.batches.get(task.batchId);
      const item = batch ? batch.items.find((x) => x.clientId === task.clientId) : null;
      if (!batch || !item || item.serverPhotoId || item.status === 'canceled') continue;
      webActive++;
      runWebTask(task.batchId, task.clientId).finally(() => {
        webActive--;
        pumpWebQueue();
      });
    }
  }

  async function runWebTask(batchId, clientId) {
    const file = webFiles.get(clientId);
    const cur = state.batches.get(batchId);
    const item = cur ? cur.items.find((x) => x.clientId === clientId) : null;
    if (!cur || !item || !file || item.serverPhotoId) return;
    const frozenSnapshot = cur.snapshot; // 关键：用入批冻结快照，绝不读实时表单

    try {
      const out = await webTransport.uploadOne({
        item, file, snapshot: frozenSnapshot,
        onStage: (st) => {
          const b = state.batches.get(batchId);
          if (!b) return;
          putBatch(patchBatchItem(b, clientId, { status: st, error: '' }));
          notify();
        },
      });
      const b = state.batches.get(batchId);
      if (b) {
        putBatch(patchBatchItem(b, clientId, { serverPhotoId: out.serverPhotoId, status: 'uploaded', error: '' }));
        notify();
        notifyPhotosSettled();
      }
      webFiles.delete(clientId);
      // 若本批已有 targetPatch，落库瞬间自动把目标补丁补给这张照片（无需用户再点保存）
      if (b && b.targetPatch) void flushTargetPatch(batchId);
    } catch (e) {
      const b = state.batches.get(batchId);
      if (b) {
        putBatch(patchBatchItem(b, clientId, { status: 'failed', error: String((e && e.message) || '上传失败'), attempts: (item.attempts || 0) + 1 }));
        notify();
      }
    }
  }

  // ===== Native 状态对账 =====
  function ensureNativeSyncLoop() {
    if (mode !== 'native' || !nativeTransport || disposed) return;
    if (!nativeTimer) {
      nativeTimer = setInterval(() => { void syncFromNative(); }, 2000);
    }
    if (!nativeUnsub && typeof nativeTransport.onChanged === 'function') {
      let debTimer = null;
      const unsub = nativeTransport.onChanged(() => {
        if (debTimer) clearTimeout(debTimer);
        debTimer = setTimeout(() => { debTimer = null; void syncFromNative(); }, 150);
      });
      nativeUnsub = () => { if (debTimer) clearTimeout(debTimer); try { unsub && unsub(); } catch { /* ignore */ } };
    }
    void syncFromNative();
  }

  function stopNativeSyncLoopIfIdle() {
    if (mode !== 'native' || !nativeTimer) return;
    let anyInflight = false;
    for (const b of state.batches.values()) {
      if (b.source === 'native' && summarizeBatch(b).inflight > 0) { anyInflight = true; break; }
    }
    if (!anyInflight) {
      clearInterval(nativeTimer);
      nativeTimer = null;
      if (nativeUnsub) { nativeUnsub(); nativeUnsub = null; }
    }
  }

  async function syncFromNative() {
    if (mode !== 'native' || !nativeTransport || disposed) return;
    if (nativeSyncRunning) { nativeSyncAgain = true; return; }
    nativeSyncRunning = true;
    try {
      const q = await nativeTransport.fetchStatus();
      if (disposed) return;
      const allItems = (q && q.items) || [];
      const byId = new Map(allItems.map((x) => [String(x.id || x.clientId || ''), x]));
      const touchedBatches = new Set();

      for (const [bid, b] of [...state.batches.entries()]) {
        if (b.source !== 'native') continue;
        let next = b;
        for (const it of b.items) {
          const ni = byId.get(it.clientId);
          if (!ni) continue; // 原生任务被用户在系统/其它处删目录：保持本地已有 serverPhotoId 记录
          const before = `${it.status}|${it.serverPhotoId}|${it.error}`;
          next = syncNativeItemStatus(next, ni);
          const afterIt = next.items.find((x) => x.clientId === it.clientId);
          const after = afterIt ? `${afterIt.status}|${afterIt.serverPhotoId}|${afterIt.error}` : '';
          if (before !== after) touchedBatches.add(bid);
        }
        if (next !== b) putBatch(next);
      }
      notify();
      if (touchedBatches.size) {
        notifyPhotosSettled();
        for (const bid of touchedBatches) {
          const b = state.batches.get(bid);
          if (b && b.targetPatch) await flushTargetPatch(bid);
        }
      }
      stopNativeSyncLoopIfIdle();
    } catch { /* 状态轮询失败稍后自动重试 */ } finally {
      nativeSyncRunning = false;
      if (nativeSyncAgain) { nativeSyncAgain = false; void syncFromNative(); }
    }
  }

  // ===== 对外主流程 =====

  /** 原生模式主入口（App build≥13）：先解析新建相册 → 冻结快照 → 原生选图并同步骨架入队 → 建立显式批次 */
  async function startNativePickAndUpload() {
    if (!isLoggedInFn()) return { ok: false, message: '请先登录后再上传照片' };
    if (mode !== 'native') return { ok: false, message: '当前环境不支持原生后台批次选图，请使用网页选图' };
    const frozenBase = uploadSnapshotFromDraft(state.draft);
    let realAlbumId;
    try {
      realAlbumId = await ensureAlbumResolved(frozenBase);
    } catch (e) {
      return { ok: false, message: '新建相册失败：' + ((e && e.message) || '') };
    }
    const snapshot = withResolvedAlbumId(frozenBase, realAlbumId);
    const batchId = uuid();
    try {
      const res = await nativeTransport.pickAndEnqueue({ batchId, snapshot });
      if (!res || res.canceled || !(res.items || []).length) return { ok: false, canceled: true, message: '已取消选图' };
      // 使用原生回传的 batchId（若一致）与全量成员 clientId 建批次
      const realBatchId = String(res.batchId || batchId);
      state.batchSeq += 1;
      const items = res.items.map((it) => createBatchItem({
        clientId: String(it.id || it.clientId),
        label: it.label || '照片',
        native: true,
        status: 'preparing',
      }));
      let batch = createUploadBatch({ id: realBatchId, createdAt: now(), snapshot, source: 'native', items });
      batch = { ...batch, label: `批次 ${state.batchSeq}` };
      putBatch(batch);
      state.activeBatchId = realBatchId;
      notify();
      ensureNativeSyncLoop();
      return { ok: true, batchId: realBatchId, count: items.length, mode: 'native' };
    } catch (e) {
      return { ok: false, message: '原生选图失败：' + ((e && e.message) || '') };
    }
  }

  /** Web 模式主入口（纯网页 / build≤12 旧壳自动走此通道）：冻结快照入批、固定 clientId、并发池上传 */
  async function enqueueWebFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return { ok: false, canceled: true };
    if (!isLoggedInFn()) return { ok: false, message: '请先登录后再上传照片' };
    const frozenBase = uploadSnapshotFromDraft(state.draft);
    let realAlbumId;
    try {
      realAlbumId = await ensureAlbumResolved(frozenBase);
    } catch (e) {
      return { ok: false, message: '新建相册失败：' + ((e && e.message) || '') };
    }
    const snapshot = withResolvedAlbumId(frozenBase, realAlbumId);
    const batchId = uuid();
    state.batchSeq += 1;
    const items = [];
    for (const f of files) {
      const clientId = uuid(); // 入批时一次性生成，重试不更换（配合服务端 client_id 幂等防重复照片）
      webFiles.set(clientId, f);
      let previewUrl = '';
      try {
        if (win && win.URL && typeof win.URL.createObjectURL === 'function') previewUrl = win.URL.createObjectURL(f);
      } catch { previewUrl = ''; }
      items.push(createBatchItem({ clientId, label: f.name || '照片', previewUrl, native: false }));
    }
    let batch = createUploadBatch({ id: batchId, createdAt: now(), snapshot, source: 'web', items });
    batch = { ...batch, label: `批次 ${state.batchSeq}` };
    putBatch(batch);
    state.activeBatchId = batchId;
    for (const it of items) webQueue.push({ batchId, clientId: it.clientId });
    notify();
    pumpWebQueue();
    return { ok: true, batchId, count: items.length, mode: 'web' };
  }

  /** 「应用到本批照片」：只发 dirty 标记为「将修改」的字段；已落库立即生效，传输中的一落库由管理器自动补应用 */
  async function applyToBatch(batchId = state.activeBatchId) {
    const bid = batchId || state.activeBatchId;
    const batch = getBatch(bid);
    if (!batch || !batch.items.length) return { ok: false, message: '当前还没有上传批次，请先选择照片上传' };

    let bp = buildBatchPatch(state.draft, '');
    if (bp.needsAlbumCreate) {
      try {
        const realId = await ensureAlbumResolved({ albumId: '__new__', newAlbumTitle: bp.newAlbumTitle, visibility: state.draft.values.visibility });
        bp = buildBatchPatch(state.draft, realId); // 此时 state.draft.values.albumId 已被回填为 realId
      } catch (e) {
        return { ok: false, message: '新建相册失败：' + ((e && e.message) || '') };
      }
    }
    if (!Object.keys(bp.body).length) {
      const msg = bp.touchedCount > 0 && bp.hint
        ? bp.hint
        : '当前没有标记「将修改」的设置项：请先改一下想调整的可见性/相册/点位/标星（字段旁会显示「将修改」），或点击灰色「保持原值」小签切换';
      return { ok: false, message: msg };
    }

    const patchId = uuid();
    const cur = state.batches.get(bid);
    if (!cur) return { ok: false, message: '批次已不存在' };
    putBatch(setBatchTargetPatch(cur, bp.body, patchId, now()));
    notify();

    const res = await flushTargetPatch(bid);
    const after = getBatch(bid);
    const s = summarizeBatch(after);
    const parts = [];
    if (s.patchApplied) parts.push(`已保存生效 ${s.patchApplied} 张`);
    if (s.inflight) parts.push(`另有 ${s.inflight} 张正在传输，传完后将自动应用，无需再点`);
    if (s.failed) parts.push(`${s.failed} 张上传失败（可点托盘内重试，传成功后也会自动补应用）`);
    if (res.networkError) parts.push('部分网络请求失败，可再点一次保存重试（幂等不会重复写入）');
    const message = (parts.length ? parts.join('；') : (bp.hint || '本批没有需要写入的变更')) + (bp.hint && s.patchApplied ? `（提示：${bp.hint}）` : '');
    return { ok: !res.networkError && s.patchApplied > 0, message, summary: s, patchId };
  }

  function selectBatch(batchId) {
    if (!state.batches.has(batchId)) return;
    state.activeBatchId = batchId;
    notify();
  }

  /** 「开启新批次」：只关闭当前批次的选中视图并清 dirty 小签，后台正在传的任务继续传不中断 */
  function startNewBatchView() {
    state.activeBatchId = '';
    state.draft = resetDraftDirty(state.draft);
    notify();
  }

  async function retryItem(batchId, clientId) {
    const b = getBatch(batchId);
    if (!b) return { ok: false };
    if (b.source === 'native') {
      try {
        await nativeTransport.retryOne(clientId);
        await syncFromNative();
        ensureNativeSyncLoop();
        return { ok: true };
      } catch (e) { return { ok: false, message: (e && e.message) || '重试失败' }; }
    }
    if (!webFiles.has(clientId)) return { ok: false, message: '原文件已释放，请重新选择该照片上传' };
    const cur = state.batches.get(b.id);
    putBatch(patchBatchItem(cur, clientId, { status: 'selected', error: '' }));
    webQueue.push({ batchId: b.id, clientId });
    notify();
    pumpWebQueue();
    return { ok: true };
  }

  async function retryFailedInBatch(batchId = state.activeBatchId) {
    const b = getBatch(batchId);
    if (!b) return { ok: false };
    const failed = b.items.filter((it) => !it.serverPhotoId && it.status === 'failed');
    for (const it of failed) await retryItem(b.id, it.clientId);
    return { ok: true, count: failed.length };
  }

  /** 把某张移出当前批次托盘（若原生仍在后台排队未传则同时取消该后台任务；绝不删除已落库服务端照片） */
  async function removeItemFromBatch(batchId, clientId) {
    const b = getBatch(batchId);
    if (!b) return;
    const it = b.items.find((x) => x.clientId === String(clientId));
    if (!it) return;
    // 从待传队列剔除
    for (let i = webQueue.length - 1; i >= 0; i--) {
      if (webQueue[i].clientId === it.clientId) webQueue.splice(i, 1);
    }
    if (b.source === 'native' && !it.serverPhotoId && nativeTransport) {
      try { await nativeTransport.cancelOne(it.clientId); } catch { /* ignore */ }
    }
    releaseItemResources(it);
    const cur = state.batches.get(b.id);
    if (cur) putBatch(removeBatchItemModel(cur, it.clientId));
    notify();
  }

  /** 读取原生非当前批次的遗留后台任务（例如上次退出前没传完的任务），供托盘下方轻量折叠展示与重试 */
  async function fetchOtherNativeTasks() {
    if (mode !== 'native' || !nativeTransport) return [];
    try {
      const q = await nativeTransport.fetchStatus();
      const known = new Set();
      for (const b of state.batches.values()) for (const it of b.items) known.add(it.clientId);
      return ((q && q.items) || []).filter((it) => {
        const id = String(it.id || it.clientId || '');
        if (!id || known.has(id)) return false;
        return it.status !== 'done'; // 历史已完成的不用显示在这里打扰用户
      });
    } catch { return []; }
  }

  async function retryOtherNativeTask(id) {
    if (mode !== 'native' || !nativeTransport) return;
    try { await nativeTransport.retryOne(String(id || '')); } catch { /* ignore */ }
  }

  async function cancelOtherNativeTask(id) {
    if (mode !== 'native' || !nativeTransport) return;
    try { await nativeTransport.cancelOne(String(id || '')); } catch { /* ignore */ }
  }

  /** 详情卡「传照片」统一入口（同一上传策略/适配器/clientId 幂等，但不打扰导入页的当前批次工作台） */
  async function uploadFilesWithSettings(files, settings, { onProgress } = {}) {
    if (!isLoggedInFn()) throw new Error('请先登录后再上传照片');
    const snap = { ...normalizeUploadSettings(settings) };
    if (snap.albumId === '__new__') {
      const realId = await ensureAlbumResolved({ ...snap, newAlbumTitle: settings.newAlbumTitle || '' });
      snap.albumId = realId;
    }
    const list = Array.from(files || []).filter(Boolean);
    let ok = 0;
    const failed = [];
    // 并发 2 小池跑详情卡多图
    let idx = 0;
    const workers = Array.from({ length: Math.min(2, Math.max(1, list.length)) }, async () => {
      while (idx < list.length) {
        const i = idx++;
        const f = list[i];
        const clientId = uuid();
        const item = { clientId };
        try {
          if (onProgress) onProgress({ done: ok, total: list.length, phase: 'preparing' });
          const r = await webTransport.uploadOne({ item, file: f, snapshot: snap });
          if (r && r.serverPhotoId) ok++;
        } catch (e) {
          failed.push({ name: f.name || String(i), error: (e && e.message) || '上传失败' });
        }
        if (onProgress) onProgress({ done: ok, total: list.length, phase: 'uploaded' });
      }
    });
    await Promise.all(workers);
    if (ok > 0) notifyPhotosSettled(true);
    return { okCount: ok, failed };
  }

  /** 详情卡原生后台传图（有原生批次能力走原生队列，否则退回统一 Web 上传），返回提示信息 */
  async function quickPickForPlace({ placeId = '', visibility = 'private' } = {}) {
    if (!isLoggedInFn()) return { ok: false, canceled: false, message: '请先登录后再上传照片' };
    const snapshot = normalizeUploadSettings({ ...DEFAULT_UPLOAD_SETTINGS, visibility, placeId });
    if (mode === 'native') {
      try {
        const batchId = uuid();
        const res = await nativeTransport.pickAndEnqueue({ batchId, snapshot });
        if (!res || res.canceled) return { ok: false, canceled: true };
        return { ok: true, nativeBackground: true, count: (res.items || []).length, message: `已交给后台上传 ${ (res.items || []).length } 张照片（默认私有并挂到本点位）` };
      } catch (e) {
        return { ok: false, message: '原生选图失败：' + ((e && e.message) || '') };
      }
    }
    return { ok: false, fallbackWeb: true };
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (nativeTimer) { clearInterval(nativeTimer); nativeTimer = null; }
    if (nativeUnsub) { nativeUnsub(); nativeUnsub = null; }
    if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
    for (const b of state.batches.values()) for (const it of b.items) releaseItemResources(it);
    if (webTransport && webTransport.dispose) webTransport.dispose();
    subs.clear();
  }

  return {
    mode,
    getState,
    subscribe,
    setCallbacks,
    updateField,
    toggleField,
    setAllPatchable,
    prefillUploadDefaults,
    ensureAlbumResolved,
    startNativePickAndUpload,
    enqueueWebFiles,
    applyToBatch,
    flushTargetPatch,
    syncFromNative,
    selectBatch,
    startNewBatchView,
    retryItem,
    retryFailedInBatch,
    removeItemFromBatch,
    fetchOtherNativeTasks,
    retryOtherNativeTask,
    cancelOtherNativeTask,
    uploadFilesWithSettings,
    quickPickForPlace,
    dispose,
  };
}

let singleton = null;

/** 获取全站共享 PhotoUploadManager 单例（跨页面跳转同一 SPA 内保持批次与上传状态；disposePage 时不销毁全局单例以继续后台传） */
export function getPhotoUploadManager(extraOpts = {}) {
  if (!singleton || extraOpts.reset === true) {
    singleton = createPhotoUploadManager(extraOpts);
  }
  return singleton;
}

export function resetPhotoUploadManagerForTests() {
  if (singleton) { try { singleton.dispose(); } catch { /* ignore */ } }
  singleton = null;
}
