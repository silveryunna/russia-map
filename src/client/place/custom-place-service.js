// 私有自定义点接入服务：把主库 customPlaces 统一挂到 PlaceDirectory 单例并订阅本地/远端/登录变更热刷新
// 设计要点：
//  - 幂等（同一 directory 实例只安装一次；重复 installCommonChrome 不会叠加 provider 或监听器）；
//  - customProvider 每次 getAll() 时被目录重新调用，实时读当前身份主库（游客库只读本机、成员库读成员库，切换账号不串号）；
//  - 订阅主库 store.subscribe（本地 CRUD、远端 pull 落库 sync-remote、导入 import 以及跨标签页 BroadcastChannel 通知）与 AUTH_CHANGED_EVENT；
//  - 微任务合并连续多次变更，避免批量 pull 时反复重算目录。
import { getPlaceDirectory } from '../../shared/place-directory.js';
import { openLocalDatabase } from '../storage/local-db.js';
import { AUTH_CHANGED_EVENT } from '../../shared/auth-session.js';
import { customPlaceToPoint } from '../../domain/place/place-custom.js';

const installedDirs = new WeakSet();

export function installCustomPlacesSync(opts = {}) {
  const directory = opts.directory || getPlaceDirectory();
  if (installedDirs.has(directory) && !opts.force) return opts.reinstallHandle || null;
  installedDirs.add(directory);

  const openStore = opts.openStore || (() => openLocalDatabase());
  const target = opts.target !== undefined ? opts.target : (typeof window !== 'undefined' ? window : null);

  let currentStore = null;
  let offStore = null;
  let queued = false;
  let disposed = false;

  const scheduleDirectoryRefresh = (reason = 'custom-places') => {
    if (disposed || queued) return;
    queued = true;
    Promise.resolve().then(() => {
      queued = false;
      if (!disposed && directory && typeof directory.refresh === 'function') directory.refresh({ reason });
    });
  };

  async function bindStore() {
    if (disposed) return;
    try {
      const st = await openStore();
      if (disposed || !st || typeof st.subscribe !== 'function') return;
      if (currentStore === st) return;
      if (offStore) { try { offStore(); } catch { /* ignore */ } offStore = null; }
      currentStore = st;
      offStore = st.subscribe((change) => {
        if (!change) return;
        if (change.area === 'customPlaces' || change.area === 'sync-remote' || change.area === 'import') {
          scheduleDirectoryRefresh('store:' + change.area);
        }
      });
    } catch { /* IndexedDB 暂不可用时目录仍返回公共点 */ }
  }

  directory.setCustomPlacesProvider(async () => {
    const st = await openStore();
    const rows = await st.listCustomPlaces();
    return (rows || []).map(customPlaceToPoint).filter(Boolean);
  });

  void bindStore();

  const onAuthChanged = () => {
    // 换号后重新绑定新身份主库，并立即刷新目录缓存与地图订阅者
    currentStore = null;
    void bindStore().then(() => scheduleDirectoryRefresh('auth-changed'));
    scheduleDirectoryRefresh('auth-changed');
  };
  if (target && typeof target.addEventListener === 'function') target.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged);

  const handle = {
    directory,
    scheduleRefresh: scheduleDirectoryRefresh,
    async ready() { await bindStore(); },
    dispose() {
      disposed = true;
      if (offStore) { try { offStore(); } catch { /* ignore */ } offStore = null; }
      if (target && typeof target.removeEventListener === 'function') target.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
      directory.setCustomPlacesProvider(null);
      installedDirs.delete(directory);
    },
  };
  return handle;
}
