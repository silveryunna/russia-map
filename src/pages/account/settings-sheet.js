// 「我的」二级设置 Sheet（资料与密码 / 外观与小卡 / AI 接入 / 数据与备份 / 成员管理 / 系统与备份）
// 从 account.js 拆出；#ac-body 容器只在当前 settingsBox 内查找，保证全页唯一且不串其它弹层。
import { apiFetch } from '../../shared/http.js';
import { saveSession } from '../../shared/auth-session.js';
import { openOfflineMapManager, hasNativeOfflineKit, hasNativeUiBundleKit } from '../../client/offline/native-offline-service.js';
import { mountThemePanel } from '../../shared/theme/panel.js';
import { download } from '../../shared/download.js';
import { callNative } from '../../shared/native-bridge.js';
import { loadSiteInfo } from '../../shared/icp-footer.js';
import { renderAdminMembers, renderAdminSystem } from './admin-panels.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createAccountSettingsSheet({
  doc, stack, sheetId, aiClient, getMe, setMe, getToken, ensureVisitRepo, onProfileSaved, onToast,
}) {
  let settingsBox = null;
  let settingsTab = 'appearance';
  let banner = '';

  function isOpen() { return stack.isOpen(sheetId); }
  function host() { return settingsBox ? settingsBox.querySelector('#ac-body') : null; }

  function availableTabs() {
    const me = getMe();
    if (!me) return [['appearance', '外观'], ['ai', 'AI'], ['data', '数据']];
    const list = [['mine', '资料'], ['appearance', '外观'], ['ai', 'AI'], ['data', '数据']];
    if (me.role === 'admin') { list.push(['members', '成员']); list.push(['system', '系统']); }
    return list;
  }

  function selectTab(k) {
    if (!settingsBox) return;
    const allowed = availableTabs();
    if (!allowed.some(([key]) => key === k)) k = allowed[0][0];
    settingsTab = k;
    const tabsEl = settingsBox.querySelector('.ac-set-tabs');
    if (tabsEl) tabsEl.innerHTML = `<div class="text-tabs" style="border-bottom:0">${allowed.map(([key, label]) => `<button type="button" class="text-tab${k === key ? ' is-on' : ''}" data-set-tab="${key}">${label}</button>`).join('')}</div>`;
    const body = host();
    if (!body) return;
    if (k === 'mine') renderProfileSection();
    else if (k === 'appearance') renderAppearance();
    else if (k === 'ai') renderAiSection();
    else if (k === 'data') renderDataSection();
    else if (k === 'members') {
      const deps = {
        getMe,
        onToast,
        onCredentials: (html) => {
          banner = html;
          if (isOpen()) selectTab('members');
        },
      };
      void renderAdminMembers(body, deps).then(() => {
        if (!banner) return;
        const b = host();
        if (b) b.insertAdjacentHTML('afterbegin', `<div class="ac-banner">${banner}</div>`);
        banner = '';
      });
    } else if (k === 'system') void renderAdminSystem(body, { onToast });
  }

  function open(tabKey = null) {
    if (isOpen()) { if (tabKey) selectTab(tabKey); return; }
    const box = doc.createElement('div');
    box.className = 'ac-set-sheet';
    settingsBox = box;
    settingsTab = tabKey || availableTabs()[0][0];
    box.innerHTML = `<div class="ac-set-band">
        <button type="button" class="ac-set-back" data-set-close aria-label="返回我的" title="返回"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 5 8 12 15 19"/></svg></button>
        <span class="ac-set-title">设置</span>
        <button type="button" class="ac-set-back ac-set-x" data-set-close aria-label="关闭设置" title="关闭"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg></button>
      </div>
      <div class="ac-set-tabs"></div>
      <div id="ac-body" class="ac-set-body"></div>`;
    stack.open({
      id: sheetId, modal: true, el: box,
      onClose: () => { if (settingsBox === box) settingsBox = null; },
    });
    box.addEventListener('click', (e) => {
      const closeBtn = e.target.closest('[data-set-close]');
      if (closeBtn) { stack.close(sheetId, 'back'); return; }
      const tb = e.target.closest('[data-set-tab]');
      if (tb) selectTab(tb.dataset.setTab);
    });
    selectTab(settingsTab);
  }

  function close(reason = 'close') { if (stack.isOpen(sheetId)) stack.close(sheetId, reason); }

  function renderAppearance() {
    const body = host();
    if (!body) return;
    body.innerHTML = '<div class="ef-account-panel" id="ac-theme-host"></div>';
    mountThemePanel(body.querySelector('#ac-theme-host'));
  }

  function renderProfileSection() {
    const body = host();
    const me = getMe();
    if (!body || !me) return;
    body.innerHTML = `
      <div class="card fr-form">
        <div class="ad-sec-title">个人资料</div>
        <div class="fr-note">登录账号：<b>${esc(me.username)}</b> · 角色：${me.role === 'admin' ? '管理员' : '成员'}</div>
        <label>我的昵称（同伴可见）<input id="pf-display" maxlength="40" value="${esc(me.display || '')}" placeholder="你的昵称"></label>
        <button class="pl-btn primary" id="pf-save" type="button">保存昵称</button>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">修改密码</div>
        <label>原密码 <input id="pw-old" type="password" autocomplete="current-password"></label>
        <label>新密码（至少 8 位）<input id="pw-new" type="password" autocomplete="new-password"></label>
        <button class="pl-btn primary" id="pw-save" type="button">修改密码</button>
        <div class="fr-note">修改成功后，其他设备上的登录会自动退出，当前设备保持登录。</div>
      </div>`;
    body.querySelector('#pf-save').onclick = async () => {
      const display = body.querySelector('#pf-display').value.trim();
      if (!display) return onToast('昵称不能为空');
      try {
        const j = await apiFetch('/api/v1/auth/me', { method: 'PATCH', body: { display } });
        setMe(j.user);
        saveSession(getToken(), j.user);
        onToast('昵称已更新');
        if (onProfileSaved) onProfileSaved();
        renderProfileSection();
      } catch (e) { onToast('保存失败：' + e.message); }
    };
    body.querySelector('#pw-save').onclick = async () => {
      const oldPassword = body.querySelector('#pw-old').value;
      const newPassword = body.querySelector('#pw-new').value;
      if (newPassword.length < 8) return onToast('新密码至少 8 位');
      try {
        await apiFetch('/api/v1/auth/password', { method: 'POST', body: { oldPassword, newPassword } });
        body.querySelector('#pw-old').value = '';
        body.querySelector('#pw-new').value = '';
        onToast('密码已修改，其他设备已退出登录');
      } catch (e) { onToast('修改失败：' + e.message); }
    };
  }

  function renderAiSection() {
    const body = host();
    if (!body) return;
    const cfg = aiClient.custom;
    body.innerHTML = `
      <div class="card fr-form">
        <div class="ad-sec-title">本机自定义 AI 接入</div>
        <div class="fr-note">不配置时可用站内 AI（需登录，每日限额）或行程页「离线规则生成」（永远免费）。自定义接口由本浏览器直连，配置只存在这台设备的浏览器 localStorage 里，不会上传到本站服务器。</div>
        <label>Endpoint（OpenAI 兼容 /chat/completions）<input id="ai-ep" autocomplete="off" placeholder="https://api.deepseek.com/chat/completions" value="${esc(cfg.endpoint || '')}"></label>
        <label>模型名 <input id="ai-model" autocomplete="off" placeholder="如 deepseek-chat" value="${esc(cfg.model || '')}"></label>
        <label>API Key <input id="ai-key" type="password" autocomplete="new-password" placeholder="sk-..." value="${esc(cfg.key || '')}"></label>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <button class="pl-btn primary" id="ai-save" type="button">保存到本机</button>
          <button class="pl-btn small" id="ai-test" type="button">测试连接</button>
          <button class="pl-btn small danger" id="ai-clear" type="button">清除本机已存 Key</button>
        </div>
        <div class="fr-note" id="ai-msg"></div>
      </div>`;
    body.querySelector('#ai-save').onclick = () => {
      const endpoint = body.querySelector('#ai-ep').value.trim();
      if (endpoint && !/^https?:\/\//i.test(endpoint)) return onToast('Endpoint 需以 https:// 开头');
      aiClient.custom = { endpoint, model: body.querySelector('#ai-model').value.trim(), key: body.querySelector('#ai-key').value.trim() };
      onToast(endpoint ? '已保存到本机浏览器' : '已清空自定义配置');
    };
    body.querySelector('#ai-clear').onclick = () => {
      if (!confirm('清除本机浏览器里保存的自定义 AI 配置与 Key？')) return;
      aiClient.clearCustom();
      onToast('已清除本机已存 Key');
      renderAiSection();
    };
    body.querySelector('#ai-test').onclick = async () => {
      const btn = body.querySelector('#ai-test');
      const msg = body.querySelector('#ai-msg');
      const endpoint = body.querySelector('#ai-ep').value.trim();
      const key = body.querySelector('#ai-key').value.trim();
      const model = body.querySelector('#ai-model').value.trim();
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
        if (!r.ok) throw new Error((j && j.error && j.error.message) || (j && j.error) || `HTTP ${r.status}`);
        const text = (j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '（无文本输出）';
        msg.textContent = `连接正常 · 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s · 回复：${String(text).slice(0, 60)}`;
      } catch (e) {
        msg.textContent = `测试失败：${e.message}（若是跨域 CORS 报错，说明该接口不允许浏览器直连）`;
      } finally {
        btn.disabled = false;
      }
    };
  }

  async function exportBackupJson() {
    try {
      const repo = await ensureVisitRepo();
      const data = await repo.store.exportAll();
      const stamp = new Date().toISOString().slice(0, 10);
      await download(`niuma-backup-${stamp}.json`, JSON.stringify(data, null, 2), 'application/json');
      if (repo.store.setMeta) await repo.store.setMeta('backup:lastExportAt', Date.now()).catch(() => {});
      onToast('已导出全量备份 JSON（含打卡、行程、轨迹、偏好）');
    } catch (e) { onToast('导出失败：' + (e.message || '未知错误')); }
  }

  async function importBackupJson(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.trips) || !Array.isArray(data.visits)) {
        onToast('备份文件格式不正确（缺少 trips / visits 数据）');
        return;
      }
      if (!globalThis.confirm('将把备份中的行程、打卡、轨迹与评分合并恢复到本机（本机已有较新记录不会被覆盖，已登录成员会自动排队上云同步）。是否继续？')) return;
      const repo = await ensureVisitRepo();
      const r = await repo.store.importAll(data, { mode: 'merge' });
      if (!r || r.ok === false) {
        onToast('恢复失败：' + ((r && r.error) || '备份校验未通过'));
        return;
      }
      onToast(`恢复完成：新增行程 ${r.added || 0}、打卡 ${r.visitsAdded || 0}、轨迹 ${r.tracksImported || 0}（重复与冲突项已保留不覆盖）`);
    } catch (e) {
      onToast('备份导入失败：' + (e.message || '文件不是有效 JSON'));
    }
  }

  function renderDataSection() {
    const body = host();
    if (!body) return;
    const nativeOffline = hasNativeOfflineKit();
    const nativeUiBundle = hasNativeUiBundleKit();
    body.innerHTML = `
      ${nativeOffline || nativeUiBundle ? `<div class="card fr-form">
        <div class="ad-sec-title">App 离线与界面</div>
        <div class="fr-note">本机版 App 前端已内置在安装包中，飞行模式也能打开地图。离线瓦片包支持高德/腾讯/天地图/OSM/Esri 自选范围缓存；界面更新包可手动下载新界面并带回滚保护。</div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          ${nativeOffline ? '<button class="pl-btn primary" id="ac-open-offline-packs" type="button">离线地图与缓存表盘</button>' : ''}
          ${nativeUiBundle ? '<button class="pl-btn" id="ac-open-ui-bundle" type="button">界面资源更新包</button>' : ''}
        </div>
      </div>` : ''}
      <div class="card fr-form">
        <div class="ad-sec-title">本机数据备份与恢复</div>
        <div class="fr-note">打卡、行程与未上云轨迹保存在本机 IndexedDB。从旧版 App 换新本地包 App 时，先在旧 App 点「导出全量备份 JSON」，再到新 App 这里点「从备份恢复」即可合并迁回；换设备或清理数据前也建议先导出备份。</div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <button class="pl-btn primary" id="ac-export-json" type="button">导出全量备份 JSON</button>
          <button class="pl-btn" id="ac-import-json" type="button">从备份 JSON 恢复</button>
          <input type="file" id="ac-import-file" accept=".json,application/json" hidden>
        </div>
      </div>
      <div class="card fr-form">
        <div class="ad-sec-title">数据与隐私说明</div>
        <div class="fr-note">· 内容可见性统一为三态：私有（默认，仅本人可读，连管理员也不读正文）、团队（登录团队成员可读）、公开（须显式设置，互联网任何人可读）。</div>
        <div class="fr-note">· 照片是否可见只看照片自身的可见级别（与是否放进公开相册无关）；照片精确 GPS 默认不公开，除非你显式开启「公开显示坐标」。</div>
        <div class="fr-note">· 删除相册只会解除照片与相册的收录关系，绝不会删除照片本身；回收站删除的照片保留 30 天可恢复。</div>
      </div>
      <details class="card fr-form" id="ac-about-details">
        <summary class="ad-sec-title" data-about-summary>关于与备案</summary>
        <div style="margin-top:var(--sp-2);display:flex;flex-direction:column;gap:var(--sp-2)">
          <div class="fr-note" data-about-version>版本信息读取中…</div>
          <div class="fr-note">代码许可 MIT · 数据许可 CC BY-NC-SA 4.0 · 内容许可 CC BY 4.0；照片版权归上传者所有。</div>
          <div class="fr-note" data-about-icp-row style="display:none">ICP 备案号：<a data-about-icp href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer"></a></div>
        </div>
      </details>`;
    const verEl = body.querySelector('[data-about-version]');
    callNative('NativeShell', 'getRuntimeInfo', {})
      .then((info) => {
        if (verEl && info && info.versionName) verEl.textContent = `App 版本：v${info.versionName}（build ${info.versionCode}）· 本地包内置界面`;
        else if (verEl) verEl.textContent = '牛马打工人的旅行笔记 · 网页版';
      })
      .catch(() => { if (verEl) verEl.textContent = '牛马打工人的旅行笔记'; });
    void loadSiteInfo().then((site) => {
      const row = body.querySelector('[data-about-icp-row]');
      const link = body.querySelector('[data-about-icp]');
      if (site && site.icp && row && link) {
        link.textContent = site.icp;
        row.style.display = '';
      }
    });
    body.querySelector('#ac-export-json').onclick = () => void exportBackupJson();
    const importBtn = body.querySelector('#ac-import-json');
    const importFile = body.querySelector('#ac-import-file');
    if (importBtn && importFile) {
      importBtn.onclick = () => importFile.click();
      importFile.onchange = () => { const f = importFile.files && importFile.files[0]; importFile.value = ''; void importBackupJson(f); };
    }
    const offBtn = body.querySelector('#ac-open-offline-packs');
    if (offBtn) offBtn.onclick = () => { void openOfflineMapManager({ map: null, points: [], onToast }); };
    const uibBtn = body.querySelector('#ac-open-ui-bundle');
    if (uibBtn) uibBtn.onclick = () => {
      import('../../client/offline/ui-bundle-sheet.js')
        .then((m) => m.openUiBundleSheet({ onToast }))
        .catch((e) => onToast('界面更新面板打开失败：' + (e.message || '')));
    };
  }

  return { open, close, isOpen, selectTab };
}
