// 笔记卡片统一纯渲染组件（notes.html 瀑布流与「我的」作品流共用同一视觉骨架，杜绝两套卡片语言漂移）：
// - 有图：3:4 固定宽高比封面盒（object-fit:cover，图片加载前后高度恒定零 CLS）+ 多图角标 + 卡内标题；
// - 纯文字：纸感封面大字标题（不与下方标题重复渲染）+ 小徽标；下方只放关联点位按钮/可见性标签 + 作者与书签；
// - 不裸露 ##、** 等 Markdown 标记（摘要与标题全部经 summary.js 纯函数提取）。
import { noteDisplayTitle, extractNoteImages, plainTextSummary } from '../../domain/note/summary.js';
import { isNoteFavorite } from '../storage/note-fav-store.js';
import { iconSvg } from '../../shared/ui/ui-icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function noteCardHtml(p, opts = {}) {
  if (!p || !p.id) return '';
  const imgs = extractNoteImages(p.body || '');
  const cover = imgs[0] || '';
  const title = noteDisplayTitle(p, 32);
  const author = opts.authorName || p.author || '旅行成员';
  const pointName = opts.pointName !== undefined ? opts.pointName : '';
  const favOn = isNoteFavorite(p.id);
  const extraClass = opts.extraClass ? ' ' + opts.extraClass : '';
  const rootAttrs = opts.rootAttrs || `data-note-card="${esc(p.id)}"`;
  const nonPublicTag = p.visibility === 'private' ? '仅自己' : (p.visibility === 'team' ? '团队可见' : '');

  let metaLeft = '';
  if (pointName && opts.pointLink !== false) {
    metaLeft = `<button type="button" class="xhs-loc-btn" data-pt="${esc(p.pointId)}" title="筛选该点位的全部笔记">${esc(pointName)}</button>`;
  } else if (pointName) {
    metaLeft = `<span class="xhs-loc-text">${esc(pointName)}</span>`;
  }

  return `
    <article class="xhs-note-card${extraClass}" ${rootAttrs}>
      ${opts.badgeHtml ? `<div class="xhs-top-badge">${opts.badgeHtml}</div>` : ''}
      ${cover
        ? `<div class="xhs-card-cover"><img src="${esc(cover)}" alt="${esc(title)}" loading="lazy" />${imgs.length > 1 ? `<span class="xhs-photo-count">${imgs.length} 图</span>` : ''}</div>`
        : `<div class="xhs-card-cover xhs-text-cover"><span class="xhs-kind-chip">${p.kind === 'note' ? '笔记' : '实况'}</span><div class="xhs-text-cover-line">${esc(title)}</div></div>`}
      <div class="xhs-card-body">
        ${cover ? `<div class="xhs-card-title">${esc(title)}</div>` : ''}
        ${metaLeft || nonPublicTag ? `<div class="xhs-card-loc">${metaLeft}${metaLeft && nonPublicTag ? '<span class="xhs-dot-sep">·</span>' : ''}${nonPublicTag ? `<span class="xhs-vis-tag">${esc(nonPublicTag)}</span>` : ''}</div>` : ''}
        <div class="xhs-card-foot">
          <span class="xhs-card-author">${esc(author)}</span>
          ${opts.showFav !== false ? `<button type="button" class="xhs-fav-btn${favOn ? ' is-on' : ''}" data-fav-note="${esc(p.id)}" aria-label="${favOn ? '取消收藏' : '收藏笔记'}" aria-pressed="${favOn ? 'true' : 'false'}">${iconSvg('bookmark')}</button>` : ''}
        </div>
      </div>
    </article>`;
}
