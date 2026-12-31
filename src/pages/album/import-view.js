// 相册「导入」Tab 纯 HTML 视图（大一统单表单版：一个「选择照片」入口、一份参数表单、字段级「将修改/保持原值」小签、批次缩略图托盘）。
// 零 DOM/事件绑定（事件统一由 import-controller.js 委托处理）；所有样式使用令牌与 pl-btn/am-* 既有类，零硬编码色值。
import { PATCHABLE_DRAFT_FIELDS } from '../../domain/photo/settings-draft.js';
import { photoImageUrl } from '../../client/media/photo-url.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 字段状态小签 HTML：无激活批次时是「上传默认」静态签；有批次时是可点击切换「将修改 / 保持原值」的小按钮 */
export function dirtyChipHtml(draft, field, hasBatch) {
  if (!hasBatch || !PATCHABLE_DRAFT_FIELDS.includes(field)) {
    return '<span class="am-dirty-chip is-static">上传默认</span>';
  }
  const on = !!(draft && draft.dirty && draft.dirty[field]);
  return `<button type="button" class="am-dirty-chip${on ? ' is-on' : ''}" data-draft-toggle="${field}" aria-pressed="${on ? 'true' : 'false'}" title="点击切换：应用到本批 / 保持照片原值">${on ? '将修改' : '保持原值'}</button>`;
}

function fieldLabelHtml(label, field, hasBatch, draft) {
  const forAttr = field === 'albumId' ? ' for="am-up-album"' : (field === 'visibility' ? ' for="am-up-visibility"' : '');
  return `<div class="am-field-head"><label class="am-field-label"${forAttr}>${esc(label)}</label><span data-chip-slot="${field}">${dirtyChipHtml(draft, field, hasBatch)}</span></div>`;
}

export function batchPanelHtml(vm) {
  const b = vm.activeBatch;
  if (!b || !(b.items || []).length) return '';
  const s = vm.summary || { total: b.items.length, landed: 0, inflight: 0, failed: 0, patchApplied: 0 };
  const pct = s.total ? Math.round((s.landed / s.total) * 100) : 0;

  const switcher = (vm.batches || []).length > 1
    ? `<select class="am-batch-switch" data-batch-select aria-label="切换查看批次">${vm.batches.slice().reverse().map((it) =>
      `<option value="${esc(it.id)}"${it.id === b.id ? ' selected' : ''}>${esc(it.label || '批次')}（${(it.items || []).length} 张）</option>`).join('')}</select>`
    : '';

  const cards = b.items.map((it, idx) => {
    const landed = !!it.serverPhotoId;
    const failed = !landed && it.status === 'failed';
    const applied = !!(landed && b.targetPatch && it.appliedPatchId === b.targetPatch.patchId);
    const statusCls = failed ? 'is-fail' : (applied ? 'is-ok' : (landed ? 'is-landed' : 'is-busy'));
    let badgeText = '已上传';
    if (failed) badgeText = '失败';
    else if (applied) badgeText = '已生效';
    else if (!landed) badgeText = it.status === 'preparing' ? '预处理' : (it.status === 'uploading' ? '上传中' : '排队中');
    const imgUrl = it.previewUrl || (landed ? photoImageUrl(it.serverPhotoId, 'thumb') : '');
    const imgHtml = imgUrl
      ? `<img src="${esc(imgUrl)}" alt="${esc(it.label || '照片')}" loading="lazy" />`
      : `<span class="am-tray-ph">${idx + 1}</span>`;
    return `<div class="am-tray-item ${statusCls}" data-tray-item="${esc(it.clientId)}">
        <div class="am-tray-thumb">
          ${imgHtml}
          <span class="am-tray-badge">${badgeText}</span>
          <button type="button" class="am-tray-remove" data-tray-remove="${esc(it.clientId)}" aria-label="移出本批（不删除照片）" title="移出本批（不删除已上传照片）">×</button>
        </div>
        ${failed ? `<div class="am-tray-ops"><button type="button" class="am-mini-btn" data-tray-retry="${esc(it.clientId)}">重试</button></div>` : ''}
      </div>`;
  }).join('');

  return `<div class="am-batch-panel" data-am-batch-panel>
      <div class="am-batch-head">
        <div class="am-batch-title">${esc(b.label || '当前批次')} · 共 ${s.total} 张 ${switcher}</div>
        <button type="button" class="pl-btn small" data-act="import-new-batch" title="恢复纯上传默认模式（后台任务继续传）">开启新批次</button>
      </div>
      <div class="am-progress-track"><div class="am-progress-fill" data-am-batch-fill style="width:${pct}%"></div></div>
      <div class="am-sub-tip" data-am-batch-summary>已上传 ${s.landed}/${s.total} 张${s.inflight ? ` · 传输中 ${s.inflight}` : ''}${s.failed ? ` · 失败 ${s.failed}` : ''}${b.targetPatch ? ` · 已生效 ${s.patchApplied} 张` : ''}</div>
      <div class="am-batch-tray">${cards}</div>
      ${s.failed ? `<div class="am-btn-row" style="margin-top:var(--sp-2)"><button type="button" class="pl-btn small" data-act="import-retry-failed">重试失败的 ${s.failed} 张</button></div>` : ''}
      <div class="am-batch-actions">
        <button type="button" class="pl-btn primary" data-act="apply-batch-settings">应用到本批照片</button>
        <div class="am-batch-links">
          <button type="button" class="am-mini-btn" data-act="import-mark-all">全部标为将修改</button>
          <button type="button" class="am-mini-btn" data-act="import-clear-all">全部保持原值</button>
        </div>
      </div>
      <div class="am-batch-msg" data-am-batch-msg>${esc(batchMessage(vm))}</div>
    </div>`;
}

