// 浏览器运行时同步装配（同页同用户单例）：
// - 未登录游客不启动云端引擎（游客库只存本机，syncOutbox=false 不入上云队列，隐私零上云）；
// - 登录成员：统一通过 openLocalDatabase 拿主库单例（与页面/打卡仓储共享同一 store 实例与同事务 Outbox 规则）；
// - 首次登录把本机游客库单向合并进账号一次（importAll 在成员库同一事务内写入业务记录 + Outbox，无手动补队列入队）；
// - 离线先读本地 IDB（不阻塞首屏），引擎在后台 start/pull/push；其它标签页登出/换号自动 reload 物理分区隔离。
import { readUser, USER_KEY, TOKEN_KEY } from '../../shared/auth-session.js';
import { openLocalDatabase } from './local-db.js';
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
    const store = await openLocalDatabase({ userId: user.id });
    await store.getMeta('__probe');

    const engine = createSyncEngine({
      store,
      userId: user.id,
      api: createSyncApi(),
      postsApi: createPostsApi(),
      autoFlush: true,
      autoPullOnStart: true,
      // 无 bridge：本地业务写已在 store 内与 Outbox 同事务提交，引擎不再监听 store 补队列
    });

    // 首次把游客本地数据并入（importAll 同事务写 Outbox，不再手动循环 enqueue）
    try {
      await importGuestIntoUserOnce({
        userStore: store,
        openGuestStore: () => openLocalDatabase({ userId: null }),
      });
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
