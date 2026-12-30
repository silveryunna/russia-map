// 簇内点位列表 Sheet（替代蜘蛛网弹开：同址密集点位直接列出来点选；统一入共享 OverlayStack LIFO）
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';

export function openClusterListSheet({ items = [], title = '簇内点位', onPickPoint, onZoomCluster }) {
  const stack = getAppOverlayStack(document);
  const id = 'map-cluster-list-sheet';
  if (stack.isOpen(id)) stack.close(id, 'replace');

  const box = document.createElement('div');
  box.className = 'mc-sheet-box sc-cluster-sheet';
  box.setAttribute('data-testid', 'cluster-list-sheet');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', '簇内点位列表');

  const render = () => {
    box.innerHTML = `
      <div class="mc-sheet-band sc-band">
        <span>${escHtml(title)} · ${items.length} 个点位</span>
        <button type="button" class="sc-close-btn" data-cls-close aria-label="关闭">×</button>
      </div>
      <div class="mc-sheet-body sc-body">
        <p class="sc-hint">同一位置附近聚在一起的点位，点名称直接看详情（不移动地图）。</p>
        <div class="sc-list">
          ${items.map((p, i) => `<button type="button" class="sc-item" data-cls-idx="${i}">
            <b>${escHtml(p.name || p.id)}</b><small>${escHtml(p.city || '')}${p.type ? ' · ' + escHtml(p.type) : ''}</small>
          </button>`).join('')}
        </div>
      </div>
      <div class="sc-foot"><button type="button" class="sc-sec-btn" data-cls-zoom>放大地图查看这片区域</button></div>`;

    box.querySelector('[data-cls-close]').onclick = () => stack.close(id, 'x');
    box.querySelectorAll('[data-cls-idx]').forEach((btn) => {
      btn.onclick = () => {
        const p = items[Number(btn.dataset.clsIdx)];
        stack.close(id, 'pick');
        if (p && onPickPoint) onPickPoint(p);
      };
    });
    const zb = box.querySelector('[data-cls-zoom]');
    if (zb) zb.onclick = () => { stack.close(id, 'zoom'); if (onZoomCluster) onZoomCluster(); };
  };
  render();
  stack.open({ id, modal: true, el: box });
  return id;
}

function escHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
