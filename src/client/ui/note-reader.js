// 全屏笔记阅读/编辑页（小红书式阅读体验 + 终末地信号黄点缀）：
// - 正文用 renderMarkdown(normalizePhotoUrls(body)) 保留图片原位渲染（不抽散图文上下文；## 变标题、** 变粗体）；
// - 点击正文任意图片调用项目统一 photo-viewer 手势大图（左右滑、双击缩放、下滑关，进共享 OverlayStack LIFO）；
// - 书签收藏接 note-fav-store（localStorage 即时一致 + SyncCore 多端同步），订阅实时刷新；不伪造点赞/评论数；
// - 本人可编辑标题/正文/标签/关联点位（走现成 PATCH /posts/:id）、改三态可见性；admin 对他人仅可删除处置；
// - 关闭统一交 getAppOverlayStack（Esc / 安卓 backButton LIFO），本模块绝不自挂 keydown。
import { renderMarkdown } from '../../domain/markdown.js';
import { extractNoteImages, normalizePhotoUrls, noteDisplayTitle } from '../../domain/note/summary.js';
import { createPostsApi } from '../api/modules/posts.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { iconSvg } from '../../shared/ui/ui-icons.js';
import { openPhotoViewer } from './photo-viewer.js';
import { isNoteFavorite, toggleFavoriteNote, subscribeNoteFav } from '../storage/note-fav-store.js';

const READER_OVERLAY_ID = 'note-reader-page';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmtDateTime = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export function visText(vis) {
  return vis === 'private' ? '仅自己可见' : (vis === 'team' ? '团队可见' : '公开');
}

