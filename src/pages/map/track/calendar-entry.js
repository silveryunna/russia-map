// 跑步日历入口控件（Leaflet bottomleft 独立按钮；首次点击懒加载月历分包；面板作为非模态浮层纳入共享 OverlayStack）
// Esc / 安卓返回按 LIFO 先关日历，不越级误关底层详情/波轮；移除游离 z-index:665。
import { getAppOverlayStack } from '../../../shared/ui/back-manager.js';

const PANEL_STACK_ID = 'track-calendar-panel';

export function installTrackCalendarEntry({ map, LRef, overlayStack = null }) {
  if (!map || !LRef) return null;
  const stack = overlayStack || getAppOverlayStack(document);
  let panelHost = null;
  let cleanupPanel = null;
  let loading = false;
  let entryBtn = null;

  const destroyLocal = () => {
    if (cleanupPanel) { try { cleanupPanel(); } catch { /* 忽略清理异常 */ } cleanupPanel = null; }
    if (panelHost) { try { panelHost.remove(); } catch { /* ignore */ } panelHost = null; }
    if (entryBtn) entryBtn.textContent = '跑步日历';
  };

  const closePanel = (reason = 'close') => {
    if (stack.isOpen(PANEL_STACK_ID)) { stack.close(PANEL_STACK_ID, reason); return; }
    destroyLocal();
  };

  const CalControl = LRef.Control.extend({
    onAdd() {
      const btn = LRef.DomUtil.create('button', '');
      entryBtn = btn;
      btn.type = 'button';
      btn.setAttribute('data-track-cal-entry', '1');
      btn.style.cssText = 'display:block;background:var(--surface);color:var(--text-1);border:1px solid var(--border);border-radius:8px;padding:6px 10px;cursor:pointer;box-shadow:var(--e2);font-size:12px;margin-top:6px;';
      btn.textContent = '跑步日历';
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
          const mod = await import('./calendar-view.js');
          const rect = map.getContainer().getBoundingClientRect();
          const rightPx = Math.max(0, Math.round(window.innerWidth - rect.right)) + 12;
          const topPx = Math.max(0, Math.round(rect.top)) + 92;
          panelHost = document.createElement('div');
          panelHost.className = 'ov-panel-root';
          panelHost.setAttribute('data-track-cal-host', '1');
          panelHost.style.cssText = `position:fixed;right:${rightPx}px;top:${topPx}px;width:338px;max-width:calc(100vw - 24px);max-height:calc(100vh - 200px);overflow:auto;pointer-events:auto;`;
          panelHost.addEventListener('click', (ev) => ev.stopPropagation());
          const inst = mod.mountTrackCalendarPanel({
            map, LRef, host: panelHost,
            onClose: () => closePanel('panel-x'),
          });
          cleanupPanel = inst && inst.destroy ? inst.destroy : null;
          btn.textContent = '收起日历';
          stack.open({
            id: PANEL_STACK_ID, modal: false, el: panelHost,
            onClose: () => destroyLocal(),
          });
        } catch (err) {
          console.error('跑步日历加载失败', err);
          destroyLocal();
          btn.textContent = prevText;
        } finally {
          loading = false;
        }
      });
      return btn;
    },
  });

  return new CalControl({ position: 'bottomleft' }).addTo(map);
}
