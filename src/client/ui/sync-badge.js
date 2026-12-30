// 同步状态胶囊（纯文本 + 设计令牌色，无内联颜色字面量、无 emoji 图标）：
// 右下角悬浮胶囊：「已同步 / 同步中… / 离线待传 N / 待传 N / 失败 N / 冲突 N / 需重新登录」
// 点开面板：逐条 Retry / Discard、冲突「保留我的 / 保留服务端」、一键重试全部失败、立即同步。
// 刀 3 起支持 rebind 换号热重绑与 destroy 彻底解绑（修复旧版「DOM 存在即返回空 refresh」假幂等死胶囊）。
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const ENTITY_LABELS = { trip: '行程', visit: '打卡', leg: '通行段', moment: '心得', place_rating: '私人米其林评分', prefs: '外观偏好', taxonomy_personal: '个人分类', track_meta: '轨迹信息' };

function describeItem(i) {
  const kind = ENTITY_LABELS[i.entity] || i.entity || '记录';
  const name = i.data?.title || i.data?.note || i.data?.placeId || i.entityId;
  const opLabel = i.op === 'delete' ? '删除' : '更新';
  return `${kind} · ${opLabel} · ${String(name || '').slice(0, 24)}`;
}

let activeBadgeHandle = null; // 全页唯一胶囊句柄（支持 rebind 换号重绑与 destroy 销毁）

