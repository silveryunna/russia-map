// 统一浮层栈 OverlayStack：支持模态层（带遮罩）与非模态轻层（零遮罩、不拦截地图手势）
// 纯栈模型 createStackModel 零 DOM 可单测；DOM 适配器只在调用 createOverlayStack 时触 DOM。
export function createStackModel() {
  let items = [];
  return {
    list: () => [...items],
    has: (id) => items.some((x) => x.id === id),
    top: () => (items.length ? items[items.length - 1] : null),
    push(entry) {
      if (!entry || !entry.id) throw new Error('overlay entry requires id');
      items = items.filter((x) => x.id !== entry.id);
      items.push(entry);
      return [...items];
    },
    remove(id) {
      const found = items.some((x) => x.id === id);
      items = items.filter((x) => x.id !== id);
      return found;
    },
    clear() { items = []; },
  };
}

export function createOverlayStack({ doc = globalThis.document, baseZ = 1060 } = {}) {
  const model = createStackModel();
  const records = new Map(); // id -> { el, scrimEl, modal, onClose, opts }
  const subs = new Set();
  let host = null;

  function ensureHost() {
    if (host || !doc || !doc.body) return host;
    host = doc.createElement('div');
    host.className = 'ov-host';
    host.setAttribute('data-overlay-host', '1');
    doc.body.appendChild(host);
    return host;
  }

  function relayout() {
    const list = model.list();
    list.forEach((entry, i) => {
      const r = records.get(entry.id);
      if (!r || !r.layerWrap) return;
      // 每层壳 z 递增，内部 scrim 与面板天然同层配对，非模态层无 scrim 不挡地图
      const z = baseZ + i * 2;
      r.layerWrap.style.zIndex = String(z);
      r.layerWrap.classList.toggle('is-top', i === list.length - 1);
    });
    for (const fn of subs) { try { fn(list.map((x) => ({ id: x.id, modal: x.modal }))); } catch { /* 隔离 */ } }
  }

  function close(id, reason = 'api') {
    const r = records.get(id);
    if (!r) return false;
    model.remove(id);
    records.delete(id);
    if (r.layerWrap) r.layerWrap.remove();
    if (r.inPlaceEl) r.inPlaceEl.remove();
    if (typeof r.onClose === 'function') { try { r.onClose(reason); } catch { /* 回调异常不阻断栈清理 */ } }
    relayout();
    return true;
  }

  function closeTop(reason = 'back') {
    const t = model.top();
    if (!t) return false;
    return close(t.id, reason);
  }

  function open(opts) {
    if (!doc || !doc.body || !opts || !opts.id || !opts.el) throw new Error('overlay.open 需要 doc/id/el');
    if (model.has(opts.id)) close(opts.id, 'replace');
    const modal = opts.modal !== false;
    if (opts.inPlace) {
      const rec = { modal: false, onClose: opts.onClose, layerWrap: null, inPlaceEl: opts.el };
      records.set(opts.id, rec);
      model.push({ id: opts.id, modal: false });
      relayoutSkipDom();
      return { close: (reason) => close(opts.id, reason), el: opts.el };
    }
    ensureHost();
    const layerWrap = doc.createElement('div');
    layerWrap.className = `ov-layer ${modal ? 'is-modal' : 'is-nonmodal'} ${opts.className || ''}`.trim();
    layerWrap.dataset.overlayId = opts.id;
    if (modal) {
      const scrim = doc.createElement('div');
      scrim.className = 'ov-scrim';
      if (opts.dismissOnScrim !== false) scrim.addEventListener('click', () => close(opts.id, 'scrim'));
      layerWrap.appendChild(scrim);
    }
    layerWrap.appendChild(opts.el);
    host.appendChild(layerWrap);
    const rec = { modal, onClose: opts.onClose, layerWrap };
    records.set(opts.id, rec);
    model.push({ id: opts.id, modal });
    relayout();
    return { close: (reason) => close(opts.id, reason), el: opts.el };
  }

  function relayoutSkipDom() {
    const list = model.list();
    for (const fn of subs) { try { fn(list.map((x) => ({ id: x.id, modal: x.modal }))); } catch { /* 隔离 */ } }
  }
  function onKeyDown(e) {
    if (e.key !== 'Escape') return;
    if (backBefore && backBefore('escape')) { e.preventDefault(); e.stopPropagation(); return; }
    if (closeTop('escape')) { e.preventDefault(); e.stopPropagation(); }
  }

  let nativeBackHandle = null;
  let backBefore = null;
  function installBackHandlers(opts = {}) {
    if (opts && typeof opts.onBeforeClose === 'function') backBefore = opts.onBeforeClose;
    if (!doc) return () => {};
    doc.addEventListener('keydown', onKeyDown, true);
    // Capacitor 原生壳：优先运行时桥（不静态 import @capacitor/*），未装插件时安静回退
    const capApp = globalThis.Capacitor && globalThis.Capacitor.Plugins && globalThis.Capacitor.Plugins.App;
    if (capApp && typeof capApp.addListener === 'function') {
      try {
        const h = capApp.addListener('backButton', () => {
          if (backBefore && backBefore('android-back')) return;
          if (closeTop('android-back')) return;
          if (globalThis.history && globalThis.history.length > 1) globalThis.history.back();
          else if (typeof capApp.minimizeApp === 'function') capApp.minimizeApp();
        });
        if (h && typeof h.then === 'function') {
          h.then((handle) => { nativeBackHandle = handle; }).catch(() => {});
        } else nativeBackHandle = h;
      } catch { /* 旧桥不支持则忽略 */ }
    }
    return () => {
      doc.removeEventListener('keydown', onKeyDown, true);
      if (nativeBackHandle && typeof nativeBackHandle.remove === 'function') { try { nativeBackHandle.remove(); } catch { /* ignore */ } }
      nativeBackHandle = null;
    };
  }

  return {
    open,
    close,
    closeTop,
    isOpen: (id) => model.has(id),
    count: () => model.list().length,
    ids: () => model.list().map((x) => x.id),
    closeAll(reason = 'all') { for (const id of model.list().map((x) => x.id).reverse()) close(id, reason); },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    installBackHandlers,
  };
}
