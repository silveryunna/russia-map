// 通用轻量选项弹层（从可见性三态、目标相册列表等简单选项中选一项；进共享 OverlayStack）
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CLOSE_SVG = '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';
let seq = 0;

export function openOptionSheet({ title = '请选择', hint = '', options = [], onPick } = {}) {
  const id = `option-sheet-${++seq}`;
  const stack = getAppOverlayStack();
  const box = document.createElement('div');
  box.className = 'pk-box';
  box.setAttribute('data-option-sheet', '1');
  box.innerHTML = `<div class="pk-head"><span class="pk-title">${esc(title)}</span><button type="button" class="pv-btn-icon" data-os-close aria-label="关闭">${CLOSE_SVG}</button></div>
    <div class="pk-body">${hint ? `<div class="pk-sub" style="margin-bottom:var(--sp-2)">${esc(hint)}</div>` : ''}${(options || []).map((o) => `<button type="button" class="pk-row" data-os-val="${esc(o.value)}"><span>${esc(o.label)}</span>${o.hint ? `<span class="pk-sub">${esc(o.hint)}</span>` : ''}</button>`).join('')}</div>`;
  box.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-os-close]')) { stack.close(id, 'close'); return; }
    const row = t.closest('[data-os-val]');
    if (row) {
      const val = row.getAttribute('data-os-val');
      stack.close(id, 'picked');
      if (onPick) onPick(val);
    }
  });
  stack.open({ id, modal: true, el: box, onClose: () => box.remove() });
}
