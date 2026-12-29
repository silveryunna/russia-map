// 移动端底部机能导航 + 中央「+」采集/工具面板（板 1/板 2 骨架的生产模块化落地）
// 解耦边界：本模块只通过注入回调触发真实已有功能（侧栏点位库、GPX 工具箱、跑步日历、笔记页），
// 不自行读写业务状态；样式经 CSS 媒体查询仅在窄屏显示，桌面端零占位。
import './mobile-dock.css';

const ICONS = {
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>',
  track: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="5" cy="19" r="2.5"/><circle cx="19" cy="5" r="2.5"/><path d="M7.5 19H14a3.5 3.5 0 0 0 0-7h-4a3.5 3.5 0 0 1 0-7h6.5"/></svg>',
  me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="6" y="4" width="12" height="10"/><path d="M4 20h16M9 14v6m6-6v6"/></svg>',
};

export function installMobileDock({ map, onShowMap, onShowList, onOpenGpx, onOpenCalendar, onOpenNotes }) {
  const mapWrap = map.getContainer().parentElement || map.getContainer();
  const nav = document.createElement('nav');
  nav.className = 'ef-dock';
  nav.setAttribute('aria-label', '移动端主导航');
  nav.innerHTML = `
    <button type="button" class="is-active" data-dock="map"><span class="ef-dock-ic">${ICONS.map}</span><span>地图</span></button>
    <button type="button" data-dock="list"><span class="ef-dock-ic">${ICONS.list}</span><span>点位</span></button>
    <button type="button" class="ef-dock-plus" data-dock="plus" aria-label="采集与工具面板"><span class="ef-dock-plus-box"><i>+</i></span><span>工具</span></button>
    <button type="button" data-dock="track"><span class="ef-dock-ic">${ICONS.track}</span><span>轨迹</span></button>
    <button type="button" data-dock="me"><span class="ef-dock-ic">${ICONS.me}</span><span>我的</span></button>`;
  mapWrap.appendChild(nav);

  let capLayer = null;
  function closeCapture() {
    if (!capLayer) return;
    capLayer.remove();
    capLayer = null;
    document.removeEventListener('keydown', onKey);
  }
  function onKey(e) { if (e.key === 'Escape' && capLayer) { e.preventDefault(); closeCapture(); } }

  function runAction(act) {
    closeCapture();
    if (act === 'list') onShowList && onShowList();
    else if (act === 'gpx') onOpenGpx && onOpenGpx();
    else if (act === 'cal') onOpenCalendar && onOpenCalendar();
    else if (act === 'note') { if (onOpenNotes) onOpenNotes(); else window.location.href = './notes.html'; }
  }

  function openCapture() {
    if (capLayer) return;
    capLayer = document.createElement('div');
    capLayer.className = 'ef-cap-layer';
    capLayer.innerHTML = `
      <div class="ef-cap-scrim" data-cap-close="1"></div>
      <section class="ef-cap-sheet" role="dialog" aria-modal="true" aria-label="采集与工具面板">
        <div class="ef-cap-band"><span>野外记录 // CAPTURE</span><button type="button" data-cap-close="1" aria-label="关闭面板">×</button></div>
        <div class="ef-cap-grid">
          <button type="button" data-cap-act="list"><span class="ef-cap-k">INDEX // 01</span><b>点位库检索</b><span class="ef-cap-d">展开信标目录，按城市与标签筛选</span></button>
          <button type="button" data-cap-act="gpx"><span class="ef-cap-k">GPX // 02</span><b>GPX 轨迹工具</b><span class="ef-cap-d">导入 GPX 文件、清洗与导出轨迹</span></button>
          <button type="button" class="is-hl" data-cap-act="cal"><span class="ef-cap-k">DAILY // 03</span><b>每日 GPX 运动</b><span class="ef-cap-d">跑步日历、里程统计与轨迹回放</span></button>
          <button type="button" data-cap-act="note"><span class="ef-cap-k">NOTE // 04</span><b>笔记与心得</b><span class="ef-cap-d">打开旅行笔记，记录路上风物</span></button>
        </div>
        <div class="ef-cap-foot">成员内容云端同步 · 游客与本机工具数据仅留本机</div>
        <div class="ef-cap-actions">
          <button type="button" class="ef-cap-cancel" data-cap-close="1">关闭</button>
          <button type="button" class="ef-cap-start" data-cap-act="gpx">开始 GPX 导入 →</button>
        </div>
      </section>`;
    capLayer.addEventListener('click', (e) => {
      if (e.target.closest('[data-cap-close]')) { closeCapture(); return; }
      const btn = e.target.closest('[data-cap-act]');
      if (btn) runAction(btn.dataset.capAct);
    });
    document.body.appendChild(capLayer);
    document.addEventListener('keydown', onKey);
  }

  const onClick = (e) => {
    const btn = e.target.closest('[data-dock]');
    if (!btn) return;
    const k = btn.dataset.dock;
    for (const b of nav.querySelectorAll('[data-dock]')) b.classList.toggle('is-active', b === btn || (k === 'list' && b.dataset.dock === 'list'));
    if (k === 'map') onShowMap && onShowMap();
    else if (k === 'list') onShowList && onShowList();
    else if (k === 'plus') openCapture();
    else if (k === 'track') onOpenGpx && onOpenGpx();
    else if (k === 'me') window.location.href = './account.html';
  };
  nav.addEventListener('click', onClick);

  return {
    el: nav,
    openCapture,
    closeCapture,
    destroy() {
      closeCapture();
      nav.removeEventListener('click', onClick);
      nav.remove();
    },
  };
}
