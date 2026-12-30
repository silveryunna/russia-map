// 「我的」设置内管理员面板：成员管理与照片库存储状态/回收、数据库备份（从 account.js 拆出；N1 已移除在线 NAS 与目录导入）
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
  body.innerHTML = '<div class="pl-empty">加载照片库存储状态中…</div>';
  let info = null;
  try { info = await apiFetch('/api/v1/admin/photo-storage'); } catch (e) {
    body.innerHTML = `<div class="pl-empty">加载失败：${esc(e.message)}</div>`;
    return;
  }
  if (!body.isConnected) return;
  const fmtGB = (n) => (Number(n || 0) / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
  const fmtMB = (n) => (Number(n || 0) / (1024 * 1024)).toFixed(0) + ' MB';
  const lowDisk = info.diskFreeBytes && info.diskFreeBytes < info.diskWarnBytes;
  body.innerHTML = `
    <div class="card fr-form">
      <div class="ad-sec-title">照片库存储状态</div>
      <div class="fr-note">在库照片 <b>${info.activePhotos}</b> 张 · 回收站 <b>${info.trashPhotos}</b> 张 · 相册 <b>${info.albums}</b> 个</div>
      <div class="fr-note">照片文件磁盘占用：${fmtMB(info.photoBytesOnDisk)}；服务器剩余磁盘：${fmtGB(info.diskFreeBytes)} / 共 ${fmtGB(info.diskTotalBytes)}</div>
      ${lowDisk ? '<div class="fr-err">磁盘剩余空间已接近保护线，照片上传会被自动保护性暂停，请先清理存储。</div>' : '<div class="fr-note">磁盘保护闸：剩余空间低于阈值时自动暂停新上传，保护数据库安全。</div>'}
      <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap;margin-top:var(--sp-2)">
        <button class="pl-btn small" id="photo-gc-btn" type="button">清理无引用残留文件</button>
      </div>
      <div class="fr-note" id="photo-gc-msg"></div>
    </div>
    <div class="card fr-form">
      <div class="ad-sec-title">NAS 异地备份说明</div>
      <div class="fr-note">NAS 只作异地备份目的地，网站运行不实时连接 NAS。在 NAS 上配置定时执行仓库母本 <code>tools/deploy/nas-pull-backup.sh</code>（建议每天 04:30），NAS 会主动从服务器拉取照片与数据库快照（只增不删）。如需在 NAS 的 Immich 里浏览备份，把备份目录只读挂载并设为 Immich「外部图库」即可。</div>
    </div>
    <div class="card fr-form">
      <div class="ad-sec-title">数据库手动备份</div>
      <div class="fr-note">自动备份：每天 03:53 在服务器生成 SQLite 一致性快照与照片/轨迹目录的硬链接快照（保留 14 天快照目录，不重复占用媒体空间）。</div>
      <button class="pl-btn primary" id="bk-now-btn" type="button">立即手动备份数据库</button>
      <div class="fr-note" id="bk-now-msg"></div>
    </div>`;

  body.querySelector('#photo-gc-btn').onclick = async () => {
    const msg = body.querySelector('#photo-gc-msg');
    msg.textContent = '正在清理…';
    try {
      const r = await apiFetch('/api/v1/admin/photo-gc', { method: 'POST', body: {} });
      msg.textContent = `清理完成：本次回收无引用残留文件 ${r.removedFiles} 个。`;
      onToast('残留文件清理完成');
    } catch (e) { msg.textContent = '清理失败：' + e.message; }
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
