// 地图内「外观与点位小卡」弹窗（按需动态 import，不占用首屏地图主包）
// P3.2 起统一挂载到共享返回中枢（OverlayStack）：Esc 与安卓返回只关闭最上层弹窗，绝不连带关掉底下的详情卡或退出地图。
import './theme.css';
import { mountThemePanel } from './panel.js';
import { getAppOverlayStack, installAppBackHandlers } from '../ui/back-manager.js';

export function openThemeDialog({ onClose = null } = {}) {
  installAppBackHandlers();
  const stack = getAppOverlayStack();
  const prevFocus = document.activeElement;
  const el = document.createElement('section');
  el.className = 'ef-modal ov-panel-root theme-dialog-ovpanel';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', '外观与点位小卡设置');
  el.innerHTML = '<div data-host></div>';

  let closed = false;
  let panel = null;
  const handle = stack.open({
    id: 'theme-dialog',
    modal: true, // 由 OverlayStack 提供唯一 .ov-scrim 遮罩，点遮罩自动 closeTop
    className: 'theme-dialog-ov',
    el,
    onClose: () => {
      if (closed) return;
      closed = true;
      if (panel) { try { panel.destroy(); } catch { /* ignore */ } panel = null; }
      if (prevFocus && typeof prevFocus.focus === 'function') { try { prevFocus.focus(); } catch { /* ignore */ } }
      if (onClose) { try { onClose(); } catch { /* ignore */ } }
    },
  });

  panel = mountThemePanel(el.querySelector('[data-host]'), {
    showClose: true,
    doneLabel: '完成并返回地图',
    onClose: () => handle.close('done'),
  });
  const closeBtn = el.querySelector('.ef-tp-close');
  if (closeBtn) closeBtn.focus();

  return (reason = 'api') => handle.close(reason);
}
