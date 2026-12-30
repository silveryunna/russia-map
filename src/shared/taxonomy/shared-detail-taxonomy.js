// 非地图页详情卡内嵌「分类管理」共享控制器（懒加载单例；与地图页同样走 bootstrapTaxonomySync + 主库 personalTaxonomy 表）
// 与页面自己已有的 taxRuntime 通过同一主库 store.subscribe 自动互通，不另起第二份持久化事实源。
import { readUser } from '../auth-session.js';
import { bootstrapTaxonomySync } from './cloud-bootstrap.js';

let cached = null; // { key, promise, controller }

export function getSharedDetailTaxonomy() {
  const uid = (readUser() || {}).id || null;
  const key = uid || '__guest__';
  if (cached && cached.key === key) return cached.promise;
  if (cached && cached.controller && typeof cached.controller.dispose === 'function') {
    try { cached.controller.dispose(); } catch { /* ignore */ }
  }
  const entry = { key, controller: null, promise: null };
  entry.promise = (async () => {
    const [{ openLocalDatabase }, dir] = await Promise.all([
      import('../../client/storage/local-db.js'),
      import('../place-directory.js'),
    ]);
    const store = await openLocalDatabase();
    const directory = dir.getPlaceDirectory();
    const [points, gitCategoryOverrides] = await Promise.all([
      directory.getAll().catch(() => []),
      directory.getCategoryOverrides().catch(() => ({})),
    ]);
    const personalDrafts = store && typeof store.listPersonalTaxonomyDrafts === 'function'
      ? await store.listPersonalTaxonomyDrafts().catch(() => ({}))
      : {};
    const controller = bootstrapTaxonomySync({
      points: Array.isArray(points) ? points : [],
      store, gitCategoryOverrides: gitCategoryOverrides || {}, personalDrafts,
    });
    entry.controller = controller;
    return controller;
  })().catch((err) => {
    if (cached === entry) cached = null;
    throw err;
  });
  cached = entry;
  return entry.promise;
}

export function disposeSharedDetailTaxonomy() {
  if (cached && cached.controller && typeof cached.controller.dispose === 'function') {
    try { cached.controller.dispose(); } catch { /* ignore */ }
  }
  cached = null;
}