export function mountSyncBadge(engine, { doc = globalThis.document } = {}) {
  if (!doc || !doc.body || !engine) return null;
  if (activeBadgeHandle && doc.getElementById('niuma-sync-badge-root')) {
    activeBadgeHandle.rebind(engine);
    return activeBadgeHandle;
  }
  const stale = doc.getElementById('niuma-sync-badge-root');
  if (stale) stale.remove();

  const styleEl = doc.createElement('style');
  styleEl.textContent = `
.sb-root { position: fixed; right: var(--sp-4); bottom: calc(var(--sp-8) * 2 + var(--sp-3) + var(--native-safe-bottom, env(safe-area-inset-bottom))); z-index: calc(var(--z-sheet) - 10); font-family: var(--font-ui); font-size: 12px; color: var(--text-1); }
.sb-root.is-docked { position: static; z-index: auto; display: flex; align-items: center; }
.sb-pill { position: relative; display: flex; align-items: center; justify-content: center; width: 34px; height: 34px; padding: 0; border-radius: var(--r-pill); background: color-mix(in srgb, var(--surface) 74%, transparent); backdrop-filter: blur(8px); -webkit-backdrop-filter: blur(8px); color: var(--text-1); border: 1px solid var(--border-subtle); box-shadow: var(--e1); cursor: pointer; }
.sb-pill svg { width: 17px; height: 17px; display: block; }
.sb-pill::after { content: ''; position: absolute; right: -2px; bottom: -2px; width: 8px; height: 8px; border-radius: var(--r-pill); background: var(--muted); border: 1px solid var(--surface); }
.sb-pill[data-tone="ok"]::after { background: var(--success); }
.sb-pill[data-tone="busy"]::after { background: var(--info); }
.sb-pill[data-tone="warn"]::after { background: var(--danger); }
.sb-badge { position: absolute; top: -5px; left: -5px; min-width: 14px; height: 14px; border-radius: var(--r-pill); background: var(--danger); color: var(--surface); font-size: 12px; line-height: 14px; text-align: center; }
.sb-badge[hidden] { display: none; }
.sb-panel { position: absolute; right: 0; bottom: calc(100% + var(--sp-2)); z-index: var(--z-sheet); width: min(360px, calc(100vw - 24px)); max-height: 60vh; overflow: auto; background: var(--card); border: 1px solid var(--border-strong); border-radius: var(--r-md); box-shadow: var(--e2); padding: var(--sp-3); display: none; }
.sb-root.is-docked .sb-panel { position: fixed; right: var(--sp-3); bottom: calc(var(--sp-8) * 2 + var(--sp-6) + var(--native-safe-bottom, env(safe-area-inset-bottom))); }
.sb-panel.open { display: block; }
.sb-item { border-top: 1px solid var(--border-subtle); padding-top: var(--sp-2); margin-top: var(--sp-2); }
.sb-ops { display: flex; gap: var(--sp-2); flex-wrap: wrap; margin-top: var(--sp-1); }
.sb-btn { min-height: 32px; padding: var(--sp-1) var(--sp-2); border-radius: var(--r-sm); border: 1px solid var(--border-strong); background: var(--surface); color: var(--text-1); cursor: pointer; font-size: 12px; }
.sb-btn-primary { background: var(--brand); color: var(--surface); border-color: var(--brand); }
`;
  doc.head.appendChild(styleEl);

  const root = doc.createElement('div');
  root.className = 'sb-root';
  root.id = 'niuma-sync-badge-root';
  root.innerHTML = `
    <div class="sb-panel" id="sb-panel"></div>
    <button type="button" class="sb-pill" id="sb-pill" aria-expanded="false" aria-controls="sb-panel"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 17.8 8a5 5 0 0 1-.3 10H6.5z"/></svg><span class="sb-badge" data-sb-badge hidden></span></button>
  `;
  doc.body.appendChild(root);

  let open = false;
  let currentEngine = engine;
  let unsub = null;
  let latestStatus = engine.getStatus();
  let latestItems = [];
  const pill = root.querySelector('#sb-pill');
  const panel = root.querySelector('#sb-panel');

  function toneAndText(st) {
    if (st.schemaBlocked) return { tone: 'warn', text: '需升级后同步' };
    if (st.authRequired) return { tone: 'warn', text: '需重新登录同步' };
    if (st.conflictCount > 0) return { tone: 'warn', text: `冲突 ${st.conflictCount}` };
    if (st.failedCount > 0) return { tone: 'warn', text: `失败 ${st.failedCount} · 待处理` };
    if (st.blockedCount > 0) return { tone: 'warn', text: `待处理 ${st.blockedCount}` };
    if (!st.online) return { tone: 'warn', text: st.pendingCount > 0 ? `离线待传 ${st.pendingCount}` : '离线模式' };
    if (st.running || st.counts.inflight > 0) return { tone: 'busy', text: '同步中…' };
    if (st.pendingCount > 0) return { tone: 'busy', text: `待同步 ${st.pendingCount}` };
    return { tone: 'ok', text: '已同步' };
  }

  function renderPanel(st, items) {
    if (!open) { panel.classList.remove('open'); return; }
    panel.classList.add('open');
    const rows = items.filter((i) => ['failed', 'conflict', 'blocked'].includes(i.status));
    const extra = items.filter((i) => i.status === 'pending' || i.status === 'retrying');
    let html = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:var(--sp-2)">
        <b>云端同步状态</b>
        <button type="button" class="sb-btn" data-act="close">收起</button>
      </div>
      <div style="margin-top:var(--sp-2);color:var(--muted)">待传 ${st.pendingCount} · 失败 ${st.failedCount} · 冲突 ${st.conflictCount}${st.lastSyncAt ? ` · 上次同步 ${new Date(st.lastSyncAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : ''}</div>`;
    if (st.authRequired) html += `<div class="sb-item"><div>登录状态已失效，重新登录后会继续同步（队列已保留）。</div><div class="sb-ops"><a class="sb-btn" href="./account.html">去登录</a></div></div>`;
    if (st.lastError && !st.authRequired) html += `<div style="margin-top:var(--sp-2);color:var(--muted)">提示：${esc(st.lastError)}</div>`;

    html += `<div class="sb-ops">
      <button type="button" class="sb-btn sb-btn-primary" data-act="sync">立即同步</button>
      ${st.failedCount > 0 || st.blockedCount > 0 ? '<button type="button" class="sb-btn" data-act="retry-all">全部重试</button>' : ''}
    </div>`;

    for (const it of rows.slice(0, 50)) {
      html += `<div class="sb-item">
        <div><b>${esc(describeItem(it))}</b></div>
        <div style="color:var(--muted);margin-top:2px">${esc(it.status === 'conflict' ? '云端已更新：' : (it.lastError || ''))}</div>
        ${it.status === 'conflict' && it.serverData ? `<div style="color:var(--muted);margin-top:2px">云端标题：${esc(it.serverData.title || it.serverData.note || '')}</div>` : ''}
        <div class="sb-ops">
          ${it.status === 'conflict'
            ? `<button type="button" class="sb-btn sb-btn-primary" data-conflict="mine" data-id="${esc(it.id)}">保留我的</button>
               <button type="button" class="sb-btn" data-conflict="server" data-id="${esc(it.id)}">保留服务端</button>`
            : `<button type="button" class="sb-btn" data-retry="${esc(it.id)}">Retry 重试</button>`}
          <button type="button" class="sb-btn" data-discard="${esc(it.id)}">Discard 丢弃</button>
        </div>
      </div>`;
    }
    if (extra.length && !rows.length) {
      html += `<div style="margin-top:var(--sp-2);color:var(--muted)">${extra.length} 条本地变更已排队，联网后自动按序上传。</div>`;
    }
    panel.innerHTML = html;

    panel.querySelector('[data-act="close"]').onclick = () => { open = false; pill.setAttribute('aria-expanded', 'false'); renderPanel(currentEngine.getStatus(), []); };
    panel.querySelector('[data-act="sync"]').onclick = (e) => { e.currentTarget.disabled = true; currentEngine.syncNow().catch(() => {}); };
    const ra = panel.querySelector('[data-act="retry-all"]');
    if (ra) ra.onclick = () => { ra.disabled = true; currentEngine.retryAllFailed().catch(() => {}); };

    panel.querySelectorAll('[data-retry]').forEach((b) => { b.onclick = () => { b.disabled = true; currentEngine.retryItem(b.dataset.retry).catch(() => {}); }; });
    panel.querySelectorAll('[data-discard]').forEach((b) => {
      b.onclick = async () => {
        if (!globalThis.confirm('放弃这条本机尚未上传的修改，并恢复为云端最新版本？（需要联网读取云端版本；离线时不会执行）')) return;
        b.disabled = true;
        const r = await currentEngine.discardItem(b.dataset.discard).catch((e) => ({ ok: false, error: e && e.message }));
        if (r && r.ok === false && r.error) globalThis.alert(r.error);
        renderFromLatest();
      };
    });
    panel.querySelectorAll('[data-conflict]').forEach((b) => {
      b.onclick = async () => {
        b.disabled = true;
        const r = await currentEngine.resolveConflict(b.dataset.id, b.dataset.conflict).catch((e) => ({ ok: false, error: e && e.message }));
        if (r && r.ok === false && r.error) globalThis.alert(r.error);
        renderFromLatest();
      };
    });
  }

  function renderFromLatest() {
    const { tone, text } = toneAndText(latestStatus);
    pill.dataset.tone = tone;
    pill.title = text;
    pill.setAttribute('aria-label', text + '（点击查看同步详情）');
    const st = latestStatus || {};
    const warnN = Number(st.conflictCount || 0) + Number(st.failedCount || 0) || Number(st.pendingCount || st.blockedCount || 0);
    const n = warnN > 0 ? warnN : 0;
    const badge = pill.querySelector('[data-sb-badge]');
    if (badge) { badge.hidden = n === 0; badge.textContent = n > 99 ? '99+' : String(n); }
    pill.setAttribute('aria-expanded', open ? 'true' : 'false');
    renderPanel(latestStatus, latestItems);
  }

  pill.onclick = async () => {
    open = !open;
    if (open) latestItems = await currentEngine.outbox.list();
    renderFromLatest();
  };

  function bindEngine(eng) {
    if (unsub) { try { unsub(); } catch { /* ignore */ } unsub = null; }
    currentEngine = eng;
    latestStatus = eng.getStatus();
    latestItems = [];
    unsub = eng.subscribe((st) => {
      if (currentEngine !== eng) return; // 旧引擎迟到回调绝不污染新引擎胶囊
      latestStatus = st;
      if (open) eng.outbox.list().then((items) => { if (currentEngine === eng) { latestItems = items; renderFromLatest(); } }).catch(() => {});
      else renderFromLatest();
    });
  }
  bindEngine(engine);

  const handle = {
    refresh: () => renderFromLatest(),
    rebind(newEngine) {
      if (newEngine && newEngine !== currentEngine) { open = false; bindEngine(newEngine); }
      renderFromLatest();
      return handle;
    },
    close() { open = false; renderFromLatest(); },
    destroy() {
      if (unsub) { try { unsub(); } catch { /* ignore */ } unsub = null; }
      styleEl.remove();
      root.remove();
      if (activeBadgeHandle === handle) activeBadgeHandle = null;
    },
  };
  activeBadgeHandle = handle;
  renderFromLatest();
  return handle;
}
