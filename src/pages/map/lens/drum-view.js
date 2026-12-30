// 地图双 3D 机械鼓面视图与手势子模块（从 mobile-shell.js 拆出）
// 纯渲染与指针手势：状态提交统一回调 onCommit(next, { fit })，不直接持久化或改图针。
import {
  DRUM_STEP_PX, DRUM_CELL_WIDTH, computeDrumCell, computeSnapDelta, wrapIndex, formatDrumLabel, drumOffsetsForCount,
} from '../../../domain/map/drum-math.js';
import { reduceLensFilter } from '../../../domain/map/lens-filter.js';

export function createDrumView({ doc, win, getLensWrap, getLensState, countryItems, cityItems, onCommit }) {
  const snapLock = { country: false, city: false };
  let cellCache = { country: [], city: [] };

  function updateDrumShift(kind, shift) {
    for (const c of cellCache[kind] || []) {
      const pos = c.off + shift;
      const p = computeDrumCell(kind, pos);
      c.el.classList.toggle('is-center', p.isCenter);
      c.el.style.transform = `translate3d(${p.x.toFixed(2)}px,0,${p.z.toFixed(2)}px) rotateY(${p.rotate.toFixed(2)}deg)`;
      c.el.style.opacity = p.opacity.toFixed(3);
      c.el.style.zIndex = String(Math.round(20 - Math.abs(pos) * 2));
    }
  }

  function renderDrum(kind, list, selected) {
    const lensWrap = getLensWrap();
    const winEl = lensWrap && lensWrap.querySelector(`[data-dm-win="${kind}"]`);
    if (!winEl) return;
    winEl.querySelectorAll('.mc-cell').forEach((c) => c.remove());
    const n = list.length || 1;
    const idx = Math.max(0, list.indexOf(selected));
    const w = DRUM_CELL_WIDTH[kind] || DRUM_CELL_WIDTH.city;
    cellCache[kind] = [];
    for (const off of drumOffsetsForCount(n)) {
      const div = doc.createElement('div');
      div.className = 'mc-cell';
      div.dataset.off = String(off);
      div.textContent = formatDrumLabel(list[wrapIndex(idx + off, n)], kind);
      div.style.width = `${w}px`;
      div.style.marginLeft = `${-w / 2}px`;
      winEl.appendChild(div);
      cellCache[kind].push({ el: div, off });
    }
    const valEl = winEl.closest('.mc-drum')?.querySelector('[data-dm-val]');
    if (valEl) valEl.textContent = formatDrumLabel(selected, kind);
    updateDrumShift(kind, 0);
  }

  function renderDrums() {
    const lensState = getLensState();
    renderDrum('country', countryItems(), lensState.country);
    renderDrum('city', cityItems(), lensState.city);
  }

  function playCityMorph() {
    const lensWrap = getLensWrap();
    if (!lensWrap) return;
    const cityDrum = lensWrap.querySelector('.mc-drum.city');
    if (!cityDrum) return;
    cityDrum.classList.remove('morphing');
    void cityDrum.offsetWidth;
    cityDrum.classList.add('morphing');
  }

  function bindDrumGesture(winEl, kind) {
    let drag = null;
    winEl.addEventListener('pointerdown', (e) => {
      if (snapLock[kind] || (e.button !== undefined && e.button !== 0)) return;
      drag = { id: e.pointerId, startX: e.clientX, dx: 0, moved: false, tick: 0 };
      winEl.closest('.mc-drum').classList.add('dragging');
      try { winEl.setPointerCapture(e.pointerId); } catch { /* 合成事件无捕获 */ }
    });
    winEl.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      drag.dx = e.clientX - drag.startX;
      if (Math.abs(drag.dx) > 3) drag.moved = true;
      const shift = drag.dx / (DRUM_STEP_PX[kind] || 40);
      const tick = Math.round(shift);
      if (tick !== drag.tick) {
        drag.tick = tick;
        if (navigator.vibrate) { try { navigator.vibrate(4); } catch { /* ignore */ } }
      }
      updateDrumShift(kind, shift);
    });
    const finish = (e, cancelled) => {
      if (!drag || (e.pointerId !== undefined && drag.id !== e.pointerId)) return;
      const d = drag; drag = null;
      winEl.closest('.mc-drum').classList.remove('dragging');
      try { winEl.releasePointerCapture(d.id); } catch { /* ignore */ }
      if (cancelled) { updateDrumShift(kind, 0); return; }
      let delta = computeSnapDelta(d.dx, kind);
      if (!d.moved) {
        const hit = doc.elementFromPoint(e.clientX, e.clientY);
        const cell = hit && hit.closest ? hit.closest('.mc-cell') : null;
        delta = cell && winEl.contains(cell) ? Number(cell.dataset.off) || 0 : 0;
      }
      if (delta === 0) { updateDrumShift(kind, 0); return; }
      snapLock[kind] = true;
      updateDrumShift(kind, -delta); // 弹簧过档动画（CSS transition 生效）
      win.setTimeout(() => {
        const lensState = getLensState();
        const list = kind === 'country' ? countryItems() : cityItems();
        const cur = kind === 'country' ? lensState.country : lensState.city;
        const nextVal = list[wrapIndex(Math.max(0, list.indexOf(cur)) + delta, list.length)];
        const next = kind === 'country'
          ? reduceLensFilter(lensState, { type: 'set-country', country: nextVal })
          : reduceLensFilter(lensState, { type: 'set-city', city: nextVal });
        const prevCountry = lensState.country;
        onCommit(next, { fit: true });
        snapLock[kind] = false;
        if (next.country !== prevCountry) playCityMorph();
      }, 210);
    };
    winEl.addEventListener('pointerup', (e) => finish(e, false));
    winEl.addEventListener('pointercancel', (e) => finish(e, true));
  }

  function bindDrumGestures(container) {
    if (container) container.querySelectorAll('[data-dm-win]').forEach((w) => bindDrumGesture(w, w.dataset.dmWin));
  }

  return {
    renderDrums,
    bindDrumGestures,
    resetCells: () => { cellCache = { country: [], city: [] }; },
  };
}
