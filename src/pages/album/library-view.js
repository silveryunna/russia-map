// 相册「照片」Tab 纯 HTML 视图（媒体库时间流 / 筛选 / 多选条 / 最近删除 / 网格与地图切换；事件走 album.js 统一委托）
import { photoImageUrl } from '../../client/media/photo-url.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const VIS_SHORT = { private: '私有', team: '团队', public: '公开' };

export function photoCardInnerHtml(p, st) {
  const selected = st.selectedIds.has(p.id);
  const fav = p.isFavorite && p.mine;
  return `<div class="am-ph-imgwrap">
      <img src="${esc(photoImageUrl(p.id, 'thumb'))}" alt="${esc(p.note || '照片')}" loading="lazy" decoding="async" />
      ${st.selectMode ? `<span class="am-check${selected ? ' is-on' : ''}"></span>` : ''}
      ${fav ? '<span class="am-fav-tag">精选</span>' : ''}
    </div>`;
}

export function photoGridHtml(photos, st) {
  if (!photos.length) {
    return `<div class="am-empty" data-am-empty>${st.trashMode ? '最近删除里还没有照片。' : (st.loggedIn ? '还没有照片。点上方「导入」上传旅行照片，或在点位详情卡里直接传图。' : '登录后上传你的旅行照片；也可以先看看朋友们的公开相册。')}</div>`;
  }
  const colsClass = `am-cols-${st.gridCols || 3}`;
  // 按日期分组（仅非多选普通视图按日期分组；保持轻量：连续同日期插入分组标题）
  let html = `<div class="am-grid ${colsClass}" data-am-grid>`;
  let lastDay = '';
  for (const p of photos) {
    const ms = p.takenAtMs || 0;
    const day = ms ? new Date(ms).toLocaleDateString('zh-CN') : '';
    if (!st.selectMode && day && day !== lastDay) {
      html += `</div><div class="am-day-head">${esc(day)}</div><div class="am-grid ${colsClass}">`;
      lastDay = day;
    }
    html += `<article class="am-ph-card" data-photo-card="${esc(p.id)}" tabindex="0" role="button" aria-label="查看照片">
      ${photoCardInnerHtml(p, st)}
      <div class="am-ph-meta"><span class="am-ph-vis">${st.trashMode ? '回收站' : (VIS_SHORT[p.visibility] || '')}</span>${p.note ? `<span class="am-ph-note">${esc(p.note.slice(0, 14))}</span>` : ''}</div>
    </article>`;
  }
  html += '</div>';
  if (!st.trashMode && photos.length < (st.photosTotal || 0)) {
    html += `<div class="am-more-row"><button type="button" class="pl-btn" data-act="load-more-photos">加载更多（已看 ${photos.length}/${st.photosTotal}）</button></div>`;
  }
  return html;
}

export function libraryHtml(st) {
  const visOpts = [
    ['all', '全部'], ['favorite', '精选'], ['public', '公开'], ['team', '团队'], ['private', '私有'],
  ];
  const cols = [2, 3, 4].map((n) => `<button type="button" class="am-mini-btn${st.gridCols === n ? ' is-on' : ''}" data-act="set-cols" data-cols="${n}" aria-label="${n}列网格">${n}列</button>`).join('');
  return `<div class="am-toolbar">
      <div class="am-row-between">
        <div class="am-seg">
          <button type="button" class="${!st.mapMode ? 'is-on' : ''}" data-act="grid-mode">网格</button>
          <button type="button" class="${st.mapMode ? 'is-on' : ''}" data-act="map-mode">照片地图</button>
        </div>
        <div class="am-tools-inline">
          ${!st.mapMode ? `<div class="am-tools-inline">${cols}</div>` : ''}
          <button type="button" class="am-mini-btn${st.selectMode ? ' is-on' : ''}" data-act="toggle-select">${st.selectMode ? '完成' : '选择'}</button>
          ${st.loggedIn ? `<button type="button" class="am-mini-btn${st.trashMode ? ' is-on' : ''}" data-act="toggle-trash">${st.trashMode ? '返回照片库' : '最近删除'}</button>` : ''}
        </div>
      </div>
      ${!st.trashMode ? `<div class="am-chips">${visOpts.map(([k, label]) => `<button type="button" class="am-chip${st.visFilter === k ? ' is-on' : ''}" data-act="filter-vis" data-vis="${k}">${label}</button>`).join('')}</div>` : '<div class="am-sub-tip">回收站中的照片保留 30 天，恢复后自动回到原相册与点位挂图。</div>'}
    </div>
    <div id="am-photo-stage"></div>
    ${st.selectMode ? batchBarHtml(st) : ''}`;
}

function batchBarHtml(st) {
  const n = st.selectedIds.size;
  if (st.trashMode) {
    return `<div class="am-batch-bar" data-am-batch><span class="am-batch-cnt">已选 ${n} 张</span>
      <button type="button" class="pl-btn small primary" data-act="batch-restore"${n ? '' : ' disabled'}>恢复</button>
      <button type="button" class="pl-btn small danger" data-act="batch-purge"${n ? '' : ' disabled'}>彻底删除</button>
    </div>`;
  }
  return `<div class="am-batch-bar" data-am-batch><span class="am-batch-cnt">已选 ${n}</span>
    <button type="button" class="pl-btn small" data-act="batch-place"${n ? '' : ' disabled'}>挂到点位</button>
    <button type="button" class="pl-btn small" data-act="batch-album"${n ? '' : ' disabled'}>加入相册</button>
    <button type="button" class="pl-btn small" data-act="batch-vis"${n ? '' : ' disabled'}>可见性</button>
    <button type="button" class="pl-btn small" data-act="batch-fav"${n ? '' : ' disabled'}>标星</button>
    <button type="button" class="pl-btn small danger" data-act="batch-delete"${n ? '' : ' disabled'}>删除</button>
  </div>`;
}
