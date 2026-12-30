// 共享「选择点位」弹层：关键词搜索列表 + 内嵌小地图点击图针点选（懒加载 Leaflet，零全局副作用；进 OverlayStack）
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let seq = 0;

export function openPlacePicker({ points = [], title = '选择点位', initialQuery = '', onPick, allowClear = true } = {}) {
  const id = `place-picker-${++seq}`;
  const list = (points || []).filter((p) => p && !p.pending);
  const stack = getAppOverlayStack();
  let query = initialQuery || '';
  let map = null;
  let layer = null;
  let disposed = false;

  const box = document.createElement('div');
  box.className = 'pk-box';
  box.setAttribute('data-place-picker', '1');
  box.innerHTML = `<div class="pk-head"><span class="pk-title">${esc(title)}</span><button type="button" class="pv-btn-icon" data-pp-close aria-label="关闭"><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg></button></div>
    <div class="pk-body">
      <input type="search" class="pk-search" data-pp-q placeholder="搜索点位 / 城市 / 英文名…" value="${esc(query)}" aria-label="搜索点位" />
      <div class="pk-list" data-pp-list></div>
      <div class="pk-map" data-pp-map></div>
      <div class="pk-sub" style="margin-top:var(--sp-2)">点上方列表条目，或直接在下方小地图上点图针选中点位。</div>
    </div>
    ${allowClear ? '<div class="pk-foot"><button type="button" class="pl-btn" data-pp-clear style="flex:1">不关联点位</button></div>' : ''}`;
  const input = box.querySelector('[data-pp-q]');
  const listEl = box.querySelector('[data-pp-list]');
  const mapEl = box.querySelector('[data-pp-map]');

  function filtered() {
    const q = query.trim().toLowerCase();
    const arr = q ? list.filter((p) => `${p.name} ${p.name_en || ''} ${p.city}`.toLowerCase().includes(q)) : list;
    return arr.slice(0, 40);
  }

  function choose(p) {
    if (!p) return;
    const cb = onPick;
    stack.close(id, 'picked');
    if (cb) cb(p);
  }

  function renderList() {
    const arr = filtered();
    listEl.innerHTML = arr.length
      ? arr.map((p) => `<button type="button" class="pk-row" data-pp-pid="${esc(p.id)}"><span>${esc(p.name)}</span><span class="pk-sub">${esc(p.city || '')}</span></button>`).join('')
      : '<div class="pk-sub" style="padding:var(--sp-2)">没有匹配的点位</div>';
  }

  async function initMap() {
    try {
      const L = (await import('leaflet')).default;
      if (disposed || !mapEl.isConnected) return;
      map = L.map(mapEl, { zoomControl: false, attributionControl: false }).setView([35.0, 80.0], 3);
      L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(map);
      layer = L.layerGroup().addTo(map);
      renderMarkers(L);
    } catch { mapEl.style.display = 'none'; }
  }

  function renderMarkers(LRef) {
    if (!map || !layer) return;
    const L = LRef || window.L;
    layer.clearLayers();
    if (!L) return;
    const arr = query.trim() ? filtered() : list.slice(0, 600);
    for (const p of arr) {
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) continue;
      const brand = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();
      const m = L.circleMarker([p.lat, p.lon], { radius: 5, weight: 1.5, color: brand, fillColor: brand, fillOpacity: 0.85 });
      m.bindTooltip(p.name, { direction: 'top', opacity: 0.95 });
      m.on('click', () => choose(p));
      m.addTo(layer);
    }
    if (query.trim() && arr.length) {
      const bounds = L.latLngBounds(arr.map((p) => [p.lat, p.lon]));
      try { map.fitBounds(bounds.pad(0.3), { maxZoom: 11, animate: false }); } catch { /* ignore */ }
    }
  }

  input.addEventListener('input', () => { query = input.value; renderList(); renderMarkers(null); });
  box.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-pp-close]')) { stack.close(id, 'close'); return; }
    if (t.closest('[data-pp-clear]')) { stack.close(id, 'clear'); if (onPick) onPick(null); return; }
    const row = t.closest('[data-pp-pid]');
    if (row) {
      const pid = row.getAttribute('data-pp-pid');
      choose(list.find((p) => p.id === pid));
    }
  });

  stack.open({
    id, modal: true, el: box,
    onClose: () => {
      disposed = true;
      if (map) { try { map.remove(); } catch { /* ignore */ } map = null; }
      box.remove();
    },
  });
  renderList();
  void initMap();
}
