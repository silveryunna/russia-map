// 地图二维轨迹回放引擎：游标圆点 + 各段独立“已回放段”折线（分段更新，绝不跨断档或跨段连假线）
// 时钟使用 100ms setInterval 配合 performance 差值推进（后台标签页节流时也能按真实流逝时间计算进度）。
import { buildReplayTimeline, sampleReplayTimeline, advanceReplay } from '../../../domain/track/replay.js';

function replayColors() {
  const st = getComputedStyle(document.documentElement);
  return {
    cursor: st.getPropertyValue('--track-cursor').trim(),
    rim: st.getPropertyValue('--track-cursor-rim').trim(),
    played: st.getPropertyValue('--track-line').trim(),
  };
}

export function createTrackReplayPlayer({ LRef, map, session, collapseStays = true, speedMultiplier = 2, onUpdate = null }) {
  if (!session || !Array.isArray(session.segments)) throw new Error('回放需要有效的 TrackSession');
  const colors = replayColors();
  const overlay = LRef.layerGroup().addTo(map);

  // 预计算每个实测/常规段的“时间-坐标”有序数组（仅有限时间戳点），分段切片用于渐进线
  const segs = (session.segments || []).map((seg) => {
    const pts = (seg.points || []).filter((p) => Number.isFinite(p.timeMs)).slice().sort((a, b) => a.timeMs - b.timeMs);
    return {
      times: pts.map((p) => p.timeMs),
      latlngs: pts.map((p) => [p.lat, p.lon]),
      startMs: pts.length ? pts[0].timeMs : null,
      endMs: pts.length ? pts[pts.length - 1].timeMs : null,
      line: LRef.polyline([], { color: colors.played, weight: 5, opacity: 0.95, interactive: false }).addTo(overlay),
      fullDrawn: false,
    };
  }).filter((s) => s.latlngs.length >= 2);

  const cursorMarker = LRef.circleMarker([0, 0], {
    radius: 7, color: colors.rim, weight: 2.5, fillColor: colors.cursor, fillOpacity: 1, interactive: false,
  }).addTo(overlay);

  let model = buildReplayTimeline(session.segments, { collapseStays });
  let replayMs = 0;
  let speed = speedMultiplier;
  let playing = false;
  let timer = null;
  let lastRealMs = 0;
  let lastSample = null;
  const listeners = new Set(onUpdate ? [onUpdate] : []);

  function notify() { for (const fn of listeners) fn(getState()); }

  function renderVisuals() {
    const sample = sampleReplayTimeline(model, replayMs);
    lastSample = sample;
    if (sample.lat !== null && sample.lon !== null) {
      cursorMarker.setLatLng([sample.lat, sample.lon]);
      cursorMarker.setStyle({ opacity: 1, fillOpacity: 1 });
    }
    const tOrig = sample.origTimeMs;
    for (const s of segs) {
      if (tOrig === undefined || tOrig === null || tOrig < s.startMs) {
        if (s.fullDrawn || s.line.getLatLngs().length) { s.line.setLatLngs([]); s.fullDrawn = false; }
        continue;
      }
      if (tOrig >= s.endMs) {
        if (!s.fullDrawn) { s.line.setLatLngs(s.latlngs); s.fullDrawn = true; }
        continue;
      }
      // 活跃段内二分确定 <= tOrig 的点数
      let lo = 0, hi = s.times.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (s.times[mid] <= tOrig) lo = mid + 1; else hi = mid; }
      const arr = s.latlngs.slice(0, Math.max(1, lo));
      if (sample.lat !== null) arr.push([sample.lat, sample.lon]);
      s.line.setLatLngs(arr);
      s.fullDrawn = false;
    }
  }

  function tick() {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const dt = Math.max(0, now - lastRealMs);
    lastRealMs = now;
    const res = advanceReplay(model, replayMs, dt, speed);
    replayMs = res.replayTimeMs;
    renderVisuals();
    if (res.ended) { pause(); notify(); return; }
    notify();
  }

  function play() {
    if (playing || model.totalReplayMs <= 0) return false;
    if (replayMs >= model.totalReplayMs) replayMs = 0; // 到头再播从头开始
    playing = true;
    lastRealMs = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    timer = setInterval(tick, 100);
    notify();
    return true;
  }

  function pause() {
    playing = false;
    if (timer) { clearInterval(timer); timer = null; }
    notify();
  }

  function seekTo(ms) {
    replayMs = Math.max(0, Math.min(model.totalReplayMs, Number.isFinite(ms) ? ms : 0));
    renderVisuals();
    notify();
  }

  function getState() {
    return {
      replayMs,
      totalReplayMs: model.totalReplayMs,
      playing,
      speed,
      sample: lastSample,
      skippedStayMs: model.skippedStayMs,
      skippedGapMs: model.skippedGapMs,
      distanceTotalM: model.distanceTotalM,
    };
  }

  renderVisuals();

  return {
    play,
    pause,
    isPlaying: () => playing,
    seekTo,
    setSpeed: (m) => { speed = Number(m) || 1; notify(); },
    setCollapseStays: (b) => {
      const ratio = model.totalReplayMs > 0 ? replayMs / model.totalReplayMs : 0;
      model = buildReplayTimeline(session.segments, { collapseStays: !!b });
      replayMs = ratio * model.totalReplayMs;
      renderVisuals();
      notify();
    },
    onUpdate: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    getState,
    dispose: () => { pause(); map.removeLayer(overlay); listeners.clear(); },
  };
}
