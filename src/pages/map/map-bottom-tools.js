// 地图底部并列「工具 + 同步」小图标展开栏（反馈 8）：
// - 两个略小于底部 5 槽胶囊 Dock 的小按钮并排放在右侧；
// - 「工具」点开小展开栏：放大/缩小/定位/全屏 4 个小图标 + 刷新页面 + 底图版权（版权默认收起）；
// - 「同步」槽位直接收容全站唯一同步胶囊 #niuma-sync-badge-root（移动 DOM 节点不丢事件监听），未挂载时显示登录引导小云钮。
import './map-bottom-tools.css';
import { iconSvg } from '../../shared/ui/ui-icons.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';

const POP_STACK_ID = 'mbt-pop';
const MINUS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><line x1="5" y1="12" x2="19" y2="12"/></svg>';
const LOCATE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/></svg>';
const FULL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><polyline points="4 9 4 4 9 4"/><polyline points="15 4 20 4 20 9"/><polyline points="20 15 20 20 15 20"/><polyline points="9 20 4 20 4 15"/></svg>';
const SLIDERS_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2.2" fill="var(--surface)"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2.2" fill="var(--surface)"/></svg>';
const CLOUD_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 17.8 8a5 5 0 0 1-.3 10H6.5z"/></svg>';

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
      ${SLIDERS_SVG}<i class="mbt-dot" data-mbt-dot hidden></i>
    </button>
    <div class="mbt-sync-slot" data-mbt-sync-slot></div>
    <button type="button" class="mbt-btn" data-mbt-sync-guest aria-label="云端同步（登录后开启）" title="登录后开启云端同步">${CLOUD_SVG}</button>
    <div class="mbt-pop" data-mbt-pop hidden>
      <div class="mbt-grid">
        <button type="button" class="mbt-btn" data-mbt-zoom-in aria-label="放大地图" title="放大">${iconSvg('plus')}</button>
        <button type="button" class="mbt-btn" data-mbt-zoom-out aria-label="缩小地图" title="缩小">${MINUS_SVG}</button>
        <button type="button" class="mbt-btn" data-mbt-locate aria-label="定位我的位置" title="定位">${LOCATE_SVG}</button>
        <button type="button" class="mbt-btn" data-mbt-fs aria-label="切换全屏地图" title="全屏">${FULL_SVG}</button>
      </div>
      <div class="mbt-row">
        <button type="button" class="mbt-text-btn" data-mbt-reload>刷新页面</button>
        <button type="button" class="mbt-text-btn" data-mbt-offline>离线地图</button>
        <button type="button" class="mbt-text-btn" data-mbt-attr-btn aria-expanded="false">版权信息</button>
      </div>
      <div class="mbt-attr" data-mbt-attr hidden></div>
    </div>`;
  mapWrap.appendChild(wrap);

  const toolsBtn = wrap.querySelector('[data-mbt-tools]');
  const pop = wrap.querySelector('[data-mbt-pop]');
  const attrBox = wrap.querySelector('[data-mbt-attr]');
  const attrBtn = wrap.querySelector('[data-mbt-attr-btn]');
  const slot = wrap.querySelector('[data-mbt-sync-slot]');
  const guestBtn = wrap.querySelector('[data-mbt-sync-guest]');

  const closePop = (reason = 'close') => {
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
        // OverlayStack inPlace 关闭会 remove(inPlaceEl)；pop 为常驻 DOM，这里重新挂回 wrap 以支持反复打开
        if (wrap.isConnected && pop.parentNode !== wrap) wrap.appendChild(pop);
        pop.hidden = true; toolsBtn.classList.remove('is-on'); toolsBtn.setAttribute('aria-expanded', 'false');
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
  wrap.querySelector('[data-mbt-locate]').addEventListener('click', () => map.locate({ enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }));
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
  attrBtn.addEventListener('click', () => {
    const show = attrBox.hidden;
    attrBox.hidden = !show;
    attrBtn.setAttribute('aria-expanded', show ? 'true' : 'false');
    if (show) {
      const info = layersApi && layersApi.getActiveBasemapInfo ? layersApi.getActiveBasemapInfo() : null;
      attrBox.textContent = (info && info.attribution) || '© OpenStreetMap contributors';
    }
  });

  guestBtn.addEventListener('click', () => { win.location.href = './account.html'; });

  const syncDockedClass = () => {
    const badge = doc.getElementById('niuma-sync-badge-root');
    if (badge && badge.parentNode !== slot) {
      slot.appendChild(badge);
      badge.classList.add('is-docked');
    }
    if (badge) badge.classList.add('is-docked');
    guestBtn.hidden = !!(badge && slot.contains(badge));
  };
  syncDockedClass();
  const mo = typeof MutationObserver === 'function' ? new MutationObserver(() => syncDockedClass()) : null;
  if (mo) mo.observe(doc.body, { childList: true });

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
      map.off('click', onMapAway);
      map.off('dragstart', onMapAway);
      win.removeEventListener('sw-update', onSwUpdate);
      wrap.remove();
    },
  };
}
