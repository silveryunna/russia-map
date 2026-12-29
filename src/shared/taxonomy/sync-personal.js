// 个人分类偏好云端同步协调器（纯协调逻辑：api、metaStorage、定时器全部可注入，Node 可直接单测）
// 语义：
//  - 只负责个人偏好层（index.serializeDrafts / replacePersonalDrafts），公共层完全不碰。
//  - 本地任何个人草稿变化（applyDraft / resetDraft / importPersonalDrafts）都会标记脏点并按防抖计划推送。
//  - 推送为整表快照 + baseRevision 乐观锁；同一实例内所有 PUT 严格串行（promise chain），不并发踩踏。
//  - 成功只清除“推送期间未被再次修改”的脏点版本；409 冲突时拉最新远端合并（本机脏点覆盖同名项）后限重试 1 次。
//  - 断网/超时：脏点持久化到 metaStorage，状态置 pending；下次启动 start() 或下次本地编辑/手动 retry() 时自动补推。
export function createPersonalTaxonomySync({
  index,
  api,
  metaStorage = null,
  metaKey = 'taxonomy-personal-sync-meta',
  debounceMs = 600,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}) {
  let baseRevision = 0;
  let dirty = {};
  let seqCounter = 0;

  if (metaStorage) {
    try {
      const raw = JSON.parse(metaStorage.getItem(metaKey) || 'null');
      if (raw && Number.isInteger(raw.baseRevision) && raw.baseRevision >= 0) baseRevision = raw.baseRevision;
      if (raw && raw.dirty && typeof raw.dirty === 'object') dirty = { ...raw.dirty };
      for (const v of Object.values(dirty)) if (Number(v) > seqCounter) seqCounter = Number(v);
    } catch { /* 损坏元数据按空处理 */ }
  }

  let applyingRemote = false;
  let currentStatus = 'idle';
  const statusListeners = new Set();
  let timer = null;
  let chain = Promise.resolve();

  function setStatus(s) {
    if (s !== currentStatus) {
      currentStatus = s;
      for (const fn of statusListeners) fn(s);
    }
  }

  function saveMeta() {
    if (!metaStorage) return;
    try { metaStorage.setItem(metaKey, JSON.stringify({ version: 1, baseRevision, dirty })); } catch { /* 忽略配额异常 */ }
  }

  function markDirty(ids) {
    if (applyingRemote || !ids) return;
    for (const id of ids) dirty[id] = ++seqCounter;
    saveMeta();
    schedule();
  }

  function schedule() {
    if (timer) clearTimer(timer);
    timer = setTimer(() => { timer = null; void flush(); }, debounceMs);
  }

  const unsub = index.onChange((ids) => markDirty(ids));

  function applyRemoteMerged(remote) {
    if (!remote || !remote.drafts || typeof remote.drafts !== 'object' || !Number.isInteger(remote.revision)) {
      throw Object.assign(new Error('远端响应格式异常'), { status: 0 });
    }
    const localDrafts = index.serializeDrafts();
    const merged = { ...remote.drafts };
    for (const pid of Object.keys(dirty)) {
      if (localDrafts[pid]) merged[pid] = localDrafts[pid];
      else delete merged[pid]; // 本机未同步的“恢复默认”删除意图同样保留
    }
    applyingRemote = true;
    try { index.replacePersonalDrafts(merged); } finally { applyingRemote = false; }
    baseRevision = remote.revision;
    saveMeta();
  }

  async function doFlushWithRetry(allowRetry) {
    if (!Object.keys(dirty).length) { setStatus('synced'); return { ok: true, synced: true }; }
    setStatus('syncing');
    const sentVersions = { ...dirty };
    const payload = index.serializeDrafts();
    try {
      const res = await api.putPersonalOverrides(payload, baseRevision);
      if (!res || !Number.isInteger(res.revision)) throw Object.assign(new Error('推送响应格式异常'), { status: 0 });
      baseRevision = res.revision;
      for (const [id, ver] of Object.entries(sentVersions)) if (dirty[id] === ver) delete dirty[id];
      saveMeta();
      setStatus(Object.keys(dirty).length ? 'pending' : 'synced');
      return { ok: true, synced: Object.keys(dirty).length === 0, pendingCount: Object.keys(dirty).length };
    } catch (err) {
      const conflict = err && (err.status === 409 || err.code === 'revision-conflict');
      if (conflict && allowRetry) {
        try {
          await pullMergeOnce();
          return await doFlushWithRetry(false);
        } catch { /* 拉取也失败则落入下方离线挂起 */ }
      }
      setStatus('pending');
      saveMeta();
      return { ok: false, offline: true };
    }
  }

  async function pullMergeOnce() {
    const remote = await api.getPersonalOverrides();
    applyRemoteMerged(remote);
  }

  function flush() {
    if (timer) { clearTimer(timer); timer = null; }
    chain = chain.then(() => doFlushWithRetry(true)).catch(() => ({ ok: false, offline: true }));
    return chain;
  }

  async function start() {
    try {
      await pullMergeOnce();
    } catch {
      setStatus('pending');
      if (Object.keys(dirty).length) return { ok: false, offline: true };
      return { ok: false, offline: true };
    }
    if (Object.keys(dirty).length) return flush();
    setStatus('synced');
    return { ok: true, synced: true };
  }

  return {
    start,
    flush,
    retry: flush,
    onStatus: (fn) => { statusListeners.add(fn); return () => statusListeners.delete(fn); },
    status: () => currentStatus,
    pendingCount: () => Object.keys(dirty).length,
    baseRevision: () => baseRevision,
    dispose: () => { unsub(); if (timer) { clearTimer(timer); timer = null; } },
  };
}