export function batchMessage(vm) {
  if (vm.message) return vm.message;
  const b = vm.activeBatch;
  if (!b) return '';
  if (b.lastPatchError) return b.lastPatchError;
  const s = vm.summary || { landed: 0, inflight: 0, failed: 0, patchApplied: 0 };
  if (b.targetPatch) {
    const parts = [];
    if (s.patchApplied) parts.push(`已保存生效 ${s.patchApplied} 张`);
    if (s.inflight) parts.push(`其余 ${s.inflight} 张正在传输，传完后会自动应用，无需再点`);
    if (s.failed) parts.push(`${s.failed} 张失败待重试（重试成功也会自动补应用）`);
    return parts.join('；') || '本批修改已处理完成';
  }
  return `本批已上传 ${s.landed} 张：直接改上方设置（改过的项会自动亮「将修改」小签，没碰的项保持照片原值），再点「应用到本批照片」。`;
}

export function otherNativeTasksHtml(tasks) {
  if (!Array.isArray(tasks) || !tasks.length) return '';
  const rows = tasks.slice(0, 20).map((it) => {
    const isFail = it.status === 'failed';
    const stTxt = isFail ? '失败待处理' : (it.status === 'uploading' ? '上传中' : '排队待传');
    return `<div class="am-other-row">
        <span class="am-sub-tip">${esc(it.label || '照片')} · ${stTxt}</span>
        <span class="am-btn-row">
          ${isFail ? `<button type="button" class="am-mini-btn" data-other-retry="${esc(it.id)}">重试</button>` : ''}
          <button type="button" class="am-mini-btn" data-other-cancel="${esc(it.id)}">${isFail ? '移除' : '取消'}</button>
        </span>
      </div>`;
  }).join('');
  return `<details class="am-other-tasks" data-am-other-tasks><summary>此前未传完的后台任务（${tasks.length}）</summary>${rows}</details>`;
}

