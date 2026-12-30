// PlaceTile：全站统一点位缩略卡纯 HTML 生成器（点位库市集卡、侧栏卡片模式、我的打卡作品卡共用同一原语）
// - 图纸打底：测绘网格 + 分类涂装色环（复用 tokens.css 的 [data-coat] → --bc-a 变量）+ stencilInner 专属分类图形 + 编号，绝不放假山水；
// - 照片叠加：可选 coverThumbUrl 的 <img class="pt-photo"> 叠在图纸之上，默认透明，加载成功才淡入（load 捕获监听加 is-ready），
//   失败/过期/断网直接移除 img 露出底层图纸——永不裂图、布局高度固定零 CLS；事件委托兼容 CSP（零内联 on* 属性）。
import './place-tile.css';
import { fieldTextForSlot } from '../../domain/place/place-schema.js';
import { getCategoryNode, categoryIdForPoint } from '../../domain/taxonomy/registry.js';
import { stencilInner } from '../../domain/taxonomy/stencil-icons.js';
import { iconSvg, visibilityBadgeHtml } from './ui-icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function placeTileCategoryId(point, resolvedCategoryId = null) {
  return resolvedCategoryId || point?.categoryId || categoryIdForPoint(point);
}

export function draftCoverHtml(point, { categoryId = null } = {}) {
  const cid = placeTileCategoryId(point, categoryId);
  const node = getCategoryNode(cid) || { id: 'culture.memorial', label: point?.type || '点位', coatKey: 'culture-memorial' };
  const coatKey = node.coatKey || String(node.id).replace(/\./g, '-');

  // 测绘网格用单条 path（零重复 pattern id，SVG 可直接复制多实例）
  const gridD = 'M20 0V112M40 0V112M60 0V112M80 0V112M100 0V112M120 0V112M140 0V112M160 0V112M0 22H180M0 44H180M0 66H180M0 88H180';
  return `<svg class="cat-mini-badge pt-draft-svg" data-coat="${esc(coatKey)}" viewBox="0 0 180 112" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect class="pt-bg" width="180" height="112"/>
    <path class="pt-grid" d="${gridD}"/>
    <rect class="pt-topbar" width="180" height="5"/>
    <line class="pt-cross" x1="36" y1="16" x2="36" y2="98"/>
    <circle class="pt-ring" cx="94" cy="56" r="27"/>
    <circle class="pt-ring-outer" cx="94" cy="56" r="32"/>
    <g class="pt-stencil" transform="translate(81 43) scale(1.08)">${stencilInner(node.stencilKey || node.id)}</g>
    <path class="pt-reg" d="M164 16v10M159 21h10"/>
  </svg>`;
}

// opts:
//  - categoryId：生效分类 id（个人分类覆盖后）
//  - coverThumbUrl：可选封面照片 URL（有则叠加在图纸上）
//  - badgeText / badgeClass：左下分类徽标文字（默认取分类节点 label 短名或节点 label）
//  - footLeft / footRightHtml：底部行左右内容（纯文本 left 自动转义，footRightHtml 传受信 HTML）
//  - vis：可选可见性三态角标（传 'private'|'team'|'public'，interactiveVisAttr 传属性名使角标可点）
//  - cardAttr：卡片根元素的自定义属性串（默认 data-card-pid="<id>"）
export function placeTileHtml(point, opts = {}) {
  const cid = placeTileCategoryId(point, opts.categoryId || null);
  const node = getCategoryNode(cid) || { label: point?.type || '点位' };
  const badge = opts.badgeText !== undefined ? opts.badgeText : (fieldTextForSlot('tile.badge', point, { effectiveCategoryLabel: node.label }) || node.label);
  const coverUrl = opts.coverThumbUrl && typeof opts.coverThumbUrl === 'string' ? opts.coverThumbUrl : '';
  const visHtml = opts.vis ? `<span class="pt-vis-slot">${visibilityBadgeHtml(opts.vis, { interactiveAttr: opts.interactiveVisAttr || '' })}</span>` : '';
  const cardAttr = opts.cardAttr !== undefined ? opts.cardAttr : `data-card-pid="${esc(point?.id || '')}"`;
  const footLeft = opts.footLeft !== undefined ? esc(opts.footLeft) : esc(fieldTextForSlot('tile.footLeft', point));
  const footRightHtml = opts.footRightHtml !== undefined ? opts.footRightHtml : '';
  return `<article class="place-tile${point?.done ? ' is-done' : ''}" ${cardAttr}>
    <div class="pt-cover">
      ${draftCoverHtml(point, { categoryId: cid })}
      ${coverUrl ? `<img class="pt-photo" src="${esc(coverUrl)}" alt="${esc(point?.name || '')}" loading="lazy" decoding="async" />` : ''}
      <span class="pt-cat-chip"><i class="pt-cat-dot"></i>${esc(badge)}</span>
      ${opts.mineCover ? '<span class="pt-mine-flag">我的实拍</span>' : ''}
      ${visHtml}
    </div>
    <div class="pt-body">
      <div class="pt-name">${point?.done ? '<i class="pt-done-dot" aria-hidden="true"></i>' : ''}${esc(point?.name || '未命名点位')}</div>
      <div class="pt-hl">${esc(opts.hlText !== undefined ? opts.hlText : (fieldTextForSlot('tile.hl', point) || opts.fallbackText || ''))}</div>
      ${footLeft || footRightHtml ? `<div class="pt-foot"><span class="pt-foot-l">${footLeft}</span><span class="pt-foot-r">${footRightHtml}</span></div>` : ''}
    </div>
  </article>`;
}

