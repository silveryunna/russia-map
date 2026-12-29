// 公开轨迹只读分享快照查看器（按 ?trackShare=<token> 懒加载，不占地图首屏包；游客无需登录可看，全程只读）
// 安全边界：数据源仅为服务端清洗后的脱敏快照（无航点、无隐私区坐标、无 owner 身份），渲染走纯 DOM textContent 防 XSS。
import { createTrackSession } from '../../../domain/track/model.js';
import { exportSessionToGpx } from '../../../domain/track/export.js';
import { createTrackShareApi } from '../../../client/api/modules/track-shares.js';
import { download } from '../../../shared/download.js';
import { createTrackLayerPlugin } from './track-layer.js';

const BTN = 'font-size:12px;padding:4px 9px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text-1);cursor:pointer;';
const PRIMARY = 'font-size:12px;padding:4px 9px;border:0;border-radius:6px;background:var(--accent);color:var(--surface);cursor:pointer;';

export function mountTrackShareViewer({ map, LRef, token, api = createTrackShareApi() } = {}) {
  if (!map || !LRef || !token) return { destroy: () => {} };
  const layer = createTrackLayerPlugin({ LRef, map });
  const host = document.createElement('div');
  host.setAttribute('data-share-viewer', '1');
  host.style.cssText = 'position:absolute;top:12px;left:50%;transform:translateX(-50%);z-index:700;width:360px;max-width:calc(100vw - 32px);background:var(--surface);color:var(--text-1);border:1px solid var(--border);border-radius:10px;box-shadow:var(--e2);padding:10px 12px;font:12px system-ui;';
  map.getContainer().appendChild(host);
  let currentSession = null;
  let destroyed = false;

  const renderShell = (statusText, bodyBuilder) => {
    host.innerHTML = '';
    host.setAttribute('data-share-status', statusText);
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;';
    const title = document.createElement('div');
    title.style.cssText = 'font-weight:700;font-size:13px;';
    title.setAttribute('data-share-title', '1');
    title.textContent = statusText === 'ready' && currentSession ? currentSession.title : '轨迹分享快照';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.style.cssText = BTN;
    closeBtn.textContent = '关闭';
    closeBtn.setAttribute('data-share-close', '1');
    closeBtn.addEventListener('click', () => destroy());
    head.appendChild(title);
    head.appendChild(closeBtn);
    host.appendChild(head);

    const note = document.createElement('div');
    note.style.cssText = 'font-size:11px;color:var(--text-2);margin-top:4px;line-height:1.45;';
    note.textContent = '只读分享 · 内容由分享者按当时隐私设置裁剪，不含住址隐私区坐标、航点与账号信息';
    host.appendChild(note);

    const body = document.createElement('div');
    body.style.cssText = 'margin-top:6px;font-size:12px;';
    if (bodyBuilder) bodyBuilder(body);
    host.appendChild(body);
  };

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    try { layer.destroy(); } catch { /* 图层已清理 */ }
    host.remove();
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('trackShare');
      window.history.replaceState({}, '', u.pathname + u.search + u.hash);
    } catch { /* 忽略地址栏改写失败 */ }
  };

  renderShell('loading', (body) => { body.textContent = '正在读取分享快照…'; });

  api.getPublicShare(token).then(({ share }) => {
    if (destroyed) return;
    currentSession = createTrackSession({
      id: 'share_' + String(token).slice(0, 16),
      title: share.title || '轨迹快照',
      activity: share.activity || 'unknown',
      source: 'gpx',
      visibility: 'private',
      timeZone: share.timeZone || 'UTC',
      segments: share.segments || [],
      waypoints: [],
      createdAtMs: share.createdAtMs,
    });
    layer.upsertSession(currentSession);
    try { layer.focusSession(currentSession.id); } catch { /* 视野聚焦失败不阻断 */ }

    renderShell('ready', (body) => {
      const km = (currentSession.summary.distanceM / 1000).toFixed(2);
      const info = document.createElement('div');
      info.setAttribute('data-share-summary', '1');
      info.textContent = `里程 ${km} km · ${currentSession.segments.length} 段 · ${currentSession.summary.pointCount} 个轨迹点`;
      body.appendChild(info);
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:6px;margin-top:8px;';
      const expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.style.cssText = PRIMARY;
      expBtn.textContent = '导出脱敏 GPX';
      expBtn.setAttribute('data-share-export', '1');
      expBtn.addEventListener('click', async () => {
        try {
          const out = exportSessionToGpx(currentSession, { zones: [] });
          await download('shared-track.gpx', out.gpx, 'application/gpx+xml');
        } catch (e) {
          info.textContent = '导出失败：' + (e && e.message || e);
        }
      });
      row.appendChild(expBtn);
      body.appendChild(row);
    });
  }).catch((e) => {
    if (destroyed) return;
    renderShell('error', (body) => {
      const msg = document.createElement('div');
      msg.setAttribute('data-share-error', '1');
      msg.style.color = 'var(--warning-ink)';
      msg.textContent = (e && e.status === 404) ? '该分享链接不存在或已被分享者撤销。' : ('读取失败：' + (e && e.message || e));
      body.appendChild(msg);
    });
  });

  return { destroy };
}
