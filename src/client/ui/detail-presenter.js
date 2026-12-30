// DetailPresenter：点位详情统一入口（P2.2 起统一为「无全屏黑遮罩悬浮 BottomSheet + PlaceCard」并注册进 OverlayStack）
// 架构红线：
//  - 打开/切换详情绝不调用 map.panTo / flyTo / setView / panInside（配合全局 marker autoPanOnFocus=false，点圆点地图 0 位移）；
//  - 非模态入栈（modal:false 无 scrim）：Esc 与安卓 backButton 由共享 OverlayStack 的 installBackHandlers 统一按 LIFO 关闭详情，绝不退出地图；
//  - 小卡可见性：非模态不隐藏小卡（onModalChange(false)），通过 onLayoutChange 触发 LayoutArbiter 避让详情卡矩形。
import './detail-sheet.css';
import { createOverlayStack } from '../../shared/ui/overlay-stack.js';
import { createPlaceCard } from './place-card.js';
import { createPlaceRatingApi } from '../api/modules/place-ratings.js';

export const PLACE_DETAIL_OVERLAY_ID = 'map-place-detail';

export function createDetailPresenter({
  map, getNavTarget, onModalChange, onLayoutChange,
  isVisited, onToggleVisit,
  overlayStack = null, getStore = null, getPlatformEntry = null, getLoggedIn = null, onAfterSave = null, onDetailClosed = null,
  getTaxonomy = null, getEffectiveCategoryId = null, onTaxonomyChanged = null, placeNameFor = null, getPoints = null, onLocateOnMap = null, showToast = null,
  onEditCustomPlace = null,
} = {}) {
  const isPageMode = !map; // 非地图页：全屏笔记式点位阅读页；地图页：悬浮 BottomSheet
  const internalStack = overlayStack || createOverlayStack({ doc: globalThis.document });
  const ownsBackHandlers = !overlayStack;
  const disposeBack = ownsBackHandlers ? internalStack.installBackHandlers() : null;

  const ratingApi = createPlaceRatingApi();
  let sheetEl = null;
  let cardApi = null;
  let currentPoint = null;
  let localMineCache = null; // 当前点位本地 mine 缓存（供 onAfterSave 回写同步）
  let cleaning = false;
  let unsubStore = null;

  function ensureSheetEl() {
    if (sheetEl) return sheetEl;
    sheetEl = document.createElement('div');
    sheetEl.className = isPageMode ? 'place-bottom-sheet place-reader-page ov-panel-root' : 'place-bottom-sheet ov-panel-root';
    sheetEl.setAttribute('role', 'dialog');
    sheetEl.setAttribute('aria-modal', isPageMode ? 'true' : 'false'); // 地图页非模态不挡手势；非地图页全屏阅读页模态
    sheetEl.setAttribute('aria-label', isPageMode ? '点位档案' : '点位详情');
    sheetEl.setAttribute('data-place-detail', '1');
    return sheetEl;
  }

  function mountCard(point) {
    const box = ensureSheetEl();
    if (cardApi) { try { cardApi.dispose(); } catch { /* ignore */ } cardApi = null; }
    box.innerHTML = '';
    localMineCache = null;

    if (isPageMode) {
      const bar = document.createElement('div');
      bar.className = 'place-reader-topbar';
      bar.innerHTML = `<button type="button" class="pr-back" data-place-reader-back aria-label="返回" title="返回"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><polyline points="15 5 8 12 15 19"/></svg></button><span class="pr-top-title">点位档案</span><span class="pr-top-spacer" aria-hidden="true"></span>`;
      bar.querySelector('[data-place-reader-back]').onclick = () => close('back');
      box.appendChild(bar);
    }

    const store = getStore ? getStore() : null;
    const pid = point.id;
    const stillCurrent = () => currentPoint && currentPoint.id === pid;

    cardApi = createPlaceCard({
      point,
      getStore: () => (getStore ? getStore() : null),
      platformEntry: getPlatformEntry ? getPlatformEntry(point) : null,
      ratingData: null,
      localMine: null,
      loggedIn: !!(getLoggedIn && getLoggedIn()),
      isVisited: (p) => (isVisited ? !!isVisited(p) : false),
      onToggleVisit,
      getTaxonomy: getTaxonomy || undefined,
      getEffectiveCategoryId: getEffectiveCategoryId || undefined,
      onTaxonomyChanged: onTaxonomyChanged || undefined,
      placeNameFor: placeNameFor || undefined,
      getPoints: getPoints || undefined,
      onLocateOnMap: onLocateOnMap || undefined,
      showToast: showToast || undefined,
      onClose: () => close('close-button'),
      onEditCustomPlace: onEditCustomPlace || ((pt) => {
        import('../place/open-place-editor.js').then((m) => m.openPlaceEditor({
          point: pt,
          onSaved: (nextPoint) => {
            close('custom-place-saved');
            open(nextPoint);
          },
        })).catch(() => {});
      }),
      onAfterSave: async (_m, card) => {
        if (onAfterSave) await onAfterSave();
        // 保存后拉取最新朋友聚合/公开均分刷新页 1（本地 mine 已由 store 更新，这里补远端 summary）
        if (!stillCurrent() || !ratingApi || typeof ratingApi.getPlaceRatings !== 'function') return;
        try {
          const data = await ratingApi.getPlaceRatings(point.id);
          if (stillCurrent() && cardApi === card) card.setRatingData(data);
        } catch { /* 离线时保留本地已算权重分 */ }
      },
      getNavTarget,
    });
    box.appendChild(cardApi.el);

    // 异步回填本地 mine（本地主库是本人评分唯一事实源），并订阅本机评分/远端落库更新（表单脏时由 PlaceCard 内部保护不覆盖输入）
    if (store && typeof store.getPlaceRating === 'function') {
      Promise.resolve(store.getPlaceRating(pid)).then((m) => {
        if (!stillCurrent()) return;
        localMineCache = m || null;
        if (cardApi) cardApi.setLocalMine(localMineCache);
      }).catch(() => {});
      if (typeof store.subscribe === 'function') {
        if (unsubStore) { try { unsubStore(); } catch { /* ignore */ } }
        unsubStore = store.subscribe((ch) => {
          if (!ch || (ch.area !== 'sync-remote' && ch.area !== 'placeRatings')) return;
          if (!stillCurrent() || !cardApi) return;
          Promise.resolve(store.getPlaceRating(pid)).then((m) => {
            if (stillCurrent() && cardApi) cardApi.setLocalMine(m || null);
          }).catch(() => {});
        });
      }
    }
    // 异步拉远端朋友聚合与公开均分（游客只返回 public，登录成员含 team）
    if (ratingApi && typeof ratingApi.getPlaceRatings === 'function') {
      Promise.resolve(ratingApi.getPlaceRatings(pid)).then((data) => {
        if (stillCurrent() && cardApi) cardApi.setRatingData(data);
      }).catch(() => {});
    }
  }

  function syncUrlPid(pid) {
    if (typeof window === 'undefined' || !window.history || typeof window.history.replaceState !== 'function') return;
    try {
      const u = new URL(window.location.href);
      if (pid) u.searchParams.set('pid', pid);
      else u.searchParams.delete('pid');
      window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
    } catch { /* ignore */ }
  }

  function cleanupLocal() {
    if (cleaning) return;
    cleaning = true;
    if (unsubStore) { try { unsubStore(); } catch { /* ignore */ } unsubStore = null; }
    if (cardApi) { try { cardApi.dispose(); } catch { /* ignore */ } cardApi = null; }
    if (sheetEl) sheetEl.innerHTML = '';
    currentPoint = null;
    if (isPageMode) syncUrlPid(null);
    localMineCache = null;
    if (map && typeof map.closePopup === 'function') { try { map.closePopup(); } catch { /* ignore */ } }
    cleaning = false;
    if (onModalChange) { try { onModalChange(false); } catch { /* ignore */ } }
    if (onLayoutChange) { try { onLayoutChange(); } catch { /* ignore */ } }
    if (onDetailClosed) { try { onDetailClosed(); } catch { /* ignore */ } }
  }

  function onStackClosed() {
    cleanupLocal();
  }

  function open(point) {
    if (!point || !point.id) return;
    if (internalStack.isOpen(PLACE_DETAIL_OVERLAY_ID) && currentPoint && currentPoint.id === point.id) {
      return; // 同一点位已开：幂等忽略，绝不因后台 refreshMarkers/pull 重开而清空用户未保存的评分表单
    }
    currentPoint = point;
    if (isPageMode) syncUrlPid(point.id);
    if (internalStack.isOpen(PLACE_DETAIL_OVERLAY_ID)) {
      // 已开时原地换不同点位内容：不关闭重开栈层，避免闪烁与 replace 回调抖动
      mountCard(point);
      if (onLayoutChange) onLayoutChange();
      return;
    }
    mountCard(point);
    internalStack.open({
      id: PLACE_DETAIL_OVERLAY_ID,
      modal: isPageMode,
      className: isPageMode ? 'place-reader-ov' : 'place-detail-ov-layer',
      el: ensureSheetEl(),
      onClose: onStackClosed,
    });
    if (onModalChange) { try { onModalChange(isPageMode ? true : false); } catch { /* ignore */ } }
    if (onLayoutChange) { try { onLayoutChange(); } catch { /* ignore */ } }
  }

  function close(reason = 'api') {
    if (internalStack.isOpen(PLACE_DETAIL_OVERLAY_ID)) {
      internalStack.close(PLACE_DETAIL_OVERLAY_ID, reason);
    } else if (cardApi || currentPoint) {
      cleanupLocal();
    }
  }

  return {
    open,
    close,
    isOpen: () => internalStack.isOpen(PLACE_DETAIL_OVERLAY_ID),
    currentId: () => (currentPoint ? currentPoint.id : null),
    refreshCard: () => { if (cardApi) cardApi.refresh(); },
    destroy() {
      close('destroy');
      if (sheetEl) { sheetEl.remove(); sheetEl = null; }
      if (disposeBack) disposeBack();
    },
  };
}
