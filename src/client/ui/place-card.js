// PlaceCard 唯一详情卡壳（FieldSpec/Section 插件 + 声明式 Preset；以「完整档案」紧凑骨架版式为准）
// 职责仅限：组装 Section 实例、组装 buildPointProfileVM、把 vm 分发到各 Section、暴露兼容控制接口（update/setRatingData/setLocalMine/dispose）。
import './place-card.css';
import { buildPointProfileVM } from '../../domain/place/profile-vm.js';
import { SECTION_REGISTRY, CARD_PRESETS, orderSectionsForCreate } from './place-sections/registry.js';

export function createPlaceCard(opts = {}) {
  const presetName = opts.preset || 'detail';
  const preset = CARD_PRESETS[presetName] || CARD_PRESETS.detail;
  const statePoint = opts.point || {};
  let platformEntry = opts.platformEntry || null;
  let rData = opts.ratingData || null;
  let mine = opts.localMine || null;
  let loggedIn = !!opts.loggedIn;
  let disposed = false;

  const root = document.createElement('div');
  root.className = 'pc-card';
  root.setAttribute('data-place-card', String(statePoint.id || '')); // 保留点位 id 供深链/测试定位

  const instances = new Map();

  const sctx = {
    getActions: () => ({
      onToggleVisit: opts.onToggleVisit,
      onClose: opts.onClose,
      isVisited: opts.isVisited,
      getNavTarget: opts.getNavTarget,
      getStore: opts.getStore,
      onAfterSave: opts.onAfterSave,
      onEditCustomPlace: opts.onEditCustomPlace,
      onTaxonomyChanged: opts.onTaxonomyChanged,
      onLocateOnMap: opts.onLocateOnMap,
      showToast: opts.showToast,
    }),
    getIsLoggedIn: () => loggedIn,
    refresh: () => renderAll(),
    taxonomyContext: opts.getTaxonomy || null,
    hasTaxonomy: typeof opts.getTaxonomy === 'function',
    // 通用 Section 查找（任何新 Section 通过 sctx.section('id') 获取实例，壳不再持有具体模块实例变量）
    section: (id) => instances.get(id) || null,
    taxonomy: {
      toggle() {
        const tax = instances.get('taxonomy');
        if (tax && tax.toggle) tax.toggle();
        const head = instances.get('header');
        if (head && head.syncToggleState) head.syncToggleState();
      },
      isOpen() { const tax = instances.get('taxonomy'); return !!(tax && tax.isOpen && tax.isOpen()); },
    },
    ratings: {
      open(scroll) { const r = instances.get('ratings'); if (r && r.open) r.open(scroll); },
    },
    getPoint: () => statePoint,
    getPointVm: () => viewModel(),
    placeNameFor: opts.placeNameFor,
    getPoints: opts.getPoints,
  };

  // 按 SECTION_NEEDS 声明拓扑创建实例（保证被依赖模块先就绪），DOM 仍严格按 Preset 声明顺序挂载
  const order = orderSectionsForCreate(preset);
  for (const id of order) {
    const factory = SECTION_REGISTRY.get(id);
    if (!factory) continue;
    instances.set(id, factory(sctx));
  }
  for (const id of preset) {
    const inst = instances.get(id);
    if (inst && inst.el) root.appendChild(inst.el);
  }

  function viewModel() {
    return buildPointProfileVM({
      point: statePoint,
      effectiveCategoryId: opts.getEffectiveCategoryId ? opts.getEffectiveCategoryId(statePoint) : (statePoint.categoryId || ''),
      platformEntry, ratingData: rData, localMine: mine, loggedIn,
    });
  }

  function renderAll() {
    if (disposed) return;
    const vm = viewModel();
    for (const inst of instances.values()) if (inst && typeof inst.update === 'function') inst.update(vm);
  }

  renderAll();

  return {
    el: root,
    setPlatformEntry(entry) { platformEntry = entry; renderAll(); },
    setRatingData(data) { rData = data; renderAll(); },
    setLocalMine(m, { forceForm = false } = {}) {
      mine = m || null;
      const rInst = instances.get('ratings');
      if (rInst && rInst.setLocalMine) rInst.setLocalMine(mine, { forceForm });
      renderAll();
    },
    refresh: () => renderAll(),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const inst of instances.values()) { try { if (inst && inst.dispose) inst.dispose(); } catch { /* ignore */ } }
      instances.clear();
      root.remove();
    },
  };
}
