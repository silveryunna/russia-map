// 增量图针 diff 纯函数（无 Leaflet / DOM 依赖，可独立单测）
// 输入 prevMap: Map<id, { id, sig, groupKey, ... }> 与 nextItems: Array<{ id, sig, groupKey }>
// 输出：
//  - added：需新建 marker 的 next 项；
//  - removed：需从图层移除（绝不销毁其它保留项）的 prev 记录；
//  - updated：样式签名 sig 变化、需 setIcon 的 { prev, next }；
//  - moved：聚合/板块分组 groupKey 变化、需换组但绝不 setIcon（除非同时在 updated 里）的 { prev, next }；
//  - unchanged：样式与分组均未变化的 next 项（0 setIcon / 0 DOM 写入）；
//  - retained：所有复用旧实例的 next 项。
export function diffById(prevMap, nextItems, { getId = (x) => x.id } = {}) {
  const added = [];
  const removed = [];
  const updated = [];
  const moved = [];
  const unchanged = [];
  const retained = [];
  const nextById = new Map();

  for (const item of Array.isArray(nextItems) ? nextItems : []) {
    if (!item || item.id === undefined || item.id === null) continue;
    const id = getId(item);
    nextById.set(id, item);
    const prev = prevMap.get(id);
    if (!prev) {
      added.push(item);
      continue;
    }
    retained.push(item);
    const sigChanged = String(prev.sig ?? '') !== String(item.sig ?? '');
    const groupChanged = String(prev.groupKey ?? '') !== String(item.groupKey ?? '');
    if (sigChanged) updated.push({ prev, next: item });
    if (groupChanged) moved.push({ prev, next: item });
    if (!sigChanged && !groupChanged) unchanged.push(item);
  }

  for (const [id, prev] of prevMap.entries()) {
    if (!nextById.has(id)) removed.push(prev);
  }

  return { added, removed, updated, moved, unchanged, retained };
}

/** 稳定样式签名构造：只拼影响外观的原始参数，不先生成整段 HTML（签名不变就绝不调用 iconFactory） */
export function makePinSignature(parts = []) {
  return parts.map((v) => (v === undefined || v === null ? '' : String(v))).join('|');
}
