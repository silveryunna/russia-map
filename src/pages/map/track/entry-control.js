// GPX 工具箱面板控制器（纯 API open/close/toggle；不再在地图左下角渲染文字按钮，入口统一由工具轨/工具抽屉/底部工具栏调用）
// 首次打开才动态 import 分包；面板作为非模态浮层纳入共享 OverlayStack，Esc / 安卓返回按 LIFO 关闭。
import { getAppOverlayStack } from '../../../shared/ui/back-manager.js';

const PANEL_STACK_ID = 'gpx-toolbox-panel';

export function installGpxToolboxEntry({ map, LRef, overlayStack = null } = {}) {
  if (!map || !LRef) return null;
  const stack = overlayStack || getAppOverlayStack(document);
  let panelHost = null;
  let cleanupPanel = null;
  let loading = false;
  let activeInst = null;
  let layerVisible = true;

  const destroyLocal = () => {
    activeInst = null;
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
      const mod = await import('./toolbox.js');
      panelHost = document.createElement('div');
      panelHost.className = 'ov-panel-root gpx-float-panel';
      panelHost.setAttribute('data-gpx-toolbox-host', '1');
      const rect = map.getContainer().getBoundingClientRect();
      const leftPx = Math.max(8, Math.round(rect.left)) + 8;
      panelHost.style.position = 'fixed';
      panelHost.style.left = `${leftPx}px`;
      panelHost.style.width = 'min(326px, calc(100vw - 24px))';
      panelHost.style.bottom = 'calc(var(--sp-8) + var(--sp-8) + var(--sp-4))';
      panelHost.style.zIndex = '1';
      panelHost.style.pointerEvents = 'auto';
      panelHost.addEventListener('click', (ev) => ev.stopPropagation());
      const inst = mod.mountGpxToolboxPanel({ map, LRef, host: panelHost, onClose: () => close('panel-x') });
      activeInst = inst || null;
      cleanupPanel = inst && inst.destroy ? inst.destroy : null;
      if (!layerVisible && activeInst && typeof activeInst.setLayerVisible === 'function') { try { activeInst.setLayerVisible(false); } catch { /* ignore */ } }
      stack.open({
        id: PANEL_STACK_ID, modal: false, el: panelHost,
        onClose: () => destroyLocal(),
      });
      return panelHost;
    } catch (err) {
      console.error('GPX 工具箱加载失败', err);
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

  return { open, close, toggle, isOpen: () => stack.isOpen(PANEL_STACK_ID) || !!panelHost, setLayerVisible: (on) => { layerVisible = !!on; if (activeInst && typeof activeInst.setLayerVisible === 'function') { try { activeInst.setLayerVisible(layerVisible); } catch { /* ignore */ } } } };
}
