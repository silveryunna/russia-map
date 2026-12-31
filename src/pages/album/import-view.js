// 相册「导入」Tab 纯 HTML 视图（本地上传/可选原图/可选相册/可选点位/默认私有 + 局部上传进度与失败重试）
// N1 模式：不读取在线 NAS；NAS 作为异地备份目的地，通过 NAS 定时拉取 VPS 快照完成备份。

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function importHtml(st, albums, placeName) {
  if (!st.loggedIn) {
    return `<div class="am-empty"><b>登录后即可上传照片</b><p style="margin-top:var(--sp-2)">登录团队账号后，可以直接从手机或电脑上传旅行照片，挂到点位或放进相册。</p><div class="am-btn-row" style="margin-top:var(--sp-3)"><a class="pl-btn primary" href="./account.html" style="text-decoration:none">去登录 / 账号</a></div></div>`;
  }
  const targetAlbOpts = ['<option value="">不放进相册（仅入媒体库）</option>']
    .concat((albums || []).map((a) => `<option value="${esc(a.id)}"${st.uploadTarget.albumId === a.id ? ' selected' : ''}>${esc(a.title)}</option>`))
    .concat(['<option value="__new__">＋ 新建相册…</option>']).join('');
  return `<div class="am-card-box" data-am-import-box>
      <div class="am-sec-title">上传照片</div>
      <div class="am-sub-tip">${st.nativeUploadKit ? '原生选图模式：直接读取手机相册原图（支持 HEIC），原生解码压缩并后台持续上传，切走页面也会继续传。' : '支持 JPG / PNG / WebP；自动压缩为 2560px 高清图与 480px 缩略图，并保留 EXIF 拍摄时间与位置。'}</div>
      <div class="am-btn-row" style="margin-top:var(--sp-3)">
        ${st.nativeUploadKit ? '<button type="button" class="pl-btn primary" data-act="native-pick-upload">原生相册选图（推荐）</button>' : ''}
        <button type="button" class="${st.nativeUploadKit ? 'pl-btn' : 'pl-btn primary'}" data-act="pick-upload-files"${st.uploading ? ' disabled' : ''}>${st.uploading ? '上传中…' : (st.nativeUploadKit ? '网页选图（备用）' : '选择照片')}</button>
        <input type="file" data-am-file-input accept="image/jpeg,image/png,image/webp" multiple hidden />
      </div>
      <p class="am-sub-tip" style="margin-top:var(--sp-2)" data-am-batch-hint>${(st.batchPhotoIds && st.batchPhotoIds.length) ? '本批照片已上传：直接修改下面设置后点下方「保存到本批照片」立即生效；点上方「选择照片」则按当前设置上传新一批。' : '先在下方选好相册/可见性/点位再点选照片上传，设置会随本次上传自动生效。'}</p>
      <div class="am-form-grid">
        <label class="am-field"><span>放进相册（可选）</span><select data-up-field="albumId">${targetAlbOpts}</select></label>
        ${st.uploadTarget.albumId === '__new__' ? '<label class="am-field"><span>新相册名称</span><input type="text" data-up-field="newAlbumTitle" maxlength="80" placeholder="输入新相册名称" value="' + esc(st.uploadTarget.newAlbumTitle || '') + '" /></label>' : ''}
        <label class="am-field"><span>可见性（默认私有）</span><select data-up-field="visibility">
          <option value="private"${st.uploadTarget.visibility === 'private' ? ' selected' : ''}>仅自己可见（默认）</option>
          <option value="team"${st.uploadTarget.visibility === 'team' ? ' selected' : ''}>团队可见（登录团员）</option>
          <option value="public"${st.uploadTarget.visibility === 'public' ? ' selected' : ''}>公开（所有人）</option>
        </select></label>
        <div class="am-field"><span>挂到点位（可选，无需相册）</span><div class="am-row-between">
          <button type="button" class="pl-btn small" data-act="pick-upload-place">${st.uploadTarget.placeName ? esc(st.uploadTarget.placeName) : '选择点位'}</button>
          ${st.uploadTarget.placeId ? '<button type="button" class="am-mini-btn" data-act="clear-upload-place">清除</button>' : ''}
        </div></div>
        <label class="am-check-row"><input type="checkbox" data-up-check="keepOriginal"${st.uploadTarget.keepOriginal ? ' checked' : ''} /><span>同时保留未压缩原图原文件（占空间稍大）</span></label>
        <label class="am-check-row"><input type="checkbox" data-up-check="isFavorite"${st.uploadTarget.isFavorite ? ' checked' : ''} /><span>加入我的「精选」标星</span></label>
      </div>
      <div data-am-batch-slot>${batchSaveBarHtml(st)}</div>
      <div id="am-upload-status" class="am-upload-status">${uploadStatusHtml(st.uploadState)}</div>
      ${st.nativeUploadKit ? '<div data-am-native-upload-box style="margin-top:var(--sp-2)"></div>' : ''}
    </div>
    <div class="am-card-box am-nas-note">
      <div class="am-sec-title">NAS 只作备份，不做在线依赖</div>
      <p class="am-sub-tip">这里上传的照片保存在本站服务器，不实时连接家里的 NAS。需要异地备份时，在你的 NAS 上用本站提供的拉取脚本定时从服务器拉取照片与数据库快照（只增不删），再挂为 Immich「外部图库」即可在 NAS 的 Immich 里浏览备份。</p>
    </div>`;
}

