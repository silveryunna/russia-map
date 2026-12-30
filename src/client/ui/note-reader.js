// 全屏笔记阅读页（参考小红书笔记详情信息架构：返回栏 + 作者行 + 大图轮播 + 干净正文排版 + 话题/关联点位 + 本人管理）：
// - 用 renderMarkdown 安全渲染正文（## 变真标题、** 变粗体），Markdown 图片提取到顶部大图轮播不再重复内嵌；
// - 收藏书签为真实本机持久化（localStorage note.favs.v1），绝不伪造点赞/评论数字；
// - 全站共享 OverlayStack 管理 Esc / 安卓 backButton LIFO，本模块不自行监听 keydown。
import { renderMarkdown } from '../../domain/markdown.js';
import { extractNoteImages, stripMarkdownImages } from '../../domain/note/summary.js';
import { createPostsApi } from '../api/modules/posts.js';
import { getAppOverlayStack } from '../../shared/ui/back-manager.js';
import { iconSvg } from '../../shared/ui/ui-icons.js';

export const NOTE_FAVS_KEY = 'note.favs.v1';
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

export function readFavoriteNoteIds(storage = globalThis.localStorage) {
  try {
    const raw = storage && storage.getItem(NOTE_FAVS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x) : [];
  } catch { return []; }
}

export function isNoteFavorite(id, storage = globalThis.localStorage) {
  return readFavoriteNoteIds(storage).includes(String(id || ''));
}

export function toggleFavoriteNote(id, storage = globalThis.localStorage) {
  const key = String(id || '');
  if (!key) return false;
  const current = readFavoriteNoteIds(storage);
  const had = current.includes(key);
  const next = had ? current.filter((x) => x !== key) : [...current, key];
  try { if (storage) storage.setItem(NOTE_FAVS_KEY, JSON.stringify(next)); } catch { /* 存储满时仅本次不持久 */ }
  return !had;
}

