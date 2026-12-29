// LayoutArbiter：地图布局保留区仲裁器（声明式注册与 Leaflet 旧控件兼容测量集中在这一个边界）
// 纯场景引擎不再自己 querySelector；未来迁移 Canvas 渲染器时只替换本适配器的测量来源。

export function toRelativeRect(r, rootRect) {
  return {
    left: r.left - rootRect.left,
    top: r.top - rootRect.top,
    right: r.right - rootRect.left,
    bottom: r.bottom - rootRect.top,
  };
}

export function createLayoutArbiter({ mapWrap }) {
  const providers = new Map(); // name -> () => DOMRect | null | DOMRect[]

  function registerZone(name, provider) {
    providers.set(name, provider);
    return () => { if (providers.get(name) === provider) providers.delete(name); };
  }

  function collect() {
    const rootRect = mapWrap.getBoundingClientRect();
    const out = [];
    // 1) 显式注册的保留区（详情层、自定义面板等）
    for (const [name, provider] of providers) {
      try {
        const res = provider();
        const list = Array.isArray(res) ? res : res ? [res] : [];
        for (const r of list) if (r && r.width > 0 && r.height > 0) out.push({ id: 'zone:' + name, ...toRelativeRect(r, rootRect) });
      } catch { /* 单个区域测量异常忽略 */ }
    }
    // 2) 旧 Leaflet 控件/弹窗兼容适配（只在这个边界接触 DOM）
    const nodes = mapWrap.querySelectorAll('.leaflet-control, .leaflet-popup, .sidebar-pill, .mc-top-root, .mc-cap-dock, .ef-insp');
    for (const n of nodes) {
      if (n.closest('.ef-mc-layer') || n.closest('.ef-ds-layer')) continue;
      const r = n.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push({ id: 'leaflet', ...toRelativeRect(r, rootRect) });
    }
    return out;
  }

  return { registerZone, collect, mapWrap };
}