// 在稳定容器上绑定一次事件委托（页面重绘 innerHTML 无需重绑）：捕获阶段处理 img load/error + 补扫已完成图片
export function bindPlaceTileCoverLoader(container, cleanups = null) {
  if (!container || typeof container.addEventListener !== 'function') return () => {};
  const onLoad = (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains('pt-photo')) t.classList.add('is-ready');
  };
  const onErr = (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains('pt-photo')) {
      t.classList.remove('is-ready');
      try { t.remove(); } catch { /* ignore */ }
    }
  };
  container.addEventListener('load', onLoad, true);
  container.addEventListener('error', onErr, true);
  const dispose = () => {
    container.removeEventListener('load', onLoad, true);
    container.removeEventListener('error', onErr, true);
  };
  if (Array.isArray(cleanups)) cleanups.push(dispose);
  return dispose;
}

export function syncCompleteCovers(container) {
  if (!container || typeof container.querySelectorAll !== 'function') return;
  container.querySelectorAll('img.pt-photo').forEach((img) => {
    if (img.complete && img.naturalWidth > 0) img.classList.add('is-ready');
    else if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) { try { img.remove(); } catch { /* ignore */ } }
  });
}

// 轨迹作品卡矢量封面：用本地坐标抽稀画折线（深色测绘网格 + 信号黄轨迹线，零网络请求、离线可用）
export function trackCoverHtml(session) {
  const segs = session && Array.isArray(session.segments) ? session.segments : [];
  const raw = [];
  for (const s of segs) for (const pt of (s && s.points) || []) {
    if (pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lon)) raw.push(pt);
  }
  const maxPts = 80;
  const step = raw.length > maxPts ? Math.ceil(raw.length / maxPts) : 1;
  const pts = raw.filter((_, i) => i % step === 0 || i === raw.length - 1);
  let poly = '';
  if (pts.length >= 2) {
    const lats = pts.map((p) => p.lat), lons = pts.map((p) => p.lon);
    let minLa = Math.min(...lats), maxLa = Math.max(...lats), minLo = Math.min(...lons), maxLo = Math.max(...lons);
    if (maxLa - minLa < 1e-5) { minLa -= 0.001; maxLa += 0.001; }
    if (maxLo - minLo < 1e-5) { minLo -= 0.001; maxLo += 0.001; }
    const pad = 18, w = 180 - pad * 2, h = 112 - pad * 2;
    const scale = Math.min(w / (maxLo - minLo), h / (maxLa - minLa));
    const ox = pad + (w - (maxLo - minLo) * scale) / 2, oy = pad + (h - (maxLa - minLa) * scale) / 2;
    poly = pts.map((p) => `${(ox + (p.lon - minLo) * scale).toFixed(1)},${(oy + (maxLa - p.lat) * scale).toFixed(1)}`);
  }
  const first = poly.length ? poly[0].split(',') : ['28', '88'];
  const last = poly.length ? poly[poly.length - 1].split(',') : ['150', '28'];
  return `<svg class="trk-cover" viewBox="0 0 180 112" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect class="trk-bg" width="180" height="112"/>
    <path class="trk-grid" d="M20 0V112M40 0V112M60 0V112M80 0V112M100 0V112M120 0V112M140 0V112M160 0V112M0 22H180M0 44H180M0 66H180M0 88H180"/>
    ${poly ? `<polyline class="trk-line" points="${poly.join(' ')}" fill="none"/>` : `<line class="trk-line" x1="24" y1="88" x2="156" y2="26"/>`}
    <circle class="trk-start" cx="${first[0]}" cy="${first[1]}" r="4"/>
    <rect class="trk-end" x="${Number(last[0]) - 3.5}" y="${Number(last[1]) - 3.5}" width="7" height="7"/>
  </svg>`;
}
