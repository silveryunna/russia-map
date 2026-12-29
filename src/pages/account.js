import '../shared/base.css';
import './friend.css';
import './plan.css';
import './account-dossier.css';
import { apiFetch } from '../shared/http.js';
import { readToken, readUser, saveSession, clearSession } from '../shared/auth-session.js';
import { createAIClient } from './plan/ai.js';
import { isNativeApp, callNative } from '../shared/native-bridge.js';
import { mountThemePanel } from '../shared/theme/panel.js';
import { initTheme } from '../shared/theme/runtime.js';
import { openVisitRepository } from './visits/repository.js';
import { openLocalTrackStore } from '../client/storage/track-store.js';
import { getPlaceDirectory } from '../shared/place-directory.js';

export function mountAccountPage(el = null, ctx = {}) {
  let disposed = false;
  const _cleanups = [];
  const _timers = new Set();
  const _listen = (t, type, fn, opts) => {
    if (t && typeof t.addEventListener === 'function') {
      t.addEventListener(type, fn, opts);
      _cleanups.push(() => { try { t.removeEventListener(type, fn, opts); } catch { /* ignore */ } });
    }
  };
  const _setInterval = (fn, ms) => { const id = setInterval(fn, ms); _timers.add(id); return id; };
  const _trackSub = (obj, method, ...args) => {
    if (!obj || typeof obj[method] !== 'function') return null;
    const u = obj[method](...args);
    if (typeof u === 'function') _cleanups.push(u);
    return u;
  };
  const _trackedShortcuts = (actions) => { const stop = installShortcuts(actions); if (typeof stop === 'function') _cleanups.push(stop); return stop; };
  const _trackedShareBtn = (opts) => { const b = mountShareButton(opts); if (b) _cleanups.push(() => { if (b.parentNode) b.parentNode.removeChild(b); }); return b; };

  // 我的与成员页（Phase 1 起直连 Node /api/v1）：
  // - 所有登录成员：我的资料（昵称）、修改密码、本机自定义 AI 设置（localStorage，服务端不落 Key）
  // - 管理员额外：成员开通、重置密码、停用/启用、角色调整、删除（不再含投稿审核/changeset/举报/配额台账）


  const $app = el || document.getElementById('account-app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let token = readToken();
  let me = token ? readUser() : null;
  let tab = new URLSearchParams(location.search).get('tab') || 'mine';
  let users = [];
  let banner = '';
  const aiClient = createAIClient();
  initTheme();

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'plan-toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('show'), 20);
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, 3600);
  }

  function genPass(len = 12) {
    const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const arr = new Uint8Array(len);
    crypto.getRandomValues(arr);
    return [...arr].map((b) => chars[b % chars.length]).join('');
  }

  async function doLogin(username, password) {
    const j = await apiFetch('/api/v1/auth/login', { method: 'POST', body: { username, password }, token: '' });
    token = j.token;
    me = j.user;
    saveSession(token, me);
    initTheme();
    // 登录后统一启动 SyncCore 引擎（Trip/Visit/Leg/moment/Prefs/个人分类/轨迹元数据一个引擎同步）
    import('../client/storage/runtime-sync.js').then((m) => m.getUserSyncEngine()).catch(() => {});
  }

  async function doLogout() {
    try { await apiFetch('/api/v1/auth/logout', { method: 'POST', body: {} }); } catch { /* 本地照常退出 */ }
    token = '';
    me = null;
    clearSession();
    initTheme();
    import('../client/storage/runtime-sync.js').then((m) => m.stopUserSyncEngine()).catch(() => {});
    users = [];
    tab = 'mine';
    renderLogin();
  }

  function renderLogin() {
    $app.innerHTML = `
      <div class="fr-login card">
        <h2>🔐 登录牛马旅行</h2>
        <p class="fr-tip">登录后可发布笔记/心得、使用站内 AI；组长可在此管理小团队成员。</p>
        <label>账号 <input id="ad-user" autocomplete="username" placeholder="账号名"></label>
        <label>密码 <input id="ad-pass" type="password" autocomplete="current-password" placeholder="密码"></label>
        <button class="pl-btn primary big" id="ad-login">登录</button>
        <div class="fr-err" id="ad-err"></div>
        <div class="fr-note">还没有账号？请联系组长在「成员」里开通（本站不开放公开注册）。</div>
      </div>
      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">外观与点位小卡（无需登录）</div>
        <div class="fr-note">柠檬黄 / 纯黄配色与副行偏好：登录成员自动云端同步，游客仅保存在本机；小卡开关始终只存本机。</div>
        <button type="button" class="pl-btn" id="ac-open-public-theme">打开外观与小卡设置</button>
      </div>`;
    document.getElementById('ac-open-public-theme').onclick = () => renderPublicAppearance();
    const submit = async () => {
      const err = document.getElementById('ad-err');
      err.textContent = '';
      const btn = document.getElementById('ad-login');
      btn.disabled = true;
      try {
        await doLogin(document.getElementById('ad-user').value.trim(), document.getElementById('ad-pass').value);
        banner = '';
        await enterMain();
      } catch (e) {
        err.textContent = e.message;
        btn.disabled = false;
      }
    };
    document.getElementById('ad-login').onclick = submit;
    document.getElementById('ad-pass').onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  }

  async function enterMain() {
    if (token && !me) {
      try {
        const j = await apiFetch('/api/v1/auth/me');
        me = j.user;
        saveSession(token, me);
      } catch {
        clearSession();
        token = '';
        renderLogin();
        return;
      }
    }
    renderShell();
  }

  function renderPublicAppearance() {
    $app.innerHTML = `
      <div class="card fr-form ef-account-public">
        <button type="button" class="pl-btn small" id="ap-back">← 返回登录与账号</button>
        <div id="ap-host" class="ef-account-panel"></div>
      </div>`;
    document.getElementById('ap-back').onclick = () => renderLogin();
    mountThemePanel(document.getElementById('ap-host'));
  }

  function renderAppearance() {
    const body = document.getElementById('ac-body');
    body.innerHTML = '<div class="ef-account-panel" id="ac-theme-host"></div>';
    mountThemePanel(document.getElementById('ac-theme-host'));
  }

  function renderShell() {
    if (!me || ((tab === 'members' || tab === 'system') && me.role !== 'admin')) tab = 'mine';
    const tabs = [
      ['mine', '我的档案'],
      ['appearance', '外观与小卡'],
      ...(me.role === 'admin' ? [['members', '成员管理'], ['system', '系统与备份']] : []),
    ];
    const name = me.display || me.username || '测绘员';
    const initial = (Array.from(String(name))[0] || 'N').toUpperCase();
    $app.innerHTML = `
      <section class="ef-dossier" id="ac-dossier">
        <span class="ef-ds-water" aria-hidden="true">FIELD</span>
        <div class="ef-ds-top">
          <a class="ef-ds-back" href="./index.html" aria-label="返回首页">←</a>
          <div class="ef-ds-top-right"><span class="ef-ds-sync">云端档案 // SYNC</span><button type="button" class="ef-ds-out" id="ac-out">退出登录</button></div>
        </div>
        <div class="ef-ds-idrow">
          <div class="ef-ds-avatar"><span>${esc(initial)}</span><i aria-hidden="true"></i></div>
          <div class="ef-ds-idmeta">
            <div class="ef-ds-name">${esc(name)}<span class="ef-ds-role">${me.role === 'admin' ? '管理员' : '成员'}</span></div>
            <div class="ef-ds-idline">ID // ${esc(me.username)} · 成员内容已上云同步</div>
          </div>
        </div>
        <div class="ef-ds-stats">
          <div><b data-ds-stat="checkins">—</b><span>收录打卡</span></div>
          <div><b data-ds-stat="points">—</b><span>信标库点位</span></div>
          <div><b data-ds-stat="tracks">—</b><span>本机轨迹</span></div>
        </div>
      </section>
      ${banner ? `<div class="card" style="margin-bottom:10px"><div class="fr-note" style="margin-top:0">${banner}</div></div>` : ''}
      <div class="fr-tabs">
        ${tabs.map(([k, n]) => `<button class="fr-tab ${tab === k ? 'on' : ''}" data-tab="${k}">${n}</button>`).join('')}
      </div>
      <div id="ac-body"></div>`;
    document.getElementById('ac-out').onclick = doLogout;
    loadDossierStats(me);
    $app.querySelectorAll('[data-tab]').forEach((b) => {
      b.onclick = () => { tab = b.dataset.tab; renderShell(); };
    });
    if (tab === 'mine') renderMine();
    else if (tab === 'appearance') renderAppearance();
    else if (tab === 'system') renderSystem();
    else loadAndRenderMembers();
  }

  async function loadDossierStats(me) {
    const el = (k) => document.querySelector(`[data-ds-stat="${k}"]`);
    const put = (k, v) => { const n = el(k); if (n && v != null) n.textContent = String(v); };
    try {
      const repo = await openVisitRepository();
      const ck = await repo.getCheckins();
      put('checkins', Object.keys(ck || {}).length);
    } catch { put('checkins', 0); }
    try {
      const pts = await getPlaceDirectory().getAll();
      put('points', Array.isArray(pts) ? pts.length : 0);
    } catch { put('points', null); }
    try {
      const st = await openLocalTrackStore({ userId: me && me.id ? me.id : null });
      const list = await st.listSessions();
      put('tracks', Array.isArray(list) ? list.length : 0);
    } catch { put('tracks', 0); }
  }

  function renderMine() {
    const body = document.getElementById('ac-body');
    const cfg = aiClient.custom;
    body.innerHTML = `
      <div class="card fr-form">
        <div class="ad-sec-title">个人资料</div>
        <div class="fr-note">登录账号：<b>${esc(me.username)}</b> · 角色：${me.role === 'admin' ? '管理员' : '成员'}</div>
        <label>我的昵称（同伴可见）<input id="pf-display" maxlength="40" value="${esc(me.display || '')}" placeholder="你的昵称"></label>
        <button class="pl-btn primary" id="pf-save">保存昵称</button>
      </div>

      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">修改密码</div>
        <label>原密码 <input id="pw-old" type="password" autocomplete="current-password"></label>
        <label>新密码（至少 8 位）<input id="pw-new" type="password" autocomplete="new-password"></label>
        <button class="pl-btn primary" id="pw-save">修改密码</button>
        <div class="fr-note">修改成功后，其他设备上的登录会自动退出，当前设备保持登录。</div>
      </div>

      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">🤖 本机自定义 AI 接入</div>
        <div class="fr-note">不配置时可用站内 AI（需登录，每日限额）或行程页「离线规则生成」（永远免费）。自定义接口由本浏览器直连，配置只存在这台设备的浏览器 localStorage 里，不会上传到本站服务器。</div>
        <label>Endpoint（OpenAI 兼容 /chat/completions）<input id="ai-ep" autocomplete="off" placeholder="https://api.deepseek.com/chat/completions 或 https://api.openai.com/v1/chat/completions" value="${esc(cfg.endpoint || '')}"></label>
        <label>模型名 <input id="ai-model" autocomplete="off" placeholder="如 deepseek-chat" value="${esc(cfg.model || '')}"></label>
        <label>API Key <input id="ai-key" type="password" autocomplete="new-password" placeholder="sk-..." value="${esc(cfg.key || '')}"></label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="pl-btn primary" id="ai-save">保存到本机</button>
          <button class="pl-btn small" id="ai-test">⚡ 测试连接</button>
          <button class="pl-btn small danger" id="ai-clear">清除本机已存 Key</button>
        </div>
        <div class="fr-note" id="ai-msg"></div>
      </div>

      ${isNativeApp() ? `
      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">安卓 App 设置</div>
        <div class="fr-note">平时打开 App 会直接进入本站，不再弹出服务器连接卡片。只有需要更换服务器地址，或断网时想手动打开本机离线缓存页时，才需要点下面的按钮。</div>
        <button class="pl-btn" id="ac-open-shell">服务器设置与离线缓存页</button>
      </div>` : ''}

      <div class="card" style="margin-top:12px">
        <div class="ad-sec-title">数据与隐私说明</div>
        <div class="fr-note">· 打卡与行程保存在你本机浏览器 IndexedDB，换设备前请在行程页导出备份 JSON。</div>
        <div class="fr-note">· 帖子可见性只有两级：公开（含游客任何人可看）与私人（仅你自己可读，连管理员也不读正文）。</div>
        <div class="fr-note">· 站长后端密钥配置在服务器环境变量中；前端仓库与静态目录不存放任何密钥。</div>
      </div>`;

    document.getElementById('pf-save').onclick = async () => {
      const display = document.getElementById('pf-display').value.trim();
      if (!display) return toast('昵称不能为空');
      try {
        const j = await apiFetch('/api/v1/auth/me', { method: 'PATCH', body: { display } });
        me = j.user;
        saveSession(token, me);
        toast('昵称已更新 ✓');
        renderShell();
      } catch (e) { toast('保存失败：' + e.message); }
    };

    document.getElementById('pw-save').onclick = async () => {
      const oldPassword = document.getElementById('pw-old').value;
      const newPassword = document.getElementById('pw-new').value;
      if (newPassword.length < 8) return toast('新密码至少 8 位');
      try {
        await apiFetch('/api/v1/auth/password', { method: 'POST', body: { oldPassword, newPassword } });
        document.getElementById('pw-old').value = '';
        document.getElementById('pw-new').value = '';
        toast('密码已修改 ✓ 其他设备已退出登录');
      } catch (e) { toast('修改失败：' + e.message); }
    };

    const shellBtn = document.getElementById('ac-open-shell');
    if (shellBtn) shellBtn.onclick = () => { callNative('NativeShell', 'openShell').catch(e => toast('打开失败：' + (e.message || e))); };

    document.getElementById('ai-save').onclick = () => {
      const endpoint = document.getElementById('ai-ep').value.trim();
      if (endpoint && !/^https?:\/\//i.test(endpoint)) return toast('Endpoint 需以 https:// 开头');
      aiClient.custom = { endpoint, model: document.getElementById('ai-model').value.trim(), key: document.getElementById('ai-key').value.trim() };
      toast(endpoint ? '已保存到本机浏览器 ✓' : '已清空自定义配置');
      renderMine();
    };
    document.getElementById('ai-clear').onclick = () => {
      if (!confirm('清除本机浏览器里保存的自定义 AI 配置与 Key？')) return;
      aiClient.clearCustom();
      toast('已清除本机已存 Key');
      renderMine();
    };
    document.getElementById('ai-test').onclick = async () => {
      const btn = document.getElementById('ai-test');
      const msg = document.getElementById('ai-msg');
      const endpoint = document.getElementById('ai-ep').value.trim();
      const key = document.getElementById('ai-key').value.trim();
      const model = document.getElementById('ai-model').value.trim();
      if (!endpoint || !/^https?:\/\//i.test(endpoint)) { msg.textContent = '请先填写 https:// 开头的 Endpoint（OpenAI 兼容 /chat/completions）'; return; }
      if (!model) { msg.textContent = '请填写模型名'; return; }
      btn.disabled = true;
      msg.textContent = '测试中（浏览器直连你的接口）…';
      const t0 = Date.now();
      try {
        const r = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
          body: JSON.stringify({ model, max_tokens: 16, messages: [{ role: 'user', content: '请只回复两个字：正常' }] }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error?.message || j?.error || `HTTP ${r.status}`);
        const text = j?.choices?.[0]?.message?.content || '（无文本输出）';
        msg.textContent = `✓ 连接正常 · 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s · 回复：${String(text).slice(0, 60)}`;
      } catch (e) {
        msg.textContent = `✗ 测试失败：${e.message}（若是跨域 CORS 报错，说明该接口不允许浏览器直连）`;
      } finally {
        btn.disabled = false;
      }
    };
  }

  async function loadAndRenderMembers() {
    const body = document.getElementById('ac-body');
    body.innerHTML = '<div class="pl-empty">加载成员中…</div>';
    try {
      users = (await apiFetch('/api/v1/users')).users || [];
    } catch (e) {
      body.innerHTML = `<div class="pl-empty">加载失败：${esc(e.message)}</div>`;
      return;
    }
    renderMembers();
  }

  function renderMembers() {
    const body = document.getElementById('ac-body');
    body.innerHTML = `
      <div class="card fr-form">
        <div class="ad-sec-title">开通新成员（小团队内部使用）</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="nw-user" placeholder="账号（2-20字）" style="flex:1;min-width:120px" autocomplete="off">
          <input id="nw-pass" placeholder="初始密码（至少8位）" style="flex:1;min-width:140px" autocomplete="off">
          <button class="pl-btn small" id="nw-gen" type="button">🎲 随机</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
          <input id="nw-display" placeholder="昵称（可选，如 小李）" style="flex:1;min-width:120px">
          <select id="nw-role" style="flex:1;min-width:120px">
            <option value="member">普通成员</option>
            <option value="admin">管理员</option>
          </select>
        </div>
        <button class="pl-btn primary" id="nw-create" style="margin-top:10px">创建成员</button>
        <div class="fr-note">成员可发布公开/私人帖子、改自己密码；删除成员会连同其发布的帖子一并删除。</div>
      </div>

      <div class="card" style="margin-top:12px">
        <div class="ad-sec-title">全部成员（${users.length}）</div>
        ${users.map((u) => `
          <div class="fr-ckrow" style="flex-wrap:wrap">
            <div>
              <b>${esc(u.username)}</b> <span class="fr-note">${esc(u.display && u.display !== u.username ? '· ' + u.display : '')}</span>
              <div class="fr-note">${u.role === 'admin' ? '🛠 管理员' : '成员'} · ${u.disabled ? '🚫 已停用' : '正常'} · 帖子 ${u.postCount || 0}</div>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              <button class="pl-btn small" data-reset="${esc(u.id)}" data-name="${esc(u.username)}">重置密码</button>
              <button class="pl-btn small" data-role="${esc(u.id)}" data-next="${u.role === 'admin' ? 'member' : 'admin'}">${u.role === 'admin' ? '取消管理员' : '设为管理员'}</button>
              ${u.id !== me.id ? `<button class="pl-btn small" data-dis="${esc(u.id)}" data-next="${u.disabled ? 0 : 1}">${u.disabled ? '启用' : '停用'}</button>` : ''}
              ${u.id !== me.id ? `<button class="pl-btn small danger" data-del="${esc(u.id)}" data-name="${esc(u.username)}">删除</button>` : ''}
            </div>
          </div>`).join('')}
      </div>`;

    const showCredentials = (html) => {
      banner = html;
      renderShell();
    };

    document.getElementById('nw-gen').onclick = () => { document.getElementById('nw-pass').value = genPass(12); };
    document.getElementById('nw-create').onclick = async () => {
      const username = document.getElementById('nw-user').value.trim();
      const password = document.getElementById('nw-pass').value;
      const display = document.getElementById('nw-display').value.trim();
      const role = document.getElementById('nw-role').value;
      try {
        await apiFetch('/api/v1/users', { method: 'POST', body: { username, password, display, role } });
        showCredentials(`✅ 已创建成员 <b>${esc(username)}</b>，初始密码 <b>${esc(password)}</b>（请复制发给同伴，首次登录后建议改密）`);
        toast('成员已创建 ✓');
      } catch (e) { toast('创建失败：' + e.message); }
    };

    body.querySelectorAll('[data-reset]').forEach((b) => {
      b.onclick = async () => {
        const pw = prompt(`为 ${b.dataset.name} 设置新密码（至少 8 位）：`, genPass(12));
        if (!pw) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.reset}`, { method: 'PATCH', body: { password: pw } });
          showCredentials(`✅ <b>${esc(b.dataset.name)}</b> 的密码已重置为：<b>${esc(pw)}</b>（请复制发给本人）`);
        } catch (e) { toast('重置失败：' + e.message); }
      };
    });

    body.querySelectorAll('[data-role]').forEach((b) => {
      b.onclick = async () => {
        const next = b.dataset.next;
        if (next === 'member' && !confirm('取消该账号的管理员权限？')) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.role}`, { method: 'PATCH', body: { role: next } });
          await loadAndRenderMembers();
          toast('角色已更新');
        } catch (e) { toast('操作失败：' + e.message); }
      };
    });

    body.querySelectorAll('[data-dis]').forEach((b) => {
      b.onclick = async () => {
        const dis = b.dataset.next === '1';
        if (dis && !confirm('停用该成员？其当前登录会立即失效。')) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.dis}`, { method: 'PATCH', body: { disabled: dis } });
          await loadAndRenderMembers();
          toast(dis ? '已停用' : '已启用');
        } catch (e) { toast('操作失败：' + e.message); }
      };
    });

    body.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm(`确定删除成员「${b.dataset.name}」？其发布的所有公开/私人帖子也会一并删除，不可恢复。`)) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.del}`, { method: 'DELETE' });
          await loadAndRenderMembers();
          toast('成员及其帖子已删除');
        } catch (e) { toast('删除失败：' + e.message); }
      };
    });
  }


  async function renderSystem() {
    const body = document.getElementById('ac-body');
    body.innerHTML = '<div class="pl-empty">加载照片库配置中…</div>';
    let cfg = { url: '', hasKey: false, allowedHosts: [] };
    try { cfg = await apiFetch('/api/v1/admin/immich/config'); } catch (e) {
      body.innerHTML = `<div class="pl-empty">加载失败：${esc(e.message)}</div>`;
      return;
    }
    body.innerHTML = `
      <div class="card fr-form">
        <div class="ad-sec-title">照片库连接（NAS Immich）</div>
        <div class="fr-note">用于相册页「从 NAS / Immich 导入」。Key 以 AES-256-GCM 加密保存在服务器数据目录，接口与页面均不回显明文。当前状态：<b>${cfg.hasKey ? '已保存 Key' : '尚未配置 Key'}</b>。</div>
        <label>Immich 服务地址 <input id="im-cfg-url" value="${esc(cfg.url || '')}" placeholder="https://nas.julyyunna.art:2283 或内网地址（不要填成 NAS DSM 登录页）" autocomplete="off"></label>
        <label>Immich API Key <input id="im-cfg-key" type="password" autocomplete="new-password" placeholder="${cfg.hasKey ? '已保存（留空保持不变）' : '粘贴 Immich 后台生成的 API Key'}"></label>
        <label class="fr-note" style="display:flex;align-items:center;gap:6px"><input type="checkbox" id="im-cfg-clear" style="width:auto"> 清除服务器上已保存的 Immich Key</label>
        <div class="fr-note">服务端 SSRF 域名白名单（当前允许）：${esc((cfg.allowedHosts || []).join(', '))}。如果你的 Immich 使用其它域名，需要把域名加进服务器 /etc/niuma-api.env 的 IMMICH_ALLOWED_HOSTS 后重启 niuma-api。</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="pl-btn primary" id="im-cfg-save">保存连接配置</button>
          <button class="pl-btn small" id="im-cfg-test">测试已保存的连接</button>
        </div>
        <div class="fr-note" id="im-cfg-msg"></div>
      </div>

      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">目录导入（备选：服务器本地目录批量导入）</div>
        <div class="fr-note">把 JPG 照片先上传到服务器 <code>${esc('/srv/niuma/media-import/')}</code> 下的子目录，再在此填该子目录完整路径导入。仅允许该根目录内的目录（符号链接越界会被拒绝）。</div>
        <label>服务器目录路径 <input id="dir-imp-path" placeholder="/srv/niuma/media-import/批次名" autocomplete="off"></label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <label style="flex:2">导入到相册（留空自动新建）<input id="dir-imp-title" placeholder="目录导入相册"></label>
          <label style="flex:1">可见性 <select id="dir-imp-vis"><option value="private">私人</option><option value="public">公开</option></select></label>
        </div>
        <div style="margin-top:8px"><button class="pl-btn primary" id="dir-imp-btn">执行目录导入</button></div>
        <div class="fr-note" id="dir-imp-msg"></div>
      </div>

      <div class="card fr-form" style="margin-top:12px">
        <div class="ad-sec-title">数据库手动备份</div>
        <div class="fr-note">自动备份：每天 03:53 备份到服务器 <code>/srv/niuma/backups/</code>（保留 14 天）。也可在这里随时手动生成一份一致性备份快照。</div>
        <button class="pl-btn primary" id="bk-now-btn">立即手动备份数据库</button>
        <div class="fr-note" id="bk-now-msg"></div>
      </div>`;

    document.getElementById('im-cfg-save').onclick = async () => {
      const url = document.getElementById('im-cfg-url').value.trim();
      const apiKey = document.getElementById('im-cfg-key').value.trim();
      const clearKey = document.getElementById('im-cfg-clear').checked;
      const msg = document.getElementById('im-cfg-msg');
      try {
        await apiFetch('/api/v1/admin/immich/config', { method: 'PUT', body: { url, ...(apiKey ? { apiKey } : {}), ...(clearKey ? { clearKey: true } : {}) } });
        toast('照片库连接已保存');
        renderSystem();
      } catch (e) { msg.textContent = '保存失败：' + e.message; }
    };
    document.getElementById('im-cfg-test').onclick = async () => {
      const msg = document.getElementById('im-cfg-msg');
      msg.textContent = '正在测试连接…';
      try {
        const r = await apiFetch('/api/v1/admin/immich/test', { method: 'POST', body: {} });
        msg.textContent = r.ok ? '连接正常（Immich ping 成功）' : ('连接失败：' + (r.error || '未知错误'));
      } catch (e) { msg.textContent = '测试失败：' + e.message; }
    };
    document.getElementById('dir-imp-btn').onclick = async () => {
      const msg = document.getElementById('dir-imp-msg');
      msg.textContent = '正在导入目录…';
      try {
        const dirPath = document.getElementById('dir-imp-path').value.trim();
        const albumTitle = document.getElementById('dir-imp-title').value.trim();
        const visibility = document.getElementById('dir-imp-vis').value;
        const r = await apiFetch('/api/v1/admin/import-directory', { method: 'POST', body: { dirPath, ...(albumTitle ? { albumTitle } : {}), visibility } });
        msg.textContent = `导入完成：成功 ${r.imported} 张，跳过重复 ${r.skipped} 张，失败 ${r.failed} 张。可到「相册」页查看。`;
        toast('目录导入完成');
      } catch (e) { msg.textContent = '导入失败：' + e.message; }
    };
    document.getElementById('bk-now-btn').onclick = async () => {
      const msg = document.getElementById('bk-now-msg');
      msg.textContent = '正在生成一致性备份…';
      try {
        const r = await apiFetch('/api/v1/admin/backup', { method: 'POST', body: {} });
        msg.textContent = `已生成备份文件 ${r.file}（${(r.sizeBytes / 1024).toFixed(1)} KB），保存在服务器 /srv/niuma/backups/。`;
        toast('手动备份完成');
      } catch (e) { msg.textContent = '备份失败：' + e.message; }
    };
  }

  const ready = (async () => {
    if (token) {
      try {
        const j = await apiFetch('/api/v1/auth/me');
        me = j.user;
        saveSession(token, me);
        await enterMain();
        return;
      } catch {
        clearSession();
        token = '';
        me = null;
      }
    }
    if (tab === 'appearance') renderPublicAppearance();
    else renderLogin();
  })();



  return {
    ready: Promise.resolve(typeof ready !== 'undefined' ? ready : undefined),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const id of _timers) { try { clearInterval(id); } catch { /* ignore */ } }
      _timers.clear();
      for (const fn of _cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    },
  };
}
