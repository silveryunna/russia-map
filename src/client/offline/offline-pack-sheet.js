// 原生离线瓦片可视化管理表盘（拍板：全底图允许离线存手机、可自选缓存范围、外显已缓存区域与进度、后台队列下载）
// 纯数学估算来自 src/domain/offline/tile-grid.js（与原生 Java TileGridMath 同公式）；入共享 OverlayStack 管 Esc/安卓返回。
import {
  OFFLINE_PROVIDERS, estimateTilesForRange, suggestOfflineZoomRange, formatBytes, offlinePackStatusLabel, offlineProviderLabel, buildOfflinePackPlan,
} from '../../domain/offline/tile-grid.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { getMapProjector } from '../../domain/map/projector.js';
import { getServerOrigin } from '../../shared/native-env.js';
import {
  getOfflineDashboard, startOfflinePack, pauseOfflinePack, resumeOfflinePack, deleteOfflinePack,
  setOfflineTileSettings, clearUnreferencedTiles, clearPhotoCache, clearLayerTileCache,
} from './native-offline-service.js';

const SHEET_ID = 'native-offline-pack-sheet';
const CLOSE_SVG = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function openOfflinePackSheet({ map = null, points = [], onToast, doc = document, win = window } = {}) {
  const stack = getAppOverlayStack(doc);
  if (stack.isOpen(SHEET_ID)) return;

  const toast = (m) => { if (onToast) onToast(m); };
  const projector = getMapProjector();

  // 初始范围：优先当前地图视野换算回 WGS84（高德 GCJ 底图下 Leaflet 边界数字是 GCJ，必须 fromMap 还原），否则以中国北京附近 3° 框为默认
  function currentViewWgsBounds() {
    if (!map || typeof map.getBounds !== 'function') return { minLon: 115.5, minLat: 39.2, maxLon: 117.3, maxLat: 40.6 };
    try {
      const b = map.getBounds();
      const sw = b.getSouthWest(), ne = b.getNorthEast();
      const [swLat, swLon] = projector.fromMap(sw.lat, sw.lng, 'wgs84');
      const [neLat, neLon] = projector.fromMap(ne.lat, ne.lng, 'wgs84');
      return {
        minLon: Math.round(Math.min(swLon, neLon) * 10000) / 10000,
        minLat: Math.round(Math.min(swLat, neLat) * 10000) / 10000,
        maxLon: Math.round(Math.max(swLon, neLon) * 10000) / 10000,
        maxLat: Math.round(Math.max(swLat, neLat) * 10000) / 10000,
      };
    } catch {
      const c = map.getCenter();
      const [lat, lon] = projector.fromMap(c.lat, c.lng, 'wgs84');
      return { minLon: +(lon - 1).toFixed(4), minLat: +(lat - 0.8).toFixed(4), maxLon: +(lon + 1).toFixed(4), maxLat: +(lat + 0.8).toFixed(4) };
    }
  }

  let initial = currentViewWgsBounds();
  const initZ = suggestOfflineZoomRange(initial, 'amap');
  let lastStats = null;

  // 城市候选（有点位坐标的城市，用原始 WGS84 点位算范围不受 GCJ 影响）
  const cityMap = new Map();
  function rebuildCityMap(list) {
    cityMap.clear();
    for (const p of list || []) {
      if (!p || p.pending || !Number.isFinite(p.lat) || !Number.isFinite(p.lon) || !p.city) continue;
      if (!cityMap.has(p.city)) cityMap.set(p.city, []);
      cityMap.get(p.city).push(p);
    }
  }
  rebuildCityMap(points);
  function cityNamesList() { return [...cityMap.keys()].sort((a, b) => a.localeCompare(b, 'zh-CN')); }

  function cityBounds(city) {
    const list = cityMap.get(city) || [];
    if (!list.length) return null;
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const p of list) {
      minLon = Math.min(minLon, p.lon); maxLon = Math.max(maxLon, p.lon);
      minLat = Math.min(minLat, p.lat); maxLat = Math.max(maxLat, p.lat);
    }
    const padLon = Math.max(0.12, (maxLon - minLon) * 0.25);
    const padLat = Math.max(0.12, (maxLat - minLat) * 0.25);
    return {
      minLon: +(minLon - padLon).toFixed(4), minLat: +(minLat - padLat).toFixed(4),
      maxLon: +(maxLon + padLon).toFixed(4), maxLat: +(maxLat + padLat).toFixed(4),
    };
  }

  const providerOpts = OFFLINE_PROVIDERS.map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('');

  const root = doc.createElement('div');
  root.className = 'noff-sheet';
  root.setAttribute('data-offline-pack-sheet', '1');
  root.innerHTML = `
    <div class="noff-head"><span class="noff-title">离线地图与缓存表盘</span><button type="button" class="noff-close" data-noff-close aria-label="关闭">${CLOSE_SVG}</button></div>
    <div class="noff-body">
      <div class="noff-card" data-noff-stats><div class="noff-tip">正在读取本地离线瓦片库状态…</div></div>
      <div class="noff-card">
        <div class="noff-card-title">新建离线地图包（下载到本机离线可看）</div>
        <div class="noff-row">
          <button type="button" class="noff-btn" data-noff-use-view${map ? '' : ' disabled'}>取当前地图视野</button>
          <select class="noff-select" data-noff-city style="flex:1;min-width:120px"><option value="">按城市快速选范围…</option>${cityNamesList().map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
        </div>
        <div class="noff-grid-4">
          <label class="noff-label"><span>西经/最小经度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="minLon" value="${initial.minLon}"></label>
          <label class="noff-label"><span>南纬/最小纬度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="minLat" value="${initial.minLat}"></label>
          <label class="noff-label"><span>东经/最大经度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="maxLon" value="${initial.maxLon}"></label>
          <label class="noff-label"><span>北纬/最大纬度</span><input type="number" step="0.0001" class="noff-input" data-noff-f="maxLat" value="${initial.maxLat}"></label>
        </div>
        <div class="noff-grid-2">
          <label class="noff-label"><span>最小缩放级别（低级别看得广）</span><input type="number" min="0" max="19" step="1" class="noff-input" data-noff-f="minZ" value="${initZ.minZ}"></label>
          <label class="noff-label"><span>最大缩放级别（自动夹紧底图原生上限）</span><input type="number" min="0" max="19" step="1" class="noff-input" data-noff-f="maxZ" value="${initZ.maxZ}"></label>
        </div>
        <div class="noff-grid-2">
          <label class="noff-label"><span>缓存底图来源（含高德/腾讯/天地图/OSM）</span><select class="noff-select" data-noff-f="provider">${providerOpts}</select></label>
          <label class="noff-label"><span>离线包名称</span><input type="text" maxlength="40" class="noff-input" data-noff-f="name" placeholder="例如：北京核心区离线包"></label>
        </div>
        <div class="noff-est" data-noff-est></div>
        <div class="noff-row">
          <button type="button" class="noff-btn is-primary" data-noff-start>开始缓存离线包</button>
          <span class="noff-sub">已在离线包内的瓦片断点续传不重复下载</span>
        </div>
      </div>
      <div class="noff-card">
        <div class="noff-card-title">已缓存的离线包与任务</div>
        <div data-noff-packs><div class="noff-tip">正在加载离线包列表…</div></div>
      </div>
    </div>`;

  const $ = (s) => root.querySelector(s);
  const readDraft = () => {
    const num = (k) => Number(root.querySelector(`[data-noff-f="${k}"]`).value);
    return {
      minLon: num('minLon'), minLat: num('minLat'), maxLon: num('maxLon'), maxLat: num('maxLat'),
      minZ: Math.floor(num('minZ')), maxZ: Math.floor(num('maxZ')),
      provider: root.querySelector('[data-noff-f="provider"]').value,
      name: root.querySelector('[data-noff-f="name"]').value.trim(),
    };
  };

  let estOk = false;
  function updateEstimate() {
    const d = readDraft();
    const est = estimateTilesForRange(d, d.provider);
    const el = $('[data-noff-est]');
    estOk = !est.error && est.totalTiles > 0;
    el.classList.toggle('is-bad', !!est.error || est.totalTiles === 0);
    const adjNote = est.maxZAdjusted ? `（底图原生最高 z${est.maxZ}，已自动调整）` : '';
    el.textContent = est.error || `预计共 ${est.totalTiles.toLocaleString()} 张瓦片${adjNote} · 占用约 ${formatBytes(est.estimatedBytes)}`;
    const btn = $('[data-noff-start]');
    if (btn) btn.disabled = !estOk;
  }

  function fillBounds(b) {
    if (!b) return;
    for (const k of ['minLon', 'minLat', 'maxLon', 'maxLat']) {
      const inp = root.querySelector(`[data-noff-f="${k}"]`);
      if (inp && Number.isFinite(b[k])) inp.value = String(b[k]);
    }
    const curProv = root.querySelector('[data-noff-f="provider"]').value || 'amap';
    const sug = suggestOfflineZoomRange(b, curProv);
    const mz = root.querySelector('[data-noff-f="minZ"]'), xz = root.querySelector('[data-noff-f="maxZ"]');
    if (mz && xz) { mz.value = String(sug.minZ); xz.value = String(sug.maxZ); }
    updateEstimate();
  }

  function renderStats(stats) {
    const box = $('[data-noff-stats]');
    if (!box) return;
    const s = stats || {};
    box.innerHTML = `
      <div class="noff-card-title">本机离线存储概览</div>
      <div class="noff-stat-grid">
        <div class="noff-stat"><b>${Number(s.tileCount || 0).toLocaleString()}</b><span>已存瓦片张数</span></div>
        <div class="noff-stat"><b>${esc(formatBytes(s.totalBytes || 0))}</b><span>瓦片总占用</span></div>
        <div class="noff-stat"><b>${esc(formatBytes(s.freeDiskBytes || 0))}</b><span>手机剩余空间</span></div>
        <div class="noff-stat"><b>${esc(formatBytes(s.packBytes || 0))}</b><span>离线包占用</span></div>
        <div class="noff-stat"><b>${esc(formatBytes(s.autoBytes || 0))}</b><span>浏览缓存占用</span></div>
        <div class="noff-stat"><b>${esc(formatBytes(s.photoCacheBytes || 0))}</b><span>照片离线缓存</span></div>
      </div>
      <div class="noff-row-between">
        <label class="noff-sub" style="display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" data-noff-auto-enabled${s.autoCacheEnabled !== false ? ' checked' : ''}>浏览地图时自动缓存看过的瓦片</label>
        <select class="noff-select" data-noff-pack-cap style="width:auto">
          ${[512, 1024, 2048, 5120].map((mb) => `<option value="${mb}"${Number(s.packCacheMb || 2048) === mb ? ' selected' : ''}>瓦片存储总预算 ${mb / 1024 >= 1 ? (mb / 1024) + 'GB' : mb + 'MB'}</option>`).join('')}
        </select>
      </div>
      <div class="noff-row">
        <button type="button" class="noff-btn" data-noff-clear-auto>清理无归属浏览缓存</button>
        <button type="button" class="noff-btn" data-noff-clear-photo>清理照片离线缓存</button>
      </div>
      <div class="noff-row">
        <select class="noff-select" data-noff-layer-sel style="flex:1" aria-label="选择要清理缓存的底图图层">
          <option value="tdt:vec_w">天地图底图（vec_w）</option>
          <option value="tdt:cva_w">天地图注记（cva_w）</option>
          <option value="amap:s7">高德地图（s7）</option>
          <option value="tencent">腾讯地图</option>
          <option value="osm">OSM 瓦片</option>
          <option value="esri-street">Esri 街道</option>
          <option value="esri-topo">Esri 地形</option>
        </select>
        <button type="button" class="noff-btn" data-noff-clear-layer>清理该层缓存</button>
      </div>`;

    const autoChk = box.querySelector('[data-noff-auto-enabled]');
    if (autoChk) autoChk.addEventListener('change', () => { try { localStorage.setItem('nm-tile-autocache-v1', autoChk.checked ? '1' : '0'); } catch {} void setOfflineTileSettings({ autoCacheEnabled: autoChk.checked }).then(refresh).catch(() => {}); });
    const capSel = box.querySelector('[data-noff-pack-cap]');
    if (capSel) capSel.addEventListener('change', () => { void setOfflineTileSettings({ packCacheMb: Number(capSel.value) }).then(refresh).catch(() => {}); });
    const btnAuto = box.querySelector('[data-noff-clear-auto]');
    if (btnAuto) btnAuto.addEventListener('click', async () => {
      try { localStorage.setItem('nm-tile-autocache-v1', autoChk && autoChk.checked === false ? '0' : '1'); } catch {} try { const r = await clearUnreferencedTiles(); toast(`已清理浏览缓存（释放 ${formatBytes(r.freedBytes || 0)}），离线包内瓦片不受影响`); await refresh(); } catch (e) { toast(e.message || '清理失败'); }
    });
    const btnLayer = box.querySelector('[data-noff-clear-layer]');
    const layerSel = box.querySelector('[data-noff-layer-sel]');
    if (btnLayer) btnLayer.addEventListener('click', async () => {
      const key = layerSel ? layerSel.value : '';
      try { const r = await clearLayerTileCache(key); toast(`已清理该图层缓存（释放 ${formatBytes((r && r.freedBytes) || 0)}），下次浏览自动重拉真图`); await refresh(); } catch (e) { toast(e.message || '清理该层缓存失败'); }
    });
    const btnPhoto = box.querySelector('[data-noff-clear-photo]');
    if (btnPhoto) btnPhoto.addEventListener('click', async () => {
      try { await clearPhotoCache(); toast('照片离线缓存已清理（下次在线看图自动重新缓存，不影响服务器原图）'); await refresh(); } catch (e) { toast(e.message || '清理失败'); }
    });
  }

  function renderPacks(packs) {
    const box = $('[data-noff-packs]');
    if (!box) return;
    const list = Array.isArray(packs) ? packs : [];
    if (!list.length) {
      box.innerHTML = '<div class="noff-tip">还没有离线地图包。在上方选好范围与缩放级别后点「开始缓存离线包」即可下载到手机，飞行模式也能打开。</div>';
      return;
    }
    box.innerHTML = list.map((p) => {
      const total = Number(p.total || 0), done = Number(p.done || 0);
      const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
      const st = String(p.status || 'paused');
      const canResume = st === 'paused' || st === 'partial' || st === 'error' || st === 'outdated';
      const canPause = st === 'running' || st === 'queued';
      const statusText = st === 'queued' && Number(p.queuePosition || 0) > 0 ? `排队第 ${p.queuePosition} 位` : offlinePackStatusLabel(st);
      const bbox = `(${Number(p.minLat).toFixed(2)}, ${Number(p.minLon).toFixed(2)}) 至 (${Number(p.maxLat).toFixed(2)}, ${Number(p.maxLon).toFixed(2)})`;
      return `<div class="noff-pack-item" data-noff-pack="${esc(p.id)}">
        <div class="noff-row-between" style="margin-top:0"><b>${esc(p.name)}</b><span class="noff-badge${st === 'done' ? ' is-on' : ''}">${esc(statusText)}</span></div>
        <div class="noff-sub" style="margin-top:var(--sp-1)">${esc(offlineProviderLabel(p.provider))} · 级别 ${p.minZ}–${p.maxZ} · ${done}/${total} 张 · ${esc(formatBytes(p.bytes || 0))}</div>
        <div class="noff-sub">范围 ${esc(bbox)}</div>
        <div class="noff-track"><div class="noff-fill" style="width:${pct}%"></div></div>
        ${p.error && st !== 'done' ? `<div class="noff-tip">${esc(p.error)}</div>` : ''}
        <div class="noff-row">
          ${canPause ? `<button type="button" class="noff-btn" data-noff-act="pause">暂停</button>` : ''}
          ${canResume ? `<button type="button" class="noff-btn is-primary" data-noff-act="resume">${st === 'outdated' ? '重新下载' : (st === 'partial' ? '继续补齐' : '继续下载')}</button>` : ''}
          <button type="button" class="noff-btn" data-noff-act="locate">在地图查看范围</button>
          <button type="button" class="noff-btn is-danger" data-noff-act="delete">删除</button>
        </div>
      </div>`;
    }).join('');
  }

  root.addEventListener('click', async (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('[data-noff-close]')) { stack.close(SHEET_ID, 'close-btn'); return; }
    if (t.closest('[data-noff-use-view]')) { fillBounds(currentViewWgsBounds()); return; }
    const startBtn = t.closest('[data-noff-start]');
    if (startBtn) {
      updateEstimate();
      const d = readDraft();
      if (!estOk) { toast('请先调整离线范围或缩放级别'); return; }
      const plan = buildOfflinePackPlan(d, d.provider, { serverOrigin: getServerOrigin() });
      if (plan.error) { toast('创建离线包失败：' + plan.error); startBtn.disabled = false; return; }
      d.name = d.name || `${offlineProviderLabel(d.provider)} z${plan.minZ}-${plan.maxZ}`;
      startBtn.disabled = true;
      try {
        await startOfflinePack({ ...plan, name: d.name, provider: d.provider, kind: 'bbox' });
        toast('已开始后台下载离线瓦片（切到其它页面或锁屏也会继续下载）');
        await refresh();
      } catch (err) {
        toast('创建离线包失败：' + (err && err.message ? err.message : ''));
      } finally {
        updateEstimate();
      }
      return;
    }
    const actBtn = t.closest('[data-noff-act]');
    if (actBtn) {
      const item = t.closest('[data-noff-pack]');
      const id = item ? item.getAttribute('data-noff-pack') : '';
      const act = actBtn.getAttribute('data-noff-act');
      try {
        if (act === 'pause') await pauseOfflinePack(id);
        else if (act === 'resume') {
          const packsData = lastDashboard && lastDashboard.packs ? lastDashboard.packs : [];
          const p = packsData.find((x) => x.id === id);
          // F1 续传重算最新网格 runs 清单（含 v4 迁移 outdated 包重下），已下载瓦片在库内自动复用只补缺口
          const plan = p ? buildOfflinePackPlan({ minLon: p.minLon, minLat: p.minLat, maxLon: p.maxLon, maxLat: p.maxLat, minZ: p.minZ, maxZ: p.maxZ }, p.provider, { serverOrigin: getServerOrigin() }) : null;
          if (plan && !plan.error) await resumeOfflinePack(id, { ...plan, provider: p.provider, kind: p.kind || 'bbox' });
          else await resumeOfflinePack(id);
        } else if (act === 'delete') {
          if (!win.confirm('删除该离线包会同时删除其中未被其它离线包共享的瓦片文件并释放手机存储空间（其它共享包与浏览缓存不受影响）。确定删除吗？')) return;
          await deleteOfflinePack(id);
        } else if (act === 'locate') {
          const packsData = lastDashboard && lastDashboard.packs ? lastDashboard.packs : [];
          const p = packsData.find((x) => x.id === id);
          if (p) {
            stack.close(SHEET_ID, 'locate');
            if (map) {
              const pts = [projector.toMap(p.minLat, p.minLon), projector.toMap(p.maxLat, p.maxLon)];
              const L = await import('leaflet');
              map.flyToBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: p.maxZ });
              toast(`已定位到离线包「${p.name}」覆盖范围，可缩放浏览已缓存区域`);
            } else {
              // 从设置页/行程页等无当前地图实例处打开时，跳地图页携带 viewBounds 深链参数定位（消灭死按钮）
              const vb = [p.minLat, p.minLon, p.maxLat, p.maxLon].map((n) => Number(n).toFixed(4)).join(',');
              win.location.href = './map.html?viewBounds=' + encodeURIComponent(vb);
            }
          }
          return;
        }
        await refresh();
      } catch (err) { toast('操作失败：' + (err && err.message ? err.message : '')); }
    }
  });

  root.addEventListener('input', (e) => {
    if (e.target && e.target.closest && e.target.closest('[data-noff-f]')) updateEstimate();
  });
  root.addEventListener('change', (e) => {
    if (e.target && e.target.matches && e.target.matches('[data-noff-city]')) {
      const b = cityBounds(e.target.value);
      if (b) {
        fillBounds(b); // fillBounds 内部已按当前所选底图智能推荐级别区间
      }
    } else if (e.target && e.target.closest && e.target.closest('[data-noff-f]')) updateEstimate();
  });

  let lastDashboard = null;
  let timer = null;
  async function refresh() {
    if (!stack.isOpen(SHEET_ID)) return;
    try {
      const d = await getOfflineDashboard();
      if (!stack.isOpen(SHEET_ID)) return;
      lastDashboard = d;
      lastStats = d.stats;
      renderStats(d.stats);
      renderPacks(d.packs);
    } catch (e) {
      const box = $('[data-noff-stats]');
      if (box && !lastStats) box.innerHTML = `<div class="noff-tip">离线瓦片库读取失败：${esc(e && e.message || '')}（该功能需要原生本地包 App 支持）</div>`;
    }
  }

  stack.open({
    id: SHEET_ID, modal: true, el: root,
    onClose: () => { if (timer) { clearInterval(timer); timer = null; } },
  });
  updateEstimate();
  void refresh();
  if (!cityNamesList().length) {
    import('../../shared/place-directory.js')
      .then((m) => m.getPlaceDirectory().getAll())
      .then((list) => {
        if (!stack.isOpen(SHEET_ID)) return;
        rebuildCityMap(list || []);
        const sel = root.querySelector('[data-noff-city]');
        if (sel) sel.innerHTML = `<option value="">按城市快速选范围…</option>${cityNamesList().map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}`;
      })
      .catch(() => {});
  }
  timer = setInterval(() => {
    // 有下载中任务或刚打开时轮询进度；全部静止时每 2s 低频刷新即可（2s 间隔对手机零压力）
    void refresh();
  }, 1500);
}
