// 地图底部并列「工具 + 同步」小圆钮与纯图标竖排展开栏（反馈 8 / 反馈 6 重做）：
// - 两个 34px 半透明毛玻璃圆钮并排放在底部胶囊右侧，风格完全统一且永不重叠；
// - 「工具」点开一列纯符号半透明圆钮（放大/缩小/定位/全屏/离线/刷新/版权信息），无任何文字标签与外框；
// - 「同步」严格保证任意时刻屏幕最多只有 1 个可见云按钮（有同步胶囊时收容它，没有时才显示备用云）。
import './map-bottom-tools.css';
import { iconSvg } from '../../shared/ui/ui-icons.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';

const POP_STACK_ID = 'mbt-pop';
const MINUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const LOCATE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/></svg>';
const FULL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><polyline points="4 9 4 4 9 4"/><polyline points="15 4 20 4 20 9"/><polyline points="20 15 20 20 15 20"/><polyline points="9 20 4 20 4 15"/></svg>';
const TOOLS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2.3" fill="var(--surface)"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2.3" fill="var(--surface)"/></svg>';
const CLOUD_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 17.8 8a5 5 0 0 1-.3 10H6.5z"/></svg>';
const OFFLINE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v11"/><polyline points="7 10 12 15 17 10"/><path d="M4 18h16"/></svg>';
const RELOAD_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><polyline points="20 4 20 11 13 11"/></svg>';
const INFO_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" y1="11" x2="12" y2="16.5"/><circle cx="12" cy="7.5" r="0.6" fill="currentColor"/></svg>';

