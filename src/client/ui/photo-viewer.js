// 共享全屏沉浸大图查看器（相册页与点位详情卡共用；进共享 OverlayStack，Esc/安卓返回 LIFO 关闭）
// 手势（只在 viewer 容器局部 pointer 事件，不挂全局 document keydown）：
//  - 左右滑切换、下滑关闭、上滑展开/收起详情抽屉；键盘左右键绑定在容器（tabindex=-1 获得焦点）上；
//  - 底部胶片缩略图条快速跳图；双击图片切换 1.8x 放大查看细节。
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { photoImageUrl } from '../media/photo-url.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VIS_LABEL = { private: '仅自己', team: '团队可见', public: '公开' };
const DEFAULT_ACTIONS = [
  { id: 'favorite', label: '标星' },
  { id: 'cover', label: '设为封面' },
  { id: 'album', label: '加入相册' },
  { id: 'visibility', label: '可见性' },
  { id: 'place', label: '挂到点位' },
  { id: 'delete', label: '删除' },
];

let activeViewer = null;

export function closeActivePhotoViewer() {
  if (activeViewer) { try { activeViewer.close('replace'); } catch { /* ignore */ } activeViewer = null; }
}

/**
 * opts:
 *  - items: 照片 DTO 数组（含 id, thumbUrl/viewUrl, note, visibility, isFavorite, mine）
 *  - index: 初始索引
 *  - title: 顶栏标题（可选）
 *  - actions: 底部动作按钮 [{ id, label }]（默认 DEFAULT_ACTIONS）
 *  - placeNameFor: (pid) => 名称（用于详情抽屉显示关联点位名）
 *  - onAction: (actionId, photo, viewerHandle) => void|Promise<void>（业务回调；回调后调 viewerHandle.refreshItem(updatedPhoto) 刷新）
 *  - onClose: 关闭回调
 */
