// 分类运行时浏览器装配器（P2.3 公共分类 Git 单源版）
// - 公共主分类唯一来源：Git 账本 data/category-overrides.json → build-points 构建进 points.json 的 categoryId（base 层直接采信）；
//   **不再拉取/直写在线公共覆盖接口，不再维护 travel-taxonomy-public-cache-v1 在线公共缓存**；
// - 个人偏好层：本机按身份分区 localStorage 即时读写，登录成员由统一 SyncCore 引擎（taxonomy_personal 扩展）自动同步；
// - 管理员「公共分类」页签改为生成 **Git 提案 JSON**（可下载、可复制），绝不直接写服务端公共表。
import { readUser, readToken, USER_KEY, TOKEN_KEY } from '../auth-session.js';
import { download } from '../download.js';
import { buildCategoryOverrideProposal } from '../../domain/taxonomy/git-proposal.js';
import { createTaxonomyRuntime, readPersonalDraftsFromKey } from './runtime.js';

const STATUS_TEXT = {
  idle: '云端同步准备中',
  syncing: '正在同步到云端…',
  synced: '个人偏好已同步到云端',
  pending: '离线待同步（已保存在本机，联网后自动补推）',
};

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

/**
 * @param {object} opts
 * @param {Array} opts.points Git 构建点位（categoryId 已含公共覆盖）
 * @param {object} [opts.gitCategoryOverrides] Git 账本 data/category-overrides.json 的 { pid: categoryId }（用于徽标与累积提案基底）
 * @param {Function} [opts.personalSyncFactory] 注入统一 SyncCore 个人分类 controller 工厂（成员用；未注入时仅本机存储）
 */
export function bootstrapTaxonomySync({ points, storage = defaultStorage(), userId: optUserId, gitCategoryOverrides = {}, autoStart = true, personalSyncFactory = null } = {}) {
  const user = readUser();
  const token = readToken();
  const isLoggedIn = optUserId !== undefined && optUserId !== null ? true : !!(user && user.id && token);
  const userId = isLoggedIn ? (optUserId !== undefined ? optUserId : user.id) : null;
  const isAdmin = isLoggedIn && user && user.role === 'admin';

  // 清理 P2.3 之前残留的旧「在线公共覆盖 localStorage 缓存」键，防止旧缓存误以为仍生效
  try { if (storage) storage.removeItem('travel-taxonomy-public-cache-v1'); } catch { /* ignore */ }

  // publicDrafts 恒空：公共覆盖已经在 points[i].categoryId（baseMap）里，避免把空 facets 草稿叠进 publicMap 清空 base facets
  const index = createTaxonomyRuntime(points, { storage, userId, initialPublicDrafts: {} });
  let currentGitOverrides = { ...(gitCategoryOverrides || {}) };
  // 若调用方没显式传 gitCategoryOverrides，也允许后续由 loadGitOverrides 异步补入
  async function ensureGitOverridesLoaded(loader) {
    if (typeof loader !== 'function') return;
    try { currentGitOverrides = { ...(await loader()) || {} }; } catch { /* 保留已传值 */ }
  }

  const personalSync = (isLoggedIn && personalSyncFactory)
    ? personalSyncFactory({ index, storage, userId })
    : null;

  let guestDraftsCache = isLoggedIn ? readPersonalDraftsFromKey(storage, null) : {};

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && typeof document !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key !== USER_KEY && e.key !== TOKEN_KEY) return;
      const nowUser = readUser();
      const nowId = nowUser && readToken() ? nowUser.id : null;
      if (nowId !== userId) window.location.reload();
    });
  }

  /** 生成 Git 分类提案（绝不写线上公共表）；可选自动下载提案 JSON 文件 */
  async function proposePublicChange({ placeId, draft = null, downloadFile = true } = {}) {
    const r = buildCategoryOverrideProposal({ currentOverrides: currentGitOverrides, placeId, draft });
    if (!r.ok) return { ok: false, message: r.error || '提案生成失败' };
    // 累积本次提案进内存基底：管理员连续改多个点位时，后续下载的文件包含全部已提议改动（但仍需提交 Git 才生效）
    currentGitOverrides = { ...r.categoryOverrides };
    let downloaded = false, downloadError = '';
    if (downloadFile && typeof document !== 'undefined') {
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
    personalSync,
    // 兼容旧字段名（不再发起在线公共拉取请求）
    refreshPublic: () => Promise.resolve({ ok: true, source: 'git-single-source', count: Object.keys(currentGitOverrides).length }),
    publishPublicChange: (args) => proposePublicChange(args), // 名称保留兼容，内部已是 Git 提案而非直写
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
    importGuestDrafts: () => {
      if (!personalSync) return { ok: false, count: 0 };
      const g = readPersonalDraftsFromKey(storage, null);
      const r = index.importPersonalDrafts(g);
      return { ok: true, count: r.count };
    },
    guestDraftCount: () => Object.keys(guestDraftsCache).length,
    personalStatusText: () => {
      if (!personalSync) return '仅保存在本机浏览器（游客不上云）';
      return STATUS_TEXT[personalSync.status()] || '云端同步中';
    },
    onPersonalStatus: (fn) => (personalSync && typeof personalSync.onStatus === 'function' ? personalSync.onStatus(fn) : () => {}),
    dispose: () => { if (personalSync) personalSync.dispose(); },
  };

  if (autoStart && personalSync) void personalSync.start().catch(() => {});
  return controller;
}
