// 非地图页（点位库 list.html、「我的」account.html）原地弹详情轻封装：
// 首屏零同步加载 DetailPresenter/PlaceCard 表单代码——首次用户点击详情时才动态 import() 并复用单例；
// 统一复用 DetailPresenter + PlaceCard（无全屏黑遮罩、入共享 getAppOverlayStack()、LIFO 返回），跳地图走 ./map.html?pid=<id>。
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { getPlaceDirectory } from '../../shared/place-directory.js';
import { readToken } from '../../shared/auth-session.js';
import { navHref, navLinks } from '../../domain/place/navigation.js';
import { getSharedDetailTaxonomy } from '../../shared/taxonomy/shared-detail-taxonomy.js';

export function createSharedPlaceDetailOpener({ visitRepo, isVisited, onToggleVisit, onAfterSave, onTaxonomyChanged, onOpenPlaceInMap } = {}) {
  let ratingsCache = null;
  let ratingsPromise = null;
  let presenterPromise = null;
  let presenterRef = null;
  let seq = 0; // 防异步竞态：open 自增 seq，close/destroy 也自增使未完成的 open 失效

  const getPlatformEntry = (p) => (ratingsCache && ratingsCache.items ? ratingsCache.items[p.id] : null);
  const loadRatingsOnce = () => {
    if (ratingsCache) return Promise.resolve(ratingsCache);
    if (!ratingsPromise) {
      ratingsPromise = getPlaceDirectory().getRatings().then((r) => { ratingsCache = r || { items: {} }; return ratingsCache; }).catch(() => ({ items: {} }));
    }
    return ratingsPromise;
  };

  const ensurePresenter = () => {
    if (!presenterPromise) {
      presenterPromise = import('./detail-presenter.js').then((m) => {
        const p = m.createDetailPresenter({
          map: null, // 非地图页无 Leaflet map 实例；绝不平移任何地图
          overlayStack: getAppOverlayStack(),
          getNavTarget: (pt) => navHref(pt, navLinks(pt)), // 主按钮统一为外部导航，「在地图查看」放次级轻链接
          isVisited: (pt) => (isVisited ? !!isVisited(pt) : false),
          onToggleVisit: (id) => (onToggleVisit ? Promise.resolve(onToggleVisit(id)) : Promise.resolve()),
          getStore: () => (visitRepo ? visitRepo.store : null),
          getPlatformEntry,
          getLoggedIn: () => !!readToken(),
          onAfterSave,
          onDetailClosed: null,
          getTaxonomy: () => getSharedDetailTaxonomy(),
          onTaxonomyChanged: onTaxonomyChanged || undefined,
          onLocateOnMap: onOpenPlaceInMap || undefined,
        });
        presenterRef = p;
        return p;
      }).catch((err) => { presenterPromise = null; throw err; });
    }
    return presenterPromise;
  };

  const markNonMapSheet = () => {
    const el = document.querySelector('[data-place-detail]');
    if (el) el.classList.add('is-nonmap-page');
  };

  return {
    open: (point) => {
      if (!point) return;
      const mySeq = ++seq;
      void ensurePresenter().then((p) => {
        if (mySeq !== seq) return; // 期间已关闭或销毁
        p.open(point);
        markNonMapSheet();
      }).catch(() => {});
    },
    openById: async (pid) => {
      if (!pid) return false;
      const mySeq = ++seq;
      const [p, presenter] = await Promise.all([
        getPlaceDirectory().getById(pid).catch(() => null),
        ensurePresenter(),
      ]);
      if (!p || mySeq !== seq || !presenter) return false;
      presenter.open(p);
      markNonMapSheet();
      return true;
    },
    close: (reason) => {
      seq++;
      if (presenterRef) presenterRef.close(reason || 'close');
    },
    isOpen: () => !!(presenterRef && presenterRef.isOpen()),
    destroy: () => {
      seq++;
      if (presenterRef) { try { presenterRef.destroy(); } catch { /* ignore */ } presenterRef = null; }
    },
  };
}
