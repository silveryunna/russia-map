// GPX 轨迹工具箱面板（按需懒加载模块；本地解析与 IndexedDB 存储，游客零上传）
// 闭环：导入 → 清洗预览 → 地图插件图层 → 隐私区纯函数视图预览与导出 → 跳过停留的时间轴回放 → 导出 GPX/GeoJSON。
// 原则：原始轨迹永不因隐私区被修改；导出始终应用隐私区裁剪（防误外泄住址），地图是否显示断口由预览开关单独控制。
import { sessionFromGpxText } from '../../../domain/track/pipeline.js';
import { formatPaceMinSec } from '../../../domain/track/metrics.js';
import { exportSessionToGpx, exportSessionToGeoJSON } from '../../../domain/track/export.js';
import { sanitizePrivacyZones, sessionWithPrivacyView } from '../../../domain/track/privacy.js';
import { dailyActivitySummary, computeStreak, dayKeyFromMs } from '../../../domain/track/daily.js';
import { openLocalTrackStore, computeTrackFingerprint, privacyZonesStorageKey } from '../../../client/storage/track-store.js';
import { readUser } from '../../../shared/auth-session.js';
import { createSharePackApi } from '../../../client/api/modules/share-packs.js';
import { buildShareDraft } from '../../../domain/track/share-payload.js';
import { detectTrackRecorderEnv, getNativeRecorderStatus, startTrackRecording, stopTrackRecording, cancelTrackRecording } from '../../../shared/native-track-recorder.js';
import { getTrackSyncFacade } from '../../../client/storage/runtime-sync.js';
import { download } from '../../../shared/download.js';
import { createTrackLayerPlugin } from './track-layer.js';
import { mountReplayBar } from './replay-bar.js';

function el(tag, css = '', text = undefined) {
  const n = document.createElement(tag);
  if (css) n.style.cssText = css;
  if (text !== undefined) n.textContent = text;
  return n;
}

const BTN_CSS = 'font-size:12px;padding:4px 8px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text-1);cursor:pointer;';
const PRIMARY_BTN = 'font-size:12px;padding:4px 8px;border:0;border-radius:6px;background:var(--accent);color:var(--surface);cursor:pointer;';
const safeFileStem = (s) => String(s || 'track').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);

function loadStoredZones(storageKey) {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || 'null');
    return sanitizePrivacyZones(raw && Array.isArray(raw.zones) ? raw.zones : []);
  } catch { return []; }
}

