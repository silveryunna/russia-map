// 相册「相册」Tab 纯 HTML 视图（相册封面卡网格 + 草稿成集勾选 + 相册详情与设置）
import { photoImageUrl } from '../../client/media/photo-url.js';
import { draftCoverHtml } from '../../shared/ui/place-tile.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VIS_LABEL = { private: '仅自己可见', team: '团队可见', public: '公开' };

export function albumsHomeHtml(st) {
  const list = st.albums || [];
  const cards = list.map((a) => `<article class="am-album-card" data-album-card="${esc(a.id)}" role="button" tabindex="0">
      <div class="am-alb-cover">
        ${draftCoverHtml({ id: a.id, categoryId: 'culture.memorial', type: '相册' }, { categoryId: 'culture.memorial' })}
        ${a.coverThumbUrl ? `<img class="pt-photo is-ready" src="${esc(photoImageUrl(a.coverPhotoId || '', 'thumb') || a.coverThumbUrl)}" alt="${esc(a.title)}" loading="lazy" />` : ''}
        ${a.mine ? `<button type="button" class="am-vis-pill" data-act="album-vis-menu" data-album="${esc(a.id)}">${VIS_LABEL[a.visibility] || a.visibility}</button>` : `<span class="am-vis-pill">${VIS_LABEL[a.visibility] || a.visibility}</span>`}
      </div>
      <div class="am-alb-body">
        <div class="am-alb-title">${esc(a.title)}</div>
        <div class="am-alb-sub">${a.count || 0} 张${a.author && !a.mine ? ` · ${esc(a.author)}` : ''}</div>
      </div>
    </article>`).join('');

  return `<div class="am-toolbar">
      <div class="am-row-between">
        <div class="am-sub-tip">${st.loggedIn ? '相册只是收纳照片的合集；删掉相册不会删除照片或点位挂图。' : '浏览公开与团队相册（登录后可创建自己的相册）。'}</div>
      </div>
      ${st.loggedIn ? `<div class="am-btn-row">
        <button type="button" class="pl-btn primary" data-act="new-album">新建相册</button>
        <button type="button" class="pl-btn" data-act="auto-draft">按日期城市帮我整理</button>
      </div>` : ''}
    </div>
    ${list.length ? `<div class="am-album-grid">${cards}</div>` : '<div class="am-empty">还没有可见的相册。点「新建相册」创建第一本，或去「导入」直接上传照片。</div>'}
    ${st.draftState ? draftPickerHtml(st.draftState) : ''}`;
}

function draftPickerHtml(ds) {
  const drafts = ds.drafts || [];
  return `<div class="am-card-box" data-am-drafts>
    <div class="am-row-between"><b>旅行整理草稿（勾选要创建的合集）</b><button type="button" class="am-mini-btn" data-act="close-drafts">收起</button></div>
    ${ds.loading ? '<div class="am-sub-tip">正在按拍摄日期与城市归类…</div>' : (drafts.length ? drafts.map((d, i) => {
      const checked = ds.selected.has(i) ? ' checked' : '';
      return `<label class="am-draft-row"><input type="checkbox" data-draft-idx="${i}"${checked} /> <span class="am-draft-title">${esc(d.title)}</span><span class="am-sub-tip">${d.count} 张</span></label>`;
    }).join('') : '<div class="am-sub-tip">暂无可归类的照片。</div>')}
    <div class="am-btn-row" style="margin-top:var(--sp-3)"><button type="button" class="pl-btn primary" data-act="create-drafts"${drafts.length ? '' : ' disabled'}>创建选中的相册</button></div>
  </div>`;
}

export function albumDetailHtml(detail, st) {
  if (!detail || !detail.album) return '<div class="am-empty">相册加载中…</div>';
  const a = detail.album;
  const photos = detail.photos || [];
  return `<div class="am-toolbar">
      <div class="am-row-between">
        <button type="button" class="pl-btn small" data-act="album-back">‹ 相册列表</button>
        ${a.mine ? `<button type="button" class="pl-btn small danger" data-act="delete-album">解散相册</button>` : ''}
      </div>
      <div class="am-alb-head">
        <div class="am-alb-title-lg">${esc(a.title)}</div>
        ${a.description ? `<div class="am-sub-tip">${esc(a.description)}</div>` : ''}
        <div class="am-row-between" style="margin-top:var(--sp-2)">
          ${a.mine
            ? `<button type="button" class="am-chip" data-act="album-vis-menu" data-album="${esc(a.id)}">相册入口：${VIS_LABEL[a.visibility] || a.visibility}</button>`
            : `<span class="am-chip">${VIS_LABEL[a.visibility] || a.visibility} · ${esc(a.author || '')}</span>`}
          <span class="am-sub-tip">共 ${photos.length} 张</span>
        </div>
        ${a.mine ? `<div class="am-btn-row" style="margin-top:var(--sp-2)">
          <button type="button" class="pl-btn small" data-act="add-existing-photos">添加已有照片</button>
          <button type="button" class="pl-btn small" data-act="upload-into-album" data-album="${esc(a.id)}">上传新照片到此相册</button>
          <button type="button" class="pl-btn small" data-act="toggle-album-sort">排序：${a.sortMode === 'taken' ? '按拍摄时间' : '手动顺序'}</button>
        </div>` : ''}
        ${a.mine && a.hiddenCount ? `<div class="am-notice" data-am-hidden-tip>
          <div>相册内有 ${a.hiddenCount} 张照片为非公开状态（仅自己或团队可见，其他访客看不到这些照片）。</div>
          <button type="button" class="pl-btn small" data-act="sync-album-vis">一键把相册内全部照片同步为相册同级可见性</button>
        </div>` : ''}
      </div>
    </div>
    ${photos.length ? `<div class="am-grid am-cols-${st.gridCols || 3}" data-am-grid>${photos.map((p) => `<article class="am-ph-card" data-album-photo="${esc(p.id)}" role="button" tabindex="0"><div class="am-ph-imgwrap"><img src="${esc(photoImageUrl(p.id, 'thumb'))}" alt="${esc(p.note || '')}" loading="lazy" /></div></article>`).join('')}</div>` : '<div class="am-empty">这个相册还没有可见照片。点上方「添加已有照片」或「上传新照片」。</div>'}
    ${a.mine && photos.length ? `<div class="am-sub-tip" style="margin-top:var(--sp-3)">提示：点开照片后可在详情抽屉里「移出本相册」（不会删除照片本身）。</div>` : ''}`;
}
