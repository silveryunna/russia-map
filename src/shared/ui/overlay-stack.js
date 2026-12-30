// 统一浮层栈 OverlayStack：支持模态层（带遮罩）与非模态轻层（零遮罩、不拦截地图手势）
// 纯栈模型 createStackModel 零 DOM 可单测；DOM 适配器只在调用 createOverlayStack 时触 DOM。
// P3.2 强化（唯一返回中枢基础）：
//  - installBackHandlers 幂等：同一实例多次调用绝不重复挂 document keydown 或原生 backButton 监听（只更新 onBeforeClose 钩子）；
//  - untrack(id)：仅解除栈跟踪而不触发 onClose/不移除 inPlace DOM（供 innerHTML 重绘型页面同步栈登记）；
//  - 空栈零残留 DOM：最后一个浮层关闭/移除后自动把空的 ov-host 从 document 移除，下次打开再重建。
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
  const records = new Map(); // id -> { layerWrap, inPlaceEl, onClose }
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

  function cleanupEmptyHost() {
    if (!host) return;
    const noWrapChildren = Array.isArray(host.children) || host.children ? host.children.length === 0 : model.list().length === 0;
    if (noWrapChildren) {
      if (host.parentNode) host.parentNode.removeChild(host);
      else if (host.remove) host.remove();
      host = null;
    }
  }

  function relayout() {
    const list = model.list();
    list.forEach((entry, i) => {
      const r = records.get(entry.id);
      if (!r || !r.layerWrap) return;
      const z = baseZ + i * 2;
      r.layerWrap.style.zIndex = String(z);
      r.layerWrap.classList.toggle('is-top', i === list.length - 1);
    });
    syncModalBodyLock(list);
    for (const fn of subs) { try { fn(list.map((x) => ({ id: x.id, modal: x.modal }))); } catch { /* 隔离 */ } }
  }

  function syncModalBodyLock(list) {
    const hasModal = (list || model.list()).some((x) => x.modal !== false);
    const rootEl = doc && doc.documentElement;
    if (rootEl && rootEl.classList && typeof rootEl.classList.toggle === 'function') {
      rootEl.classList.toggle('ov-modal-active', hasModal);
    }
  }

  function relayoutSkipDom() {
    const list = model.list();
    for (const fn of subs) { try { fn(list.map((x) => ({ id: x.id, modal: x.modal }))); } catch { /* 隔离 */ } }
  }

  function untrack(id) {
    const r = records.get(id);
    if (!r) return false;
    model.remove(id);
    records.delete(id);
    // untrack 只解除跟踪：非 inPlace 的包装壳（栈自建）清掉，inPlace 的用户 DOM 原样保留不动
    if (r.layerWrap && r.layerWrap.parentNode) r.layerWrap.parentNode.removeChild(r.layerWrap);
    cleanupEmptyHost();
    relayout();
    return true;
  }

  function close(id, reason = 'api') {
    const r = records.get(id);
    if (!r) return false;
    model.remove(id);
    records.delete(id);
    if (r.layerWrap) {
      if (r.layerWrap.parentNode) r.layerWrap.parentNode.removeChild(r.layerWrap);
      else r.layerWrap.remove();
    }
    // inPlace 元素属于调用方常驻 DOM，栈绝不 remove（消除调用方被迫「删了再 append 回去」的补丁与 DOM 顺序漂移）；
    // 生命周期与显隐由调用方 onClose 自行管理，或用 untrack 主动解除登记。
    cleanupEmptyHost();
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
      const rec = { modal: opts.modal !== false, onClose: opts.onClose, layerWrap: null, inPlaceEl: opts.el };
      records.set(opts.id, rec);
      model.push({ id: opts.id, modal: rec.modal });
      relayoutSkipDom();
      return { close: (reason) => close(opts.id, reason), untrack: () => untrack(opts.id), el: opts.el };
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
    return { close: (reason) => close(opts.id, reason), untrack: () => untrack(opts.id), el: opts.el };
  }

  let backBefore = null;
  let handlersInstalled = false;
  let disposeHandlers = null;

  function onKeyDown(e) {
    if (e.key !== 'Escape') return;
    if (backBefore && backBefore('escape')) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); else e.stopPropagation(); return; }
    if (closeTop('escape')) { e.preventDefault(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); else e.stopPropagation(); }
  }

  function installBackHandlers(opts = {}) {
    if (opts && typeof opts.onBeforeClose !== 'undefined') backBefore = opts.onBeforeClose;
    if (handlersInstalled) return disposeHandlers || (() => {});
    handlersInstalled = true;
    if (!doc || typeof doc.addEventListener !== 'function') {
      disposeHandlers = () => { handlersInstalled = false; };
      return disposeHandlers;
    }
    doc.addEventListener('keydown', onKeyDown, true);

    let nativeBackHandle = null;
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
        if (h && typeof h.then === 'function') h.then((handle) => { nativeBackHandle = handle; }).catch(() => {});
        else nativeBackHandle = h;
      } catch { /* 旧桥不支持则忽略 */ }
    }
    disposeHandlers = () => {
      doc.removeEventListener('keydown', onKeyDown, true);
      if (nativeBackHandle && typeof nativeBackHandle.remove === 'function') { try { nativeBackHandle.remove(); } catch { /* ignore */ } }
      nativeBackHandle = null;
      handlersInstalled = false;
      disposeHandlers = null;
    };
    return disposeHandlers;
  }

  return {
    open,
    close,
    untrack,
    closeTop,
    isOpen: (id) => model.has(id),
    count: () => model.list().length,
    ids: () => model.list().map((x) => x.id),
    closeAll(reason = 'all') { for (const id of model.list().map((x) => x.id).reverse()) close(id, reason); },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    installBackHandlers,
    setBeforeCloseHook: (fn) => { backBefore = typeof fn === 'function' ? fn : null; },
    get hostElement() { return host; },
  };
}
