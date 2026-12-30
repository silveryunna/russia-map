// 「我的」设置内管理员面板：成员管理与系统/NAS Immich/目录导入/数据库备份（从 account.js 拆出）
// 所有 DOM 操作严格限定在传入的 body 容器内查询，不依赖全局 id 查找。
import { apiFetch } from '../../shared/http.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function genPass(len = 12) {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(len);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => chars[b % chars.length]).join('');
}

export async function renderAdminMembers(body, { getMe, onToast, onCredentials }) {
  if (!body) return;
  const me = getMe();
  body.innerHTML = '<div class="pl-empty">加载成员中…</div>';
  let users = [];
  try {
    users = (await apiFetch('/api/v1/users')).users || [];
  } catch (e) {
    body.innerHTML = `<div class="pl-empty">加载失败：${esc(e.message)}</div>`;
    return;
  }
  if (!body.isConnected || !getMe()) return;

  const paint = (list) => {
    const curMe = getMe();
    if (!curMe) return;
    body.innerHTML = `
      <div class="card fr-form">
        <div class="ad-sec-title">开通新成员（小团队内部使用）</div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
          <input id="nw-user" placeholder="账号（2-20字）" style="flex:1;min-width:120px" autocomplete="off">
          <input id="nw-pass" placeholder="初始密码（至少8位）" style="flex:1;min-width:140px" autocomplete="off">
          <button class="pl-btn small" id="nw-gen" type="button">随机密码</button>
        </div>
        <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap;margin-top:var(--sp-2)">
          <input id="nw-display" placeholder="昵称（可选，如 小李）" style="flex:1;min-width:120px">
          <select id="nw-role" style="flex:1;min-width:120px">
            <option value="member">普通成员</option>
            <option value="admin">管理员</option>
          </select>
        </div>
        <button class="pl-btn primary" id="nw-create" type="button" style="margin-top:var(--sp-2)">创建成员</button>
        <div class="fr-note">成员默认发私有帖、可自选团队或公开；删除成员会连同其发布的帖子一并删除。</div>
      </div>
      <div class="card">
        <div class="ad-sec-title">全部成员（${list.length}）</div>
        ${list.map((u) => `
          <div class="fr-ckrow" style="flex-wrap:wrap">
            <div>
              <b>${esc(u.username)}</b> <span class="fr-note">${esc(u.display && u.display !== u.username ? '· ' + u.display : '')}</span>
              <div class="fr-note">${u.role === 'admin' ? '管理员' : '成员'} · ${u.disabled ? '已停用' : '正常'} · 帖子 ${u.postCount || 0}</div>
            </div>
            <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
              <button class="pl-btn small" type="button" data-reset="${esc(u.id)}" data-name="${esc(u.username)}">重置密码</button>
              <button class="pl-btn small" type="button" data-role="${esc(u.id)}" data-next="${u.role === 'admin' ? 'member' : 'admin'}">${u.role === 'admin' ? '取消管理员' : '设为管理员'}</button>
              ${u.id !== curMe.id ? `<button class="pl-btn small" type="button" data-dis="${esc(u.id)}" data-next="${u.disabled ? 0 : 1}">${u.disabled ? '启用' : '停用'}</button>` : ''}
              ${u.id !== curMe.id ? `<button class="pl-btn small danger" type="button" data-del="${esc(u.id)}" data-name="${esc(u.username)}">删除</button>` : ''}
            </div>
          </div>`).join('')}
      </div>`;

    body.querySelector('#nw-gen').onclick = () => { body.querySelector('#nw-pass').value = genPass(12); };
    body.querySelector('#nw-create').onclick = async () => {
      const username = body.querySelector('#nw-user').value.trim();
      const password = body.querySelector('#nw-pass').value;
      const display = body.querySelector('#nw-display').value.trim();
      const role = body.querySelector('#nw-role').value;
      try {
        await apiFetch('/api/v1/users', { method: 'POST', body: { username, password, display, role } });
        onCredentials(`已创建成员 <b>${esc(username)}</b>，初始密码 <b>${esc(password)}</b>（请复制发给同伴，首次登录后建议改密）`);
      } catch (e) { onToast('创建失败：' + e.message); }
    };
    body.querySelectorAll('[data-reset]').forEach((b) => {
      b.onclick = async () => {
        const pw = prompt(`为 ${b.dataset.name} 设置新密码（至少 8 位）：`, genPass(12));
        if (!pw) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.reset}`, { method: 'PATCH', body: { password: pw } });
          onCredentials(`<b>${esc(b.dataset.name)}</b> 的密码已重置为：<b>${esc(pw)}</b>（请复制发给本人）`);
        } catch (e) { onToast('重置失败：' + e.message); }
      };
    });
    body.querySelectorAll('[data-role]').forEach((b) => {
      b.onclick = async () => {
        const next = b.dataset.next;
        if (next === 'member' && !confirm('取消该账号的管理员权限？')) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.role}`, { method: 'PATCH', body: { role: next } });
          await renderAdminMembers(body, { getMe, onToast, onCredentials });
          onToast('角色已更新');
        } catch (e) { onToast('操作失败：' + e.message); }
      };
    });
    body.querySelectorAll('[data-dis]').forEach((b) => {
      b.onclick = async () => {
        const dis = b.dataset.next === '1';
        if (dis && !confirm('停用该成员？其当前登录会立即失效。')) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.dis}`, { method: 'PATCH', body: { disabled: dis } });
          await renderAdminMembers(body, { getMe, onToast, onCredentials });
          onToast(dis ? '已停用' : '已启用');
        } catch (e) { onToast('操作失败：' + e.message); }
      };
    });
    body.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm(`确定删除成员「${b.dataset.name}」？其发布的所有帖子也会一并删除，不可恢复。`)) return;
        try {
          await apiFetch(`/api/v1/users/${b.dataset.del}`, { method: 'DELETE' });
          await renderAdminMembers(body, { getMe, onToast, onCredentials });
          onToast('成员及其帖子已删除');
        } catch (e) { onToast('删除失败：' + e.message); }
      };
    });
  };

  paint(list);
}

export async function renderAdminSystem(body, { onToast }) {
  if (!body) return;
  body.innerHTML = '<div class="pl-empty">加载照片库配置中…</div>';
  let cfg = { url: '', hasKey: false, allowedHosts: [] };
  try { cfg = await apiFetch('/api/v1/admin/immich/config'); } catch (e) {
    body.innerHTML = `<div class="pl-empty">加载失败：${esc(e.message)}</div>`;
    return;
  }
  if (!body.isConnected) return;
  body.innerHTML = `
    <div class="card fr-form">
      <div class="ad-sec-title">照片库连接（NAS Immich）</div>
      <div class="fr-note">用于相册页「从 NAS / Immich 导入」。Key 以 AES-256-GCM 加密保存在服务器数据目录，接口与页面均不回显明文。当前状态：<b>${cfg.hasKey ? '已保存 Key' : '尚未配置 Key'}</b>。</div>
      <label>Immich 服务地址 <input id="im-cfg-url" value="${esc(cfg.url || '')}" placeholder="https://nas.julyyunna.art:2283 或内网地址" autocomplete="off"></label>
      <label>Immich API Key <input id="im-cfg-key" type="password" autocomplete="new-password" placeholder="${cfg.hasKey ? '已保存（留空保持不变）' : '粘贴 Immich 后台生成的 API Key'}"></label>
      <label class="fr-note" style="display:flex;align-items:center;gap:var(--sp-1)"><input type="checkbox" id="im-cfg-clear" style="width:auto"> 清除服务器上已保存的 Immich Key</label>
      <div class="fr-note">服务端 SSRF 域名白名单（当前允许）：${esc((cfg.allowedHosts || []).join(', '))}。如需其它域名请加入服务器 /etc/niuma-api.env 的 IMMICH_ALLOWED_HOSTS 后重启 niuma-api。</div>
      <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap">
        <button class="pl-btn primary" id="im-cfg-save" type="button">保存连接配置</button>
        <button class="pl-btn small" id="im-cfg-test" type="button">测试已保存的连接</button>
      </div>
      <div class="fr-note" id="im-cfg-msg"></div>
    </div>
    <div class="card fr-form">
      <div class="ad-sec-title">目录导入（备选：服务器本地目录批量导入）</div>
      <div class="fr-note">把 JPG 照片先上传到服务器 <code>/srv/niuma/media-import/</code> 下的子目录，再填该子目录完整路径导入（默认私有，防止批量公开）。</div>
      <label>服务器目录路径 <input id="dir-imp-path" placeholder="/srv/niuma/media-import/批次名" autocomplete="off"></label>
      <label>导入到相册（留空自动新建）<input id="dir-imp-title" placeholder="目录导入相册"></label>
      <label>可见性 <select id="dir-imp-vis"><option value="private">私有（仅自己）</option><option value="team">团队可见</option><option value="public">公开（任何人）</option></select></label>
      <div style="margin-top:var(--sp-2)"><button class="pl-btn primary" id="dir-imp-btn" type="button">执行目录导入</button></div>
      <div class="fr-note" id="dir-imp-msg"></div>
    </div>
    <div class="card fr-form">
      <div class="ad-sec-title">数据库手动备份</div>
      <div class="fr-note">自动备份：每天 03:53 备份到服务器 <code>/srv/niuma/backups/</code>（保留 14 天）。也可随时手动生成一份一致性备份快照。</div>
      <button class="pl-btn primary" id="bk-now-btn" type="button">立即手动备份数据库</button>
      <div class="fr-note" id="bk-now-msg"></div>
    </div>`;

  body.querySelector('#im-cfg-save').onclick = async () => {
    const url = body.querySelector('#im-cfg-url').value.trim();
    const apiKey = body.querySelector('#im-cfg-key').value.trim();
    const clearKey = body.querySelector('#im-cfg-clear').checked;
    const msg = body.querySelector('#im-cfg-msg');
    try {
      await apiFetch('/api/v1/admin/immich/config', { method: 'PUT', body: { url, ...(apiKey ? { apiKey } : {}), ...(clearKey ? { clearKey: true } : {}) } });
      onToast('照片库连接已保存');
      renderAdminSystem(body, { onToast });
    } catch (e) { msg.textContent = '保存失败：' + e.message; }
  };
  body.querySelector('#im-cfg-test').onclick = async () => {
    const msg = body.querySelector('#im-cfg-msg');
    msg.textContent = '正在测试连接…';
    try {
      const r = await apiFetch('/api/v1/admin/immich/test', { method: 'POST', body: {} });
      msg.textContent = r.ok ? '连接正常（Immich ping 成功）' : ('连接失败：' + (r.error || '未知错误'));
    } catch (e) { msg.textContent = '测试失败：' + e.message; }
  };
  body.querySelector('#dir-imp-btn').onclick = async () => {
    const msg = body.querySelector('#dir-imp-msg');
    msg.textContent = '正在导入目录…';
    try {
      const dirPath = body.querySelector('#dir-imp-path').value.trim();
      const albumTitle = body.querySelector('#dir-imp-title').value.trim();
      const visibility = body.querySelector('#dir-imp-vis').value;
      const r = await apiFetch('/api/v1/admin/import-directory', { method: 'POST', body: { dirPath, ...(albumTitle ? { albumTitle } : {}), visibility } });
      msg.textContent = `导入完成：成功 ${r.imported} 张，跳过重复 ${r.skipped} 张，失败 ${r.failed} 张。可到「相册」页查看。`;
      onToast('目录导入完成');
    } catch (e) { msg.textContent = '导入失败：' + e.message; }
  };
  body.querySelector('#bk-now-btn').onclick = async () => {
    const msg = body.querySelector('#bk-now-msg');
    msg.textContent = '正在生成一致性备份…';
    try {
      const r = await apiFetch('/api/v1/admin/backup', { method: 'POST', body: {} });
      msg.textContent = `已生成备份文件 ${r.file}（${(r.sizeBytes / 1024).toFixed(1)} KB），保存在服务器 /srv/niuma/backups/。`;
      onToast('手动备份完成');
    } catch (e) { msg.textContent = '备份失败：' + e.message; }
  };
}
