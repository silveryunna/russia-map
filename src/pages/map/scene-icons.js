// 统一场景节点图标工厂（由 scene-renderer 仅在创建或 iconSig 变化时调用，绝不空转重建 DOM）
import * as L from 'leaflet';
import { beaconPinHtml, beaconClusterHtml } from './beacon-html.js';
import { buildPinStyle } from '../../domain/taxonomy/pin-style.js';

export function createNodeIconFactory(ctx) {
  return function iconForNode(node) {
    if (node.type === 'cluster') {
      return L.divIcon({
        className: 'marker-cluster bc-cluster-icon', // 显式补回标准 .marker-cluster 类名，供避让/无障碍/测试识别
        html: beaconClusterHtml(node.count),
        iconSize: [38, 38],
        iconAnchor: [19, 19],
      });
    }
    if (node.type === 'route-stop') {
      const p = node.point || {};
      const color = ctx.meta.cityColors[p.city] || ctx.CITY_FALLBACK;
      const selected = (ctx.selectionStore.getSelectedId() || ctx.state.selected) === node.pointId;
      return ctx.numberIcon(color, node.n || 1, selected);
    }
    if (node.type === 'overlay-stop') {
      const safeColor = /^#[0-9a-fA-F]{6}$/.test(node.color || '') ? node.color : '';
      return L.divIcon({
        className: 'ov-stop-icon',
        html: '<span class="ov-stop-dot"' + (safeColor ? ' style="--ov-c:' + safeColor + '"' : '') + '></span>',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      });
    }
    // 点位单针
    const p = node.point || {};
    const categoryId = ctx.taxRuntime ? ctx.taxRuntime.categoryIdOfPoint(p) : (p.categoryId || null);
    const selected = (ctx.selectionStore.getSelectedId() || ctx.state.selected) === node.itemId;
    return ctx.beaconDivIcon(beaconPinHtml(buildPinStyle({
      categoryId,
      visited: ctx.state.checked.has(p.id),
      selected,
      highlighted: ctx.isHighlighted(p),
      coatingMode: ctx.pinCoatingMode,
      cityColor: ctx.meta.cityColors[p.city] || ctx.CITY_FALLBACK,
    })));
  };
}
