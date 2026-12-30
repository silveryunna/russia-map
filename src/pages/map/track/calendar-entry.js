// 跑步日历面板控制器（纯 API open/close/toggle；不再在地图左下角渲染文字按钮）
// 首次打开懒加载月历分包；面板纳入共享 OverlayStack，Esc / 安卓返回按 LIFO 先关日历不误关底层详情。
import { getAppOverlayStack } from '../../../shared/ui/back-manager.js';

const PANEL_STACK_ID = 'track-calendar-panel';

export function installTrackCalendarEntry({ map, LRef, overlayStack = null } = {}) {
  if (!map || !LRef) return null;
  const stack = overlayStack || getAppOverlayStack(document);
  let panelHost = null;
  let cleanupPanel = null;
  let loading = false;

  const destroyLocal = () => {
    if (cleanupPanel) { try { cleanupPanel(); } catch { /* ignore */ } cleanupPanel = null; }
    if (panelHost) { try { panelHost.remove(); } catch { /* ignore */ } panelHost = null; }
  };

  const close = (reason = 'close') => {
    if (stack.isOpen(PANEL_STACK_ID)) { stack.close(PANEL_STACK_ID, reason); return; }
    destroyLocal();
  };

  async function open() {
    if (stack.isOpen(PANEL_STACK_ID) || panelHost) return panelHost;
    if (loading) return null;
    loading = true;
    try {
      const mod = await import('./calendar-view.js');
      panelHost = document.createElement('div');
      panelHost.className = 'ov-panel-root cal-float-panel';
      panelHost.setAttribute('data-track-cal-host', '1');
      const rect = map.getContainer().getBoundingClientRect();
      const rightPx = Math.max(8, Math.round(window.innerWidth - rect.right)) + 8;
      panelHost.style.position = 'fixed';
      panelHost.style.right = `${rightPx}px`;
      panelHost.style.top = 'calc(var(--native-status-top, 34px) + var(--sp-8) + var(--sp-8) + var(--sp-5))';
      panelHost.style.width = 'min(338px, calc(100vw - 24px))';
      panelHost.style.maxHeight = 'calc(100dvh - var(--native-status-top, 34px) - 200px)';
      panelHost.style.overflow = 'auto';
      panelHost.style.zIndex = '1';
      panelHost.style.pointerEvents = 'auto';
      panelHost.addEventListener('click', (ev) => ev.stopPropagation());
      const inst = mod.mountTrackCalendarPanel({
        map, LRef, host: panelHost,
        onClose: () => close('panel-x'),
      });
      cleanupPanel = inst && inst.destroy ? inst.destroy : null;
      stack.open({
        id: PANEL_STACK_ID, modal: false, el: panelHost,
        onClose: () => destroyLocal(),
      });
      return panelHost;
    } catch (err) {
      console.error('跑步日历加载失败', err);
      destroyLocal();
      return null;
    } finally {
      loading = false;
    }
  }

  function toggle() {
    if (stack.isOpen(PANEL_STACK_ID) || panelHost) { close('toggle'); return Promise.resolve(null); }
    return open();
  }

  return { open, close, toggle, isOpen: () => stack.isOpen(PANEL_STACK_ID) || !!panelHost };
}