export function openNoteReader({
  post, me = null, points = [], onChanged = null, onToast = null, onClose = null, doc = document,
} = {}) {
  if (!post || typeof document === 'undefined') return null;
  const toast = (m) => { if (onToast) onToast(m); else if (globalThis.alert) globalThis.alert(m); };
  const stack = getAppOverlayStack(doc);
  if (stack.isOpen(READER_OVERLAY_ID)) stack.close(READER_OVERLAY_ID, 'switch-note');

  let current = { ...post };
  let images = extractNoteImages(current.body);
  let imgIndex = 0;
  let busy = false;
  const postsApi = createPostsApi();

  const pointById = new Map((points || []).filter((p) => p && p.id).map((p) => [p.id, p]));
  const authorName = () => current.author || (me && (me.display || me.username)) || '旅行成员';
  const canManage = () => !!me && (current.ownerId === me.id || me.role === 'admin');

  const root = doc.createElement('div');
  root.className = 'note-reader-page ov-panel-root';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '笔记详情');
  root.setAttribute('data-note-reader', '1');

  function renderAll() {
    const title = current.title && current.title.trim() ? current.title.trim() : '';
    const imgsHtml = images.length ? `
      <div class="nr-carousel" data-nr-carousel>
        <img class="nr-photo" src="${esc(images[imgIndex] || images[0])}" alt="${esc(title || '笔记照片')}" />
        ${images.length > 1 ? `
          <span class="nr-count">${imgIndex + 1}/${images.length}</span>
          <button type="button" class="nr-nav-btn is-prev" data-nr-prev aria-label="上一张">${iconSvg('chevL')}</button>
          <button type="button" class="nr-nav-btn is-next" data-nr-next aria-label="下一张">${iconSvg('chevR')}</button>` : ''}
      </div>
      ${images.length > 1 ? `<div class="nr-dots">${images.map((_, i) => `<button type="button" class="nr-dot${i === imgIndex ? ' is-on' : ''}" data-nr-dot="${i}" aria-label="第 ${i + 1} 张"></button>`).join('')}</div>` : ''}` : '';

    const tags = Array.isArray(current.tags) ? current.tags.filter(Boolean) : [];
    const linkedPoint = current.pointId ? pointById.get(current.pointId) : null;
    const favOn = isNoteFavorite(current.id);

    root.innerHTML = `
      <div class="nr-topbar">
        <button type="button" class="nr-icon-btn" data-nr-back aria-label="返回">${iconSvg('chevL')}</button>
        <span class="nr-top-title">笔记</span>
        <div class="nr-top-right">
          <button type="button" class="nr-icon-btn${favOn ? ' is-on' : ''}" data-nr-fav aria-label="${favOn ? '取消收藏' : '收藏笔记'}" aria-pressed="${favOn ? 'true' : 'false'}" title="收藏到本机书签">${iconSvg('bookmark')}</button>
        </div>
      </div>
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
        ${imgsHtml}
        <div class="nr-content">
          ${title ? `<h1 class="nr-title">${esc(title)}</h1>` : ''}
          <div class="nr-md" data-nr-body>${renderMarkdown(stripMarkdownImages(current.body || ''))}</div>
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
          ${canManage() ? `
            <div class="nr-owner-box">
              <div class="nr-vis-row" role="group" aria-label="修改笔记可见范围">
                <span class="nr-foot-meta">可见范围</span>
                ${[['private', '仅自己'], ['team', '团队'], ['public', '公开']].map(([v, label]) => `<button type="button" class="nr-vis-btn${current.visibility === v ? ' is-on' : ''}" data-nr-vis="${v}" aria-pressed="${current.visibility === v ? 'true' : 'false'}"${busy ? ' disabled' : ''}>${label}</button>`).join('')}
              </div>
              <button type="button" class="nr-del-btn" data-nr-del${busy ? ' disabled' : ''}>删除这篇笔记</button>
            </div>` : ''}
          <div class="nr-foot-meta">发布于 ${esc(fmtDateTime(current.createdAt || current.updatedAt) || '—')} · 内容按你设定的可见范围分享</div>
        </div>
      </div>`;
  }

  root.onclick = async (e) => {
    const t = e.target && e.target.closest ? e.target.closest('button, a') : null;
    if (!t || !root.contains(t)) return;
    if (t.hasAttribute('data-nr-back')) { stack.close(READER_OVERLAY_ID, 'back'); return; }
    if (t.hasAttribute('data-nr-fav')) {
      const on = toggleFavoriteNote(current.id);
      t.classList.toggle('is-on', on);
      t.setAttribute('aria-pressed', on ? 'true' : 'false');
      t.setAttribute('aria-label', on ? '取消收藏' : '收藏笔记');
      return;
    }
    if (t.hasAttribute('data-nr-prev') && images.length > 1) {
      imgIndex = (imgIndex - 1 + images.length) % images.length;
      renderAll();
      return;
    }
    if (t.hasAttribute('data-nr-next') && images.length > 1) {
      imgIndex = (imgIndex + 1) % images.length;
      renderAll();
      return;
    }
    if (t.hasAttribute('data-nr-dot')) {
      imgIndex = Number(t.getAttribute('data-nr-dot')) || 0;
      renderAll();
      return;
    }
    if (t.hasAttribute('data-nr-vis')) {
      const v = t.getAttribute('data-nr-vis');
      if (busy || !v || v === current.visibility) return;
      busy = true;
      renderAll();
      try {
        await postsApi.updatePost(current.id, { visibility: v });
        current = { ...current, visibility: v };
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
        stack.close(READER_OVERLAY_ID, 'deleted');
        toast('已删除');
      } catch (err) {
        busy = false;
        if (root.isConnected) renderAll();
        toast('删除失败：' + ((err && err.message) || ''));
      }
    }
  };

  root.addEventListener('error', (ev) => {
    const t = ev.target;
    if (t && t.tagName === 'IMG' && t.classList && t.classList.contains('nr-photo')) {
      t.alt = '图片暂时未能加载（联网后重试）';
      t.classList.add('is-broken');
    }
  }, true);

  renderAll();
  stack.open({
    id: READER_OVERLAY_ID,
    modal: true,
    className: 'note-reader-ov',
    el: root,
    onClose: (reason) => { if (onClose) onClose(reason); },
  });
  return { el: root, close: (reason = 'api') => stack.close(READER_OVERLAY_ID, reason), current: () => current };
}

export function closeNoteReader(reason = 'api', doc = document) {
  if (typeof document === 'undefined') return false;
  const stack = getAppOverlayStack(doc);
  return stack.isOpen(READER_OVERLAY_ID) ? stack.close(READER_OVERLAY_ID, reason) : false;
}
