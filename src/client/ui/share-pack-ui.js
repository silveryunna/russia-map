// SharePack 分享生成与管理小工具（供行程页等页面挂载调用；纯 UI 薄壳，无独立同步/轮询轨）
// - 生成：显式点击才创建公开只读快照（SharePack token 链接），内容默认私有不因此改变，绝不自动公开；
// - 管理：列出本人 SharePack、复制链接、新窗口打开、撤销（撤销立即生效）。
import { createSharePackApi } from '../api/modules/share-packs.js';
import { readUser } from '../../shared/auth-session.js';

const KIND_LABEL = { trip: '行程', track: '轨迹', note: '心得/笔记' };

export async function copyTextSafe(text) {
  try {
    if (globalThis.navigator?.clipboard?.writeText) {
      await globalThis.navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* 降级 prompt */ }
  return false;
}

export function mountPlanShareBar({ doc = globalThis.document, api = createSharePackApi(), onToast, promptFn } = {}) {
  if (!doc || !doc.body || doc.getElementById('sp-share-bar')) return null;
  const toast = onToast || ((m) => { try { globalThis.alert?.(m); } catch { /* ignore */ } });
  const promptShow = promptFn || ((title, val) => globalThis.prompt?.(title, val));

  const bar = doc.createElement('div');
  bar.id = 'sp-share-bar';
  bar.style.cssText = 'position:fixed;left:var(--sp-3,12px);bottom:var(--sp-3,12px);z-index:880;display:flex;gap:var(--sp-2,6px);flex-wrap:wrap;max-width:calc(100vw - 24px)';
  const mkBtn = (label, primary) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = `min-height:34px;padding:var(--sp-1,4px) var(--sp-3,10px);border-radius:var(--r-pill,99px);border:1px solid var(--border-strong);background:${primary ? 'var(--brand, var(--accent))' : 'var(--surface)'};color:${primary ? 'var(--surface)' : 'var(--text-1)'};font-size:12px;cursor:pointer;box-shadow:var(--e2);`;
    return b;
  };
  const shareBtn = mkBtn('分享当前行程快照', true);
  shareBtn.id = 'sp-share-current-btn';
  const manageBtn = mkBtn('我的分享链接');
  manageBtn.id = 'sp-manage-shares-btn';
  bar.appendChild(shareBtn);
  bar.appendChild(manageBtn);
  doc.body.appendChild(bar);

  const ensureLogin = () => {
    if (!readUser()) {
      toast('请先登录团队账号后再生成或管理分享链接（前往「我的」页登录）。');
      return false;
    }
    return true;
  };

  const openModal = () => {
    if (!ensureLogin()) return;
    let overlay = doc.getElementById('sp-share-modal');
    if (overlay) overlay.remove();
    overlay = doc.createElement('div');
    overlay.id = 'sp-share-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;padding:16px';
    const box = doc.createElement('div');
    box.style.cssText = 'width:min(560px,100%);max-height:80vh;overflow:auto;background:var(--surface);color:var(--text-1);border:1px solid var(--border-strong);border-radius:12px;padding:16px';
    const head = doc.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px';
    const h = doc.createElement('b');
    h.textContent = '我的分享快照链接（SharePack）';
    const close = doc.createElement('button');
    close.type = 'button'; close.textContent = '关闭';
    close.style.cssText = 'min-height:32px;padding:2px 10px;border:1px solid var(--border);border-radius:6px;background:var(--surface);color:var(--text-1);cursor:pointer';
    close.onclick = () => overlay.remove();
    head.appendChild(h); head.appendChild(close);
    box.appendChild(head);
    const list = doc.createElement('div');
    list.textContent = '加载中…';
    box.appendChild(list);
    overlay.appendChild(box);
    overlay.addEventListener('click', (ev) => { if (ev.target === overlay) overlay.remove(); });
    doc.body.appendChild(overlay);

    const renderList = async () => {
      try {
        const { shares } = await api.listShares();
        list.innerHTML = '';
        if (!shares || !shares.length) {
          const p = doc.createElement('div');
          p.style.cssText = 'color:var(--muted);font-size:13px;padding:10px 0';
          p.textContent = '暂无有效分享链接。你可以在行程页生成「行程快照」，或在 GPX 工具箱对轨迹点「分享快照」。';
          list.appendChild(p);
          return;
        }
        for (const s of shares) {
          const row = doc.createElement('div');
          row.style.cssText = 'border-top:1px solid var(--border);padding:10px 0;font-size:13px';
          const title = doc.createElement('div');
          title.style.cssText = 'font-weight:600;margin-bottom:4px';
          title.textContent = `[${KIND_LABEL[s.kind] || s.kind}] ${s.title || '分享快照'}`;
          const meta = doc.createElement('div');
          meta.style.cssText = 'color:var(--muted);font-size:12px;margin-bottom:6px';
          meta.textContent = (s.expiresAtMs ? `有效期至 ${new Date(s.expiresAtMs).toLocaleDateString('zh-CN')}` : '长期有效') + ` · 创建于 ${new Date(s.createdAtMs).toLocaleDateString('zh-CN')}`;
          const ops = doc.createElement('div');
          ops.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
          const mkOp = (txt, fn) => {
            const b = doc.createElement('button');
            b.type = 'button'; b.textContent = txt;
            b.style.cssText = 'min-height:30px;padding:2px 10px;border:1px solid var(--border-strong);border-radius:6px;background:var(--surface);color:var(--text-1);cursor:pointer;font-size:12px';
            b.onclick = fn;
            return b;
          };
          const fullUrl = (globalThis.location?.origin || '') + `/s/${encodeURIComponent(s.token)}`;
          ops.appendChild(mkOp('复制链接', async () => { await copyTextSafe(fullUrl); toast('分享链接已复制'); }));
          ops.appendChild(mkOp('打开查看', () => { globalThis.open?.(fullUrl, '_blank', 'noopener'); }));
          ops.appendChild(mkOp('撤销链接', async () => {
            if (!globalThis.confirm('撤销后该分享链接立即失效（不影响你自己的原始行程/轨迹/笔记），确认撤销？')) return;
            await api.revokeShare(s.token).catch((e) => toast('撤销失败：' + e.message));
            renderList();
          }));
          row.appendChild(title); row.appendChild(meta); row.appendChild(ops);
          list.appendChild(row);
        }
      } catch (e) {
        list.textContent = '加载失败：' + ((e && e.message) || '网络异常');
      }
    };
    void renderList();
  };

  shareBtn.onclick = async () => {
    if (!ensureLogin()) return;
    const tripId = (typeof bar._getTripId === 'function' ? bar._getTripId() : '') || '';
    if (!tripId) { toast('请先在行程页打开一个具体行程，再点「分享当前行程快照」。'); return; }
    toast('正在同步最新行程并生成只读分享快照…');
    try {
      // 先把本地最新改动推到云端（SharePack 服务端按云端已存行程生成白名单快照），避免生成旧版或 404
      const b = await import('../storage/runtime-sync.js').then((m) => m.getUserSyncEngine()).catch(() => null);
      if (b && b.engine) await b.engine.syncNow().catch(() => {});
      const res = await api.createShare({ kind: 'trip', tripId: String(tripId).trim(), expiresInDays: 30 });
      const fullUrl = (globalThis.location?.origin || '') + res.urlPath;
      await copyTextSafe(fullUrl);
      toast('已生成 30 天有效的行程只读分享链接');
      promptShow('分享链接已生成并尝试复制到剪贴板，可直接发送给朋友（默认私有行程本身不会被公开）：', fullUrl);
    } catch (e) {
      toast('生成分享链接失败：' + ((e && e.message) || '请先确保行程已同步到云端'));
    }
  };
  manageBtn.onclick = openModal;

  return { el: bar, openModal, setTripIdProvider: (fn) => { bar._getTripId = fn; }, destroy: () => bar.remove() };
}
