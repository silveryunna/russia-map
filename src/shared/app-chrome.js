// 全站统一壳级装配（收敛此前分散在 9 个 entry 各自手工 import 拼装、漏调 ICP/健康确认的样板漂移）：
// - 导航：按页面需要调用 installAppNav；
// - 备案：统一调用 renderIcpFooter（内部自判原生壳隐藏、网页显示，根治 account/notes/plan 三页漏调）；
// - 手动界面更新包健康证明：按容器业务节点与致命错误文本判定（绝不用「字数 > 10」把报错页误判成健康）。
import { installAppNav } from './app-nav.js';
import { renderIcpFooter } from './icp-footer.js';
import { installUiBundleHealth } from './ui-bundle-health.js';
import { installCustomPlacesSync } from '../client/place/custom-place-service.js';

export function makeContainerHealthy(containerSelector, minNodes = 1) {
  return (doc) => {
    if (!doc) return false;
    const root = containerSelector ? doc.querySelector(containerSelector) : doc.body;
    if (!root) return false;
    const txt = (root.innerText || root.textContent || '').trim();
    if (!txt || txt === '加载中…' || txt === '加载中') return false;
    // 仅当错误出现在顶层兜底卡/统计错误位或首屏顶层卡片开头时判失败（列表正文偶然含「加载失败」四字不误伤）
    const fatal = root.querySelector('.empty, .pl-empty, .am-empty, #sb-stats, [data-fatal-error]');
    if (fatal && (fatal.textContent || '').includes('加载失败')) return false;
    const topCards = root.querySelectorAll(':scope > div, :scope > section');
    for (let i = 0; i < Math.min(2, topCards.length); i += 1) {
      if ((topCards[i].textContent || '').trim().startsWith('⚠️ 加载失败')) return false;
    }
    const nodes = root.querySelectorAll('button, article, input, select, a, img, .leaflet-tile, .marker-cluster, .leaflet-marker-icon, .card, .td-card, .place-tile, .pc-card, .lm-root, .ef-dossier, .am-tabs, .text-tab');
    return nodes.length >= minNodes;
  };
}

export function installCommonChrome({
  nav = true, icp = true, ready = null,
  containerSelector = 'body', minNodes = 1,
  healthyFn = null,
  doc = globalThis.document,
} = {}) {
  if (nav) {
    try { installAppNav({ doc }); } catch { /* 导航装配异常不阻断页面 */ }
  }
  if (icp) {
    try { Promise.resolve(renderIcpFooter()).catch(() => {}); } catch { /* ignore */ }
  }
  // 私有自定义点统一挂进 PlaceDirectory（幂等；公共页只读合并，不碰公共数据）
  try { installCustomPlacesSync(); } catch { /* 自定义点源异常不影响公共壳 */ }
  return installUiBundleHealth({
    ready,
    doc,
    isHealthy: healthyFn || makeContainerHealthy(containerSelector, minNodes),
  });
}
