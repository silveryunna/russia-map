// 浏览器运行时同步装配（同页同用户单例）：
// - 未登录游客不启动云端引擎（游客数据只存本机 travel-trips 库，隐私零上云）；
// - 登录成员：使用按 userId 分区的 IndexedDB 库；首次登录把本机游客库数据单向合并进账号一次并上传；
// - 离线先读本地 IDB（不阻塞首屏），引擎在后台 start/pull/push，远端变更落库后 store 通知各仓库自动刷新；
// - 其它标签页发生登出/换号时自动 reload，确保屏幕与打开的库始终属于当前登录用户（物理分区防串号）。
import { readUser, USER_KEY, TOKEN_KEY } from '../../shared/auth-session.js';
import { createIdbDriver, openTripStore, TRIP_DB_NAME, dbNameForUser } from '../../pages/trip/store.js';
import { importGuestIntoUserOnce } from './legacy-import.js';
import { createSyncEngine } from './sync-engine.js';
import { createSyncApi } from '../api/modules/sync.js';
import { createPostsApi } from '../api/modules/posts.js';
import { mountSyncBadge } from '../ui/sync-badge.js';

const instances = new Map(); // userId -> Promise<{ engine, store }>

export function getUserSyncEngine() {
  const user = readUser();
  if (!user || !user.id) return Promise.resolve(null);
  const key = user.id;
  if (instances.has(key)) return instances.get(key);

  const p = (async () => {
    const expectedDb = dbNameForUser(user.id);
    const store = await openTripStore({ driver: createIdbDriver(globalThis.indexedDB, expectedDb) });
    await store.getMeta('__probe');

    const engine = createSyncEngine({
      store,
      userId: user.id,
      api: createSyncApi(),
      postsApi: createPostsApi(),
      autoFlush: true,
      autoPullOnStart: true,
      bridge: true,
    });

    // 先把游客本地数据并入（一次），并把新增条目显式排入 Outbox（importAll 的 'import' 通知不触发桥）
    try {
      const r = await importGuestIntoUserOnce({
        userStore: store,
        openGuestStore: async () => openTripStore({ driver: createIdbDriver(globalThis.indexedDB, TRIP_DB_NAME) }),
      });
      if (r && r.imported) {
        for (const t of r.newTrips || []) {
          if (!t.deletedAt) await engine.outbox.enqueue({ entity: 'trip', entityId: t.id, op: 'upsert', data: t, visibility: t.visibility || 'private', baseRevision: t.serverRevision || 0 });
        }
        for (const v of r.newVisits || []) {
          if (!v.deletedAt) await engine.outbox.enqueue({ entity: 'visit', entityId: v.id, op: 'upsert', data: v, baseRevision: v.serverRevision || 0 });
        }
      }
    } catch { /* 游客库读取失败不阻断账号本身同步 */ }

    if (typeof document !== 'undefined' && document.body) {
      mountSyncBadge(engine);
    }

    // 跨标签页登录身份变化 → 整页刷新切换分区库，绝不在旧分区上继续渲染新用户视图
    if (typeof globalThis.addEventListener === 'function') {
      globalThis.addEventListener('storage', (e) => {
        if (e.key === USER_KEY || e.key === TOKEN_KEY) {
          const nowUser = readUser();
          if (!nowUser || nowUser.id !== user.id) globalThis.location?.reload?.();
        }
      });
    }

    await engine.start();
    return { engine, store };
  })();

  instances.set(key, p);
  return p.catch((err) => { instances.delete(key); throw err; });
}
