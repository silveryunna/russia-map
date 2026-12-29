// DetailPresenter：详情呈现策略抽象（手机窄屏黄顶带底部 Sheet / 桌面旧弹窗兼容策略 / 未来桌面检查器）
// 由 SelectionStore 驱动选中；打开 Sheet 时不移动地图、不重建 marker。
import './detail-sheet.css';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createDetailPresenter({
  map, getMode, getNavTarget, onOpenLegacyPopup, onModalChange, getDistanceText, getSublineText,
}) {
  let layer = null;
  let currentPoint = null;

  function ensureLayer() {
    if (layer) return layer;
    layer = document.createElement('div');
    layer.className = 'ef-ds-layer';
    layer.style.display = 'none';
    layer.innerHTML = '<div class="ef-ds-scrim" data-close="1"></div><section class="ef-ds-sheet" role="dialog" aria-modal="true" aria-label="点位简要详情"></section>';
    layer.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) close();
      else if (e.target.closest('[data-full]')) {
        const p = currentPoint;
        close();
        if (p && onOpenLegacyPopup) onOpenLegacyPopup(p);
      }
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(layer);
    return layer;
  }

  function onKey(e) {
    if (e.key === 'Escape' && layer && layer.style.display !== 'none') { e.preventDefault(); close(); }
  }

  function close() {
    if (!layer || layer.style.display === 'none') return;
    layer.style.display = 'none';
    currentPoint = null;
    if (onModalChange) onModalChange(false);
  }

  function open(point) {
    if (!point) return;
    const mode = getMode ? getMode() : 'popup';
    if (mode !== 'sheet') {
      close();
      if (onOpenLegacyPopup) onOpenLegacyPopup(point);
      return;
    }
    const root = ensureLayer();
    currentPoint = point;
    const nv = getNavTarget(point) || { href: '#', label: '导航' };
    const blankAttr = nv.blank ? ' target="_blank" rel="noopener noreferrer"' : '';
    const distText = getDistanceText ? getDistanceText(point) : '';
    const sub = getSublineText ? getSublineText(point) : (point.highlight || point.type || '');
    const sheet = root.querySelector('.ef-ds-sheet');
    sheet.innerHTML = `
      <div class="ef-ds-band"><span>点位档案 // BRIEF</span><button type="button" class="ef-ds-close" data-close="1" aria-label="关闭点位详情">×</button></div>
      <div class="ef-ds-body">
        <div class="ef-ds-title">${esc(point.shortLabel || point.name)}</div>
        <div class="ef-ds-meta">${esc(sub)}${distText ? ` · 距我 ${esc(distText)}` : ''}</div>
        ${point.highlight ? `<div class="ef-ds-hl">${esc(point.highlight)}</div>` : ''}
        <div class="ef-ds-meta">${Number(point.lat).toFixed(4)}, ${Number(point.lon).toFixed(4)}</div>
      </div>
      <div class="ef-ds-actions">
        <button type="button" class="ef-ds-more" data-full="1">完整档案</button>
        <a class="ef-ds-go" href="${esc(nv.href)}"${blankAttr}>${esc(nv.label || '导航前往')} →</a>
      </div>`;
    root.style.display = 'block';
    if (onModalChange) onModalChange(true); // 打开 Sheet 期间暂时收起小卡，聚焦当前详情且避免与底栏互叠
    const btn = root.querySelector('.ef-ds-close');
    if (btn) btn.focus();
  }

  return {
    open,
    close,
    isOpen: () => !!(layer && layer.style.display !== 'none'),
    destroy() {
      if (layer) { layer.remove(); layer = null; }
      document.removeEventListener('keydown', onKey);
    },
  };
}
