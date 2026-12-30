// 侧栏「卡片 / 树表」双模式中的卡片生成器：已收口复用全站统一 PlaceTile 图纸缩略卡（彻底退役旧假山 SVG 封面）。
// 保留 cardFeedHtml 签名与 data-ic-act="detail"|"locate" 事件契约供地图侧栏事件委托使用。
import './index-card-view.css';
import { placeTileHtml } from '../../shared/ui/place-tile.js';
import { categoryIdForPoint, getCategoryNode } from '../../domain/taxonomy/registry.js';

export function cardFeedHtml(list, selectedId, { sublineFor, categoryIdOf = null } = {}) {
  const items = Array.isArray(list) ? list : [];
  if (!items.length) return '<div class="ef-ic-empty">当前筛选条件下没有匹配的点位</div>';
  return `<div class="ef-ic-grid">${items.map((p) => {
    const cid = categoryIdOf ? categoryIdOf(p) : categoryIdForPoint(p);
    const node = getCategoryNode(cid);
    const sub = sublineFor ? sublineFor(p) : (p.highlight || p.type || '');
    const html = placeTileHtml(p, {
      categoryId: cid,
      badgeText: node ? node.label : (p.type || '信标'),
      hlText: sub,
      cardAttr: `data-card-pid="${p.id}"`,
    });
    // 底部追加地图侧栏专用的「档案 / 定位」双动作按钮（走地图既有事件委托）
    return html.replace('</article>',
      `<div class="ef-ic-foot"><button type="button" data-ic-act="detail" data-pid="${p.id}">档案</button><button type="button" class="is-pri" data-ic-act="locate" data-pid="${p.id}">定位</button></div></article>`);
  }).join('')}</div>`;
}