export function mountGpxToolboxPanel({ map, LRef, host, onClose }) {
  const user = readUser();
  const userId = user && user.id ? user.id : null;
  const isMember = !!userId;
  const zoneStorageKey = privacyZonesStorageKey(userId);
  let zones = loadStoredZones(zoneStorageKey);
  let privacyPreviewOnMap = true;
  let disposed = false;
  let store = null;
  let sync = null;
  const shareApi = isMember ? createSharePackApi() : null;
  const sharesBySource = new Map(); // sourceSessionId -> 有效快照数组（最新在前，仅存非敏感元数据与 token）

  const root = el('div', 'font:12px system-ui;color:var(--text-1);background:var(--surface);border:1px solid var(--border);border-radius:10px;box-shadow:var(--e2);padding:10px;display:flex;flex-direction:column;gap:7px;max-height:66vh;overflow:auto;');
  root.setAttribute('data-gpx-root', '1');

  const head = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:8px;');
  head.appendChild(el('div', 'font-weight:700;font-size:13px;', 'GPX 轨迹工具箱'));
  const closeBtn = el('button', BTN_CSS, '收起');
  closeBtn.type = 'button';
  closeBtn.setAttribute('data-gpx-close', '1');
  closeBtn.addEventListener('click', () => { if (typeof onClose === 'function') onClose(); });
  head.appendChild(closeBtn);
  root.appendChild(head);

  const privacyNote = el('div', 'font-size:11px;line-height:1.5;color:var(--text-2);background:var(--surface-sunken);padding:6px;border-radius:6px;',
    isMember
      ? '成员模式：轨迹保存本机后自动同步到云端私有库（仅本人可见，换设备自动补拉）；隐私区位置与导出裁剪设置仅保存在本机。'
      : '游客模式：解析、统计、隐私区与回放全程在本机完成，文件与隐私区位置绝不上传，也不与任何登录账号共用本机库。');
  root.appendChild(privacyNote);

  const fileInput = el('input', 'font-size:12px;width:100%;box-sizing:border-box;');
  fileInput.type = 'file';
  fileInput.accept = '.gpx,.xml,application/gpx+xml,text/xml';
  fileInput.multiple = true;
  fileInput.setAttribute('data-gpx-file', '1');
  root.appendChild(fileInput);
  root.appendChild(el('div', 'font-size:11px;color:var(--text-3);', '宽松接收后缀，按内容严格校验；支持多 trkseg、无 time 几何路线与 rte/wpt。'));

  const statusEl = el('div', 'font-size:11px;color:var(--text-2);line-height:1.45;', '就绪');
  statusEl.setAttribute('data-gpx-status', '1');
  root.appendChild(statusEl);

  // ---- 原生持续定位记录桥（GPX-3；浏览器/旧壳优雅降级，原生环境支持后台锁屏记录，关闭面板不打断原生服务） ----
  const recEnv = detectTrackRecorderEnv();
  let recTimer = null;
  let recPolling = false;
  const recBox = el('div', 'border:1px solid var(--border);border-radius:7px;padding:6px 7px;display:flex;flex-direction:column;gap:5px;background:var(--surface-sunken);');
  recBox.setAttribute('data-gpx-native-recorder', '1');
  recBox.setAttribute('data-rec-env', recEnv);
  let recStatusEl = null, recStartBtn = null, recStopBtn = null, recCancelBtn = null;
  if (recEnv !== 'native') {
    recBox.appendChild(el('div', 'font-size:11px;color:var(--text-3);line-height:1.45;', recEnv === 'old-shell'
      ? '原生后台跑步记录：当前 App 版本不含定位插件，升级安装新版 APK 后即可开启锁屏持续记录。'
      : '原生后台跑步记录：需在安卓 App 内使用；网页端可直接导入 GPX、做隐私裁剪与回放。'));
  } else {
    const topR = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:6px;');
    topR.appendChild(el('div', 'font-size:12px;font-weight:700;', '原生跑步记录'));
    recStatusEl = el('span', 'font-size:11px;color:var(--text-2);', '读取状态中…');
    recStatusEl.setAttribute('data-gpx-rec-status', '1');
    topR.appendChild(recStatusEl);
    recBox.appendChild(topR);
    recBox.appendChild(el('div', 'font-size:11px;color:var(--text-3);line-height:1.4;', '使用系统 GPS/网络定位每约 3 秒采点；锁屏或切后台会继续记录。'));
    const rRow = el('div', 'display:flex;flex-wrap:wrap;gap:4px;');
    recStartBtn = el('button', PRIMARY_BTN, '开始记录'); recStartBtn.type = 'button'; recStartBtn.setAttribute('data-gpx-rec-start', '1');
    recStopBtn = el('button', BTN_CSS, '停止并保存'); recStopBtn.type = 'button'; recStopBtn.setAttribute('data-gpx-rec-stop', '1');
    recCancelBtn = el('button', BTN_CSS, '放弃'); recCancelBtn.type = 'button'; recCancelBtn.setAttribute('data-gpx-rec-cancel', '1');
    rRow.appendChild(recStartBtn); rRow.appendChild(recStopBtn); rRow.appendChild(recCancelBtn);
    recBox.appendChild(rRow);

    const paintRecState = (st) => {
      if (!recStatusEl) return;
      const active = !!(st && st.ok && st.recording);
      recStatusEl.textContent = active ? `记录中：${st.pointCount || 0} 点` : '未在记录';
      if (recStartBtn) recStartBtn.disabled = active;
      if (recStopBtn) recStopBtn.disabled = !active;
      if (recCancelBtn) recCancelBtn.disabled = !active;
    };
    const pollRec = async () => {
      if (disposed || recPolling) return;
      recPolling = true;
      try { paintRecState(await getNativeRecorderStatus()); } finally { recPolling = false; }
    };
    recStartBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      startTrackRecording({ minIntervalMs: 3000, minDistanceM: 3 }).then(async (r) => {
        if (!r.ok) { setStatus(r.message || '无法开始原生记录'); return; }
        setStatus('已开始原生持续定位记录（切后台继续采点，底部常驻通知可点回地图）');
        await pollRec();
      });
    });
    recCancelBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      cancelTrackRecording().then(async (r) => {
        setStatus(r.ok ? '已放弃本次未保存的原生记录' : (r.message || '放弃记录失败'));
        await pollRec();
      });
    });
    recStopBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!store) { setStatus('本机轨迹库尚未就绪，请稍等一秒再点停止保存'); return; }
      (async () => {
        try {
          let tz = 'UTC';
          try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { tz = 'UTC'; }
          const d = new Date();
          const title = `跑步记录 ${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          const id = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'nrec_' + Date.now().toString(36);
          const r = await stopTrackRecording({ id, title, activity: 'run', createdAtMs: Date.now(), timeZone: tz });
          await pollRec();
          if (!r.ok) { setStatus(r.message || '本次记录未生成轨迹'); return; }
          const s = r.session;
          const fp = await computeTrackFingerprint(s);
          const dupLocal = await store.findByFingerprint(fp);
          if (!dupLocal) {
            await store.put(s, fp); // 主库事务落行；成员自动同事务入 Outbox（不再因 sync 门面未就绪退化为纯本地）
            mapViewSessions.set(s.id, s);
            layer.upsertSession(viewOf(s));
            layer.focusSession(s.id);
          }
          let cloudMsg = '';
          if (isMember) {
            cloudMsg = '，已加入云端同步队列';
            if (sync) sync.syncNow().then(() => refreshSavedView()).catch(() => {});
          }
          await refreshSavedView();
          setStatus(`已保存原生跑步轨迹：${(s.summary.distanceM / 1000).toFixed(2)} km · ${s.segments.length} 段${cloudMsg}`);
        } catch (err) {
          setStatus('保存原生轨迹失败：' + (err && err.message || err));
        }
      })();
    });
    pollRec();
    recTimer = setInterval(pollRec, 2000);
  }
  root.appendChild(recBox);
  // ---- 隐私区折叠面板 ----
  const zoneDetails = el('details', 'border:1px solid var(--border);border-radius:7px;padding:5px 7px;background:var(--surface-sunken);');
  zoneDetails.setAttribute('data-gpx-privacy-panel', '1');
  const summaryLabel = el('summary', 'cursor:pointer;font-size:12px;font-weight:700;', '');
  summaryLabel.setAttribute('data-gpx-zone-summary', '1');
  zoneDetails.appendChild(summaryLabel);

  zoneDetails.appendChild(el('div', 'font-size:11px;color:var(--text-2);line-height:1.45;margin:5px 0;',
    '先把地图中心移到住址/公司，再点下方添加。导出 GPX 和 GeoJSON 始终剔除区内点与路点；原始轨迹不改动。隐私区仅存在本机此身份分区。'));

  const addRow = el('div', 'display:flex;flex-wrap:wrap;gap:4px;align-items:center;');
  const nameInput = el('input', 'width:92px;font-size:12px;padding:3px;');
  nameInput.type = 'text'; nameInput.placeholder = '名称（如 家）'; nameInput.value = '';
  nameInput.setAttribute('data-gpx-zone-name', '1');
  const radiusInput = el('input', 'width:66px;font-size:12px;padding:3px;');
  radiusInput.type = 'number'; radiusInput.min = '20'; radiusInput.max = '20000'; radiusInput.value = '300';
  radiusInput.setAttribute('data-gpx-zone-radius', '1');
  const addZoneBtn = el('button', BTN_CSS, '以地图中心添加');
  addZoneBtn.type = 'button';
  addZoneBtn.setAttribute('data-gpx-zone-add', '1');
  addRow.appendChild(nameInput); addRow.appendChild(radiusInput);
  addRow.appendChild(el('span', 'font-size:11px;color:var(--text-3);', '米'));
  addRow.appendChild(addZoneBtn);
  zoneDetails.appendChild(addRow);

  const zoneListEl = el('div', 'display:flex;flex-direction:column;gap:4px;margin-top:5px;');
  zoneListEl.setAttribute('data-gpx-zone-list', '1');
  zoneDetails.appendChild(zoneListEl);

  const prevToggleLabel = el('label', 'display:flex;align-items:center;gap:5px;margin-top:6px;font-size:11px;color:var(--text-2);cursor:pointer;', '');
  const prevToggle = el('input', '', '');
  prevToggle.type = 'checkbox'; prevToggle.checked = true;
  prevToggle.setAttribute('data-gpx-privacy-map-toggle', '1');
  prevToggleLabel.appendChild(prevToggle);
  prevToggleLabel.appendChild(document.createTextNode('在地图预览与回放中显示裁剪断口（导出始终裁剪）'));
  zoneDetails.appendChild(prevToggleLabel);
  root.appendChild(zoneDetails);

  const previewWrap = el('div', 'display:flex;flex-direction:column;gap:6px;');
  root.appendChild(previewWrap);

  const savedTitle = el('div', 'font-weight:700;font-size:12px;margin-top:4px;border-top:1px solid var(--border);padding-top:7px;', '本机轨迹库');
  root.appendChild(savedTitle);
  const summaryEl = el('div', 'font-size:11px;color:var(--text-2);line-height:1.5;', '读取本机库中…');
  summaryEl.setAttribute('data-gpx-summary', '1');
  root.appendChild(summaryEl);
  const savedWrap = el('div', 'display:flex;flex-direction:column;gap:5px;');
  root.appendChild(savedWrap);
  let syncBtn = null;
  if (isMember) {
    const syncRow = el('div', 'display:flex;align-items:center;gap:6px;');
    syncBtn = el('button', BTN_CSS, '同步云端');
    syncBtn.type = 'button';
    syncBtn.setAttribute('data-gpx-sync-now', '1');
    syncRow.appendChild(syncBtn);
    syncRow.appendChild(el('span', 'font-size:11px;color:var(--text-3);', '上传本机未同步轨迹，并拉取云端其它设备的新轨迹'));
    root.insertBefore(syncRow, savedWrap);
  }

  host.innerHTML = '';
  host.appendChild(root);

  // ---- 图层与状态 ----
  const layer = createTrackLayerPlugin({ LRef, map });
  const zoneCircleGroup = LRef.layerGroup().addTo(map);
  const zoneColor = getComputedStyle(document.documentElement).getPropertyValue('--track-privacy').trim();
  const previews = new Map();
  const mapViewSessions = new Map(); // 放到地图上的会话 id → 原始 session（渲染时按开关套隐私视图）
  let activeReplay = null;
  const setStatus = (msg) => { statusEl.textContent = msg; };

  const viewOf = (s) => (privacyPreviewOnMap ? sessionWithPrivacyView(s, zones) : s);
  const exportZones = () => zones; // 导出安全默认：始终裁剪

  function refreshMapOverlays() {
    zoneCircleGroup.clearLayers();
    for (const z of zones) {
      zoneCircleGroup.addLayer(LRef.circle([z.lat, z.lon], {
        radius: z.radiusM, color: zoneColor, weight: 1.5, dashArray: '4 5', fillOpacity: 0.1, interactive: false,
      }));
    }
    for (const [id, s] of mapViewSessions) {
      layer.upsertSession(viewOf(s));
    }
    summaryLabel.textContent = `隐私区（已设 ${zones.length} 个）`;
    zoneListEl.innerHTML = '';
    for (const z of zones) {
      const row = el('div', 'display:flex;align-items:center;justify-content:space-between;gap:5px;font-size:11px;');
      row.setAttribute('data-gpx-zone-row', z.id);
      row.appendChild(el('span', 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', `${z.name}（半径 ${z.radiusM}m）`));
      const btns = el('div', 'display:flex;gap:4px;flex-shrink:0;');
      const mk = (t, fn) => { const b = el('button', BTN_CSS, t); b.type = 'button'; b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); }); btns.appendChild(b); };
      mk('中心定位', () => map.setView([z.lat, z.lon], Math.max(map.getZoom(), 15)));
      mk('删除', () => { zones = zones.filter((x) => x.id !== z.id); persistZones(); });
      row.appendChild(btns);
      zoneListEl.appendChild(row);
    }
  }

  function persistZones() {
    try { localStorage.setItem(zoneStorageKey, JSON.stringify({ version: 1, zones })); } catch { setStatus('本机存储写入失败，隐私区仅本次页面有效'); }
    refreshMapOverlays();
  }

  addZoneBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const c = map.getCenter();
    const r = Number(radiusInput.value);
    const z = sanitizePrivacyZones([{ id: `pz_${Date.now().toString(36)}`, name: nameInput.value || '隐私区', lat: c.lat, lon: c.lng, radiusM: r }])[0];
    if (!z) { setStatus(`添加失败：半径需在 20–20000 米之间（当前输入 ${radiusInput.value}）`); return; }
    zones = sanitizePrivacyZones([...zones, z]);
    nameInput.value = '';
    persistZones();
    setStatus(`已添加隐私区「${z.name}」并保存在本机；导出将自动裁剪该区域（原始轨迹不变）。`);
  });

  prevToggle.addEventListener('change', (ev) => {
    ev.stopPropagation();
    privacyPreviewOnMap = prevToggle.checked;
    refreshMapOverlays();
    setStatus(privacyPreviewOnMap ? '地图预览已显示隐私区裁剪效果（导出仍会裁剪）' : '地图预览暂时显示完整原始轨迹；导出仍会安全裁剪隐私区');
  });

  function startReplay(s) {
    if (activeReplay) { activeReplay.destroy(); activeReplay = null; }
    mapViewSessions.set(s.id, s);
    layer.upsertSession(viewOf(s));
    activeReplay = mountReplayBar({ map, LRef, session: viewOf(s), onClose: () => { activeReplay = null; } });
    setStatus(`正在回放「${s.title}」（可拖动进度条、切换倍速或勾选跳过停留）`);
  }

  const exportGpxFor = async (s) => {
    const out = exportSessionToGpx(s, { zones: exportZones() });
    await download(`${safeFileStem(s.title)}.gpx`, out.gpx, 'application/gpx+xml');
    setStatus(`已导出 GPX（实测段 ${out.stats.exportedSegments} 个；隐私区剔除 ${out.stats.removedPrivacyPoints} 点/碎片 ${out.stats.droppedPrivacyFragments} 段；合成段 ${out.stats.skippedSyntheticSegments} 个未混入）`);
  };
  const exportGeoFor = async (s) => {
    const out = exportSessionToGeoJSON(s, { zones: exportZones() });
    await download(`${safeFileStem(s.title)}.geojson`, JSON.stringify(out.geojson, null, 2), 'application/geo+json');
    setStatus(`已导出 GeoJSON（线段 ${out.stats.exportedSegments} 条（未导出合成段 ${out.stats.skippedSyntheticSegments} 条）；隐私区剔除 ${out.stats.removedPrivacyPoints} 点）`);
  };

  const fullShareUrl = (path) => (path.startsWith('http') ? path : window.location.origin + path);
  async function copyShareLink(url, inputEl) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(url); return true; } } catch { /* 走选中兜底 */ }
    try { if (inputEl) { inputEl.focus(); inputEl.select(); return document.execCommand('copy'); } } catch { /* 忽略 */ }
    return false;
  }

  function renderShareBox(container, s) {
    if (!isMember || !shareApi) return;
    const list = sharesBySource.get(s.id) || [];
    if (!list.length) return;
    const box = el('div', 'display:flex;flex-direction:column;gap:4px;border-top:1px dashed var(--border);padding-top:4px;');
    box.setAttribute('data-gpx-share-box', s.id);
    for (const item of list.slice(0, 3)) {
      const url = fullShareUrl('/s/' + encodeURIComponent(item.token));
      const inp = el('input', 'width:100%;box-sizing:border-box;font-size:11px;padding:3px;border:1px solid var(--border);border-radius:4px;background:var(--surface-sunken);color:var(--text-2);');
      inp.type = 'text'; inp.readOnly = true; inp.value = url;
      inp.setAttribute('data-gpx-share-url', item.token);
      box.appendChild(inp);
      const r = el('div', 'display:flex;flex-wrap:wrap;gap:4px;align-items:center;');
      const bStyle = 'font-size:11px;padding:2px 6px;border:1px solid var(--border);border-radius:5px;background:var(--surface);color:var(--text-1);cursor:pointer;';
      const bCopy = el('button', bStyle, '复制链接');
      bCopy.type = 'button'; bCopy.setAttribute('data-gpx-share-copy', item.token);
      bCopy.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const ok = await copyShareLink(url, inp);
        setStatus(ok ? `已复制「${s.title}」的只读分享链接，任何拿到链接的游客都能查看这份脱敏快照` : '自动复制受限，链接已选中，请手动 Ctrl+C 复制');
      });
      const bOpen = el('button', bStyle, '打开预览');
      bOpen.type = 'button';
      bOpen.addEventListener('click', (ev) => { ev.stopPropagation(); window.open(url, '_blank', 'noopener'); });
      const bRevoke = el('button', bStyle, '撤销');
      bRevoke.type = 'button'; bRevoke.setAttribute('data-gpx-share-revoke', item.token);
      bRevoke.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        try {
          await shareApi.revokeShare(item.token);
          sharesBySource.set(s.id, (sharesBySource.get(s.id) || []).filter((x) => x.token !== item.token));
          await refreshSavedView();
          setStatus('已撤销该分享链接，外部再打开将立即显示已失效');
        } catch (e) { setStatus('撤销失败：' + (e && e.message || e)); }
      });
      r.appendChild(bCopy); r.appendChild(bOpen); r.appendChild(bRevoke);
      r.appendChild(el('span', 'font-size:11px;color:var(--text-3);', `${(item.distanceM / 1000).toFixed(2)} km 快照`));
      box.appendChild(r);
    }
    container.appendChild(box);
  }

  async function refreshSavedView() {
    if (!store || disposed) return;
    const sessions = (await store.listSessions()).filter((s) => s && s.schemaVersion);
    savedWrap.innerHTML = '';

    const offsetMin = -new Date().getTimezoneOffset();
    const ds = dailyActivitySummary(sessions, { utcOffsetMinutes: offsetMin });
    const todayKey = dayKeyFromMs(Date.now(), offsetMin);
    const streak = computeStreak(ds.activeDateKeys, { todayKey });
    const totalKm = Object.values(ds.days).reduce((sum, d) => sum + d.distanceM, 0) / 1000;
    summaryEl.textContent = (store.degraded ? '注意：本机数据库不可用，当前仅保存在内存（刷新即丢）！' : '已持久保存在本机')
      + ` · 共 ${sessions.length} 条，计时里程 ${totalKm.toFixed(2)} km · 当前连续 ${streak.currentStreakDays} 天（最长 ${streak.longestStreakDays} 天）`
      + (ds.undatedDistanceM > 1 ? `（另有 ${(ds.undatedDistanceM / 1000).toFixed(2)} km 无日期路线未计入跑步里程）` : '');
    if (store.degraded) summaryEl.style.color = 'var(--warning-ink)';

    for (const s of [...sessions].reverse().slice(0, 20)) {
      const card = el('div', 'border:1px solid var(--border);border-radius:7px;padding:6px;display:flex;flex-direction:column;gap:4px;');
      card.setAttribute('data-gpx-saved-id', s.id);
      const dateStr = s.startMs ? new Date(s.startMs).toLocaleDateString() : '无日期';
      card.appendChild(el('div', 'font-weight:700;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', s.title));
      if (isMember) {
        const metaSync = sync ? sync.getSyncMeta(s.id) : null;
        const synced = !!(metaSync && metaSync.pointCount === s.summary.pointCount);
        const badge = el('div', 'font-size:11px;color:' + (synced ? 'var(--text-3)' : 'var(--warning-ink)'), synced ? '云端私有库已同步' : '待同步到云端');
        badge.setAttribute('data-gpx-cloud-badge', synced ? 'synced' : 'pending');
        card.appendChild(badge);
      }
      card.appendChild(el('div', 'font-size:11px;color:var(--text-2);', `${dateStr} · ${(s.summary.distanceM / 1000).toFixed(2)} km · ${s.summary.segmentCount} 段`));
      const row = el('div', 'display:flex;flex-wrap:wrap;gap:4px;');
      const mkBtn = (label, fn) => {
        const b = el('button', BTN_CSS, label);
        b.type = 'button';
        b.addEventListener('click', (ev) => { ev.stopPropagation(); Promise.resolve(fn()).catch((e) => setStatus('操作失败：' + (e && e.message || e))); });
        row.appendChild(b);
     
        return b;
      };
      mkBtn('定位', () => { mapViewSessions.set(s.id, s); layer.upsertSession(viewOf(s)); layer.focusSession(s.id); });
      mkBtn('回放', () => startReplay(s));
      mkBtn('导GPX', () => exportGpxFor(s));
      mkBtn('删除', async () => {
        // 统一主库事务删除：成员同事务写 Outbox 删除墓碑（重启/离线/门面未就绪均不丢、绝不退化成无删除同步），游客纯本机删除
        await store.deleteSession(s.id);
        if (isMember && sync) sync.syncNow().then(() => refreshSavedView()).catch(() => {});
        await refreshSavedView();
        setStatus(isMember
          ? `已删除本机轨迹「${s.title}」；删除任务已入统一同步队列（在线即同步、离线联网后自动同步到云端回收区）`
          : `已删除本机轨迹「${s.title}」（游客数据仅在本机）`);
      });
      if (isMember) {
        const shBtn = mkBtn('分享快照', async () => {
          if (!shareApi) return;
          const draft = buildShareDraft(s, zones);
          if (!draft.shareable) { setStatus('隐私区裁剪后已没有剩余轨迹段，无法生成有效分享快照'); return; }
          setStatus('正在确认云端来源轨迹并生成脱敏分享快照…');
          try {
            let sourceSessionId = draft.sourceSessionId;
            if (sync) {
              const pr = await sync.pushSession(s);
              if (pr.status === 'duplicate-fingerprint' && pr.existingSessionId) sourceSessionId = pr.existingSessionId;
            }
            const res = await shareApi.createShare({ kind: 'track', expiresInDays: null, sourceSessionId, title: draft.title, activity: draft.activity, timeZone: draft.timeZone, segments: draft.segments });
            const item = { ...res.share, sourceSessionId };
            const prev = (sharesBySource.get(s.id) || []).filter((x) => x.token !== item.token);
            sharesBySource.set(s.id, [item, ...prev]);
            await refreshSavedView();
            setStatus(draft.removedByPrivacyCount > 0
              ? `已生成只读分享快照（按隐私区剔除 ${draft.removedByPrivacyCount} 个原始点，且不含航点/账号信息），复制链接即可分享`
              : '已生成只读分享快照（不含航点与账号信息），复制链接即可分享给游客查看');
          } catch (err) {
            setStatus('生成分享快照失败：' + (err && err.message || err) + '（断网或来源未上云时请先点「同步云端」）');
          }
        });
        shBtn.setAttribute('data-gpx-share-btn', s.id);
      }
      card.appendChild(row);
      renderShareBox(card, s);
      savedWrap.appendChild(card);
    }
  }

  function renderPreviews() {
    previewWrap.innerHTML = '';
    for (const [key, item] of previews) {
      const { session: s, report: r, dup } = item;
      const card = el('div', 'border:1px solid var(--border);border-radius:7px;padding:7px;background:var(--surface-sunken);display:flex;flex-direction:column;gap:4px;');
      card.setAttribute('data-gpx-preview-card', key);
      card.appendChild(el('div', 'font-weight:700;font-size:12px;', s.title));
      card.appendChild(el('div', 'font-size:11px;color:var(--text-2);',
        `里程 ${(s.summary.distanceM / 1000).toFixed(2)} km · 配速 ${formatPaceMinSec(s.summary.paceSecPerKm)} · 爬升 ${s.summary.elevationGainM} m`));
      card.appendChild(el('div', 'font-size:11px;color:var(--text-2);line-height:1.4;',
        `段内点数账：原始 ${r.inputSegmentPoints} = 保留 ${r.keptSegmentPoints} + 精度剔 ${r.droppedAccuracyPoints} + 漂移剔 ${r.droppedSpikePoints} + 碎片 ${r.droppedShortPoints}；断段 ${r.breakCount} 处`
        + (r.skippedInvalidCoordPoints ? `；越界坐标另剔 ${r.skippedInvalidCoordPoints} 点` : '')));
      if (s.timeKind !== 'timed') card.appendChild(el('div', 'font-size:11px;color:var(--text-3);', '含无时间几何段：可算里程与长度，不虚构配速与停留。'));
      if (dup) card.appendChild(el('div', 'font-size:11px;color:var(--warning-ink);', '本机库已存在相同观测轨迹，重复保存不会重复计数。'));

      const row = el('div', 'display:flex;flex-wrap:wrap;gap:4px;margin-top:2px;');
      const addBtn = (label, fn, primary = false) => {
        const b = el('button', primary ? PRIMARY_BTN : BTN_CSS, label);
        b.type = 'button';
        b.addEventListener('click', (ev) => { ev.stopPropagation(); Promise.resolve(fn()).catch((e) => setStatus('操作失败：' + (e && e.message || e))); });
        row.appendChild(b);
        return b;
      };
      addBtn('预览定位', () => { mapViewSessions.set(s.id, s); layer.upsertSession(viewOf(s)); layer.focusSession(s.id); setStatus(`已在地图预览「${s.title}」`); }, true);
      addBtn('回放', () => startReplay(s)).setAttribute('data-gpx-replay-btn', key);
      const saveBtn = addBtn(dup ? '已在本机库' : (isMember ? '保存并同步' : '保存到本机'), async () => {
        if (!store) return;
        const freshFp = await computeTrackFingerprint(s);
        const existedLocal = await store.findByFingerprint(freshFp);
        if (!existedLocal) await store.put(s, freshFp); // 主库事务落行；成员同事务入 Outbox
        item.dup = true;
        mapViewSessions.set(s.id, s);
        layer.upsertSession(viewOf(s));
        layer.focusSession(s.id);
        renderPreviews();
        if (!isMember) {
          await refreshSavedView();
          setStatus(existedLocal ? '检测到相同轨迹已在本机库，未重复写入' : `已保存到本机轨迹库：「${s.title}」（游客数据仅在本机）`);
          return;
        }
        setStatus(`已保存本机：「${s.title}」，正在通过统一同步队列推送云端私有库…`);
        try {
          // sync 门面未就绪时主库 Outbox 已有队列项，后台拉门面立即触发一次同步即可；绝不因门面未加载而丢同步
          const facade = sync || await getTrackSyncFacade();
          if (!sync && facade) sync = facade;
          const r = facade ? await facade.syncNow() : { offline: true };
          await refreshSavedView();
          const mStore = store.mainStore || store;
          const canonicalLocal = await store.findByFingerprint(freshFp).catch(() => null);
          const recAfter = canonicalLocal && mStore.getTrackRecord ? await mStore.getTrackRecord(canonicalLocal.id).catch(() => null) : null;
          const syncedNow = !!(recAfter && Number(recAfter.serverRevision) > 0);
          if (syncedNow) setStatus(`已保存并同步到云端私有库：「${s.title}」（云端仅存私有块，隐私区导出规则不变）`);
          else setStatus(`已保存本机并保留在统一同步队列（${r.offline ? '当前离线' : '部分数据待续传'}），联网后自动补传，也可点「同步云端」立即重试`);
        } catch (err) {
          await refreshSavedView();
          setStatus(`已保存本机并加入同步队列；云端暂不可达（${err && err.message || err}），联网后自动补传`);
        }
      });
      saveBtn.setAttribute('data-gpx-save', key);
      addBtn('导GPX', () => exportGpxFor(s));
      addBtn('导GeoJSON', () => exportGeoFor(s));
      card.appendChild(row);
      previewWrap.appendChild(card);
    }
  }

  fileInput.addEventListener('change', async () => {
    const files = [...(fileInput.files || [])];
    if (!files.length) return;
    let okCount = 0;
    for (const f of files) {
      try {
        setStatus(`正在本地解析 ${f.name}（${Math.round(f.size / 1024)} KB）…`);
        const text = await f.text();
        const id = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() : 't_' + Date.now().toString(36) + '_' + okCount;
        const { session, report } = sessionFromGpxText(text, { id, createdAtMs: Date.now(), activity: 'run' });
        if (!report.pointConservationOk) throw new Error('点数守恒校验未通过');
        const fingerprint = await computeTrackFingerprint(session);
        const dup = store ? !!(await store.findByFingerprint(fingerprint)) : false;
        previews.set(id, { session, report, fingerprint, dup });
        mapViewSessions.set(id, session);
        layer.upsertSession(viewOf(session));
        okCount++;
      } catch (e) {
        setStatus(`「${f.name}」导入失败：${e && e.message || e}`);
      }
    }
    renderPreviews();
    if (okCount) {
      setStatus(`完成 ${okCount} 个 GPX 的本地解析与清洗预览（未上传任何数据）。可保存、回放或设置隐私区后导出。`);
      const keys = [...previews.keys()];
      layer.focusSession(keys[keys.length - 1]);
      fileInput.value = '';
    }
  });

  refreshMapOverlays();
  const runManualSync = async () => {
    if (!sync) return;
    setStatus('正在与云端私有轨迹库同步…');
    try {
      const r = await sync.syncNow();
      await refreshSavedView();
      if (r.offline) setStatus('当前网络不可达：本机数据完整保留，联网后再次点「同步云端」即可续传（同一块原字节重传不会重复）');
      else setStatus(`云端同步完成：新拉取 ${r.pulled} 条到本机，已处理 ${r.pushed.length} 条本机轨迹`);
    } catch (e) {
      setStatus('同步未完成：' + (e && e.message || e) + '（本机数据不受影响）');
    }
  };
  if (syncBtn) syncBtn.addEventListener('click', (ev) => { ev.stopPropagation(); runManualSync(); });

  openLocalTrackStore({ userId }).then(async (s) => {
    if (disposed) return;
    store = s;
    if (isMember) sync = await getTrackSyncFacade();
    if (isMember && shareApi) {
      shareApi.listShares().then((r) => {
        if (disposed) return;
        for (const sh of r.shares || []) {
          const srcKey = sh.sourceSessionId || sh.sourceRef; // 统一 SharePack 列表字段为 sourceRef
          if (!srcKey) continue;
          const arr = sharesBySource.get(srcKey) || [];
          if (!arr.some((x) => x.token === sh.token)) arr.push(sh);
          sharesBySource.set(srcKey, arr);
        }
        refreshSavedView();
      }).catch(() => {});
    }
    if (s.degraded) setStatus('本机 IndexedDB 不可用：轨迹仅保留在当前页面内存中，关闭或刷新会丢失。');
    await refreshSavedView();
    if (isMember && sync) {
      // 后台静默首次同步（成员跨设备补拉 + 本机存量上云），不打断用户操作
      sync.syncNow().then(async (r) => {
        if (disposed) return;
        await refreshSavedView();
        if (r.pulled > 0) setStatus(`已从你的云端私有库补拉 ${r.pulled} 条轨迹到本机（原始多段边界已还原）`);
      }).catch(() => {});
    }
  }).catch((e) => setStatus('本机库打开异常：' + (e && e.message || e)));

  return {
    getLayerStats: () => layer.stats(),
    setLayerVisible: (on) => {
      const v = !!on;
      layer.setVisible(v);
      if (v && !map.hasLayer(zoneCircleGroup)) map.addLayer(zoneCircleGroup);
      else if (!v && map.hasLayer(zoneCircleGroup)) map.removeLayer(zoneCircleGroup);
    },
    destroy: () => {
      disposed = true;
      if (recTimer) { clearInterval(recTimer); recTimer = null; }
      if (activeReplay) { activeReplay.destroy(); activeReplay = null; }
      map.removeLayer(zoneCircleGroup);
      layer.destroy();
      root.remove();
    },
  };
}
