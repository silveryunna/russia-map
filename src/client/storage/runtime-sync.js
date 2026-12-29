// 浏览器运行时统一同步装配（SyncCore：一个 Outbox、一个调度器、一个同步胶囊、一个冲突面板）
// 覆盖实体：Trip / Visit / Leg / 离线 moment / Prefs / 个人分类（taxonomy_personal）/ 轨迹元数据（track_meta，块经 BlobStore 传输层）。
// - 游客不启动云端引擎、零上传请求（本地游客库也不入上云 Outbox）；
// - 登录成员：openLocalDatabase 主库单例；首次并入游客库数据（同事务入用户 Outbox）；
// - Prefs 本地编辑通过订阅 PrefsService.onAccountPrefsChanged 防抖调 engine.reconcileExtensions（写统一 Outbox），
//   引擎内部没有 bridge；个人分类经 taxonomy controller 同样调 reconcileExtensions；轨迹经 facade 走 enqueueEntityNow。
import { readUser, USER_KEY, TOKEN_KEY } from '../../shared/auth-session.js';
import { onAccountPrefsChanged } from '../../shared/prefs/service.js';
import { openLocalDatabase } from './local-db.js';
import { openLocalTrackStore } from './track-store.js';
import { importGuestIntoUserOnce } from './legacy-import.js';
import { createSyncEngine } from './sync-engine.js';
import { createSyncApi } from '../api/modules/sync.js';
import { createPostsApi } from '../api/modules/posts.js';
import { createTrackApi } from '../api/modules/tracks.js';
import { createTrackBlobTransfer } from './track-blob-transfer.js';
import { createEntityExtensions } from './entity-extensions.js';
import { createUnifiedTrackSyncFacade } from './track-sync-facade.js';
import { mountSyncBadge } from '../ui/sync-badge.js';

const instances = new Map(); // userId -> Promise<bundle>

export function getUserSyncEngine() {
  const user = readUser();
  if (!user || !user.id) return Promise.resolve(null);
  const key = user.id;
  if (instances.has(key)) return instances.get(key);

  const p = (async () => {
    const store = await openLocalDatabase({ userId: user.id });
    await store.getMeta('__probe');

    const trackApi = createTrackApi();
    const trackTransfer = createTrackBlobTransfer({ api: trackApi });
    const extBundle = createEntityExtensions({ store, trackApi, trackTransfer });

    const engine = createSyncEngine({
      store,
      userId: user.id,
      api: createSyncApi(),
      postsApi: createPostsApi(),
      autoFlush: true,
      autoPullOnStart: true,
      extensions: extBundle.extensions,
    });

    // Prefs（存 localStorage 的 PrefsService）本地编辑 → 防抖触发统一基线对账入队（无独立请求轨）
    let prefsTimer = null;
    const prefsUnsub = onAccountPrefsChanged(() => {
      if (prefsTimer) clearTimeout(prefsTimer);
      prefsTimer = setTimeout(() => { engine.reconcileExtensions({ schedule: true }).catch(() => {}); }, 350);
    });

    // 首次把游客本地数据并入（importAll 同事务写用户 Outbox）
    try {
      await importGuestIntoUserOnce({
        userStore: store,
        openGuestStore: () => openLocalDatabase({ userId: null }),
      });
    } catch { /* 游客库读取失败不阻断账号本身同步 */ }

    const trackLocal = await openLocalTrackStore({ userId: user.id, mainStore: store });
    const trackSync = createUnifiedTrackSyncFacade({
      userId: user.id,
      localStore: trackLocal,
      engineProvider: async () => engine,
      dedupResults: extBundle.dedupResults,
    });

    if (typeof document !== 'undefined' && document.body) {
      mountSyncBadge(engine); // 全站唯一同步胶囊
    }

    if (typeof globalThis.addEventListener === 'function') {
      globalThis.addEventListener('storage', (e) => {
        if (e.key === USER_KEY || e.key === TOKEN_KEY) {
          const nowUser = readUser();
          if (!nowUser || nowUser.id !== user.id) globalThis.location?.reload?.();
        }
      });
    }

    await trackSync.ready();
    await engine.start();

    const bundle = {
      engine, store, trackSync,
      stopExtras() {
        if (prefsTimer) { clearTimeout(prefsTimer); prefsTimer = null; }
        if (prefsUnsub) prefsUnsub();
      },
    };
    return bundle;
  })();

  instances.set(key, p);
  return p.catch((err) => { instances.delete(key); throw err; });
}

/** 当前登录成员的轨迹同步门面（统一引擎驱动；游客返回 null） */
export async function getTrackSyncFacade() {
  const b = await getUserSyncEngine();
  return b ? b.trackSync : null;
}

/** 退出登录时干净停止当前内存中的同步引擎定时器与偏好订阅（本地 Outbox 持久化保留，下次登录继续） */
export async function stopUserSyncEngine() {
  for (const [key, p] of [...instances.entries()]) {
    instances.delete(key);
    try {
      const b = await p;
      if (b) {
        b.stopExtras?.();
        await b.engine?.stop?.();
      }
    } catch { /* 实例未就绪则忽略 */ }
  }
}