export function mountMapBottomTools(opts = {}) {
  const doc = opts.doc || document;
  const win = opts.win || window;
  const map = opts.map;
  const mapWrap = opts.mapWrap || (map && map.getContainer && map.getContainer().parentElement);
  if (!map || !mapWrap) return null;
  const stack = opts.overlayStack || getAppOverlayStack(doc);
  const layersApi = opts.layersApi || null;

  const wrap = doc.createElement('div');
  wrap.className = 'mbt-wrap';
  wrap.setAttribute('data-mbt-wrap', '1');
  wrap.innerHTML = `
    <button type="button" class="mbt-btn" data-mbt-tools aria-label="地图小工具" aria-expanded="false" title="地图小工具">
      ${TOOLS_SVG}<i class="mbt-dot" data-mbt-dot hidden></i>
    </button>
    <div class="mbt-sync-slot" data-mbt-sync-slot>
      <button type="button" class="mbt-btn mbt-sync-fallback" data-mbt-sync-guest aria-label="云端同步（登录后开启）" title="登录后开启云端同步" hidden>${CLOUD_SVG}</button>
    </div>
    <div class="mbt-pop" data-mbt-pop hidden>
      <button type="button" class="mbt-fan-btn" data-mbt-zoom-in aria-label="放大" title="放大">${iconSvg('plus')}</button>
      <button type="button" class="mbt-fan-btn" data-mbt-zoom-out aria-label="缩小" title="缩小">${MINUS_SVG}</button>
      <button type="button" class="mbt-fan-btn" data-mbt-locate aria-label="定位我的位置" title="定位">${LOCATE_SVG}</button>
      <button type="button" class="mbt-fan-btn" data-mbt-fs aria-label="切换全屏地图" title="全屏">${FULL_SVG}</button>
      <button type="button" class="mbt-fan-btn" data-mbt-offline aria-label="离线地图下载与管理" title="离线地图">${OFFLINE_SVG}</button>
      <button type="button" class="mbt-fan-btn" data-mbt-reload aria-label="刷新页面" title="刷新">${RELOAD_SVG}</button>
      <button type="button" class="mbt-fan-btn" data-mbt-attr-btn aria-label="底图版权信息" aria-expanded="false" title="版权信息">${INFO_SVG}</button>
    </div>
    <div class="mbt-attr" data-mbt-attr hidden></div>`;
  mapWrap.appendChild(wrap);

  const toolsBtn = wrap.querySelector('[data-mbt-tools]');
  const pop = wrap.querySelector('[data-mbt-pop]');
  const attrBox = wrap.querySelector('[data-mbt-attr]');
  const attrBtn = wrap.querySelector('[data-mbt-attr-btn]');
  const slot = wrap.querySelector('[data-mbt-sync-slot]');
  const guestBtn = wrap.querySelector('[data-mbt-sync-guest]');

  const hideAttr = () => { attrBox.hidden = true; attrBtn.setAttribute('aria-expanded', 'false'); };

  const closePop = (reason = 'close') => {
    hideAttr();
    if (stack.isOpen(POP_STACK_ID)) stack.close(POP_STACK_ID, reason);
    else {
      pop.hidden = true;
      toolsBtn.classList.remove('is-on');
      toolsBtn.setAttribute('aria-expanded', 'false');
    }
  };
  const openPop = () => {
    if (stack.isOpen(POP_STACK_ID)) return;
    pop.hidden = false;
    toolsBtn.classList.add('is-on');
    toolsBtn.setAttribute('aria-expanded', 'true');
    stack.open({
      id: POP_STACK_ID, modal: false, inPlace: true, el: pop,
      onClose: () => {
        // inPlace 层栈不再 remove DOM；此处只复位显隐状态（pop 保持原位不动）
        pop.hidden = true; toolsBtn.classList.remove('is-on'); toolsBtn.setAttribute('aria-expanded', 'false');
        hideAttr();
      },
    });
  };

  toolsBtn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (stack.isOpen(POP_STACK_ID)) closePop('toggle'); else openPop();
  });
  pop.addEventListener('click', (e) => e.stopPropagation());
  wrap.querySelector('[data-mbt-zoom-in]').addEventListener('click', () => map.zoomIn());
  wrap.querySelector('[data-mbt-zoom-out]').addEventListener('click', () => map.zoomOut());
  const locateBtn = wrap.querySelector('[data-mbt-locate]');
  let locateTimer = null;
  const finishLocateUi = () => {
    locateBtn.disabled = false;
    locateBtn.classList.remove('is-locating');
    map.off('locationfound', finishLocateUi);
    map.off('locationerror', finishLocateUi);
    if (locateTimer) { clearTimeout(locateTimer); locateTimer = null; }
  };
  locateBtn.addEventListener('click', () => {
    if (locateBtn.disabled) return;
    locateBtn.disabled = true;
    locateBtn.classList.add('is-locating');
    locateBtn.title = '正在定位…';
    map.on('locationfound', finishLocateUi);
    map.on('locationerror', finishLocateUi);
    locateTimer = setTimeout(finishLocateUi, 22000);
    map.locate({ enableHighAccuracy: true, timeout: 20000, maximumAge: 15000 });
  });
  wrap.querySelector('[data-mbt-fs]').addEventListener('click', () => {
    if (doc.fullscreenElement) {
      Promise.resolve(doc.exitFullscreen()).catch(() => {}).finally(() => map.invalidateSize());
      return;
    }
    if (mapWrap.classList.contains('mbt-pseudo-fs')) {
      mapWrap.classList.remove('mbt-pseudo-fs');
      map.invalidateSize();
      return;
    }
    if (mapWrap.requestFullscreen) {
      Promise.resolve(mapWrap.requestFullscreen()).then(() => map.invalidateSize()).catch(() => {
        mapWrap.classList.add('mbt-pseudo-fs');
        map.invalidateSize();
      });
    } else {
      mapWrap.classList.add('mbt-pseudo-fs');
      map.invalidateSize();
    }
  });
  wrap.querySelector('[data-mbt-reload]').addEventListener('click', () => { win.location.reload(); });
  wrap.querySelector('[data-mbt-offline]').addEventListener('click', () => {
    closePop('open-offline');
    if (typeof opts.onOpenOffline === 'function') opts.onOpenOffline();
    else win.location.href = './today.html#offline-pack';
  });
  const refreshAttrText = () => {
    const info = layersApi && layersApi.getActiveBasemapInfo ? layersApi.getActiveBasemapInfo() : null;
    attrBox.textContent = (info && info.attribution) || '© OpenStreetMap contributors';
  };
  attrBtn.addEventListener('click', () => {
    const show = attrBox.hidden;
    attrBox.hidden = !show;
    attrBtn.setAttribute('aria-expanded', show ? 'true' : 'false');
    if (show) refreshAttrText();
  });
  const onBasemapChanged = () => { if (!attrBox.hidden) refreshAttrText(); };
  win.addEventListener('niuma-basemap-changed', onBasemapChanged);

  guestBtn.addEventListener('click', () => { win.location.href = './account.html'; });

  const syncDockedClass = () => {
    const badge = doc.getElementById('niuma-sync-badge-root');
    if (badge && badge.parentNode !== slot) slot.appendChild(badge);
    if (badge) badge.classList.add('is-docked');
    // 互斥铁律：有正式同步胶囊时备用云必须隐藏（[hidden] 在 CSS 里有 !important 兜底）
    guestBtn.hidden = !!badge;
  };
  syncDockedClass();
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(() => syncDockedClass()) : null;
  if (mo) mo.observe(doc.body, { childList: true });

  // 搜索专注隐藏 .mbt-wrap 时同步把展开栏从 OverlayStack 关闭，杜绝「DOM 看不见但栈里还有隐形层」
  const syncSearchFocus = () => {
    if (doc.documentElement && doc.documentElement.classList.contains('mc-search-focus') && stack.isOpen(POP_STACK_ID)) {
      closePop('search-focus');
    }
  };
  const onDocFocusIn = (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('mc-hu-input')) closePop('search-focus');
  };
  doc.addEventListener('focusin', onDocFocusIn);
  const htmlMo = typeof MutationObserver === 'function' ? new MutationObserver(syncSearchFocus) : null;
  if (htmlMo && doc.documentElement) htmlMo.observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });

  const onMapAway = () => closePop('map');
  map.on('click', onMapAway);
  map.on('dragstart', onMapAway);

  const dot = wrap.querySelector('[data-mbt-dot]');
  const onSwUpdate = () => { dot.hidden = false; };
  win.addEventListener('sw-update', onSwUpdate);

  return {
    el: wrap,
    close: closePop,
    dispose() {
      closePop('dispose');
      if (mo) mo.disconnect();
      if (htmlMo) htmlMo.disconnect();
      doc.removeEventListener('focusin', onDocFocusIn);
      win.removeEventListener('niuma-basemap-changed', onBasemapChanged);
      finishLocateUi();
      map.off('click', onMapAway);
      map.off('dragstart', onMapAway);
      win.removeEventListener('sw-update', onSwUpdate);
      wrap.remove();
    },
  };
}
