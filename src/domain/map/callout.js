// 地图点位简要小卡：自适应副行解析 + 防重叠布局纯模型（零 DOM / 零 Leaflet 依赖）
// 无评分点位绝不渲染空星或编造分数；副行可用关键词、一句话短签或点位自带亮点描述。

export const SUBLINE_MODES = [
  { id: 'smart', label: '智能混排（推荐）', hint: '有短句用短句，有评分带评分，无评分用关键词或亮点' },
  { id: 'tags', label: '关键词 / 短句优先', hint: '优先展示短签、关键词或一句话亮点，不显示评分' },
  { id: 'score', label: '评分与距离优先', hint: '有真实评分显示分值与距离，无评分回落短签' },
];

export function normalizeSublineMode(mode) {
  return SUBLINE_MODES.some((m) => m.id === mode) ? mode : 'smart';
}

const round1 = (n) => Math.round(n * 10) / 10;

// 与现有 validRatings 同口径：维度分 overall>0；平台分 score>0 且点评数达标；小红书文字 verdict 不算数字分
export function scoreFromRatings(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const list = Array.isArray(entry.ratings) ? entry.ratings : [entry];
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    if (r.dims && typeof r.overall === 'number' && r.overall > 0) return round1(r.overall);
    if (typeof r.score === 'number' && r.score > 0 && (r.count >= 10 || (r.src === '大众点评' && r.count >= 5))) {
      return round1(r.score);
    }
  }
  return null;
}

function cleanInline(s, maxChars = 24) {
  if (typeof s !== 'string') return '';
  const clean = s.replace(/\s+/g, ' ').trim();
  return Array.from(clean).slice(0, maxChars).join('');
}

// 去掉标签里的分隔斜杠噪声，保留可读短词（过滤超长句段）
export function pickKeywords(point = {}, max = 2) {
  const tags = Array.isArray(point.tags) ? point.tags : [];
  const out = [];
  for (const raw of tags) {
    const t = cleanInline(String(raw || '').replace(/^#/, ''), 10);
    if (!t || t.length > 10 || out.includes(t)) continue;
    out.push(t);
    if (out.length >= max) break;
  }
  return out.join(' · ');
}

// 点位自带的 highlight 就是现成的一句话亮点；取首个分句，避免分号串太长
export function highlightPhrase(point = {}, maxChars = 24) {
  const h = typeof point.highlight === 'string' ? point.highlight.trim() : '';
  if (!h) return '';
  const first = h.split(/[；;。\n]/).map((s) => s.trim()).find(Boolean) || h;
  return cleanInline(first, maxChars);
}

export function formatDistanceText(meters) {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) return '';
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

export function resolveSubline(point = {}, mode = 'smart', ctx = {}) {
  const m = normalizeSublineMode(mode);
  const rating = typeof ctx.rating === 'number' && Number.isFinite(ctx.rating) && ctx.rating > 0
    ? round1(ctx.rating) : scoreFromRatings(ctx.ratingsEntry);
  const scoreTxt = rating ? `${Number.isInteger(rating) ? rating.toFixed(1) : rating}分` : '';
  const dist = formatDistanceText(ctx.distanceMeters);
  const note = cleanInline(point.shortNote || '', 24);
  const kw = pickKeywords(point, 2);
  const phrase = highlightPhrase(point, 24);
  const cat = cleanInline(ctx.categoryLabel || point.type || point.cluster || '点位', 12);
  const meta = `${cat}${dist ? ` · ${dist}` : ''}`;

  if (m === 'tags') return note || kw || phrase || meta;
  if (m === 'score') {
    if (scoreTxt) return `${scoreTxt}${dist ? ` · ${dist}` : ''}`;
    return kw || phrase || meta;
  }
  // smart：显式短签 > 评分+关键词 > 纯关键词 > 仅评分+距离 > 一句话亮点 > 分类距离兜底
  if (note) return note;
  if (scoreTxt && kw) return `${scoreTxt} · ${kw}`;
  if (kw) return kw;
  if (scoreTxt) return `${scoreTxt}${dist ? ` · ${dist}` : ''}`;
  if (phrase) return phrase;
  return meta;
}

export function rectsOverlap(a, b, gap = 0) {
  return !(a.right + gap <= b.left || a.left >= b.right + gap || a.bottom + gap <= b.top || a.top >= b.bottom + gap);
}

const clampNum = (v, lo, hi) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));

