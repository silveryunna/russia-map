// 地图内「外观与点位小卡」弹窗（按需动态 import，不占用首屏地图主包）
import { mountThemePanel } from './panel.js';

export function openThemeDialog({ onClose = null } = {}) {
  const backdrop = document.createElement('div');
  backdrop.className = 'ef-modal-backdrop';
  backdrop.innerHTML = `<section class="ef-modal" role="dialog" aria-modal="true" aria-label="外观与点位小卡设置"><div data-host></div></section>`;
  document.body.appendChild(backdrop);

  let closed = false;
  const prevFocus = document.activeElement;
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    panel.destroy();
    backdrop.remove();
    if (prevFocus && typeof prevFocus.focus === 'function') { try { prevFocus.focus(); } catch { /* 元素可能已不在文档 */ } }
    if (onClose) onClose();
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  }
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey);

  const panel = mountThemePanel(backdrop.querySelector('[data-host]'), {
    showClose: true,
    doneLabel: '完成并返回地图',
    onClose: close,
  });
  const closeBtn = backdrop.querySelector('.ef-tp-close');
  if (closeBtn) closeBtn.focus();

  return close;
}
