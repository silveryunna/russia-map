// 地图底部居中悬浮回放控制条（纯 DOM、textContent 文案、CSS 变量样式；由工具箱挂载与清理）
import { createTrackReplayPlayer } from './replay-player.js';

const mmss = (ms) => {
  const sec = Math.max(0, Math.round((ms || 0) / 1000));
  const m = Math.floor(sec / 60); const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

function h(tag, css, text) {
  const n = document.createElement(tag);
  if (css) n.style.cssText = css;
  if (text !== undefined) n.textContent = text;
  return n;
}

export function mountReplayBar({ map, LRef, session, onClose }) {
  const host = h('div', 'position:absolute;left:50%;bottom:14px;transform:translateX(-50%);width:min(580px,calc(100% - 40px));z-index:720;font:12px system-ui;background:var(--surface);border:1px solid var(--border);border-radius:10px;box-shadow:var(--e2);padding:8px 10px;color:var(--text-1);');
  host.setAttribute('data-gpx-replay-bar', '1');

  const row1 = h('div', 'display:flex;align-items:center;gap:8px;', '');
  const playBtn = h('button', 'font-size:12px;padding:4px 10px;border:0;border-radius:6px;background:var(--accent);color:var(--surface);cursor:pointer;', '播放');
  playBtn.type = 'button';
  playBtn.setAttribute('data-replay-play', '1');

  const range = h('input', 'flex:1;min-width:40px;', '');
  range.type = 'range'; range.min = '0'; range.max = '1000'; range.step = '1'; range.value = '0';
  range.setAttribute('data-replay-range', '1');

  const timeEl = h('span', 'font-size:12px;white-space:nowrap;font-variant-numeric:tabular-nums;', '00:00 / 00:00');
  timeEl.setAttribute('data-replay-time', '1');

  const closeBtn = h('button', 'font-size:12px;padding:3px 7px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text-1);cursor:pointer;', '关闭');
  closeBtn.type = 'button';
  closeBtn.setAttribute('data-replay-close', '1');

  row1.appendChild(playBtn); row1.appendChild(range); row1.appendChild(timeEl); row1.appendChild(closeBtn);

  const row2 = h('div', 'display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-top:6px;font-size:11px;color:var(--text-2);', '');
  const spLabel = h('label', 'display:flex;align-items:center;gap:4px;', '');
  spLabel.appendChild(document.createTextNode('倍速'));
  const sel = h('select', 'font-size:11px;', '');
  sel.setAttribute('data-replay-speed', '1');
  for (const m of [1, 2, 4, 8]) { const o = h('option', '', `${m}x`); o.value = String(m); if (m === 2) o.selected = true; sel.appendChild(o); }
  spLabel.appendChild(sel);

  const skipLabel = h('label', 'display:flex;align-items:center;gap:4px;cursor:pointer;', '');
  const skipBox = h('input', '', '');
  skipBox.type = 'checkbox'; skipBox.checked = true;
  skipBox.setAttribute('data-replay-skip-stay', '1');
  skipLabel.appendChild(skipBox);
  skipLabel.appendChild(document.createTextNode('跳过停留'));

  const infoEl = h('span', '', '');
  infoEl.setAttribute('data-replay-info', '1');
  row2.appendChild(spLabel); row2.appendChild(skipLabel); row2.appendChild(infoEl);

  host.appendChild(row1); host.appendChild(row2);
  map.getContainer().appendChild(host);

  let player = null;
  const refreshUi = () => {
    if (!player) return;
    const s = player.getState();
    playBtn.textContent = s.playing ? '暂停' : '播放';
    if (document.activeElement !== range) {
      range.value = String(s.totalReplayMs > 0 ? Math.round((s.replayMs / s.totalReplayMs) * 1000) : 0);
    }
    timeEl.textContent = `${mmss(s.replayMs)} / ${mmss(s.totalReplayMs)}`;
    const bits = [];
    if (skipBox.checked) bits.push(`已跳过停留 ${mmss(s.skippedStayMs)}`);
    else bits.push('含移动与静止段');
    if (s.skippedGapMs > 0) bits.push(`记录空白不计时`);
    infoEl.textContent = bits.join(' · ');
  };

  player = createTrackReplayPlayer({ LRef, map, session, collapseStays: true, speedMultiplier: 2, onUpdate: refreshUi });
  refreshUi();

  playBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    if (player.isPlaying()) player.pause(); else player.play();
    refreshUi();
  });
  range.addEventListener('input', (ev) => {
    ev.stopPropagation();
    const total = player.getState().totalReplayMs;
    player.seekTo((Number(range.value) / 1000) * total);
    refreshUi();
  });
  sel.addEventListener('change', (ev) => { ev.stopPropagation(); player.setSpeed(Number(sel.value)); refreshUi(); });
  skipBox.addEventListener('change', (ev) => { ev.stopPropagation(); player.setCollapseStays(skipBox.checked); refreshUi(); });
  closeBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    cleanup();
    if (typeof onClose === 'function') onClose();
  });
  host.addEventListener('click', (ev) => ev.stopPropagation());

  function cleanup() {
    if (player) { player.dispose(); player = null; }
    host.remove();
  }

  return { destroy: cleanup, getState: () => (player ? player.getState() : null) };
}