export function openNoteReader({
  post, me = null, points = [], onChanged = null, onToast = null, onClose = null, doc = document,
} = {}) {
  if (!post || typeof document === 'undefined') return null;
  const toast = (m) => { if (onToast) onToast(m); else if (globalThis.alert) globalThis.alert(m); };
  const stack = getAppOverlayStack(doc);
  if (stack.isOpen(READER_OVERLAY_ID)) stack.close(READER_OVERLAY_ID, 'switch-note');

  let current = { ...post };
  let mode = 'read'; // read | edit
  let busy = false;
  const postsApi = createPostsApi();
  const pointById = new Map((points || []).filter((p) => p && p.id).map((p) => [p.id, p]));

  const isOwner = () => !!me && current.ownerId === me.id;
  const canDelete = () => isOwner() || !!(me && me.role === 'admin');
  const authorName = () => current.author || (isOwner() && (me.display || me.username)) || '旅行成员';

  const root = doc.createElement('div');
  root.className = 'note-reader-page ov-panel-root';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '笔记详情');
  root.setAttribute('data-note-reader', '1');

  const favBtnHtml = () => {
    const on = isNoteFavorite(current.id);
    return `<button type="button" class="nr-icon-btn${on ? ' is-on' : ''}" data-nr-fav aria-label="${on ? '取消收藏' : '收藏笔记'}" aria-pressed="${on ? 'true' : 'false'}" title="收藏（多端同步）">${iconSvg('bookmark')}</button>`;
  };

  function renderReadHtml() {
    const title = current.title && current.title.trim() ? current.title.trim() : '';
    const bodyNorm = normalizePhotoUrls(current.body || '');
    const imgsCount = extractNoteImages(bodyNorm).length;
    const tags = Array.isArray(current.tags) ? current.tags.filter(Boolean) : [];
    const linkedPoint = current.pointId ? pointById.get(current.pointId) : null;

    return `
      <div class="nr-scroll">
        <div class="nr-author">
          <div class="nr-avatar">${esc(authorName().slice(0, 1).toUpperCase())}</div>
          <div class="nr-author-meta">
            <div class="nr-author-name">${esc(authorName())}</div>
            <div class="nr-author-sub">
              ${current.createdAt ? `<span>${esc(fmtDateTime(current.createdAt))}</span>` : ''}
              ${current.visibility ? `<span class="nr-vis-chip">${esc(visText(current.visibility))}</span>` : ''}
            </div>
          </div>
        </div>
        <div class="nr-content">
          ${title ? `<h1 class="nr-title">${esc(title)}</h1>` : ''}
          ${imgsCount > 0 ? `<div class="nr-img-hint">${imgsCount} 张图 · 点击正文图片可放大、左右滑浏览</div>` : ''}
          <div class="nr-md" data-nr-body>${bodyNorm.trim() ? renderMarkdown(bodyNorm) : '<p class="nr-empty-body">这篇笔记还没有正文。</p>'}</div>
          ${tags.length ? `<div class="nr-tags">${tags.map((t) => `<span class="nr-tag">#${esc(t)}</span>`).join('')}</div>` : ''}
          ${current.pointId ? `
            <div class="nr-point-card">
              <div class="nr-point-ic">${iconSvg('pin')}</div>
              <div class="nr-point-txt">
                <div class="nr-point-name">${esc(linkedPoint ? linkedPoint.name : current.pointId)}</div>
                <div class="nr-point-city">${esc(linkedPoint && linkedPoint.city ? linkedPoint.city : '关联点位')}</div>
              </div>
              <a class="nr-point-go" href="./map.html?pid=${encodeURIComponent(current.pointId)}">去地图查看 ›</a>
            </div>` : ''}
          ${isOwner() || canDelete() ? `
            <div class="nr-owner-box">
              ${isOwner() ? `
                <div class="nr-vis-row" role="group" aria-label="修改笔记可见范围">
                  <span class="nr-meta-label">可见范围</span>
                  ${[['private', '仅自己'], ['team', '团队'], ['public', '公开']].map(([v, label]) => `<button type="button" class="nr-vis-btn${current.visibility === v ? ' is-on' : ''}" data-nr-vis="${v}" aria-pressed="${current.visibility === v ? 'true' : 'false'}"${busy ? ' disabled' : ''}>${label}</button>`).join('')}
                </div>` : '<div class="nr-foot-meta">管理员内容处置（不修改他人正文）</div>'}
              <div class="nr-owner-actions">
                ${isOwner() ? `<button type="button" class="nr-edit-btn" data-nr-edit${busy ? ' disabled' : ''}>编辑笔记</button>` : ''}
                ${canDelete() ? `<button type="button" class="nr-del-btn" data-nr-del${busy ? ' disabled' : ''}>删除</button>` : ''}
              </div>
            </div>` : ''}
          <div class="nr-foot-meta">发布于 ${esc(fmtDateTime(current.createdAt || current.updatedAt) || '—')}${current.updatedAt && current.updatedAt !== current.createdAt ? ` · 编辑于 ${esc(fmtDateTime(current.updatedAt))}` : ''} · 内容按你设定的可见范围分享</div>
        </div>
      </div>`;
  }

  function renderEditHtml() {
    const pt = current.pointId ? pointById.get(current.pointId) : null;
    return `
      <div class="nr-scroll">
        <div class="nr-edit-form" data-nr-edit-form>
          <label class="nr-field">标题
            <input id="nr-edit-title" class="nr-input" type="text" maxlength="120" value="${esc(current.title || '')}" placeholder="给笔记起个标题（可选）" />
          </label>
          <label class="nr-field">正文（支持 Markdown，插图可放任意段落）
            <textarea id="nr-edit-body" class="nr-input nr-textarea" rows="11" placeholder="记录你的路线、机位、避坑与心情…">${esc(current.body || '')}</textarea>
          </label>
          <div class="nr-edit-row">
            <button type="button" class="pl-btn small" data-nr-edit-insert-photo>插入照片</button>
            <span class="nr-foot-meta">插入图片写在光标位置，支持图文混排</span>
          </div>
          <div class="nr-grid-2">
            <label class="nr-field">关联点位（可选）
              <input id="nr-edit-point" class="nr-input" list="nr-edit-dl" value="${esc(pt ? pt.name : '')}" placeholder="输入名称选择" autocomplete="off" />
              <datalist id="nr-edit-dl">${(points || []).filter((p) => p && !p.pending).map((p) => `<option value="${esc(p.name)}">${esc(p.city)}</option>`).join('')}</datalist>
            </label>
            <label class="nr-field">标签（逗号分隔）
              <input id="nr-edit-tags" class="nr-input" type="text" value="${esc((current.tags || []).join(', '))}" placeholder="如 莫斯科, 攻略" />
            </label>
          </div>
          <label class="nr-field">可见范围
            <select id="nr-edit-vis" class="nr-input">
              <option value="private"${current.visibility === 'private' ? ' selected' : ''}>仅自己可见</option>
              <option value="team"${current.visibility === 'team' ? ' selected' : ''}>团队可见</option>
              <option value="public"${current.visibility === 'public' ? ' selected' : ''}>公开（任何人含游客可见）</option>
            </select>
          </label>
          <div class="nr-edit-actions">
            <button type="button" class="nr-save-btn" data-nr-save-edit${busy ? ' disabled' : ''}>${busy ? '保存中…' : '保存修改'}</button>
            <button type="button" class="nr-cancel-btn" data-nr-cancel-edit${busy ? ' disabled' : ''}>放弃修改</button>
          </div>
        </div>
      </div>`;
  }

  function renderAll() {
    root.innerHTML = `
      <div class="nr-topbar">
        <button type="button" class="nr-icon-btn" data-nr-back aria-label="返回" title="返回">${iconSvg('chevL')}</button>
        <span class="nr-top-title">${mode === 'edit' ? '编辑笔记' : '笔记'}</span>
        <div class="nr-top-right">
          ${mode === 'read' ? favBtnHtml() : ''}
          <button type="button" class="nr-icon-btn" data-nr-close aria-label="关闭笔记" title="关闭">${iconSvg('x')}</button>
        </div>
      </div>
      ${mode === 'edit' ? renderEditHtml() : renderReadHtml()}`;
  }

  function closeReader(reason = 'close') {
    stack.close(READER_OVERLAY_ID, reason);
  }

  function insertPhotoIntoEditor() {
    // 复用相册选择器，把永久图片相对路径片段插入光标处（编辑态不刷新 innerHTML，保留光标）
    import('../api/modules/photos.js').then(({ createPhotosApi }) =>
      import('./photo-picker-sheet.js').then(({ openPhotoPicker }) => {
        import('../media/photo-url.js').then(({ photoImageUrl }) => {
          openPhotoPicker({
            api: createPhotosApi(), multi: true, title: '插入照片到笔记',
            onPick: (chosen) => {
              const ta = root.querySelector('#nr-edit-body');
              if (!ta || !chosen.length) return;
              const snippet = chosen.map((p) => `![${(p.note || '照片').replace(/[\[\]]/g, '')}](${photoImageUrl(p.id, 'view')})`).join('\n\n');
              const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
              const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : ta.value.length;
              const before = ta.value.slice(0, start), after = ta.value.slice(end);
              const padB = before && !before.endsWith('\n') ? '\n\n' : '';
              const padA = after && !after.startsWith('\n') ? '\n\n' : '';
              ta.value = before + padB + snippet + padA + after;
              ta.focus();
            },
          });
        });
      })
    ).catch(() => toast('照片选择器加载失败'));
  }

  async function saveEdit() {
    if (busy) return;
    const title = (root.querySelector('#nr-edit-title')?.value || '').trim();
    const body = (root.querySelector('#nr-edit-body')?.value || '').trim();
    const ptName = (root.querySelector('#nr-edit-point')?.value || '').trim();
    const vis = root.querySelector('#nr-edit-vis')?.value || current.visibility || 'private';
    const tags = (root.querySelector('#nr-edit-tags')?.value || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean).slice(0, 10);
    if (!body && !title) { toast('标题与正文至少填写一项'); return; }
    let pointId = '';
    if (ptName) {
      const p = (points || []).find((x) => x.name === ptName) || (points || []).find((x) => x.id === ptName);
      if (!p) { toast('请从下拉列表选择有效点位名称，或留空不关联点位'); return; }
      pointId = p.id;
    }
    busy = true;
    renderAll();
    try {
      const resp = await postsApi.updatePost(current.id, { visibility: vis, title, body, pointId, tags });
      const merged = { ...current, visibility: vis, title, body, pointId, tags, ...((resp && resp.post) || {}) };
      if (!resp || !resp.post || resp.post.title === undefined) merged.title = title;
      if (!resp || !resp.post || resp.post.body === undefined) merged.body = body;
      if (!resp || !resp.post || resp.post.tags === undefined) merged.tags = tags;
      merged.author = merged.author || current.author;
      current = merged;
      busy = false;
      mode = 'read';
      if (root.isConnected) renderAll();
      toast('笔记已保存');
      if (onChanged) onChanged({ type: 'update', post: { ...current } });
    } catch (err) {
      busy = false;
      if (root.isConnected) renderAll();
      toast('保存失败：' + ((err && err.message) || ''));
    }
  }

  root.onclick = async (e) => {
    const imgEl = e.target && e.target.closest && e.target.closest('.nr-md img');
    if (imgEl) {
      e.preventDefault();
      const imgs = extractNoteImages(normalizePhotoUrls(current.body || ''));
      const src = imgEl.getAttribute('src') || imgEl.src;
      let idx = imgs.indexOf(src);
      if (idx < 0) {
        const norm = normalizePhotoUrls(src);
        idx = Math.max(0, imgs.indexOf(norm));
      }
      if (imgs.length) {
        openPhotoViewer({
          items: imgs.map((u, i) => ({ id: `note_img_${i}`, directUrl: u, note: current.title || noteDisplayTitle(current, 30), visibility: current.visibility })),
          index: Math.max(0, idx),
          title: '笔记照片',
          actions: [],
        });
      }
      return;
    }

    const t = e.target && e.target.closest ? e.target.closest('button, a') : null;
    if (!t || !root.contains(t)) return;

    if (t.hasAttribute('data-nr-back')) {
      if (mode === 'edit') {
        if (globalThis.confirm('放弃本次未保存的修改，返回阅读？')) { mode = 'read'; renderAll(); }
        return;
      }
      closeReader('back');
      return;
    }
    if (t.hasAttribute('data-nr-close')) { closeReader('x'); return; }
    if (t.hasAttribute('data-nr-fav')) {
      const on = toggleFavoriteNote(current.id);
      t.classList.toggle('is-on', on);
      t.setAttribute('aria-pressed', on ? 'true' : 'false');
      t.setAttribute('aria-label', on ? '取消收藏' : '收藏笔记');
      return;
    }
    if (t.hasAttribute('data-nr-edit')) { if (!busy) { mode = 'edit'; renderAll(); } return; }
    if (t.hasAttribute('data-nr-cancel-edit')) {
      if (busy) return;
      if (globalThis.confirm('放弃本次未保存的修改？')) { mode = 'read'; renderAll(); }
      return;
    }
    if (t.hasAttribute('data-nr-edit-insert-photo')) { insertPhotoIntoEditor(); return; }
    if (t.hasAttribute('data-nr-save-edit')) { await saveEdit(); return; }

    if (t.hasAttribute('data-nr-vis')) {
      const v = t.getAttribute('data-nr-vis');
      if (busy || !v || v === current.visibility || !isOwner()) return;
      busy = true;
      renderAll();
      try {
        const resp = await postsApi.updatePost(current.id, { visibility: v });
        current = { ...current, visibility: v, ...((resp && resp.post) || {}) };
        toast(`已设为「${visText(v)}」`);
        if (onChanged) onChanged({ type: 'vis', post: { ...current } });
      } catch (err) {
        toast('可见性修改失败：' + ((err && err.message) || ''));
      } finally {
        busy = false;
        if (root.isConnected) renderAll();
      }
      return;
    }

    if (t.hasAttribute('data-nr-del')) {
      if (busy || !globalThis.confirm('删除这篇笔记？删除后不可恢复。')) return;
      busy = true;
      renderAll();
      try {
        await postsApi.deletePost(current.id);
        if (onChanged) onChanged({ type: 'delete', id: current.id });
        closeReader('deleted');
        toast('已删除');
      } catch (err) {
        busy = false;
        if (root.isConnected) renderAll();
        toast('删除失败：' + ((err && err.message) || ''));
      }
    }
  };

  const unsubFav = subscribeNoteFav(() => {
    if (!root.isConnected) return;
    const btn = root.querySelector('[data-nr-fav]');
    if (btn) {
      const on = isNoteFavorite(current.id);
      btn.classList.toggle('is-on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  });

  renderAll();
  stack.open({
    id: READER_OVERLAY_ID,
    modal: true,
    className: 'note-reader-ov',
    el: root,
    onClose: (reason) => {
      unsubFav();
      if (onClose) onClose(reason);
    },
  });
  return { el: root, close: (reason = 'api') => closeReader(reason), current: () => current };
}

export function closeNoteReader(reason = 'api', doc = document) {
  if (typeof document === 'undefined') return false;
  const stack = getAppOverlayStack(doc);
  return stack.isOpen(READER_OVERLAY_ID) ? stack.close(READER_OVERLAY_ID, reason) : false;
}