/**
 * 确定性小卡排布：
 * - 选中点位优先，其次 priority 高者、离地图中心近者；逐个贪心放入，达到 maxCount 即停；
 * - 卡片贴边夹在 [pad, W-cardW-pad] 内，但绝不压 exclusions（HUD/控件/已开弹窗/底栏）；
 * - 候选方位都放不下时宁可不铺这张卡（保留信标针本身），返回引线锚点供 SVG 连线。
 */
export function layoutMiniCards(opts = {}) {
  const W = Number(opts.width) || 0, H = Number(opts.height) || 0;
  const cw = Number(opts.cardWidth) || 172, ch = Number(opts.cardHeight) || 52;
  const pad = opts.padding == null ? 10 : opts.padding;
  const gap = opts.gap == null ? 8 : opts.gap;
  const maxCount = Math.max(0, Number(opts.maxCount) || 0);
  const excl = Array.isArray(opts.exclusions) ? opts.exclusions : [];
  const selectedId = opts.selectedId || null;
  if (W <= cw || H <= ch || maxCount === 0) return [];

  const items = (Array.isArray(opts.candidates) ? opts.candidates : [])
    .filter((c) => c && c.id != null && Number.isFinite(c.x) && Number.isFinite(c.y))
    .map((c) => ({ ...c, _sel: c.id === selectedId ? 1 : 0 }))
    .sort((a, b) => (b._sel - a._sel) || ((b.priority || 0) - (a.priority || 0))
      || (Math.hypot(a.x - W / 2, a.y - H / 2) - Math.hypot(b.x - W / 2, b.y - H / 2))
      || String(a.id).localeCompare(String(b.id)));

  // 所有可见信标针的占位矩形：小卡宁可少铺，也不能盖住其它可点击针点（本卡自己的锚针允许引线贴近）
  const pinHalf = Number(opts.pinHalf) > 0 ? Number(opts.pinHalf) : 19;
  const pinRects = (Array.isArray(opts.pins) ? opts.pins : [])
    .filter((pt) => pt && pt.id != null && Number.isFinite(pt.x) && Number.isFinite(pt.y))
    .map((pt) => ({ id: pt.id, left: pt.x - pinHalf, top: pt.y - pinHalf, right: pt.x + pinHalf, bottom: pt.y + pinHalf }));

  const placed = [];
  for (const c of items) {
    if (placed.length >= maxCount) break;
    const pg = 22; // 卡片与针点之间的引线呼吸距
    const spots = [
      [c.x - cw - 10, c.y - ch - pg],
      [c.x + 10, c.y - ch - pg],
      [c.x - cw - 10, c.y + pg],
      [c.x + 10, c.y + pg],
      [c.x - cw / 2, c.y - ch - pg - 6],
      [c.x - cw / 2, c.y + pg + 6],
    ];
    let chosen = null;
    for (const [rawX, rawY] of spots) {
      const left = clampNum(rawX, pad, W - cw - pad);
      const top = clampNum(rawY, pad, H - ch - pad);
      const rect = { left, top, right: left + cw, bottom: top + ch };
      if (excl.some((e) => rectsOverlap(rect, e, 0))) continue;
      if (pinRects.some((pr) => pr.id !== c.id && rectsOverlap(rect, pr, 0))) continue;
      if (placed.some((p) => rectsOverlap(rect, p, gap))) continue;
      chosen = { rect, left, top };
      break;
    }
    if (!chosen) continue;
    const r = chosen.rect;
    const lx1 = clampNum(c.x, r.left + 16, r.right - 16);
    const ly1 = c.y >= r.bottom ? r.bottom : c.y <= r.top ? r.top : r.bottom;
    placed.push({
      id: c.id, x: chosen.left, y: chosen.top, w: cw, h: ch,
      left: r.left, top: r.top, right: r.right, bottom: r.bottom,
      lineX1: lx1, lineY1: ly1, lineX2: c.x, lineY2: c.y,
      selected: c.id === selectedId,
    });
  }
  return placed;
}
