// 地图顶头搜索下拉子模块（含「最近查看点位」本机记录；从 mobile-shell.js 拆出）
// 注：搜索 input 内的 keydown（Enter 选中首项 / Esc 收起并 blur）是局部输入框按键，已登记在 test-back-stack.mjs 白名单。
import { RECENT_POINTS_STORAGE_KEY, sanitizeRecentIds, pushRecentId } from '../../../domain/map/tools-registry.js';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function safeStorage(win) {
  try { return win.localStorage; } catch { return null; }
}

export function createLensSearch({ win, getStackEl, getPoints, onSearch, onPickPoint, map }) {
  function readRecentIds() {
    try { return sanitizeRecentIds(JSON.parse(safeStorage(win)?.getItem(RECENT_POINTS_STORAGE_KEY) || '[]')); } catch { return []; }
  }
  function writeRecentIds(ids) {
    try { safeStorage(win)?.setItem(RECENT_POINTS_STORAGE_KEY, JSON.stringify(ids)); } catch { /* ignore */ }
  }

  function bindSearch() {
    const stackEl = getStackEl();
    if (!stackEl) return () => {};
    const input = stackEl.querySelector('.mc-hu-input');
    const drop = stackEl.querySelector('.mc-search-drop');
    if (!input || !drop) return () => {};
    const hide = () => { drop.hidden = true; drop.innerHTML = ''; };
    const bindDropClicks = (list) => {
      drop.querySelectorAll('button[data-pid]').forEach((b) => {
        b.addEventListener('pointerdown', (e) => e.preventDefault());
        b.addEventListener('click', () => {
          const p = list.find((x) => x.id === b.dataset.pid);
          hide(); input.value = ''; input.blur();
          if (p) { writeRecentIds(pushRecentId(readRecentIds(), p.id)); if (onPickPoint) onPickPoint(p); }
        });
      });
    };
    const showRecent = () => {
      if (input.value.trim()) return;
      const byId = new Map((getPoints() || []).map((p) => [p.id, p]));
      const recent = readRecentIds().map((id) => byId.get(id)).filter(Boolean).slice(0, 6);
      if (!recent.length) { hide(); return; }
      drop.innerHTML = '<div class="mc-search-sub" style="padding:var(--sp-2)">最近查看</div>' + recent.map((p) => `<button type="button" data-pid="${esc(p.id)}">${esc(p.name)}<span class="mc-search-sub">${esc(p.city)} · ${esc(p.type || '')}</span></button>`).join('');
      drop._items = recent;
      drop.hidden = false;
      bindDropClicks(recent);
    };
    const renderResults = () => {
      const q = input.value.trim();
      if (!q || !onSearch) { showRecent(); return; }
      const list = (onSearch(q) || []).slice(0, 6);
      if (!list.length) { drop.innerHTML = `<div class="mc-search-sub" style="padding:var(--sp-2)">无匹配点位</div>`; drop._items = []; drop.hidden = false; return; }
      drop.innerHTML = list.map((p) => `<button type="button" data-pid="${esc(p.id)}">${esc(p.name)}<span class="mc-search-sub">${esc(p.city)} · ${esc(p.type || '')}</span></button>`).join('');
      drop.hidden = false;
      drop._items = list;
      bindDropClicks(list);
    };
    const onBlur = () => win.setTimeout(hide, 180);
    const onKeydown = (e) => {
      if (e.key === 'Enter' && drop._items && drop._items[0] && !drop.hidden) {
        const p = drop._items[0]; hide(); input.value = ''; input.blur();
        if (p) { writeRecentIds(pushRecentId(readRecentIds(), p.id)); if (onPickPoint) onPickPoint(p); }
      } else if (e.key === 'Escape') { hide(); input.blur(); }
    };
    input.addEventListener('focus', showRecent);
    input.addEventListener('input', renderResults);
    input.addEventListener('keydown', onKeydown);
    input.addEventListener('blur', onBlur);
    if (map && map.on) map.on('click', hide);
    return () => {
      input.removeEventListener('focus', showRecent);
      input.removeEventListener('input', renderResults);
      input.removeEventListener('keydown', onKeydown);
      input.removeEventListener('blur', onBlur);
      if (map && map.off) map.off('click', hide);
    };
  }

  return { bindSearch };
}
