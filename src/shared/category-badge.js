// 分类迷你徽标（列表行 / 侧栏 / 图例共用）：与地图信标共享 tokens.css 中同一组 --bc-* 涂装变量
import { stencilInner } from '../domain/taxonomy/stencil-icons.js';
import { categoryIdForPoint, getCategoryNode, CATEGORY_NODES } from '../domain/taxonomy/registry.js';
import { PUBLIC_FACET_DEFS, pointMatchesFacet } from '../domain/taxonomy/facets.js';

export function categoryBadgeHtml(categoryId, size = 20) {
  const node = getCategoryNode(categoryId);
  const coatKey = node.paletteKey || node.coatKey || node.id.replace(/\./g, '-');
  return '<svg xmlns="http://www.w3.org/2000/svg" class="cat-mini-badge" data-coat="' + coatKey + '" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" style="display:inline-block;vertical-align:-4px;margin-right:6px;flex:none" aria-hidden="true">'
    + '<rect x="0.8" y="0.8" width="22.4" height="22.4" rx="5.5" style="fill:var(--bc-a)"/>'
    + '<g transform="translate(3.1 3.1) scale(0.742)" style="color:var(--bc-icon)">' + stencilInner(node.stencilKey || node.id) + '</g>'
    + '</svg>';
}

export function categoryBadgeForPoint(p, size = 20, resolvedCategoryId = null) {
  return categoryBadgeHtml(resolvedCategoryId || categoryIdForPoint(p), size);
}

// 分类 + 受控 Facet chips 纯模板：分类 chip 带迷你徽标（data-cat-chip），Facet chip 带 # 前缀（data-facet-chip）
// 折叠态仅展示点数最高的前 8 个分类；展开态展示全部 23 分类与全部非零受控 Facet。绝不渲染退役原始 tag。
export function filterChipsHtml({ catFilter = new Set(), facetFilter = new Set(), expanded = false, places = [], getCategoryId = null } = {}) {
  const resolveCat = getCategoryId || categoryIdForPoint;
  const catNodes = CATEGORY_NODES.filter((c) => c.filterableInExplorer)
    .map((c) => ({ ...c, count: places.reduce((n, p) => n + (resolveCat(p) === c.id ? 1 : 0), 0) }))
    .sort((a, b) => b.count - a.count);
  const shownCats = expanded ? catNodes : catNodes.slice(0, 8);
  let html = shownCats.map((c) =>
    '<button type="button" class="tag-chip' + (catFilter.has(c.id) ? ' active' : '') + '" data-cat-chip="' + c.id + '" title="按主分类筛选（分类多选并集）">' + categoryBadgeHtml(c.id, 15) + c.label + ' ' + c.count + '</button>'
  ).join('');
  if (expanded) {
    const facs = PUBLIC_FACET_DEFS.map((f) => ({ ...f, count: places.reduce((n, p) => n + (pointMatchesFacet(p, f.key) ? 1 : 0), 0) }))
      .filter((f) => f.count > 0).sort((a, b) => b.count - a.count);
    html += facs.map((f) =>
      '<button type="button" class="tag-chip' + (facetFilter.has(f.key) ? ' active' : '') + '" data-facet-chip="' + f.key + '" title="按受控标签筛选（与分类条件取交集）">#' + f.label + ' ' + f.count + '</button>'
    ).join('');
  }
  return html;
}
