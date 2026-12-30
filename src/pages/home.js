import '../shared/base.css';
import './home.css';
import { loadRegions, visiblePoints, regionStats } from '../shared/regions.js';
import { openVisitRepository } from '../client/storage/visit-repository.js';
import { getPlaceDirectory } from '../shared/place-directory.js';

// 首页模块：只导出挂载函数（模块 import 零 DOM/window/localStorage 写/订阅副作用；SW 与备案页脚由 src/entries/home.js 显式装配）
/**
 * 挂载首页逻辑
 * @param {object} [ctx] 可注入 document/fetch/source 上下文（默认浏览器全局）
 * @returns {{ ready: Promise<void>, dispose: () => void }}
 */
export function mountHomePage(el = null, ctx = {}) {
  const doc = ctx.document || document;
  const fetchImpl = ctx.fetchImpl || ((...args) => fetch(...args));
  let disposed = false;
  let createdRegionBar = null;
  const prevTitle = doc.title;

  const set = (id, text) => {
    if (disposed) return;
    const node = (el && el.querySelector ? el.querySelector('#' + id) : null) || doc.getElementById(id);
    if (node && text) node.textContent = text;
  };

  async function loadStats() {
    try {
      const siteRes = await fetchImpl('./data/site.json');
      const site = siteRes && siteRes.ok ? await siteRes.json() : null;
      if (disposed) return;
      if (site && site.title) {
        doc.title = site.title;
        const h1 = doc.querySelector('.site-header h1');
        if (h1) h1.textContent = site.title;
      }
      if (site && site.subtitle) set('site-sub', site.subtitle);
    } catch { /* 数据不可用时保持页面默认文案 */ }

    try {
      const [all, regionIndex, checkins] = await Promise.all([
        getPlaceDirectory().getAll(),
        loadRegions(),
        openVisitRepository().then((repo) => repo.getCheckins()).catch(() => ({})),
      ]);
      if (disposed) return; // 已卸载后迟到响应绝不写 DOM（KeepAlive 切换安全）
      const points = visiblePoints(all, regionIndex);
      const pending = points.filter((p) => p.pending).length;
      const cities = new Set(points.map((p) => p.city)).size;
      set('stat-list', `${points.length} 个点位 · ${cities} 个城市`);
      set('stat-map', pending ? `${points.length} 个点位（${pending} 个待核坐标）` : `${points.length} 个点位`);

      const checked = new Set(Object.keys(checkins || {}));
      const stats = regionStats(points, regionIndex, (id) => checked.has(id));
      const grid = doc.querySelector('.home-grid');
      if (!disposed && stats.length > 1 && grid && !doc.getElementById('home-regions')) {
        const bar = doc.createElement('div');
        bar.id = 'home-regions';
        bar.className = 'home-regions';
        bar.innerHTML = `<span class="hr-title">板块</span>${stats.map((s) => `
          <a class="hr-item" href="./list.html" title="在打卡清单中查看 ${s.name}">
            <b>${s.name}</b><span>${s.total} 个 · 已打卡 ${s.checked} · ${s.coverage}%</span>
          </a>`).join('')}`;
        grid.insertAdjacentElement('beforebegin', bar);
        createdRegionBar = bar;
      }
    } catch { /* 数据不可用时保持默认文案 */ }
  }

  const ready = loadStats();

  return {
    ready,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (createdRegionBar && createdRegionBar.parentNode) createdRegionBar.parentNode.removeChild(createdRegionBar);
      createdRegionBar = null;
      if (doc.title !== prevTitle) doc.title = prevTitle;
    },
  };
}