export function uploadStatusHtml(us) {
  if (!us || (!us.total && !(us.failedItems && us.failedItems.length))) return '';
  const pct = us.total ? Math.round((us.done / us.total) * 100) : 0;
  return `<div class="am-progress-track"><div class="am-progress-fill" data-am-progress-fill style="width:${pct}%"></div></div>
    <div class="am-sub-tip" data-am-progress-text>${us.finished ? (us.failed ? `完成：成功 ${us.total - us.failed} 张，失败 ${us.failed} 张` : `全部 ${us.total} 张照片已上传`) : `正在上传 ${us.done}/${us.total} · ${esc(us.currentName || '')}`}</div>
    ${us.failedItems && us.failedItems.length ? `<div class="am-btn-row" style="margin-top:var(--sp-2)"><button type="button" class="pl-btn small" data-act="retry-failed-uploads">重试失败的 ${us.failedItems.length} 张</button></div>` : ''}`;
}

/** 原生后台上传队列状态卡 HTML（纯视图函数，按钮由 album.js 事件委托分发） */
export function nativeUploadStatusHtml(q) {
  if (!q || !(Number(q.count) > 0)) {
    return `<div class="noff-tip">原生后台上传队列当前为空。选择照片后会在这里实时显示预处理与上传进度。</div>`;
  }
  const items = Array.isArray(q.items) ? q.items.slice(0, 20) : [];
  const rows = items.map((it) => {
    const isFail = it.status === 'failed';
    const stTxt = isFail ? '失败待处理' : (it.status === 'uploading' ? '上传中' : '排队待传');
    return `<div class="noff-pack-item">
      <div class="noff-row-between" style="margin-top:0"><span>${esc(it.label || '照片')}</span><span class="noff-badge${isFail ? '' : ' is-on'}">${stTxt}</span></div>
      ${it.error && isFail ? `<div class="noff-sub" style="color:var(--text-1);margin-top:var(--sp-1)">${esc(it.error)}</div>` : ''}
      <div class="noff-row">
        ${isFail ? `<button type="button" class="noff-btn is-primary" data-nu-retry="${esc(it.id)}">重试</button>` : ''}
        <button type="button" class="noff-btn" data-nu-cancel="${esc(it.id)}">${isFail ? '移除' : '取消此张'}</button>
      </div>
    </div>`;
  }).join('');
  return `<div class="noff-card" style="margin-bottom:0;background:var(--surface-sunken)">
    <div class="noff-row-between" style="margin-top:0">
      <b class="noff-sub" style="color:var(--text-1)">原生后台队列：待传 ${Number(q.pending || 0)} · 失败 ${Number(q.failed || 0)} · 本次已传完 ${Number(q.sessionDone || 0)}</b>
      ${Number(q.failed || 0) > 0 ? '<button type="button" class="noff-btn is-primary" data-nu-retry-all="1">重试全部失败</button>' : ''}
    </div>
    ${!q.hasToken ? '<div class="noff-tip">当前登录态为空，队列已暂停；重新登录后会自动继续上传。</div>' : ''}
    ${rows}
  </div>`;
}

/** 本批照片保存操作条（复用上方唯一表单 st.uploadTarget，绝不渲染第二份可见性/相册/点位下拉） */
export function batchSaveBarHtml(st) {
  const ids = st.batchPhotoIds || [];
  if (!ids.length) return '';
  return `<div class="am-batch-save-bar" data-am-batch-bar>
      <div class="am-btn-row">
        <button type="button" class="pl-btn primary" data-act="apply-batch-settings"${st.batchSaving ? ' disabled' : ''}>${st.batchSaving ? '正在保存…' : `保存到本批照片（${ids.length} 张）`}</button>
        <button type="button" class="pl-btn" data-act="finish-batch" title="结束本批修改，恢复纯上传默认设置">完成本批</button>
      </div>
      <div class="am-batch-saved" data-am-batch-saved>${st.batchSavedInfo ? esc(st.batchSavedInfo) : ''}</div>
    </div>`;
}
