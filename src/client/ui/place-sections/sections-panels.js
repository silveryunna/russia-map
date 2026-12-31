// 详情卡面板型 Section 插件：ratings（评分手风琴，默认收起）/ taxonomy（内嵌分类）/ media（点位照片）/ moments（朋友心得）
import { VISIBILITY_LABEL, formatDimsText } from '../../../domain/map/place-card-model.js';
import { mountTaxonomyForPlace } from '../../../shared/taxonomy/editor-callbacks.js';
import { apiFetch } from '../../../shared/http.js';
import { createPhotosApi } from '../../api/modules/photos.js';
import { photoImageUrl } from '../../media/photo-url.js';
import { openPhotoViewer } from '../photo-viewer.js';
import { handlePhotoViewerAction, FULL_VIEWER_ACTIONS } from '../../media/photo-actions.js';
import { getPhotoUploadManager } from '../../media/upload-manager.js';

const OVERALL_SCORES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const DIM_SCORES = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
function el(tag, cls = '', text = '') {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}
function buildSelect(items, cur, attrName, attrVal) {
  const s = document.createElement('select');
  s.setAttribute(attrName, attrVal);
  for (const it of items) {
    const o = document.createElement('option');
    o.value = String(it.value); o.textContent = it.label;
    s.appendChild(o);
  }
  s.value = cur;
  return s;
}

