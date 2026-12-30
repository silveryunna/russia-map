// 动线播放：显式镜头跟随 + 统一选中态（走 selectionStore，不写 state.selected、不调 openPopup、不留孤儿定时器）
// 拖动/缩放/切换筛选（外部调用 stopPlay）立即停止并清理 interval。
import { getMapProjector } from '../../domain/map/projector.js';

window.__playTimer__ = null;

let ctx = null;
let playSeq = 0;

export function initPlayer(deps) {
  ctx = deps;
}

export function stopPlay() {
  playSeq += 1;
  if (window.__playTimer__) {
    clearInterval(window.__playTimer__);
    window.__playTimer__ = null;
  }
  if (ctx && ctx.map) ctx.map.off('dragstart zoomstart', stopPlay);
  if (ctx && ctx.renderSidebar) { try { ctx.renderSidebar(); } catch { /* ignore */ } }
}

export function playRoute() {
  if (!ctx || !ctx.map) return;
  const { map, routePoints, currentRoute, onHighlight, renderSidebar } = ctx;
  if (window.__playTimer__) { stopPlay(); return; }
  const route = currentRoute();
  if (!route) return;
  const pts = routePoints(route);
  if (!pts.length) return;

  const mySeq = ++playSeq;
  map.on('dragstart zoomstart', stopPlay);
  let n = 0;

  const step = () => {
    if (!window.__playTimer__ || mySeq !== playSeq) return;
    if (n >= pts.length) { stopPlay(); return; }
    const item = pts[n++];
    const p = item.p;
    if (onHighlight) onHighlight(p.id); // 走统一 selectionStore（订阅自动刷新高亮图标与侧栏）
    const [la, ln] = getMapProjector().toMap(p.lat, p.lon);
    map.flyTo([la, ln], Math.max(map.getZoom(), 13), { duration: 0.8 });
  };

  window.__playTimer__ = setInterval(step, 2600);
  step();
  if (renderSidebar) renderSidebar();
}
