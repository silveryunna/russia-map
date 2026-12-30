// PinStyleSpec 纯函数：业务点位分类 + 用户涂装偏好 + 状态 → 渲染无关规格
import { getCategoryNode } from './registry.js';

export const PIN_BASE_SIZE = 38;

export function buildPinStyle({
  categoryId,
  visited = false,
  selected = false,
  highlighted = false,
  coatingMode = 'category',
  cityColor = null,
} = {}) {
  const node = getCategoryNode(categoryId);
  const useCity = coatingMode === 'city' && Boolean(cityColor);
  const coatKey = useCity
    ? 'city'
    : (coatingMode === 'titanium' || coatingMode === 'ice' ? coatingMode : (node.paletteKey || node.coatKey));
  return {
    categoryId: node.id,
    label: node.label,
    coatKey,
    colorToken: useCity ? null : node.colorToken,
    useCityColor: useCity,
    cityColor: useCity ? cityColor : null,
    visited: Boolean(visited),
    selected: Boolean(selected),
    highlighted: Boolean(highlighted),
    // 固定 38px 外框：选中态用外部瞄准括号表达，绝不放大 iconSize 导致 iconAnchor 跳变
    size: PIN_BASE_SIZE,
    dimmed: false,
  };
}
