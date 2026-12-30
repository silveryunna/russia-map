// 共享「从媒体库选择照片」弹层（相册添加已有照片、笔记插图等场景复用；进 OverlayStack）
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { photoImageUrl } from '../media/photo-url.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let seq = 0;

export function openPhotoPicker({ api, multi = true, title = '选择照片', onPick, limit = 60 } = {}) {
  const id = `photo-picker-${++seq}`;
  const stack = getAppOverlayStack();
  const selected = new Map();
  let items = [];
  let total = 0, offset = 0, loading = false;
  let disposed = false;

  const box = document.createElement('div');
  box.className = 'pk-box';
  box.setAttribute('data-photo-picker', '1');
  box.innerHTML = `<div class="pk-head"><span class="pk-title">${esc(title)}</span><button type="button" class="pv-btn-icon" data-pk-close aria-label="关闭"><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg></button></div>
    <div class="pk-body"><div class="pk-grid" data-pk-grid></div><div data-pk-empty style="padding:var(--sp-4);text-align:center;color:var(--text-3);font-size:13px" hidden>媒体库还没有照片，先去「导入」上传吧。</div></div>
    <div class="pk-foot"><button type="button" class="pl-btn" data-pk-more style="flex:1">加载更多</button><button type="button" class="pl-btn primary" data-pk-ok style="flex:2">确定</button></div>`;
  const grid = box.querySelector('[data-pk-grid]');
  const emptyEl = box.querySelector('[data-pk-empty]');
  const okBtn = box.querySelector('[data-pk-ok]');
  const moreBtn = box.querySelector('[data-pk-more]');

  function renderGrid() {
    grid.innerHTML = items.map((p) => {
      const on = selected.has(p.id);
      return `<button type="button" class="pk-cell${on ? ' is-on' : ''}" data-pk-id="${esc(p.id)}"><img src="${esc(photoImageUrl(p.id, 'thumb'))}" alt="" loading="lazy" /><span class="pk-check"></span></button>`;
    }).join('');
    emptyEl.hidden = items.length > 0 || loading;
    moreBtn.style.display = items.length < total ? '' : 'none';
    okBtn.textContent = multi ? `确定（已选 ${selected.size}）` : '确定';
    if (!multi) okBtn.textContent = selected.size ? '确定' : '请点选一张';
  }

  async function loadMore() {
    if (loading || !api) return;
    loading = true;
    try {
      const res = await api.listPhotos({ scope: 'mine', limit, offset });
      const list = res.photos || [];
      total = Number(res.total || list.length);
      offset += list.length;
      items = items.concat(list);
    } catch { /* 离线保持已加载项 */ } finally {
      loading = false;
      renderGrid();
    }
  }

  box.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-pk-close]')) { stack.close(id, 'btn'); return; }
    if (t.closest('[data-pk-more]')) { void loadMore(); return; }
    if (t.closest('[data-pk-ok]')) {
      if (!selected.size) return;
      const chosen = items.filter((p) => selected.has(p.id));
      const cb = onPick;
      stack.close(id, 'picked');
      if (cb) cb(chosen);
      return;
    }
    const cell = t.closest('[data-pk-id]');
    if (cell) {
      const pid = cell.getAttribute('data-pk-id');
      if (selected.has(pid)) selected.delete(pid);
      else {
        if (!multi) selected.clear();
        const obj = items.find((p) => p.id === pid);
        if (obj) selected.set(pid, obj);
      }
      renderGrid();
    }
  });

  stack.open({
    id, modal: true, el: box,
    onClose: () => { if (!disposed) { disposed = true; box.remove(); } },
  });
  renderGrid();
  void loadMore();
}