export function importHtml(vm) {
  if (!vm.loggedIn) {
    return `<div class="am-empty"><b>登录后即可上传照片</b><p style="margin-top:var(--sp-2)">登录团队账号后，可以直接从手机或电脑上传旅行照片，挂到点位或放进相册。</p><div class="am-btn-row" style="margin-top:var(--sp-3)"><a class="pl-btn primary" href="./account.html" style="text-decoration:none">去登录 / 账号</a></div></div>`;
  }
  const d = vm.draft || { values: {}, dirty: {} };
  const v = d.values || {};
  const hasBatch = !!(vm.activeBatch && (vm.activeBatch.items || []).length);
  const albums = vm.albums || [];
  const targetAlbOpts = ['<option value="">不放进相册（仅入媒体库）</option>']
    .concat(albums.map((a) => `<option value="${esc(a.id)}"${v.albumId === a.id ? ' selected' : ''}>${esc(a.title)}</option>`))
    .concat([`<option value="__new__"${v.albumId === '__new__' ? ' selected' : ''}>＋ 新建相册…</option>`]).join('');

  const tipText = vm.mode === 'native'
    ? '原生后台持续上传（支持 HEIC），切到其它页面也会继续传。既可先设下方参数再点「选择照片」自动生效，也可先上传再改设置点「应用到本批照片」。'
    : '支持 JPG / PNG / WebP，自动压缩为高清图与缩略图并保留拍摄信息。既可先设参数再点「选择照片」自动生效，也可先上传再改设置点「应用到本批照片」。';

  return `<div class="am-card-box" data-am-import-box data-import-mode="${esc(vm.mode)}">
      <div class="am-sec-title">上传照片</div>
      <div class="am-sub-tip">${esc(tipText)}</div>
      <div class="am-btn-row" style="margin-top:var(--sp-3)">
        <button type="button" class="pl-btn primary" data-act="import-pick-photos">选择照片</button>
        <input type="file" data-am-file-input accept="image/jpeg,image/png,image/webp" multiple hidden />
      </div>
      <div class="am-form-grid">
        <div class="am-field">${fieldLabelHtml('放进相册（可选，追加进所选相册）', 'albumId', hasBatch, d)}
          <select id="am-up-album" data-up-field="albumId">${targetAlbOpts}</select>
        </div>
        <label class="am-field" data-new-album-field${v.albumId === '__new__' ? '' : ' hidden'}><span>新相册名称</span><input type="text" data-up-field="newAlbumTitle" maxlength="80" placeholder="输入新相册名称（留空自动命名）" value="${esc(v.newAlbumTitle || '')}" /></label>
        <div class="am-field">${fieldLabelHtml('可见性（上传默认私有）', 'visibility', hasBatch, d)}
          <select id="am-up-visibility" data-up-field="visibility">
            <option value="private"${v.visibility === 'private' ? ' selected' : ''}>仅自己可见（默认）</option>
            <option value="team"${v.visibility === 'team' ? ' selected' : ''}>团队可见（登录团员）</option>
            <option value="public"${v.visibility === 'public' ? ' selected' : ''}>公开（所有人）</option>
          </select>
        </div>
        <div class="am-field">${fieldLabelHtml('挂到点位（可选，无需相册）', 'placeId', hasBatch, d)}
          <div class="am-row-between">
            <button type="button" class="pl-btn small" data-act="pick-upload-place">${v.placeName ? esc(v.placeName) : '选择点位'}</button>
            <button type="button" class="am-mini-btn" data-act="clear-upload-place"${v.placeId ? '' : ' hidden'}>清除</button>
          </div>
        </div>
        <label class="am-check-row"><input type="checkbox" data-up-check="keepOriginal"${v.keepOriginal ? ' checked' : ''} /><span>同时保留未压缩原图原文件（占空间稍大）</span><span class="am-dirty-chip is-static">仅对新上传生效</span></label>
        <div class="am-check-line"><label class="am-check-row"><input type="checkbox" data-up-check="isFavorite"${v.isFavorite ? ' checked' : ''} /><span>加入我的「精选」标星</span></label><span data-chip-slot="isFavorite">${dirtyChipHtml(d, 'isFavorite', hasBatch)}</span></div>
      </div>
      <div data-am-batch-panel-slot>${batchPanelHtml(vm)}</div>
      <div data-am-other-slot>${otherNativeTasksHtml(vm.otherTasks || [])}</div>
    </div>
    <div class="am-card-box am-nas-note">
      <div class="am-sec-title">NAS 只作备份，不做在线依赖</div>
      <p class="am-sub-tip">这里上传的照片保存在本站服务器，不实时连接家里的 NAS。需要异地备份时，在你的 NAS 上用本站提供的拉取脚本定时从服务器拉取照片与数据库快照（只增不删），再挂为 Immich「外部图库」即可在 NAS 的 Immich 里浏览备份。</p>
    </div>`;
}
