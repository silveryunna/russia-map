// 点位选中状态唯一事实源（纯状态容器，零 DOM / 零 Leaflet）
// 图标高亮、侧栏行、小卡选中框、详情 Presenter 都订阅同一份 selectedId，避免多份手动同步漂移。
export function createSelectionStore(initialId = null) {
  let selectedId = initialId || null;
  const subs = new Set();

  function select(id) {
    const next = id || null;
    if (next === selectedId) return selectedId; // 重复选中不空触发重绘
    selectedId = next;
    for (const fn of Array.from(subs)) { try { fn(selectedId); } catch { /* 订阅者异常隔离 */ } }
    return selectedId;
  }

  return {
    getSelectedId: () => selectedId,
    select,
    clear: () => select(null),
    subscribe(fn, { immediate = false } = {}) {
      if (typeof fn !== 'function') return () => {};
      subs.add(fn);
      if (immediate) fn(selectedId);
      return () => subs.delete(fn);
    },
  };
}