export function ratingsSection(sctx) {
  const wrap = el('div', 'pc-acc-block');
  const headBtn = el('button', 'pc-acc-head');
  headBtn.type = 'button';
  headBtn.setAttribute('data-pc-ratings-toggle', '1');
  headBtn.setAttribute('aria-expanded', 'false');
  const left = el('span', '', '评分与点评');
  const rightWrap = el('span');
  const sum = el('span', 'pc-acc-sum');
  sum.setAttribute('data-pc-ratings-summary', '1');
  const arrow = el('span', 'pc-acc-arrow', ' ›');
  rightWrap.append(sum, arrow);
  headBtn.append(left, rightWrap);

  const body = el('div', 'pc-acc-body');
  body.setAttribute('data-pc-ratings-body', '1');
  body.hidden = true;

  const weightLine = el('div', 'pc-empty-line');
  weightLine.setAttribute('data-pc-weight-line', '1');
  body.appendChild(weightLine);

  const platTitle = el('div', 'pc-sub-title', '第三方平台参考');
  const platBox = el('div');
  const friendTitle = el('div', 'pc-sub-title', '朋友评分');
  const friendBox = el('div');
  body.append(platTitle, platBox, friendTitle, friendBox);

  const mineTitle = el('div', 'pc-sub-title', '我的私人米其林（1–5 全部正向，5 为最好；默认仅自己可见）');
  body.appendChild(mineTitle);
  const dimGrid = el('div', 'pc-dim-grid');
  body.appendChild(dimGrid);
  const dimSelects = new Map();
  let builtDimsKey = '';

  const mkRow = (label, attr, items, cur) => {
    const r = el('label', 'pc-row-field');
    r.appendChild(el('span', '', label));
    const sel = buildSelect(items, cur, attr, '1');
    r.appendChild(sel);
    body.appendChild(r);
    return sel;
  };
  const overallSel = mkRow('综合分（可选）', 'data-pc-overall', [{ value: '', label: '按维度均值' }, ...OVERALL_SCORES.map((n) => ({ value: n, label: String(n) }))], '');
  const visSel = mkRow('评分可见性', 'data-pc-vis', [
    { value: 'private', label: '仅自己可见（默认）' },
    { value: 'team', label: '团队可见（登录成员）' },
    { value: 'public', label: '公开（计入公开均分）' },
  ], 'private');
  const noteInput = el('input', 'pc-note-input');
  noteInput.type = 'text';
  noteInput.maxLength = 200;
  noteInput.placeholder = '一句话私房点评（可选，最多 200 字）';
  noteInput.setAttribute('data-pc-note', '1');
  body.appendChild(noteInput);

  const saveOps = el('div', 'pc-save-ops');
  const saveBtn = el('button', 'pc-btn primary', '保存我的评分');
  saveBtn.type = 'button'; saveBtn.setAttribute('data-pc-save', '1');
  const clearBtn = el('button', 'pc-btn danger', '清除评分');
  clearBtn.type = 'button'; clearBtn.setAttribute('data-pc-clear', '1');
  saveOps.append(saveBtn, clearBtn);
  body.appendChild(saveOps);
  const statusEl = el('div', 'pc-status', '');
  statusEl.setAttribute('data-pc-status', '1');
  body.appendChild(statusEl);
  wrap.append(headBtn, body);

  let open = false;
  let dirty = false;
  let mine = null;
  let curVm = null;
  let storeRef = null;
  const listeners = [];
  const listen = (n, ev, fn) => { n.addEventListener(ev, fn); listeners.push(() => n.removeEventListener(ev, fn)); };

  listen(headBtn, 'click', (e) => { e.stopPropagation(); api.setOpen(!open); });
  listen(body, 'change', (e) => { if (e.target && e.target.matches('select, input')) dirty = true; });

  function syncForm(vm, force = false) {
    const dimsKey = vm.dimsSpec.join('|');
    if (force || dimsKey !== builtDimsKey || dimSelects.size !== vm.dimsSpec.length) {
      builtDimsKey = dimsKey;
      dimGrid.innerHTML = '';
      dimSelects.clear();
      for (const d of vm.dimsSpec) {
        const lab = el('label', 'pc-dim-item');
        lab.appendChild(el('span', '', d));
        const sel = buildSelect([{ value: '', label: '未评' }, ...DIM_SCORES.map((n) => ({ value: n, label: String(n) }))], '', 'data-pc-dim', d);
        dimSelects.set(d, sel); lab.appendChild(sel); dimGrid.appendChild(lab);
      }
    }
    for (const [k, sel] of dimSelects) {
      const cur = mine && mine.dims && mine.dims[k] !== undefined && mine.dims[k] !== null ? String(mine.dims[k]) : '';
      sel.value = cur;
    }
    overallSel.value = mine && mine.overall !== null && mine.overall !== undefined ? String(mine.overall) : '';
    visSel.value = mine && mine.visibility ? mine.visibility : 'private';
    noteInput.value = mine && mine.note ? mine.note : '';
    clearBtn.style.display = mine ? '' : 'none';
  }

  async function doSave() {
    if (!storeRef || typeof storeRef.savePlaceRating !== 'function' || !curVm) {
      statusEl.textContent = '本机存储尚未就绪，请稍后再试'; return;
    }
    const dims = {};
    for (const [k, sel] of dimSelects) if (sel.value !== '') dims[k] = Number(sel.value);
    const overall = overallSel.value === '' ? null : Number(overallSel.value);
    if (overall === null && Object.keys(dims).length === 0) {
      statusEl.textContent = '请至少选择一项维度分或综合分（1–5）'; return;
    }
    statusEl.textContent = '正在保存…';
    try {
      const res = await storeRef.savePlaceRating({ placeId: String(curVm.id), overall, dims, note: noteInput.value.trim(), visibility: visSel.value });
      if (!res || !res.ok) { statusEl.textContent = '保存失败：' + ((res && res.error) || '未知错误'); return; }
      mine = res.rating || res;
      dirty = false;
      syncForm(curVm, false);
      renderText(curVm);
      statusEl.textContent = storeRef.syncOutboxEnabled ? '已保存到本机，联网自动同步到账号' : '已保存到本机浏览器';
      const act = sctx.getActions();
      if (act.onAfterSave) await Promise.resolve(act.onAfterSave(mine, api)).catch(() => {});
    } catch (e) {
      statusEl.textContent = '保存失败：' + ((e && e.message) || '');
    }
  }

  async function doClear() {
    if (!storeRef || typeof storeRef.deletePlaceRating !== 'function') return;
    try {
      await storeRef.deletePlaceRating(String(curVm.id));
      mine = null; dirty = false;
      if (curVm) { syncForm(curVm, false); renderText(curVm); }
      statusEl.textContent = '已清除我的评分';
      const act = sctx.getActions();
      if (act.onAfterSave) await Promise.resolve(act.onAfterSave(null, api)).catch(() => {});
    } catch (e) { statusEl.textContent = '清除失败：' + ((e && e.message) || ''); }
  }
  listen(saveBtn, 'click', (e) => { e.stopPropagation(); void doSave(); });
  listen(clearBtn, 'click', (e) => { e.stopPropagation(); void doClear(); });

  function renderText(vm) {
    const myDims = mine && mine.dims ? Object.values(mine.dims).map(Number).filter((n) => Number.isFinite(n) && n > 0) : [];
    const myNum = mine && mine.overall !== null && mine.overall !== undefined
      ? Number(mine.overall)
      : (myDims.length ? Math.round((myDims.reduce((a, b) => a + b, 0) / myDims.length) * 10) / 10 : null);
    const baseSummary = vm.ratingsSummary || '来打第一分';
    if (myNum !== null && Number.isFinite(myNum)) {
      const label = `我 ${myNum} 分`;
      sum.textContent = baseSummary.includes('我 ') ? baseSummary.replace(/我\s*[\d.]+\s*分/, label) : (baseSummary === '来打第一分' ? label : `${label} · ${baseSummary}`);
    } else {
      sum.textContent = baseSummary;
    }
    const w = vm.weighted || {};
    const wSrc = w.source === 'mine' ? '我的私人米其林' : (w.source === 'team' || w.source === 'public' ? '朋友/公开均分' : (w.source === 'platform' ? '第三方平台' : '暂无参考分'));
    weightLine.textContent = `当前参考权重：${wSrc}${w.score !== null && w.score !== undefined ? ` ${w.score} 分` : ''}` + (w.source === 'mine' ? ` · ${VISIBILITY_LABEL[(mine && mine.visibility) || 'private'] || '仅自己可见'}` : '');

    platBox.innerHTML = '';
    if (vm.platforms && vm.platforms.length) {
      const list = el('div', 'pc-plat-list');
      for (const p of vm.platforms) {
        const row = p.url ? el('a', 'pc-plat-row') : el('div', 'pc-plat-row');
        if (p.url) { row.href = p.url; row.target = '_blank'; row.rel = 'noopener noreferrer'; }
        row.setAttribute('data-pc-plat', p.src);
        row.append(el('span', 'pc-plat-src', p.src), el('span', 'pc-plat-score', p.verdict ? p.verdict : (p.score !== null ? `${p.score} 分` : '')));
        if (p.countText) row.appendChild(el('span', 'pc-plat-cnt', `${p.countText} 条`));
        list.appendChild(row);
      }
      platBox.appendChild(list);
    } else {
      platBox.appendChild(el('div', 'pc-empty-line', '暂无第三方平台参考分。'));
    }

    friendBox.innerHTML = '';
    if (vm.friendSummary && vm.friendSummary.count > 0) {
      friendBox.appendChild(el('div', 'pc-friend-line', `${vm.friendSummary.label || '朋友评分'}：均分 ${vm.friendSummary.overall ?? '—'} 分 · ${vm.friendSummary.count} 人打分`));
      const dt = formatDimsText(vm.friendSummary.dims);
      if (dt) friendBox.appendChild(el('div', 'pc-friend-line', dt));
      for (const f of (vm.friends || []).slice(0, 2)) {
        const it = el('div', 'pc-friend-item', `${f.author}：${f.overall !== null && f.overall !== undefined ? `${f.overall} 分` : '已评'}${f.note ? ` · ${f.note}` : ''}`);
        friendBox.appendChild(it);
      }
    } else {
      friendBox.appendChild(el('div', 'pc-empty-line', vm.loggedIn ? '还没有朋友打分。' : '暂无公开朋友评分，登录可给朋友打分。'));
    }
  }

  const api = {
    el: wrap,
    isOpen: () => open,
    setOpen(next) {
      open = !!next;
      body.hidden = !open;
      headBtn.setAttribute('aria-expanded', String(open));
      arrow.textContent = open ? ' ▾' : ' ›';
    },
    open(scroll = false) {
      api.setOpen(true);
      if (scroll && typeof wrap.scrollIntoView === 'function') wrap.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
    setLocalMine(m, { forceForm = false } = {}) {
      mine = m || null;
      if (curVm && (!dirty || forceForm)) syncForm(curVm, false);
      clearBtn.style.display = mine ? '' : 'none';
      if (curVm) renderText(curVm);
    },
    setContext({ store }) { storeRef = store; },
    update(vm) {
      curVm = vm;
      const prevMine = vm.mine || null;
      if (!dirty) mine = prevMine;
      if (!storeRef) storeRef = sctx.getActions().getStore ? sctx.getActions().getStore() : null;
      syncForm(vm, false);
      clearBtn.style.display = mine ? '' : 'none';
      renderText(vm);
    },
    dispose() { for (const off of listeners) off(); wrap.remove(); },
  };
  return api;
}

export function taxonomySection(sctx) {
  const box = el('div', 'pc-tax-wrap');
  box.setAttribute('data-pc-tax-panel', '1');
  box.hidden = true;
  let isOpen = false;
  let mounted = false;
  let editorHandle = null;
  let mountSeq = 0;

  async function ensureMounted(vm) {
    if (mounted || !sctx.taxonomyContext) return;
    const my = ++mountSeq;
    box.innerHTML = '<div class="pc-tax-loading">正在载入分类工具…</div>';
    try {
      const tc = await Promise.resolve(sctx.taxonomyContext());
      if (my !== mountSeq || box.hidden) return;
      if (!tc || !(tc.taxCloud || tc)) { box.innerHTML = '<div class="pc-tax-loading">分类工具暂未就绪，请稍后再试。</div>'; return; }
      const taxCloud = tc.taxCloud || tc;
      if (editorHandle && editorHandle.destroy) editorHandle.destroy();
      editorHandle = mountTaxonomyForPlace(box, taxCloud, vm.id, {
        onSaved: () => {
          const a = sctx.getActions();
          if (a.onTaxonomyChanged) a.onTaxonomyChanged(vm.id);
          if (sctx.refresh) sctx.refresh();
        },
      });
      mounted = true;
    } catch {
      box.innerHTML = '<div class="pc-tax-loading">分类工具加载失败，请重试。</div>';
    }
  }

  const api = {
    el: box,
    isOpen: () => isOpen,
    toggle() { api.setOpen(!isOpen); },
    setOpen(next, vm) {
      isOpen = !!next;
      box.hidden = !isOpen;
      if (isOpen && sctx.getPoint) ensureMounted(sctx.getPointVm());
    },
    refreshIfOpen() { if (isOpen && editorHandle && editorHandle.refresh) editorHandle.refresh(); },
    dispose() {
      mountSeq++;
      if (editorHandle && editorHandle.destroy) { try { editorHandle.destroy(); } catch { /* ignore */ } }
      box.remove();
    },
  };
  return api;
}

export function mediaSection(sctx) {
  const wrap = el('div', 'pc-acc-block');
  const headRow = el('div', 'pc-photo-head');
  const titleSpan = el('span', '', '相关实拍');
  titleSpan.style.fontWeight = '700'; titleSpan.style.fontSize = '13px';
  const countSpan = el('span', 'pc-acc-sum', '');
  countSpan.setAttribute('data-pc-photo-count', '1');
  const rightBox = el('div');
  const upBtn = el('button', 'pc-copy-btn', '传照片');
  upBtn.type = 'button';
  upBtn.setAttribute('data-pc-upload-photo', '1');
  const fileInput = el('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/jpeg,image/png,image/webp';
  fileInput.hidden = true;
  fileInput.setAttribute('data-pc-photo-file', '1');
  rightBox.append(upBtn, fileInput);
  const leftGroup = el('div');
  leftGroup.style.display = 'flex'; leftGroup.style.alignItems = 'center'; leftGroup.style.gap = 'var(--sp-2)';
  leftGroup.append(titleSpan, countSpan);
  headRow.append(leftGroup, rightBox);

  const strip = el('div', 'pc-photo-strip');
  strip.setAttribute('data-pc-photo-strip', '1');
  wrap.append(headRow, strip);

  let photos = [];
  let curPid = '';
  let loading = false;
  let disposed = false;
  let uploading = false;
  const apiClient = createPhotosApi();

  async function loadPhotos(pid) {
    if (!pid || loading) return;
    loading = true;
    try {
      const res = await apiClient.listPhotos({ scope: 'place', placeId: pid, limit: 20 });
      if (disposed || curPid !== pid) return;
      photos = res.photos || [];
      renderPhotos();
    } catch { /* 离线保留 */ } finally {
      loading = false;
    }
  }

  function renderPhotos() {
    strip.innerHTML = '';
    for (const p of photos) {
      const b = el('button', 'pc-photo-thumb');
      b.type = 'button';
      b.setAttribute('data-pc-photo-id', p.id);
      const img = el('img');
      img.src = photoImageUrl(p.id, 'thumb');
      img.alt = p.note || '';
      img.loading = 'lazy';
      b.appendChild(img);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        openPhotoViewer({
          items: photos, index: photos.findIndex((x) => x.id === p.id),
          actions: FULL_VIEWER_ACTIONS,
          placeNameFor: (pid) => sctx.placeNameFor ? sctx.placeNameFor(pid) : pid,
          onAction: (actId, photo, viewer) => handlePhotoViewerAction(actId, photo, viewer, {
            api: apiClient, points: sctx.getPoints ? sctx.getPoints() : [], onToast: (m) => {
              const act = sctx.getActions(); if (act.showToast) act.showToast(m);
            },
            onAfterChange: () => { void reloadPhotos(); },
          }),
          onClose: () => { void reloadPhotos(); },
        });
      });
      strip.appendChild(b);
    }
    if (!photos.length) {
      const empty = el('div', 'pc-empty-line', sctx.getIsLoggedIn() ? '还没有实拍照片，欢迎传第一张（默认仅自己可见）。' : '暂无公开实拍照片。');
      strip.appendChild(empty);
    }
    countSpan.textContent = photos.length ? `${photos.length} 张` : '';
  }

  async function reloadPhotos() {
    if (!curPid) return;
    const prev = curPid;
    try {
      const res = await apiClient.listPhotos({ scope: 'place', placeId: prev, limit: 20 });
      if (!disposed && curPid === prev) { photos = res.photos || []; renderPhotos(); }
    } catch { /* ignore */ }
  }

  let nativeWatchTimer = null;
  const stopNativeWatch = () => { if (nativeWatchTimer) { clearInterval(nativeWatchTimer); nativeWatchTimer = null; } };
  // 大一统收口：详情卡传图与导入页共用 PhotoUploadManager 和 upload-policy 默认值（keepOriginal 统一 false、固定 clientId 幂等）。
  // 原生后台任务传完保留 done 凭据不再从队列删除，因此这里改按「服务端本点照片数增加」判断完成并自动刷新横条。
  const startServerPhotoWatch = (baseTotal) => {
    stopNativeWatch();
    const startedAt = Date.now();
    const pidAtStart = curPid;
    nativeWatchTimer = setInterval(async () => {
      if (disposed || curPid !== pidAtStart || Date.now() - startedAt > 180000) {
        stopNativeWatch();
        if (!disposed) { upBtn.textContent = '传照片'; upBtn.disabled = false; void reloadPhotos(); }
        return;
      }
      try {
        const res = await apiClient.listPhotos({ scope: 'place', placeId: pidAtStart, limit: 20 });
        if (Number(res.total || 0) > Number(baseTotal || 0)) {
          stopNativeWatch();
          if (disposed) return;
          photos = res.photos || [];
          renderPhotos();
          countSpan.textContent = photos.length ? `${photos.length} 张` : '';
          upBtn.textContent = '已上传';
          setTimeout(() => { if (!disposed) { upBtn.textContent = '传照片'; upBtn.disabled = false; } }, 1500);
        }
      } catch { /* 网络波动稍后继续 */ }
    }, 2500);
  };
  const onUpClick = async (e) => {
    e.stopPropagation();
    if (uploading) return;
    const toastFn = (m) => { const act = sctx.getActions(); if (act.showToast) act.showToast(m); };
    const uploadMgr = getPhotoUploadManager();
    if (uploadMgr.mode === 'native') {
      upBtn.disabled = true;
      try {
        const r = await uploadMgr.quickPickForPlace({ placeId: curPid, visibility: 'private' });
        if (!r || r.canceled || !r.ok) { upBtn.textContent = '传照片'; upBtn.disabled = false; return; }
        toastFn(r.message || '已交给后台上传');
        upBtn.textContent = '后台上传中…';
        const res = await apiClient.listPhotos({ scope: 'place', placeId: curPid, limit: 20 }).catch(() => ({ total: photos.length }));
        startServerPhotoWatch(Number(res.total || photos.length || 0));
      } catch (err) {
        toastFn('选图失败：' + ((err && err.message) || ''));
        upBtn.textContent = '传照片';
        upBtn.disabled = false;
      }
      return;
    }
    fileInput.click();
  };
  const onFileChange = async (e) => {
    const files = Array.from((fileInput && fileInput.files) || []);
    if (fileInput) fileInput.value = '';
    if (!files.length || !curPid || uploading) return;
    uploading = true;
    upBtn.textContent = '上传中…';
    upBtn.disabled = true;
    try {
      const uploadMgr = getPhotoUploadManager();
      const out = await uploadMgr.uploadFilesWithSettings(files, { placeId: curPid, visibility: 'private', keepOriginal: false });
      upBtn.textContent = out.failed.length ? `部分失败(${out.failed.length})` : '已上传';
      await reloadPhotos();
      const act = sctx.getActions();
      if (out.failed.length && act.showToast) act.showToast(`成功 ${out.okCount} 张，失败 ${out.failed.length} 张（可再点传照片重试）`);
      setTimeout(() => { if (!disposed) upBtn.textContent = '传照片'; }, 1800);
    } catch (err) {
      upBtn.textContent = '重试传图';
      const act = sctx.getActions();
      if (act.showToast) act.showToast('照片上传失败：' + (err.message || '请检查网络'));
    } finally {
      uploading = false;
      upBtn.disabled = false;
    }
  };
  upBtn.addEventListener('click', onUpClick);
  fileInput.addEventListener('change', onFileChange);

  return {
    el: wrap,
    update(vm) {
      const loggedIn = !!sctx.getIsLoggedIn();
      upBtn.style.display = loggedIn ? '' : 'none';
      if (curPid !== vm.id) {
        curPid = vm.id;
        photos = [];
        strip.innerHTML = '<div class="pc-empty-line">正在加载实拍照片…</div>';
        void loadPhotos(curPid);
      }
    },
    dispose() { disposed = true; stopNativeWatch(); upBtn.removeEventListener('click', onUpClick); fileInput.removeEventListener('change', onFileChange); wrap.remove(); },
  };
}

