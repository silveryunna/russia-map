// 非地图页（点位库 list.html、「我的」account.html）原地弹详情唯一入口：
// 直接复用已上线的 DetailPresenter + PlaceCard（三级权重翻页、无全屏黑遮罩、modal:false 入共享 getAppOverlayStack()、LIFO 返回），
// 不另造第二套详情模板。地图定位跳转统一走显式深链 ./map.html?pid=<id>（由地图页负责临时豁免穿透 Lens，不改 map.filter.v1）。
import { createDetailPresenter } from '../map/detail-presenter.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { getPlaceDirectory } from '../../shared/place-directory.js';
import { readToken } from '../../shared/auth-session.js';

export function createSharedPlaceDetailOpener({ visitRepo, isVisited, onToggleVisit, onAfterSave } = {}) {
  let ratingsCache = null;
  let ratingsPromise = null;
  const getPlatformEntry = (p) => (ratingsCache && ratingsCache.items ? ratingsCache.items[p.id] : null);
  const loadRatingsOnce = () => {
    if (ratingsCache) return Promise.resolve(ratingsCache);
    if (!ratingsPromise) {
      ratingsPromise = getPlaceDirectory().getRatings().then((r) => { ratingsCache = r || { items: {} }; return ratingsCache; }).catch(() => ({ items: {} }));
    }
    return ratingsPromise;
  };
  void loadRatingsOnce();

  const presenter = createDetailPresenter({
    map: null, // 非地图页无 Leaflet map 实例；DetailPresenter 内已做空值保护，且绝不平移任何地图
    overlayStack: getAppOverlayStack(),
    getNavTarget: (p) => ({ href: './map.html?pid=' + encodeURIComponent(p.id), label: '在地图查看 ›', blank: false }),
    onOpenLegacyPopup: null, // 非地图页不弹 Leaflet 旧 popup，按钮由 PlaceCard 自动隐藏，保留「在地图查看 ›」
    isVisited: (p) => (isVisited ? !!isVisited(p) : false),
    onToggleVisit: (id) => (onToggleVisit ? Promise.resolve(onToggleVisit(id)) : Promise.resolve()),
    getStore: () => (visitRepo ? visitRepo.store : null),
    getPlatformEntry,
    getLoggedIn: () => !!readToken(),
    onAfterSave,
    onDetailClosed: null,
  });

  const markNonMapSheet = () => {
    const el = document.querySelector('[data-place-detail]');
    if (el) el.classList.add('is-nonmap-page');
  };

  return {
    open: (point) => { if (point) { presenter.open(point); markNonMapSheet(); } },
    openById: async (pid) => {
      if (!pid) return false;
      const p = await getPlaceDirectory().getById(pid).catch(() => null);
      if (p) { presenter.open(p); markNonMapSheet(); return true; }
      return false;
    },
    close: (reason) => presenter.close(reason || 'close'),
    isOpen: presenter.isOpen,
    destroy: () => presenter.destroy(),
  };
}
