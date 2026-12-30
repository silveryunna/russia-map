// GPX 工具箱入口按钮（Leaflet bottomleft 原生控件；首次点击才动态 import 分包；面板作为非模态浮层纳入共享 OverlayStack）
// 统一纪律：入唯一共享栈后 Esc / 安卓返回按 LIFO 先关 GPX 再关详情/波轮；层级由栈分配，不再自挂 z-index:650 游离在栈外。
import { getAppOverlayStack } from '../../../shared/ui/back-manager.js';

const PANEL_STACK_ID = 'gpx-toolbox-panel';

export function installGpxToolboxEntry({ map, LRef, overlayStack = null }) {
  if (!map || !LRef) return null;
  const stack = overlayStack || getAppOverlayStack(document);
  let panelHost = null;
  let cleanupPanel = null;
  let loading = false;
  let entryBtn = null;

  // 仅清理本地面板 DOM/实例/按钮文案（栈已关闭或尚未入栈时使用，不回调栈防递归）
  const destroyLocal = () => {
    if (cleanupPanel) { try { cleanupPanel(); } catch { /* 忽略清理异常 */ } cleanupPanel = null; }
    if (panelHost) { try { panelHost.remove(); } catch { /* ignore */ } panelHost = null; }
    if (entryBtn) entryBtn.textContent = 'GPX 工具';
  };

  const closePanel = (reason = 'close') => {
    if (stack.isOpen(PANEL_STACK_ID)) { stack.close(PANEL_STACK_ID, reason); return; } // 栈移除 layerWrap 并回调 onClose -> destroyLocal
    destroyLocal();
  };

  const EntryControl = LRef.Control.extend({
    onAdd() {
      const btn = LRef.DomUtil.create('button', '');
      entryBtn = btn;
      btn.type = 'button';
      btn.setAttribute('data-gpx-entry', '1');
      btn.style.cssText = 'display:block;background:var(--surface);color:var(--text-1);border:1px solid var(--border);border-radius:8px;padding:6px 10px;cursor:pointer;box-shadow:var(--e2);font-size:12px;';
      btn.textContent = 'GPX 工具';
      LRef.DomEvent.disableClickPropagation(btn);

      btn.addEventListener('click', async () => {
        if (panelHost || stack.isOpen(PANEL_STACK_ID)) {
          closePanel('toggle');
          return;
        }
        if (loading) return;
        loading = true;
        const prevText = btn.textContent;
        btn.textContent = '加载中';
        try {
          const mod = await import('./toolbox.js');
          // 按当前地图容器视口矩形换算 fixed 坐标（桌面有左侧目录/工具轨时不被遮挡，位置与原先相对 mapContainer 一致）
          const rect = map.getContainer().getBoundingClientRect();
          const leftPx = Math.max(0, Math.round(rect.left)) + 12;
          const bottomPx = Math.max(0, Math.round(window.innerHeight - rect.bottom)) + 52;
          panelHost = document.createElement('div');
          panelHost.className = 'ov-panel-root';
          panelHost.setAttribute('data-gpx-toolbox-host', '1');
          panelHost.style.cssText = `position:fixed;left:${leftPx}px;bottom:${bottomPx}px;width:326px;max-width:calc(100vw - 24px);pointer-events:auto;`;
          panelHost.addEventListener('click', (ev) => ev.stopPropagation());
          const inst = mod.mountGpxToolboxPanel({ map, LRef, host: panelHost, onClose: () => closePanel('panel-x') });
          cleanupPanel = inst && inst.destroy ? inst.destroy : null;
          btn.textContent = '收起 GPX';
          stack.open({
            id: PANEL_STACK_ID, modal: false, el: panelHost,
            onClose: () => destroyLocal(),
          });
        } catch (err) {
          console.error('GPX 工具箱加载失败', err);
          destroyLocal();
          btn.textContent = prevText;
        } finally {
          loading = false;
        }
      });
      return btn;
    },
  });

  return new EntryControl({ position: 'bottomleft' }).addTo(map);
}
