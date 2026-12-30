// 浏览器运行时统一同步装配（SyncCore：一个 Outbox、一个调度器、一个同步胶囊、一个冲突面板）
// 覆盖实体：Trip / Visit / Leg / 个人分类（taxonomy_personal 主库行级表）/ 评分（place_rating）/ 离线 moment / Prefs / 轨迹元数据（track_meta，块经 BlobStore 传输层）。
// - 游客不启动云端引擎、零上传请求（本地游客库也不入上云 Outbox）；
// - 登录成员：openLocalDatabase 主库单例；首次并入游客库数据（同事务入用户 Outbox）；
// - Prefs 本地编辑通过订阅 PrefsService.onAccountPrefsChanged 防抖调 engine.reconcileExtensions（写统一 Outbox）；
//   个人分类与评分直接走主库同事务 Outbox（零对账补推）；轨迹当前仍含 facade 入队与对账兜底（刀 2 收口）。
import { readUser, USER_KEY, TOKEN_KEY, AUTH_CHANGED_EVENT } from '../../shared/auth-session.js';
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
let badgeRef = null; // 全页唯一同步胶囊句柄（换号 rebind / 退出 destroy）
let lastKnownUid = (readUser() || {}).id || null;
let authChain = Promise.resolve();
let sessionCoordInstalled = false;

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

    // Prefs 与 note_fav（笔记收藏）均存 localStorage，本地编辑经防抖触发基线对账入队 reconcileExtensions
    let prefsTimer = null;
    const prefsUnsub = onAccountPrefsChanged(() => {
      if (prefsTimer) clearTimeout(prefsTimer);
      prefsTimer = setTimeout(() => { engine.reconcileExtensions({ schedule: true }).catch(() => {}); }, 350);
    });
    const { onLocalNoteFavEdit } = await import('./note-fav-store.js');
    let noteFavTimer = null;
    const noteFavUnsub = onLocalNoteFavEdit(() => {
      if (noteFavTimer) clearTimeout(noteFavTimer);
      noteFavTimer = setTimeout(() => { engine.reconcileExtensions({ schedule: true }).catch(() => {}); }, 350);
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
      if (badgeRef) badgeRef.rebind(engine);
      else badgeRef = mountSyncBadge(engine); // 全站唯一同步胶囊（句柄复用，支持重绑）
    }

    await trackSync.ready();
    await engine.start();

    const bundle = {
      engine, store, trackSync,
      stopExtras() {
        if (prefsTimer) { clearTimeout(prefsTimer); prefsTimer = null; }
        if (prefsUnsub) prefsUnsub();
        if (noteFavTimer) { clearTimeout(noteFavTimer); noteFavTimer = null; }
        if (noteFavUnsub) noteFavUnsub();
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
  if (badgeRef) { try { badgeRef.destroy(); } catch { /* ignore */ } badgeRef = null; }
  // 兜底移除残留胶囊 DOM（即使句柄因异常丢失也不留死胶囊）
  try {
    const leftover = document?.getElementById?.('niuma-sync-badge-root');
    if (leftover) leftover.remove();
  } catch { /* ignore */ }
}

// 会话协调器：订阅 auth-session 的同页统一事件 + 跨标签 storage 事件，串行对齐「旧引擎停、新引擎启、胶囊重绑」。
// 任何页面（含 notes 内嵌 posts-section 登录/登出）只要调 saveSession/clearSession 即自动启停引擎，无需各页手动接线。
function syncSessionEnginesNow() {
  const u = readUser();
  const nowUid = u && u.id ? u.id : null;
  const run = async () => {
    const targetUid = (readUser() || {}).id || null;
    if (targetUid === lastKnownUid && ((targetUid && instances.has(targetUid)) || !targetUid)) return;
    lastKnownUid = targetUid;
    await stopUserSyncEngine(); // 无条件停掉旧身份引擎并销毁旧胶囊（即便 instances 因异常为空也确保胶囊被清理）
    if (targetUid) await getUserSyncEngine().catch(() => {}); // 启动当前登录身份引擎并新建绑定它的胶囊
  };
  authChain = authChain.then(run, run).catch(() => {});
  return authChain;
}

function installSessionCoordinator() {
  if (sessionCoordInstalled || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  sessionCoordInstalled = true;
  window.addEventListener(AUTH_CHANGED_EVENT, () => { void syncSessionEnginesNow(); });
  window.addEventListener('storage', (e) => {
    if (!e || (e.key !== USER_KEY && e.key !== TOKEN_KEY)) return;
    const nowUser = readUser();
    const nowId = nowUser && nowUser.id ? nowUser.id : null;
    if (nowId !== lastKnownUid) {
      // 跨标签换号：各标签页当前 visitRepo/本机内存投影需按新身份重建，沿用安全整页刷新
      window.location?.reload?.();
    }
  });
  // 模块首次加载即对齐一次当前会话（覆盖内嵌登录首次触发 import 本模块的场景）
  void syncSessionEnginesNow();
}
installSessionCoordinator();
