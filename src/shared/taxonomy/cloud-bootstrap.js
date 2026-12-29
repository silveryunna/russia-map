// 分类双层运行时浏览器装配器（对照 src/client/storage/runtime-sync.js 的分区与离线优先原则）
// - 同步本地先行：先从 localStorage 装载“公共覆盖缓存 + 按身份分区的个人缓存”构造 index，地图首屏零阻塞。
// - 后台刷新公共层：游客与成员都会拉取公共只读接口（公共目录数据允许游客浏览），成功即更新缓存与地图。
// - 仅登录成员启动个人云端同步器；游客 personalSync 为 null，绝不发起个人接口请求（服务端 401 兜底）。
// - 跨标签页换号/登出自动 reload，保证当前页展示的层与当前登录身份一致。
import { readUser, readToken, USER_KEY, TOKEN_KEY } from '../auth-session.js';
import {
  createTaxonomyRuntime,
  readCachedPublicOverrides,
  writeCachedPublicOverrides,
  readPersonalDraftsFromKey,
} from './runtime.js';
import { createTaxonomyApi } from '../../client/api/modules/taxonomy.js';
import { createPublicCatalogPublisher, refreshPublicCatalog } from './public-publish.js';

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
 * personalSyncFactory：由 pages/client 层注入的统一 SyncCore 个人分类同步适配器工厂（index => controller）。
 * 不再在本文件内创建独立的个人分类同步器（退役旧 sync-personal.js 多轨）；未注入时 personalSync=null（不发个人同步请求）。
 */
export function bootstrapTaxonomySync({ points, storage = defaultStorage(), api = null, autoStart = true, personalSyncFactory = null }) {
  const user = readUser();
  const token = readToken();
  const isLoggedIn = !!(user && user.id && token);
  const userId = isLoggedIn ? user.id : null;
  const isAdmin = isLoggedIn && user.role === 'admin';
  const realApi = api || createTaxonomyApi();

  const cachedPub = readCachedPublicOverrides(storage);
  const index = createTaxonomyRuntime(points, { storage, userId, initialPublicDrafts: cachedPub.overrides });
  const cachePublic = (p) => writeCachedPublicOverrides(storage, p);

  const personalSync = (isLoggedIn && personalSyncFactory)
    ? personalSyncFactory({ index, storage, userId })
    : null;

  const publisher = createPublicCatalogPublisher({ api: realApi, index, onCached: cachePublic });
  let guestDraftsCache = isLoggedIn ? readPersonalDraftsFromKey(storage, null) : {};

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && typeof document !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key !== USER_KEY && e.key !== TOKEN_KEY) return;
      const nowUser = readUser();
      const nowId = nowUser && readToken() ? nowUser.id : null;
      if (nowId !== userId) window.location.reload();
    });
  }

  const refreshPublic = () => refreshPublicCatalog({ api: realApi, index, onCached: cachePublic });

  const controller = {
    mode: isLoggedIn ? 'member' : 'guest',
    userId,
    isAdmin,
    index,
    personalSync,
    refreshPublic,
    publishPublicChange: ({ placeId, draft = null }) => publisher.publishChange({ placeId, draft }),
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

  if (autoStart) {
    void refreshPublic();
    if (personalSync) void personalSync.start().catch(() => {});
  }
  return controller;
}
