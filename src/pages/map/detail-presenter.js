// DetailPresenter：详情呈现策略抽象（手机窄屏黄顶带底部 Sheet / 桌面黄顶带右侧检查器 / 兼容旧弹窗策略）
// 只消费 SelectionStore 选中的点位；打开详情不重建 marker、不移动地图中心。
// 未来方案 B 换 Canvas 渲染器时本模块输入仍是纯点位 DTO，与 DOM 小卡解耦。
import './detail-sheet.css';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createDetailPresenter({
  map, getMode, getNavTarget, onOpenLegacyPopup, onModalChange, onLayoutChange, getDistanceText, getSublineText,
  isVisited, onToggleVisit,
}) {
  let sheetLayer = null;
  let inspEl = null;
  let currentPoint = null;
  let sheetOpen = false;

  const mapWrap = map && map.getContainer ? (map.getContainer().parentElement || map.getContainer()) : document.body;

  function visitBarHtml(point) {
    if (!onToggleVisit) return '';
    const done = isVisited ? !!isVisited(point) : false;
    return `<button type=\"button\" class=\"ef-visit-bar${done ? ' is-done' : ''}\" data-visit-toggle=\"1\">${done ? '已打卡 · 点击取消' : '标记打卡（写入本机/账号行程）'}</button>`;
  }

  function bindVisit(root, getPoint) {
    if (!root) return;
    root.querySelectorAll('[data-visit-toggle]').forEach((b) => {
      b.addEventListener('click', async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const p = getPoint();
        if (!p || !onToggleVisit) return;
        await onToggleVisit(p.id);
        const cur = getPoint();
        if (cur) open(cur);
      });
    });
  }

  function ensureSheetLayer() {
    if (sheetLayer) return sheetLayer;
    sheetLayer = document.createElement('div');
    sheetLayer.className = 'ef-ds-layer';
    sheetLayer.style.display = 'none';
    sheetLayer.innerHTML = '<div class="ef-ds-scrim" data-close="1"></div><section class="ef-ds-sheet" role="dialog" aria-modal="true" aria-label="点位简要详情"></section>';
    sheetLayer.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) close();
      else if (e.target.closest('[data-full]')) {
        const p = currentPoint;
        close();
        if (p && onOpenLegacyPopup) onOpenLegacyPopup(p);
      }
    });
    document.body.appendChild(sheetLayer);
    return sheetLayer;
  }

  function ensureInspector() {
    if (inspEl) return inspEl;
    inspEl = document.createElement('aside');
    inspEl.className = 'ef-insp';
    inspEl.setAttribute('role', 'complementary');
    inspEl.setAttribute('aria-label', '点位详情检查器');
    inspEl.style.display = 'none';
    inspEl.addEventListener('click', (e) => {
      if (e.target.closest('[data-close]')) { close(); if (map && map.closePopup) map.closePopup(); return; }
      if (e.target.closest('[data-full]')) {
        const p = currentPoint;
        close();
        if (p && onOpenLegacyPopup) onOpenLegacyPopup(p);
      }
    });
    mapWrap.appendChild(inspEl);
    return inspEl;
  }

  function onKey(e) {
    const anyOpen = sheetOpen || (inspEl && inspEl.style.display !== 'none');
    if (e.key === 'Escape' && anyOpen) { e.preventDefault(); close(); }
  }

  function hideSheet() {
    if (sheetLayer) sheetLayer.style.display = 'none';
    if (sheetOpen) { sheetOpen = false; if (onModalChange) onModalChange(false); }
  }

  function close() {
    const had = sheetOpen || (inspEl && inspEl.style.display !== 'none');
    hideSheet();
    if (inspEl) inspEl.style.display = 'none';
    mapWrap.classList.remove('ef-has-insp');
    currentPoint = null;
    if (had) {
      document.removeEventListener('keydown', onKey);
      if (onLayoutChange) onLayoutChange();
    }
  }

  function actionBarHtml(nv, blankAttr, moreCls, goCls) {
    return `<div class="ef-ds-actions">
      <button type="button" class="${moreCls}" data-full="1">完整档案</button>
      <a class="${goCls}" href="${esc(nv.href)}"${blankAttr}>${esc(nv.label || '导航前往')} →</a>
    </div>`;
  }

  function open(point) {
    if (!point) return;
    const mode = getMode ? getMode() : 'popup';
    if (mode !== 'sheet' && mode !== 'inspector') {
      close();
      if (onOpenLegacyPopup) onOpenLegacyPopup(point);
      return;
    }
    currentPoint = point;
    const nv = getNavTarget(point) || { href: '#', label: '导航前往' };
    const blankAttr = nv.blank ? ' target="_blank" rel="noopener noreferrer"' : '';
    const distText = getDistanceText ? getDistanceText(point) : '';
    const sub = getSublineText ? getSublineText(point) : (point.highlight || point.type || '');
    const title = point.shortLabel || point.name || '未命名点位';

    if (mode === 'sheet') {
      if (inspEl) inspEl.style.display = 'none';
      mapWrap.classList.remove('ef-has-insp');
      const root = ensureSheetLayer();
      const sheet = root.querySelector('.ef-ds-sheet');
      sheet.innerHTML = `
        <div class="ef-ds-band"><span>点位档案 // BRIEF</span><button type="button" class="ef-ds-close" data-close="1" aria-label="关闭点位详情">×</button></div>
        <div class="ef-ds-body">
          <div class="ef-ds-title">${esc(title)}</div>
          <div class="ef-ds-meta">${esc(sub)}${distText ? ` · 距我 ${esc(distText)}` : ''}</div>
          ${point.highlight ? `<div class="ef-ds-hl">${esc(point.highlight)}</div>` : ''}
          <div class="ef-ds-meta">${Number(point.lat).toFixed(4)}, ${Number(point.lon).toFixed(4)}</div>
        </div>
        ${visitBarHtml(point)}
        ${actionBarHtml(nv, blankAttr, 'ef-ds-more', 'ef-ds-go')}`;
      bindVisit(sheet, () => currentPoint);
      root.style.display = 'block';
      sheetOpen = true;
      document.addEventListener('keydown', onKey);
      if (onModalChange) onModalChange(true); // 模态底部 Sheet 打开期间收起小卡避免互叠
      const btn = root.querySelector('.ef-ds-close');
      if (btn) btn.focus();
      if (onLayoutChange) onLayoutChange();
      return;
    }

    // 桌面右侧检查器（非模态）：保留地图与小卡可见，LayoutArbiter 负责让小卡避让本栏
    hideSheet();
    const el = ensureInspector();
    const catTag = point.type || '信标';
    el.innerHTML = `
      <div class="ef-insp-band"><span>点位档案 // INSPECTOR</span><span class="ef-insp-code">PT-${esc(String(point.id || '').toUpperCase())}</span><button type="button" class="ef-insp-close" data-close="1" aria-label="关闭检查器">×</button></div>
      <div class="ef-insp-scan">
        <svg viewBox="0 0 120 80" aria-hidden="true"><circle cx="60" cy="40" r="24" fill="none" stroke="var(--ef-signal)" stroke-width="1.5"/><line x1="60" y1="4" x2="60" y2="24" stroke="var(--ef-signal)" stroke-width="1.5"/><line x1="60" y1="56" x2="60" y2="76" stroke="var(--ef-signal)" stroke-width="1.5"/><line x1="20" y1="40" x2="42" y2="40" stroke="var(--ef-signal)" stroke-width="1.5"/><line x1="78" y1="40" x2="100" y2="40" stroke="var(--ef-signal)" stroke-width="1.5"/></svg>
        <div class="ef-insp-scan-txt"><span class="ef-insp-tag">${esc(catTag)}</span><span>${Number(point.lat).toFixed(4)}° N / ${Number(point.lon).toFixed(4)}° E</span></div>
      </div>
      <div class="ef-insp-body">
        <div class="ef-insp-title">${esc(title)}</div>
        <div class="ef-insp-sub">${esc(sub)}</div>
        <div class="ef-insp-stats">
          <div><span>距离</span><b>${esc(distText || '—')}</b></div>
          <div><span>城市</span><b>${esc(point.city || '—')}</b></div>
          <div><span>分类</span><b>${esc(point.type || '—')}</b></div>
        </div>
        ${point.highlight ? `<p class="ef-insp-hl">${esc(point.highlight)}</p>` : ''}
        ${point.note ? `<p class="ef-insp-note">${esc(point.note)}</p>` : ''}
      </div>
      ${visitBarHtml(point)}
      ${actionBarHtml(nv, blankAttr, 'ef-insp-more', 'ef-insp-go')}`;
    bindVisit(el, () => currentPoint);
    el.style.display = 'flex';
    mapWrap.classList.add('ef-has-insp');
    document.addEventListener('keydown', onKey);
    if (onLayoutChange) onLayoutChange();
  }

  return {
    open,
    close,
    isOpen: () => sheetOpen || !!(inspEl && inspEl.style.display !== 'none'),
    currentId: () => (currentPoint ? currentPoint.id : null),
    destroy() {
      close();
      if (sheetLayer) { sheetLayer.remove(); sheetLayer = null; }
      if (inspEl) { inspEl.remove(); inspEl = null; }
      document.removeEventListener('keydown', onKey);
    },
  };
}