export function momentsSection(sctx) {
  const wrap = el('div', 'pc-acc-block');
  const headBtn = el('button', 'pc-acc-head');
  headBtn.type = 'button';
  headBtn.setAttribute('data-pc-moments-toggle', '1');
  const left = el('span', '', '朋友心得');
  const arrow = el('span', 'pc-acc-arrow', ' ›');
  const rightWrap = el('span');
  const hint = el('span', 'pc-acc-sum', '看看大家怎么说');
  rightWrap.append(hint, arrow);
  headBtn.append(left, rightWrap);
  const body = el('div', 'pc-acc-body');
  body.hidden = true;
  wrap.append(headBtn, body);

  let open = false;
  let loadedFor = '';
  let curPid = '';
  let disposed = false;

  headBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    open = !open;
    body.hidden = !open;
    arrow.textContent = open ? ' ▾' : ' ›';
    if (open && loadedFor !== curPid && curPid) {
      body.innerHTML = '<div class="pc-empty-line">正在加载朋友心得…</div>';
      try {
        const j = await apiFetch(`/api/v1/public/moments?pointId=${encodeURIComponent(curPid)}&limit=5`, { timeoutMs: 8000 });
        if (disposed || !body.isConnected || !open) return;
        const items = Array.isArray(j.moments) ? j.moments.slice(0, 3) : [];
        loadedFor = curPid;
        hint.textContent = items.length ? `${items.length} 条心得` : '暂无心得';
        body.innerHTML = '';
        for (const m of items) body.appendChild(el('div', 'pc-moment-item', `${m.author || '朋友'}：${m.body || ''}`));
        if (!items.length) body.appendChild(el('div', 'pc-empty-line', '还没有朋友写心得，来分享第一条吧。'));
        const a = el('a', 'pc-more-link', '写心得 / 查看全部 ›');
        a.href = './notes.html?pointId=' + encodeURIComponent(curPid);
        body.appendChild(a);
      } catch {
        if (!disposed) body.innerHTML = '<div class="pc-empty-line">心得暂时加载失败（可能处于离线状态）。</div>';
      }
    }
  });

  return {
    el: wrap,
    update(vm) { curPid = vm.id; },
    dispose() { disposed = true; wrap.remove(); },
  };
}
