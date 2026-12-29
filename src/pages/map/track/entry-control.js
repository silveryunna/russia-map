// GPX 工具箱轻量入口按钮（Leaflet bottomleft 原生控件；首次点击才动态 import 解析与面板模块，不增加地图首屏负担）
export function installGpxToolboxEntry({ map, LRef }) {
  if (!map || !LRef) return null;
  let panelHost = null;
  let cleanupPanel = null;
  let loading = false;

  const closePanel = () => {
    if (cleanupPanel) { try { cleanupPanel(); } catch { /* 忽略清理异常 */ } cleanupPanel = null; }
    if (panelHost) { panelHost.remove(); panelHost = null; }
  };

  const EntryControl = LRef.Control.extend({
    onAdd() {
      const btn = LRef.DomUtil.create('button', '');
      btn.type = 'button';
      btn.setAttribute('data-gpx-entry', '1');
      btn.style.cssText = 'display:block;background:var(--surface);color:var(--text-1);border:1px solid var(--border);border-radius:8px;padding:6px 10px;cursor:pointer;box-shadow:var(--e2);font-size:12px;';
      btn.textContent = 'GPX 工具';
      LRef.DomEvent.disableClickPropagation(btn);

      btn.addEventListener('click', async () => {
        if (panelHost) {
          closePanel();
          btn.textContent = 'GPX 工具';
          return;
        }
        if (loading) return;
        loading = true;
        const prevText = btn.textContent;
        btn.textContent = '加载中';
        try {
          const mod = await import('./toolbox.js');
          panelHost = document.createElement('div');
          panelHost.setAttribute('data-gpx-toolbox-host', '1');
          panelHost.style.cssText = 'position:absolute;left:12px;bottom:52px;width:326px;max-width:calc(100vw - 24px);z-index:650;';
          panelHost.addEventListener('click', (ev) => ev.stopPropagation());
          map.getContainer().appendChild(panelHost);
          const inst = mod.mountGpxToolboxPanel({ map, LRef, host: panelHost, onClose: () => { closePanel(); btn.textContent = 'GPX 工具'; } });
          cleanupPanel = inst && inst.destroy ? inst.destroy : null;
          btn.textContent = '收起 GPX';
        } catch (err) {
          console.error('GPX 工具箱加载失败', err);
          closePanel();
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
