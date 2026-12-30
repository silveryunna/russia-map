// 分类运行时浏览器装配器（刀 1 个人分类主库行级实体版 + P2.3 公共分类 Git 单源版）
// - 公共主分类唯一来源：Git 账本 data/category-overrides.json → build-points 写入 points.json 的 categoryId（base 层直接采信），
//   不拉取/直写在线公共覆盖接口；管理员公共页签只生成 Git 提案 JSON（下载/复制），绝不直写服务端公共表。
// - 个人偏好层：唯一事实源为主库 personalTaxonomy 表（按身份分库）。本模块负责：
//   ① 用启动时已加载的个人草稿水合内存 index（纯视图）；② 保存/删除先 await 主库事务成功（同事务 Outbox）再更新内存视图；
//   ③ 订阅主库 personalTaxonomy / sync-remote 变更（含引擎 pull 落库、跨标签 BroadcastChannel 广播）自动刷新内存视图；
//   ④ 跨标签换号/登出（localStorage storage 事件）触发整页刷新切身份库。
import { readUser, USER_KEY, TOKEN_KEY } from '../auth-session.js';
import { download } from '../download.js';
import { buildCategoryOverrideProposal } from '../../domain/taxonomy/git-proposal.js';
import { createTaxonomyRuntime } from './runtime.js';

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function bootstrapTaxonomySync({
  points,
  storage = defaultStorage(),
  userId: optUserId,
  gitCategoryOverrides = {},
  personalDrafts = {},
  store = null,
} = {}) {
  const user = readUser();
  const userId = optUserId !== undefined ? optUserId : (user && user.id ? user.id : null);
  const isLoggedIn = !!userId;
  const isAdmin = isLoggedIn && user && user.role === 'admin';

  // 清理 P2.3 前残留的旧在线公共覆盖缓存键，防止误以为在线公共层仍生效
  try { if (storage) storage.removeItem('travel-taxonomy-public-cache-v1'); } catch { /* ignore */ }

  const index = createTaxonomyRuntime(points, { initialPersonalDrafts: personalDrafts, initialPublicDrafts: {} });
  let currentGitOverrides = { ...(gitCategoryOverrides || {}) };
  let guestCache = null;
  let guestCount = 0;
  let disposed = false;
  let syncTimer = null;
  let refreshChain = Promise.resolve();

  const sameDraftMap = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});

  // 从主库重读个人分类并刷新纯内存视图（串行链防并发乱序覆盖）
  function refreshFromStore() {
    if (!store || typeof store.listPersonalTaxonomyDrafts !== 'function') return Promise.resolve();
    refreshChain = refreshChain.then(async () => {
      if (disposed) return;
      try {
        const next = await store.listPersonalTaxonomyDrafts();
        if (disposed || !next) return;
        if (!sameDraftMap(index.serializeDrafts(), next)) index.replacePersonalDrafts(next);
      } catch { /* 读库异常不阻断当前视图 */ }
    });
    return refreshChain;
  }

  let unsubStore = null;
  if (store && typeof store.subscribe === 'function') {
    unsubStore = store.subscribe((change) => {
      if (!change || (change.area !== 'personalTaxonomy' && change.area !== 'sync-remote')) return;
      if (syncTimer) clearTimeout(syncTimer);
      syncTimer = setTimeout(() => { syncTimer = null; void refreshFromStore(); }, 30);
    });
  }

  // 游客个人草稿缓存（用于「导入本机游客调整」按钮计数与导入源；异步预读，不阻塞首屏）
  if (isLoggedIn) {
    import('../../client/storage/local-db.js')
      .then((m) => m.openLocalDatabase({ userId: null }))
      .then((gs) => gs.listPersonalTaxonomyDrafts())
      .then((g) => { if (!disposed) { guestCache = g || {}; guestCount = Object.keys(guestCache).length; } })
      .catch(() => {});
  }

  const win = typeof window !== 'undefined' ? window : null;
  const onStorageAuth = (e) => {
    if (!e || (e.key !== USER_KEY && e.key !== TOKEN_KEY)) return;
    const nowUser = readUser();
    const nowId = nowUser && nowUser.id ? nowUser.id : null;
    if (nowId !== userId && win && typeof win.location?.reload === 'function') win.location.reload();
  };
  if (win && typeof win.addEventListener === 'function') win.addEventListener('storage', onStorageAuth);

  function wakeSync() {
    if (!isLoggedIn) return; // 游客库 syncOutbox=false 零上传
    import('../../client/storage/runtime-sync.js')
      .then((m) => m.getUserSyncEngine())
      .then((b) => (b && b.engine ? b.engine.syncNow().catch(() => {}) : null))
      .catch(() => {});
  }

  async function ensureGitOverridesLoaded(loader) {
    if (typeof loader !== 'function') return;
    try { currentGitOverrides = { ...(await loader()) || {} }; } catch { /* 保留已传值 */ }
  }

  async function proposePublicChange({ placeId, draft = null, downloadFile = true } = {}) {
    const r = buildCategoryOverrideProposal({ currentOverrides: currentGitOverrides, placeId, draft });
    if (!r.ok) return { ok: false, message: r.error || '提案生成失败' };
    currentGitOverrides = { ...r.categoryOverrides };
    let downloaded = false, downloadError = '';
    if (downloadFile) {
      try {
        const dlRes = await download(r.filename, r.text, 'application/json');
        downloaded = !!(dlRes && dlRes.ok !== false);
      } catch (e) { downloadError = (e && e.message) || ''; }
    }
    const msg = `已生成公共分类 Git 提案（未直写线上库）${downloaded ? '并已下载 JSON 文件' : ''}。请将该 JSON 合入仓库 data/category-overrides.json（可用 node tools/import-category-overrides.mjs --in <文件>）后运行 npm run publish，全员刷新即生效${downloadError ? `（文件下载未完成：${downloadError}，可直接复制下方导出框 JSON）` : ''}。`;
    return { ok: true, message: msg, text: r.text, doc: r.doc, downloaded };
  }

  const controller = {
    mode: isLoggedIn ? 'member' : 'guest',
    userId,
    isAdmin,
    index,
    async savePersonalDraft(placeId, draft) {
      if (store && typeof store.savePersonalTaxonomy === 'function') {
        try {
          const r = await store.savePersonalTaxonomy(placeId, draft);
          if (!r || !r.ok) return { ok: false, persisted: false, errors: [r && r.error ? r.error : '本机数据库写入失败'] };
        } catch (e) {
          return { ok: false, persisted: false, errors: [(e && e.message) || '本机数据库写入失败'] };
        }
      }
      const r = index.applyDraft(placeId, draft, { persist: false });
      if (r.ok) wakeSync();
      return r;
    },
    async deletePersonalDraft(placeId) {
      if (store && typeof store.deletePersonalTaxonomy === 'function') {
        try {
          await store.deletePersonalTaxonomy(placeId);
        } catch (e) {
          return { ok: false, persisted: false, message: (e && e.message) || '本机数据库删除失败' };
        }
      }
      const r = index.resetDraft(placeId, { persist: false });
      if (r.ok) wakeSync();
      return r;
    },
    refreshPublic: () => Promise.resolve({ ok: true, source: 'git-single-source', count: Object.keys(currentGitOverrides).length }),
    publishPublicChange: (args) => proposePublicChange(args),
    proposePublicChange,
    ensureGitOverridesLoaded,
    hasGitCategoryOverride: (pid) => Object.prototype.hasOwnProperty.call(currentGitOverrides, pid),
    publicOverridesPayload: () => ({ version: 1, categoryOverrides: { ...currentGitOverrides } }),
    publicDraftFor: (pid, fallbackDraft = null) => {
      const cid = currentGitOverrides[pid];
      if (cid && fallbackDraft) return { categoryId: cid, facets: [...(fallbackDraft.facets || [])] };
      if (cid) return { categoryId: cid, facets: [] };
      return fallbackDraft;
    },
    async importGuestDrafts() {
      if (!isLoggedIn || !store || typeof store.importPersonalTaxonomyBatch !== 'function') return { ok: false, count: 0 };
      try {
        let g = guestCache;
        if (!g) {
          const m = await import('../../client/storage/local-db.js');
          const gs = await m.openLocalDatabase({ userId: null });
          g = await gs.listPersonalTaxonomyDrafts();
        }
        if (!g || !Object.keys(g).length) return { ok: true, count: 0 };
        const r = await store.importPersonalTaxonomyBatch(g);
        if (!r || !r.ok) return { ok: false, count: 0 };
        index.importPersonalDrafts(g, { persist: false });
        wakeSync();
        return { ok: true, count: r.count || Object.keys(g).length };
      } catch {
        return { ok: false, count: 0 };
      }
    },
    guestDraftCount: () => (guestCache ? Object.keys(guestCache).length : guestCount),
    personalStatusText: () => (isLoggedIn ? '本机主库已保存 · 统一同步队列自动同步云端' : '仅保存在本机浏览器（游客不上云）'),
    onPersonalStatus: (fn) => { try { fn('saved'); } catch { /* ignore */ } return () => {}; },
    refreshFromStore,
    dispose: () => {
      disposed = true;
      if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
      if (unsubStore) { try { unsubStore(); } catch { /* ignore */ } unsubStore = null; }
      if (win && typeof win.removeEventListener === 'function') win.removeEventListener('storage', onStorageAuth);
    },
  };

  return controller;
}