export function openPhotoViewer(opts = {}) {
  closeActivePhotoViewer();
  const doc = opts.doc || document;
  const stack = opts.overlayStack || getAppOverlayStack(doc);
  let items = Array.isArray(opts.items) ? [...opts.items] : [];
  let idx = Math.max(0, Math.min(items.length - 1, Number(opts.index) || 0));
  let zoomed = false;
  let detailOpen = false;
  let disposed = false;
  const STACK_ID = 'photo-viewer-main';
  if (!items.length) return { close() {}, updateItems() {}, currentPhoto: () => null };

  const root = doc.createElement('div');
  root.className = 'pv-root';
  root.tabIndex = -1;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('data-photo-viewer', '1');

  const bar = doc.createElement('div');
  bar.className = 'pv-top';
  const titleEl = doc.createElement('div');
  titleEl.className = 'pv-title';
  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'pv-btn-icon';
  closeBtn.setAttribute('data-pv-close', '1');
  closeBtn.setAttribute('aria-label', '关闭大图');
  closeBtn.innerHTML = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';
  bar.append(titleEl, closeBtn);

  const stage = doc.createElement('div');
  stage.className = 'pv-stage';
  const img = doc.createElement('img');
  img.className = 'pv-img';
  img.alt = '';
  img.draggable = false;
  const counterEl = doc.createElement('div');
  counterEl.className = 'pv-counter';
  stage.append(img, counterEl);

  const film = doc.createElement('div');
  film.className = 'pv-film';
  const actionsBar = doc.createElement('div');
  actionsBar.className = 'pv-actions';

  const drawer = doc.createElement('div');
  drawer.className = 'pv-drawer';
  drawer.hidden = true;
  const drawerHead = doc.createElement('div');
  drawerHead.className = 'pv-drawer-head';
  drawerHead.textContent = '照片详情';
  const drawerBody = doc.createElement('div');
  drawerBody.className = 'pv-drawer-body';
  drawer.append(drawerHead, drawerBody);

  root.append(bar, stage, film, actionsBar, drawer);

  function currentPhoto() { return items[idx] || null; }
  function itemUrlFor(p, size) { return p && p.directUrl ? String(p.directUrl) : photoImageUrl(p.id, size, opts.urlOpts); }

  function renderDrawer() {
    const p = currentPhoto();
    drawer.hidden = !detailOpen;
    if (!p || !detailOpen) return;
    const when = p.takenAtMs ? new Date(p.takenAtMs).toLocaleString('zh-CN', { hour12: false }) : '';
    const pids = Array.isArray(p.placeIds) ? p.placeIds : [];
    const names = opts.placeNameFor ? pids.map((id) => opts.placeNameFor(id) || id).join('、') : pids.join('、');
    drawerBody.innerHTML = '';
    const rows = [
      p.note ? ['说明', p.note] : null,
      when ? ['拍摄时间', when] : null,
      p.width && p.height ? ['尺寸', `${p.width} × ${p.height}`] : null,
      names ? ['关联点位', names] : null,
      ['可见性', VIS_LABEL[p.visibility] || p.visibility || ''],
      p.hasOrig ? ['原图', '已保存原始未压缩文件'] : null,
    ].filter(Boolean);
    for (const [k, v] of rows) {
      const line = doc.createElement('div');
      line.className = 'pv-d-row';
      const b = doc.createElement('span');
      b.className = 'pv-d-k'; b.textContent = k;
      const val = doc.createElement('span');
      val.className = 'pv-d-v'; val.textContent = String(v);
      line.append(b, val);
      drawerBody.appendChild(line);
    }
  }

  function renderFilm() {
    film.innerHTML = items.map((p, i) =>
      `<button type="button" class="pv-film-item${i === idx ? ' is-on' : ''}" data-pv-jump="${i}" aria-label="第 ${i + 1} 张"><img src="${esc(itemUrlFor(p, 'thumb'))}" alt="" loading="lazy" /></button>`,
    ).join('');
    const on = film.querySelector('.is-on');
    if (on && typeof on.scrollIntoView === 'function') on.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }

  function renderActions() {
    const acts = Array.isArray(opts.actions) ? opts.actions : DEFAULT_ACTIONS;
    actionsBar.innerHTML = acts.map((a) =>
      `<button type="button" class="pv-act" data-pv-act="${esc(a.id)}">${esc(a.label)}</button>`,
    ).join('');
  }

  function render() {
    if (disposed) return;
    const p = currentPhoto();
    if (!p) { api.close('empty'); return; }
    img.classList.toggle('is-zoomed', zoomed);
    img.style.transform = zoomed ? 'scale(1.8)' : '';
    img.src = itemUrlFor(p, 'view');
    img.alt = p.note || `照片 ${idx + 1}`;
    titleEl.textContent = opts.title || `照片 ${idx + 1} / ${items.length}`;
    counterEl.textContent = `${idx + 1} / ${items.length}`;
    counterEl.hidden = items.length <= 1;
    renderFilm();
    renderActions();
    renderDrawer();
  }

  function go(delta) {
    if (items.length <= 1) return;
    idx = (idx + delta + items.length) % items.length;
    zoomed = false;
    render();
  }

  // 触摸/鼠标滑动手势（在 stage 局部监听 pointer 事件）
  let startX = 0, startY = 0, tracking = false, lastTap = 0;
  stage.addEventListener('pointerdown', (e) => {
    if (e.target && e.target.closest && e.target.closest('button')) return;
    tracking = true; startX = e.clientX; startY = e.clientY;
    try { stage.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  });
  stage.addEventListener('pointerup', (e) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - startX, dy = e.clientY - startY;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax < 14 && ay < 14) {
      const now = Date.now();
      if (now - lastTap < 320) { zoomed = !zoomed; img.classList.toggle('is-zoomed', zoomed); img.style.transform = zoomed ? 'scale(1.8)' : ''; }
      lastTap = now;
      return;
    }
    if (zoomed) return;
    if (ay > ax && dy > 80) { api.close('swipe-down'); return; }
    if (ay > ax && dy < -60) { detailOpen = true; renderDrawer(); return; }
    if (ax > 50 && ax > ay) go(dx < 0 ? 1 : -1);
  });

  root.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.stopPropagation(); go(1); }
    else if (e.key === 'ArrowLeft') { e.stopPropagation(); go(-1); }
    else if (e.key === 'ArrowUp') { e.stopPropagation(); detailOpen = true; renderDrawer(); }
    else if (e.key === 'ArrowDown') { e.stopPropagation(); detailOpen = !detailOpen; renderDrawer(); }
  });

  root.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-pv-close]')) { api.close('btn'); return; }
    const j = t.closest('[data-pv-jump]');
    if (j) { idx = Number(j.getAttribute('data-pv-jump')) || 0; zoomed = false; render(); return; }
    const a = t.closest('[data-pv-act]');
    if (a) {
      const actId = a.getAttribute('data-pv-act');
      const p = currentPhoto();
      if (opts.onAction) Promise.resolve(opts.onAction(actId, p, api)).catch(() => {});
      return;
    }
    if (t === drawerBody || t === drawerHead) return;
    if (detailOpen) { detailOpen = false; renderDrawer(); }
  });

  const api = {
    el: root,
    close(reason = 'close') {
      if (disposed) return;
      if (stack.isOpen(STACK_ID)) { stack.close(STACK_ID, reason); return; }
      cleanup();
      if (opts.onClose) { try { opts.onClose(reason); } catch { /* ignore */ } }
    },
    next: () => go(1),
    prev: () => go(-1),
    updateItem(updated) {
      if (!updated || !updated.id) return;
      const i = items.findIndex((p) => p.id === updated.id);
      if (i >= 0) items[i] = { ...items[i], ...updated };
      render();
    },
    removeById(pid) {
      items = items.filter((p) => p.id !== pid);
      if (!items.length) { api.close('empty'); return; }
      if (idx >= items.length) idx = items.length - 1;
      render();
    },
    updateItems(next) { items = Array.isArray(next) ? [...next] : items; if (idx >= items.length) idx = Math.max(0, items.length - 1); render(); },
    currentPhoto,
    closeStackOnly: cleanup,
  };

  function cleanup() {
    if (disposed) return;
    disposed = true;
    root.remove();
    if (activeViewer === api) activeViewer = null;
  }

  stack.open({
    id: STACK_ID, modal: true, className: 'pv-ov-layer', dismissOnScrim: false, el: root,
    onClose: () => {
      cleanup();
      if (opts.onClose) { try { opts.onClose('stack'); } catch { /* ignore */ } }
    },
  });
  activeViewer = api;
  render();
  try { root.focus({ preventScroll: true }); } catch { /* ignore */ }
  return api;
}
