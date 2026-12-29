// 侧栏点位库「卡片 / 树表」双模式中的双列信标卡纯 HTML 生成器（板 1-03 风格）
// 纯函数零 DOM：分类徽标与副行文案由 map.js 注入回调生成，解耦分类运行时与评分数据。
import './index-card-view.css';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function cardFeedHtml(list, selectedId, { badgeFor, sublineFor } = {}) {
  const items = Array.isArray(list) ? list : [];
  if (!items.length) return '<div class="ef-ic-empty">当前筛选条件下没有匹配的点位</div>';
  return `<div class="ef-ic-grid">${items.map((p) => {
    const badge = badgeFor ? badgeFor(p) : '';
    const sub = sublineFor ? sublineFor(p) : (p.highlight || p.type || '');
    const title = p.shortLabel || p.name || '未命名点位';
    const sel = p.id === selectedId;
    return `<article class="ef-ic-card${sel ? ' is-sel' : ''}">
      <div class="ef-ic-band"><span>${esc(p.type || '信标')}</span><i class="ef-ic-sq" aria-hidden="true"></i></div>
      <div class="ef-ic-thumb">
        <svg viewBox="0 0 160 80" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <rect width="160" height="80" fill="var(--ef-paper)"/>
          <circle cx="126" cy="22" r="11" fill="var(--ef-signal)" stroke="var(--ef-ink)" stroke-width="1"/>
          <path d="M0 62 L38 26 L74 56 L108 30 L160 66 L160 80 L0 80 Z" fill="var(--ef-g2)"/>
          <path d="M0 72 L48 44 L96 70 L134 50 L160 64 L160 80 L0 80 Z" fill="var(--ef-g1)" stroke="var(--ef-ink)" stroke-width="1"/>
        </svg>
        ${badge ? `<span class="ef-ic-badge">${badge}</span>` : ''}
      </div>
      <div class="ef-ic-body"><div class="ef-ic-name">${esc(title)}</div><div class="ef-ic-sub">${esc(sub)}</div></div>
      <div class="ef-ic-foot"><button type="button" data-ic-act="detail" data-pid="${esc(p.id)}">档案</button><button type="button" class="is-pri" data-ic-act="locate" data-pid="${esc(p.id)}">定位</button></div>
    </article>`;
  }).join('')}</div>`;
}
