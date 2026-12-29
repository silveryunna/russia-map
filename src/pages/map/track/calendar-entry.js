// 跑步日历轻量入口控件（bottomleft 独立 Leaflet 按钮；首次点击才动态 import 月历面板分包，零首屏负担）
export function installTrackCalendarEntry({ map, LRef }) {
  if (!map || !LRef) return null;
  let panelHost = null;
  let cleanupPanel = null;
  let loading = false;

  const closePanel = () => {
    if (cleanupPanel) { try { cleanupPanel(); } catch { /* 忽略清理异常 */ } cleanupPanel = null; }
    if (panelHost) { panelHost.remove(); panelHost = null; }
  };

  const CalControl = LRef.Control.extend({
    onAdd() {
      const btn = LRef.DomUtil.create('button', '');
      btn.type = 'button';
      btn.setAttribute('data-track-cal-entry', '1');
      btn.style.cssText = 'display:block;background:var(--surface);color:var(--text-1);border:1px solid var(--border);border-radius:8px;padding:6px 10px;cursor:pointer;box-shadow:var(--e2);font-size:12px;margin-top:6px;';
      btn.textContent = '跑步日历';
      LRef.DomEvent.disableClickPropagation(btn);

      btn.addEventListener('click', async () => {
        if (panelHost) {
          closePanel();
          btn.textContent = '跑步日历';
          return;
        }
        if (loading) return;
        loading = true;
        const prevText = btn.textContent;
        btn.textContent = '加载中';
        try {
          const mod = await import('./calendar-view.js');
          panelHost = document.createElement('div');
          panelHost.setAttribute('data-track-cal-host', '1');
          panelHost.style.cssText = 'position:absolute;right:12px;top:92px;width:338px;max-width:calc(100vw - 24px);max-height:calc(100vh - 200px);overflow:auto;z-index:665;';
          panelHost.addEventListener('click', (ev) => ev.stopPropagation());
          map.getContainer().appendChild(panelHost);
          const inst = mod.mountTrackCalendarPanel({
            map, LRef, host: panelHost,
            onClose: () => { closePanel(); btn.textContent = '跑步日历'; },
          });
          cleanupPanel = inst && inst.destroy ? inst.destroy : null;
          btn.textContent = '收起日历';
        } catch (err) {
          console.error('跑步日历加载失败', err);
          closePanel();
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
