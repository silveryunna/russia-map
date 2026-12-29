// CalloutSceneEngine：与 DOM / Canvas 无关的纯「场景图」生成器（方案 A → 未来平移方案 B 的契约核心）
// 输入：视口尺寸、候选卡片语义内容、锚点屏幕坐标、禁压矩形与所有锚点障碍圆心；
// 输出：纯数据场景节点（box / leader / zIndex / styleRole / content），不产任何 HTML 或 CSS 类名。
// - DOM Presenter 把 SceneNode 渲染成绝对定位按钮 + SVG line；
// - 未来 Canvas/SVG Presenter 可直接遍历同一批 SceneNode 绘制，并用 hitTestSceneNode 做命中测试。
import { rectsOverlap } from './callout.js';

const clamp = (v, lo, hi) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));

export const CALLOUT_STYLE_ROLES = {
  DEFAULT: 'callout-default',
  SELECTED: 'callout-selected',
  CLUSTER: 'callout-cluster',
};

export function buildCalloutScene(opts = {}) {
  const vp = opts.viewport || {};
  const W = Number(vp.width) || 0, H = Number(vp.height) || 0;
  const lim = opts.limits || {};
  const cw = Number(lim.cardWidth) || 172, ch = Number(lim.cardHeight) || 52;
  const pad = lim.padding == null ? 10 : Number(lim.padding);
  const gap = lim.gap == null ? 8 : Number(lim.gap);
  const maxCount = Math.max(0, Number(lim.maxCount) || 0);
  const exclusions = Array.isArray(opts.exclusions) ? opts.exclusions.filter(Boolean) : [];
  const obstacles = (Array.isArray(opts.obstacles) ? opts.obstacles : [])
    .filter((o) => o && o.id != null && Number.isFinite(o.x) && Number.isFinite(o.y))
    .map((o) => {
      const half = Number(o.half) > 0 ? Number(o.half) : 19;
      return { id: o.id, left: o.x - half, top: o.y - half, right: o.x + half, bottom: o.y + half };
    });

  const selectedId = opts.selectedId || null;
  const items = (Array.isArray(opts.candidates) ? opts.candidates : [])
    .filter((c) => c && c.id != null && c.anchor && Number.isFinite(c.anchor.x) && Number.isFinite(c.anchor.y))
    .map((c) => ({ ...c, _sel: (c.selected != null ? c.selected : c.id === selectedId) ? 1 : 0 }))
    .sort((a, b) => (b._sel - a._sel) || ((b.priority || 0) - (a.priority || 0))
      || (Math.hypot(a.anchor.x - W / 2, a.anchor.y - H / 2) - Math.hypot(b.anchor.x - W / 2, b.anchor.y - H / 2))
      || String(a.id).localeCompare(String(b.id)));

  const nodes = [];
  for (const c of items) {
    if (nodes.length >= maxCount) break;
    const x = c.anchor.x, y = c.anchor.y;
    const pg = 22;
    const spots = [
      [x - cw - 10, y - ch - pg], [x + 10, y - ch - pg],
      [x - cw - 10, y + pg], [x + 10, y + pg],
      [x - cw / 2, y - ch - pg - 6], [x - cw / 2, y + pg + 6],
    ];
    let chosen = null;
    for (const [rx, ry] of spots) {
      const left = clamp(rx, pad, W - cw - pad), top = clamp(ry, pad, H - ch - pad);
      const box = { left, top, right: left + cw, bottom: top + ch };
      if (exclusions.some((e) => rectsOverlap(box, e, 0))) continue;
      if (obstacles.some((o) => o.id !== c.id && rectsOverlap(box, o, 0))) continue;
      if (nodes.some((n) => rectsOverlap(box, n.box, gap))) continue;
      chosen = { left, top, box };
      break;
    }
    if (!chosen) continue;
    const b = chosen.box;
    const lx1 = clamp(x, b.left + 16, b.right - 16);
    const ly1 = y >= b.bottom ? b.bottom : y <= b.top ? b.top : b.bottom;
    const selected = c._sel === 1;
    const kind = c.kind === 'cluster' ? 'cluster' : 'point';
    nodes.push({
      id: c.id,
      type: 'callout',
      kind,
      targetIds: Array.isArray(c.targetIds) ? c.targetIds.slice() : [c.pointId || c.id],
      box: { x: chosen.left, y: chosen.top, width: cw, height: ch, ...b },
      leader: { x1: lx1, y1: ly1, x2: x, y2: y },
      content: {
        title: String(c.title || ''),
        subline: String(c.subline || ''),
        count: Number(c.count) || 0,
        badgeCoat: c.badgeCoat || null,
        categoryId: c.categoryId || null,
      },
      selected,
      meta: c.meta || null,
      styleRole: kind === 'cluster' ? CALLOUT_STYLE_ROLES.CLUSTER : selected ? CALLOUT_STYLE_ROLES.SELECTED : CALLOUT_STYLE_ROLES.DEFAULT,
      zIndex: selected ? 1000 : 10 + nodes.length,
    });
  }

  return {
    version: 1,
    nodes,
    stats: { candidateCount: items.length, placedCount: nodes.length, droppedCount: Math.max(0, items.length - nodes.length) },
  };
}

// 供未来 Canvas 渲染器命中测试；DOM 模式下仅作辅助调试，不依赖 DOM 事件
export function hitTestSceneNode(scene, x, y) {
  const nodes = scene && Array.isArray(scene.nodes) ? scene.nodes : [];
  const sorted = [...nodes].sort((a, b) => (b.zIndex || 0) - (a.zIndex || 0));
  return sorted.find((n) => n.box && x >= n.box.left && x <= n.box.right && y >= n.box.top && y <= n.box.bottom) || null;
}
