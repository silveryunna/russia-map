// /s/:token SharePack 只读分享页（行程 / 轨迹 / 笔记心得 统一快照查看器；游客无需登录可看，全程只读）
// 安全：所有用户/快照文本一律 textContent 或安全 renderMarkdown（白名单 HTML）；地图 tooltip 用 HTMLElement textContent 防 XSS；
// 数据只来自公开快照接口 /api/v1/public/share-packs/:token（快照已内嵌行程白名单骨架与最小点位几何，不拉任何私有接口）。
import '../shared/base.css';
import 'leaflet/dist/leaflet.css';
import { registerSW } from '../shared/sw-register.js';
import { renderIcpFooter } from '../shared/icp-footer.js';
import { renderMarkdown } from '../domain/markdown.js';
import { createSharePackApi } from '../client/api/modules/share-packs.js';

const KIND_LABEL = { trip: '行程只读快照', track: '轨迹只读快照', note: '心得/笔记只读快照' };

function el(tag, css = '', text) {
  const node = document.createElement(tag);
  if (css) node.style.cssText = css;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function resolveShareToken(loc = globalThis.location) {
  if (!loc) return '';
  const m = String(loc.pathname || '').match(/\/s\/([^/?#]+)/);
  if (m && m[1]) {
    try { return decodeURIComponent(m[1]); } catch { return m[1]; }
  }
  try {
    const q = new URLSearchParams(loc.search || '');
    return q.get('token') || q.get('t') || '';
  } catch { return ''; }
}

function fmtDateTime(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  try { return new Date(ms).toLocaleString('zh-CN', { hour12: false }); } catch { return ''; }
}

export function mountSharePackPage({ root = document.getElementById('sp-app'), token = resolveShareToken(), api = createSharePackApi(), importLeaflet = () => import('leaflet') } = {}) {
  if (!root) return { ready: Promise.resolve() };

  const renderErrorCard = (title, detail) => {
    root.innerHTML = '';
    const card = el('section', 'margin-top:32px;padding:26px 20px;border:1px solid var(--border-strong);border-radius:14px;background:var(--surface);color:var(--text-1);box-shadow:var(--e2)');
    card.appendChild(el('h1', 'margin:0 0 12px;font-size:20px;', title));
    card.appendChild(el('p', 'margin:0 0 14px;line-height:1.7;color:var(--muted);font-size:14px', detail));
    card.appendChild(el('p', 'margin:0 0 18px;line-height:1.7;color:var(--muted);font-size:13px', '提示：若您正在断网环境下打开，请先连接网络后再试；有效快照在联网时可以直接打开查看地图与日程。'));
    const link = el('a', 'display:inline-block;padding:10px 16px;border-radius:8px;background:var(--brand, var(--accent));color:var(--surface);text-decoration:none;font-weight:600', '前往牛马旅行地图首页');
    link.href = '/map.html';
    card.appendChild(link);
    root.appendChild(card);
  };

  const drawMap = async (container, drawFn) => {
    try {
      const mod = await importLeaflet();
      const L = mod && mod.default ? mod.default : mod;
      if (!L || !L.map || !container.isConnected) return;
      const map = L.map(container, { zoomControl: true, attributionControl: true }).setView([55.75, 37.61], 4);
      L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map);
      drawFn(L, map);
    } catch { /* 离线/瓦片不可用时不影响下方文字日程阅读 */ }
  };

  const renderTrip = (share) => {
    const trip = share.data?.trip || {};
    const places = share.data?.places || {};
    const frag = document.createDocumentFragment();
    const days = Array.isArray(trip.days) ? trip.days : [];
    const cities = Array.isArray(trip.cities) ? trip.cities.join(' → ') : '';
    frag.appendChild(el('p', 'margin:0 0 10px;color:var(--muted);font-size:13px;line-height:1.6',
      `${days.length} 天行程${cities ? ' · ' + cities : ''}${trip.startDate ? ` · ${trip.startDate} ~ ${trip.endDate || ''}` : ''}`));

    const mapBox = el('div', 'height:320px;width:100%;border-radius:10px;border:1px solid var(--border);margin:10px 0 16px;z-index:0');
    frag.appendChild(mapBox);

    days.forEach((day, di) => {
      const box = el('section', 'margin-top:12px;padding:12px 14px;border:1px solid var(--border);border-radius:10px;background:var(--surface)');
      box.appendChild(el('h3', 'margin:0 0 8px;font-size:15px', `第 ${day.index || di + 1} 天${day.date ? ' · ' + day.date : ''}${day.city ? ' · ' + day.city : ''}`));
      const items = (Array.isArray(day.items) ? day.items : []).filter((it) => it.type === 'visit' || it.placeNameSnapshot || it.refId);
      for (const it of items) {
        const pl = (it.refId && places[it.refId]) || null;
        const name = (pl && pl.name) || it.placeNameSnapshot || it.refId || '地点';
        const time = it.startLocal && it.endLocal ? `${it.startLocal}–${it.endLocal}` : (it.startLocal || '');
        const dur = Number.isInteger(it.estimatedDuration) ? ` · 约 ${it.estimatedDuration} 分钟` : '';
        box.appendChild(el('div', 'padding:5px 0;border-top:1px dashed var(--border);font-size:13px;color:var(--text-1)',
          `${time ? time + '  ' : ''}${name}${dur}`));
      }
      if (!items.length) box.appendChild(el('div', 'color:var(--muted);font-size:13px', '这一天暂未安排点位。'));
      frag.appendChild(box);
    });

    void drawMap(mapBox, (L, map) => {
      const allPts = [];
      for (const day of days) {
        const seq = [];
        for (const it of (Array.isArray(day.items) ? day.items : [])) {
          const pl = it.refId && places[it.refId];
          if (pl && Number.isFinite(pl.lat) && Number.isFinite(pl.lon)) seq.push([pl.lat, pl.lon, pl]);
        }
        if (seq.length >= 2) {
          L.polyline(seq.map((p) => [p[0], p[1]]), { weight: 3, opacity: 0.75, dashArray: '6 5' }).addTo(map);
        }
        for (const [lat, lon, pl] of seq) {
          allPts.push([lat, lon]);
          const tip = document.createElement('span');
          tip.textContent = pl.name; // HTMLElement 经 textContent 零 XSS
          L.circleMarker([lat, lon], { radius: 6, weight: 2 }).addTo(map).bindTooltip(tip);
        }
      }
      if (allPts.length === 1) map.setView(allPts[0], 13);
      else if (allPts.length > 1) map.fitBounds(L.latLngBounds(allPts).pad(0.15));
    });
    return frag;
  };

  const renderTrack = (share) => {
    const d = share.data || {};
    const segs = Array.isArray(d.segments) ? d.segments : [];
    const frag = document.createDocumentFragment();
    frag.appendChild(el('p', 'margin:0 0 10px;color:var(--muted);font-size:13px;line-height:1.6',
      `里程约 ${((Number(d.distanceM) || 0) / 1000).toFixed(2)} km · ${Number(d.pointCount) || 0} 个轨迹点 · ${segs.length} 段`));
    const mapBox = el('div', 'height:360px;width:100%;border-radius:10px;border:1px solid var(--border);margin:10px 0 14px;z-index:0');
    frag.appendChild(mapBox);
    frag.appendChild(el('p', 'color:var(--muted);font-size:12px;line-height:1.6', '脱敏说明：此轨迹快照由分享者按分享时隐私区设置裁剪，不含住址隐私区坐标、航点标记与账号身份。'));
    void drawMap(mapBox, (L, map) => {
      const all = [];
      for (const s of segs) {
        const pts = (s.points || []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)).map((p) => [p.lat, p.lon]);
        if (pts.length) L.polyline(pts, { weight: 4, opacity: 0.85 }).addTo(map);
        all.push(...pts);
      }
      if (all.length) map.fitBounds(L.latLngBounds(all).pad(0.1));
    });
    return frag;
  };

  const renderNote = (share) => {
    const d = share.data || {};
    const n = d.note || {};
    const frag = document.createDocumentFragment();
    const card = el('section', 'padding:16px;border:1px solid var(--border);border-radius:10px;background:var(--surface)');
    if (n.title) card.appendChild(el('h2', 'margin:0 0 10px;font-size:18px', n.title));
    if (d.place && d.place.name) card.appendChild(el('p', 'margin:0 0 10px;color:var(--muted);font-size:13px', `关联点位：${d.place.name}${d.place.city ? '（' + d.place.city + '）' : ''}`));
    const bodyBox = el('div', 'font-size:14px;line-height:1.7');
    bodyBox.innerHTML = renderMarkdown(n.body || ''); // 安全 markdown 渲染器（HTML 转义 + 链接白名单）
    card.appendChild(bodyBox);
    if (n.rating !== null && n.rating !== undefined) {
      card.appendChild(el('div', 'margin-top:10px;color:var(--muted);font-size:13px', `评分：${typeof n.rating === 'number' ? n.rating : JSON.stringify(n.rating)}`));
    }
    frag.appendChild(card);
    if (d.place && Number.isFinite(d.place.lat) && Number.isFinite(d.place.lon)) {
      const mapBox = el('div', 'height:260px;width:100%;border-radius:10px;border:1px solid var(--border);margin-top:12px;z-index:0');
      frag.appendChild(mapBox);
      void drawMap(mapBox, (L, map) => {
        const tip = document.createElement('span');
        tip.textContent = d.place.name;
        L.marker([d.place.lat, d.place.lon]).addTo(map).bindTooltip(tip);
        map.setView([d.place.lat, d.place.lon], 14);
      });
    }
    return frag;
  };

  const ready = (async () => {
    if (!token) {
      renderErrorCard('分享链接不完整或格式不正确', '这条链接没有携带有效的分享令牌（token）。请向分享者确认完整的 /s/ 开头分享链接后再打开。');
      return;
    }
    try {
      const { share } = await api.getPublicShare(token);
      root.innerHTML = '';
      const head = el('header', 'padding:16px 18px;border:1px solid var(--border);border-radius:12px;background:var(--surface);color:var(--text-1);margin-bottom:14px');
      head.appendChild(el('div', 'display:inline-block;font-size:12px;padding:3px 8px;border-radius:99px;border:1px solid var(--border-strong);color:var(--muted);margin-bottom:8px', KIND_LABEL[share.kind] || '只读分享快照'));
      head.appendChild(el('h1', 'margin:0 0 8px;font-size:21px;line-height:1.35', share.title || '分享快照'));
      const expText = share.expiresAtMs ? `有效期至 ${fmtDateTime(share.expiresAtMs)}` : '长期有效（分享者可随时撤销）';
      head.appendChild(el('div', 'font-size:12px;color:var(--muted);line-height:1.6', `${expText}${share.createdAtMs ? ' · 生成于 ' + fmtDateTime(share.createdAtMs) : ''} · 只读快照，不含账号与私人设置`));
      root.appendChild(head);

      const bodyWrap = el('div');
      if (share.kind === 'trip') bodyWrap.appendChild(renderTrip(share));
      else if (share.kind === 'track') bodyWrap.appendChild(renderTrack(share));
      else if (share.kind === 'note') bodyWrap.appendChild(renderNote(share));
      else bodyWrap.appendChild(el('p', 'color:var(--muted)', '未知的快照类型，无法展示详情。'));
      root.appendChild(bodyWrap);

      const foot = el('div', 'margin-top:20px;text-align:center');
      const link = el('a', 'font-size:13px;color:var(--text-2);text-decoration:underline', '打开牛马旅行互动地图 →');
      link.href = '/map.html';
      foot.appendChild(link);
      root.appendChild(foot);
      document.title = `${share.title || '分享快照'} · 牛马旅行`;
    } catch (e) {
      renderErrorCard('分享链接不存在、已撤销或已过期', `无法打开这条分享快照（${(e && e.message) || '请求失败'}）。可能是分享者已主动撤销链接、链接已超过有效期，或链接字符被截断。`);
    }
  })();

  return { ready };
}

registerSW();
void renderIcpFooter();
if (typeof document !== 'undefined') {
  if (typeof window !== 'undefined') window.__sharePackReady = false;
  const app = mountSharePackPage();
  // 测试可经 window.__sharePackReady === true 等待首屏快照渲染落定（布尔值而非 Promise）
  Promise.resolve(app.ready).finally(() => {
    if (typeof window !== 'undefined') window.__sharePackReady = true;
  });
}
