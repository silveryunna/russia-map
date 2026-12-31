// 相册页 V2 薄组装根（纯挂载/卸载生命周期；视图 HTML 在各子模块，业务事件统一在 #album-app 委托分发）
import '../shared/base.css';
import './plan.css';
import '../shared/ui/place-tile.css';
import '../shared/ui/text-tabs.css';
import './album.css';
import '../client/ui/photo-viewer.css';
import { apiFetch } from '../shared/http.js';
import { getPlaceDirectory } from '../shared/place-directory.js';
import { getAppOverlayStack, installAppBackHandlers } from '../shared/ui/back-manager.js';
import { createPhotosApi } from '../client/api/modules/photos.js';
import { openPhotoViewer, closeActivePhotoViewer } from '../client/ui/photo-viewer.js';
import { FULL_VIEWER_ACTIONS, handlePhotoViewerAction } from '../client/media/photo-actions.js';
import { openPhotoPicker } from '../client/ui/photo-picker-sheet.js';
import { openPlacePicker } from '../client/ui/place-picker-sheet.js';
import { openOptionSheet } from '../client/ui/option-sheet.js';
import { libraryHtml, photoGridHtml } from './album/library-view.js';
import { albumsHomeHtml, albumDetailHtml } from './album/albums-view.js';
import { importHtml, uploadStatusHtml, nativeUploadStatusHtml, batchSettingsHtml } from './album/import-view.js';
import { collectNativeBatchIds, buildBatchOperations, applyBatchPlan } from '../domain/album/batch-apply-plan.js';
import {
  hasNativeUploadKit, pickNativePhotosUpload, getNativeUploadStatus,
  retryNativeUpload, retryAllNativeUploads, cancelNativeUpload, onNativeUploadChanged,
} from '../client/offline/native-offline-service.js';
import { createPhotoMapController } from './album/map-photos-view.js';
import { bindPlaceTileCoverLoader } from '../shared/ui/place-tile.js';

const TABS = [['photos', '照片'], ['albums', '相册'], ['import', '导入']];
const VIS_OPTS = [
  { value: 'private', label: '仅自己可见' },
  { value: 'team', label: '团队可见' },
  { value: 'public', label: '公开' },
];
const PAGE_SIZE = 60;

export function mountAlbumPage(el = null, ctx = {}) {
  const doc = (ctx && ctx.doc) || document;
  const win = (ctx && ctx.win) || window;
  const appEl = el || doc.getElementById('album-app');
  if (!appEl) return { ready: Promise.resolve(), dispose() {} };
  const api = createPhotosApi();
  const stack = getAppOverlayStack(doc);
  const disposeBack = installAppBackHandlers({ doc });
  const photoMap = createPhotoMapController();
  const disposers = [];
  const timers = new Set();
  let disposed = false;

  const st = {
    tab: 'photos',
    loggedIn: false,
    me: null,
    photos: [],
    photosTotal: 0,
    visFilter: 'all',
    trashMode: false,
    selectMode: false,
    selectedIds: new Set(),
    gridCols: Number(win.localStorage.getItem('album.gridCols') || 3) || 3,
    mapMode: false,
    loadingPhotos: false,
    albums: [],
    albumDetail: null,
    draftState: null,
    uploadTarget: { albumId: '', newAlbumTitle: '', visibility: 'private', placeId: '', placeName: '', keepOriginal: false, isFavorite: false },
    uploading: false,
    uploadState: null,
    pendingUploads: [],
    nativeUploadKit: hasNativeUploadKit(win),
    batchPhotoIds: [], batchNativeSince: 0, lastBatchStartMs: 0, batchSaving: false, batchSavedInfo: '',
    batchTarget: { visibility: 'keep', albumId: '', placeId: '', placeName: '', favorite: false, unlinkPlace: false },
  };
  let lastNuCount = null;
  let failedJobs = []; // [{ job, name }] 保留已压缩 Blob，一键重试不丢文件

  function toast(msg) {
    if (ctx.onToast) { ctx.onToast(msg); return; }
    doc.querySelectorAll('.plan-toast.alb-toast').forEach((n) => n.remove());
    const t = doc.createElement('div');
    t.className = 'plan-toast alb-toast show';
    t.textContent = String(msg || '');
    doc.body.appendChild(t);
    const timer = setTimeout(() => { timers.delete(timer); t.remove(); }, 2600);
    timers.add(timer);
  }

  function placeNameFor(pid) {
    const p = st.pointsById ? st.pointsById.get(pid) : null;
    return p ? p.name : pid;
  }

  function tabBarHtml() {
    return `<div class="am-tabs"><div class="text-tabs">${TABS.map(([k, label]) =>
      `<button type="button" class="text-tab${st.tab === k ? ' is-on' : ''}" data-am-tab="${k}">${label}</button>`).join('')}</div></div>`;
  }

  function renderAll() {
    if (disposed) return;
    photoMap.destroy();
    appEl.innerHTML = tabBarHtml() + '<div data-am-panel></div>';
    renderPanel();
  }

  function renderPanel() {
    if (disposed) return;
    const panel = appEl.querySelector('[data-am-panel]');
    if (!panel) return;
    photoMap.destroy();
    if (st.tab === 'photos') {
      panel.innerHTML = libraryHtml(st);
      renderPhotoStage();
    } else if (st.tab === 'albums') {
      panel.innerHTML = st.albumDetail ? albumDetailHtml(st.albumDetail, st) : albumsHomeHtml(st);
    } else {
      panel.innerHTML = importHtml(st, st.albums.filter((a) => a.mine !== false), st.uploadTarget.placeName);
      if (st.nativeUploadKit) void refreshNativeQueue();
    }
  }

  // 局部同步批量设置卡：只改计数/保存按钮状态/提示文字，绝不重绘用户正在选择的下拉与勾选框（防 2.5s 轮询打断操作）
  function syncBatchBoxDom() {
    if (st.tab !== 'import' || disposed) return;
    const slot = appEl.querySelector('[data-am-batch-slot]');
    if (!slot) return;
    const ids = st.batchPhotoIds || [];
    if (!ids.length) { if (slot.firstElementChild) slot.innerHTML = ''; return; }
    const myAlbs = (st.albums || []).filter((a) => a.mine !== false);
    const box = slot.querySelector('[data-am-batch-box]');
    const albSel = box && box.querySelector('[data-batch-field="albumId"]');
    if (!box || (albSel && albSel.options.length <= 1 && myAlbs.length > 0 && doc.activeElement !== albSel)) {
      slot.innerHTML = batchSettingsHtml(st, myAlbs);
      return;
    }
    const cnt = box.querySelector('[data-am-batch-count]');
    if (cnt) cnt.textContent = `已收集本批照片 ${ids.length} 张`;
    const btn = box.querySelector('[data-act="apply-batch-settings"]');
    if (btn) {
      btn.disabled = st.batchSaving || buildBatchOperations(st.batchTarget).length === 0;
      btn.textContent = st.batchSaving ? '正在保存…' : '保存应用到本批照片';
    }
    const sv = box.querySelector('[data-am-batch-saved]');
    if (sv) sv.textContent = st.batchSavedInfo || '';
  }

  async function refreshNativeQueue() {
    if (!st.nativeUploadKit || disposed) return;
    try {
      const q = await getNativeUploadStatus();
      if (disposed) return;
      const box = appEl.querySelector('[data-am-native-upload-box]');
      if (box) box.innerHTML = nativeUploadStatusHtml(q);
      if (st.batchNativeSince > 0) {
        const nextIds = collectNativeBatchIds(st.batchPhotoIds, q.items, st.batchNativeSince);
        if (nextIds.length !== st.batchPhotoIds.length) {
          st.batchPhotoIds = nextIds;
          syncBatchBoxDom();
        }
      }
      if (lastNuCount !== null && Number(q.count || 0) < lastNuCount) {
        void loadPhotos();
        void loadAlbums();
      }
      lastNuCount = Number(q.count || 0);
    } catch { /* 轮询失败稍后重试 */ }
  }

  async function runNativePickUpload() {
    if (!st.loggedIn) { toast('请先登录后再上传照片'); return; }
    const pickStartMs = Date.now();
    let albumId = st.uploadTarget.albumId === '__new__' ? '' : (st.uploadTarget.albumId || '');
    if (st.uploadTarget.albumId === '__new__') {
      const title = (st.uploadTarget.newAlbumTitle || '').trim() || `相册 ${new Date().toLocaleDateString('zh-CN')}`;
      try {
        const created = await api.createAlbum({ title, visibility: st.uploadTarget.visibility });
        albumId = created.album.id;
        st.uploadTarget.albumId = albumId;
        renderPanel();
      } catch (e) { toast('新建相册失败：' + (e.message || '')); return; }
    }
    try {
      const r = await pickNativePhotosUpload({
        visibility: st.uploadTarget.visibility,
        placeId: st.uploadTarget.placeId,
        albumId,
        isFavorite: st.uploadTarget.isFavorite,
        keepOriginal: st.uploadTarget.keepOriginal,
      });
      if (r && r.canceled) { toast('已取消选图'); return; }
      const isNewGroup = !st.batchPhotoIds.length || (Date.now() - st.lastBatchStartMs > 60000);
      if (isNewGroup) { st.batchPhotoIds = []; st.batchSavedInfo = ''; st.batchNativeSince = pickStartMs - 3000; }
      else st.batchNativeSince = st.batchNativeSince > 0 ? Math.min(st.batchNativeSince, pickStartMs - 3000) : (pickStartMs - 3000);
      st.lastBatchStartMs = Date.now();
      toast('已交给后台上传；如需在传完后改可见性/点位，请在下方「本批照片批量设置」点保存');
      await refreshNativeQueue();
      syncBatchBoxDom();
    } catch (e) {
      toast('原生选图失败：' + (e && e.message || ''));
    }
  }

  async function applyBatchSettings() {
    if (st.batchSaving) return;
    const targetIds = [...(st.batchPhotoIds || [])];
    if (!targetIds.length) { toast('还没有可保存的本批照片'); return; }
    const ops = buildBatchOperations(st.batchTarget);
    if (!ops.length) { toast('请先选择要修改的项（如可见性、相册或点位）'); return; }
    st.batchSaving = true;
    st.batchSavedInfo = '';
    syncBatchBoxDom();
    try {
      let stillUploading = 0;
      let execIds = targetIds;
      if (st.nativeUploadKit) {
        try {
          const q = await getNativeUploadStatus();
          const inflight = new Set((q.items || []).map((x) => String(x.id)));
          execIds = targetIds.filter((id) => !inflight.has(id));
          stillUploading = targetIds.length - execIds.length;
        } catch { /* 查询队列失败时仍走服务端批量 + 单张降级 */ }
      }
      const res = execIds.length
        ? await applyBatchPlan({ ids: execIds, ops, batchPhotosFn: (body) => api.batchPhotos(body) })
        : { succeededIds: [], failedIds: [] };
      const okN = res.succeededIds.length;
      const failN = res.failedIds.length;
      const parts = [];
      if (okN) parts.push(`已保存生效 ${okN} 张`);
      if (stillUploading) parts.push(`另有 ${stillUploading} 张后台传输中，传完后可再点一次保存补应用`);
      if (failN) parts.push(`${failN} 张暂未写入成功（可稍后重试）`);
      st.batchSavedInfo = parts.length ? `保存结果：${parts.join('；')}` : '未有任何照片变更';
      toast(okN ? `已保存应用到 ${okN} 张照片` : '暂未写入照片（可能仍在传输，传完后再点一次保存）');
      await Promise.all([loadPhotos().catch(() => {}), loadAlbums().catch(() => {})]);
    } catch (e) {
      st.batchSavedInfo = '保存失败：' + ((e && e.message) || '请检查网络后重试');
      toast(st.batchSavedInfo);
    } finally {
      st.batchSaving = false;
      syncBatchBoxDom();
    }
  }

  function renderPhotoStage() {
    const stage = doc.getElementById('am-photo-stage');
    if (!stage || disposed) return;
    if (st.mapMode) {
      stage.innerHTML = '<div id="am-photo-map"></div>';
      const container = doc.getElementById('am-photo-map');
      photoMap.mount(container, st.photos, st.pointsById, (p) => openViewerForList(st.photos, p.id)).catch(() => toast('地图加载失败，请检查网络后重试'));
    } else {
      stage.innerHTML = photoGridHtml(st.photos, st);
    }
  }

  async function loadPhotos({ append = false } = {}) {
    if (!st.loggedIn && st.visFilter !== 'public') st.visFilter = 'all';
    if (!st.loggedIn && st.trashMode) st.trashMode = false;
    st.loadingPhotos = true;
    try {
      const limit = st.mapMode ? 120 : PAGE_SIZE;
      const offset = append ? st.photos.length : 0;
      let params;
      if (st.trashMode) params = { scope: 'trash', limit, offset };
      else if (st.visFilter !== 'all') params = { scope: st.loggedIn ? 'mine' : 'all', visibility: st.visFilter, limit, offset };
      else params = { scope: st.loggedIn ? 'mine' : 'all', limit, offset };

      let res = await api.listPhotos(params);
      let list = res.photos || [];
      if (st.mapMode && !append) {
        // 照片地图尽量铺满当前筛选照片（最多拉 3 页 360 张）
        while (list.length < Math.min(res.total || 0, 360)) {
          const next = await api.listPhotos({ ...params, offset: list.length });
          const nl = next.photos || [];
          if (!nl.length) break;
          list = list.concat(nl);
        }
      }
      st.photosTotal = Number(res.total || list.length);
      st.photos = append ? st.photos.concat(list) : list;
    } catch (e) {
      if (!append) { st.photos = []; st.photosTotal = 0; }
      if (st.loggedIn && e.status === 401) { st.loggedIn = false; st.me = null; }
    } finally {
      st.loadingPhotos = false;
      if (st.tab === 'photos') renderPanel();
    }
  }

  async function loadAlbums() {
    try {
      const res = await api.listAlbums();
      st.albums = res.albums || [];
    } catch { st.albums = []; }
    if (!disposed && st.tab === 'albums' && !st.albumDetail) renderPanel();
  }

  async function openAlbumDetail(id) {
    try {
      st.albumDetail = await api.getAlbum(id);
      st.tab = 'albums';
      renderAll();
    } catch (e) {
      toast('相册不存在或已不可见：' + (e.message || ''));
      st.albumDetail = null;
      await loadAlbums();
      renderAll();
    }
  }

  function openViewerForList(list, photoId, extraActions) {
    const idx = Math.max(0, list.findIndex((p) => p.id === photoId));
    openPhotoViewer({
      items: list, index: idx,
      title: st.albumDetail ? st.albumDetail.album.title : undefined,
      actions: extraActions || FULL_VIEWER_ACTIONS,
      placeNameFor,
      onOpenPlace: undefined,
      onAction: (actId, photo, viewer) => handleViewerActionWithAlbumContext(actId, photo, viewer),
      onAfterChange: () => {},
      onClose: () => { if (!disposed && st.tab === 'photos') loadPhotos(); if (!disposed && st.albumDetail && st.tab === 'albums') openAlbumDetail(st.albumDetail.album.id); },
    });
  }

  async function handleViewerActionWithAlbumContext(actId, photo, viewer) {
    // 优先处理「相册内移出」（在相册详情打开 viewer 且是自己照片时，可通过删除动作外的说明或移除按钮——放在 custom 动作里）
    await handlePhotoViewerAction(actId, photo, viewer, {
      api, points: st.points || [], onToast: toast,
      onOpenPlace: (pid) => { window.location.href = './map.html?pid=' + encodeURIComponent(pid); },
      onAfterChange: () => {
        if (!disposed && st.tab === 'photos') void loadPhotos();
        if (!disposed && st.albumDetail && st.tab === 'albums') void openAlbumDetail(st.albumDetail.album.id);
      },
    });
  }

  async function runBatch(action, extra = {}) {
    const ids = [...st.selectedIds];
    if (!ids.length) return;
    try {
      await api.batchPhotos({ ids, action, ...extra });
      st.selectedIds.clear();
      st.selectMode = false;
      toast('批量操作已完成');
      await loadPhotos();
      await loadAlbums();
    } catch (e) {
      toast(e.message || '批量操作失败');
    }
  }

  async function runUploadQueue(jobs) {
    if (!st.loggedIn) { toast('请先登录后再上传照片'); return; }
    if (st.uploading || !jobs.length) return;
    if (Date.now() - st.lastBatchStartMs > 60000 || !st.batchPhotoIds.length) { st.batchPhotoIds = []; st.batchSavedInfo = ''; }
    st.batchNativeSince = 0;
    st.lastBatchStartMs = Date.now();
    st.uploading = true;
    st.uploadState = { total: jobs.length, done: 0, failed: 0, currentName: '', finished: false, failedItems: [] };
    failedJobs = [];

    // 先解析相册 id（支持新建相册一次性建好）
    let albumId = st.uploadTarget.albumId === '__new__' ? '' : (st.uploadTarget.albumId || '');
    if (st.uploadTarget.albumId === '__new__') {
      const title = (st.uploadTarget.newAlbumTitle || '').trim() || `相册 ${new Date().toLocaleDateString('zh-CN')}`;
      try {
        const created = await api.createAlbum({ title, visibility: st.uploadTarget.visibility });
        albumId = created.album.id;
      } catch (e) {
        toast('新建相册失败：' + (e.message || ''));
        st.uploading = false;
        renderPanel();
        return;
      }
    }

    const updateProgressDom = () => {
      const statusEl = doc.getElementById('am-upload-status');
      if (statusEl) statusEl.innerHTML = uploadStatusHtml(st.uploadState);
    };
    updateProgressDom();

    for (const job of jobs) {
      st.uploadState.currentName = job.file.name;
      updateProgressDom();
      try {
        const prep = job.prepared || await import('../client/media/image-prepare.js').then(({ preparePhotoBlobsForUpload }) => preparePhotoBlobsForUpload(job.file, { keepOriginal: st.uploadTarget.keepOriginal }));
        job.prepared = prep;
        const upRes = await api.uploadPrepared(prep, {
          visibility: st.uploadTarget.visibility,
          placeId: st.uploadTarget.placeId,
          albumId,
          isFavorite: st.uploadTarget.isFavorite,
        });
        const pid = upRes && upRes.photo && upRes.photo.id;
        if (pid && !st.batchPhotoIds.includes(String(pid))) st.batchPhotoIds.push(String(pid));
      } catch (e) {
        st.uploadState.failed++;
        failedJobs.push({ job, error: e.message });
        st.uploadState.failedItems = failedJobs.map((x) => ({ name: x.job.file.name }));
      }
      st.uploadState.done++;
      updateProgressDom();
      syncBatchBoxDom();
    }

    st.uploading = false;
    st.uploadState.finished = true;
    updateProgressDom();
    const okCount = st.uploadState.total - st.uploadState.failed;
    toast(`上传完成：成功 ${okCount} 张${st.uploadState.failed ? `，失败 ${st.uploadState.failed} 张可点重试` : ''}（如需再调整可见性/点位，可在下方批量设置保存）`);
    await Promise.all([loadPhotos(), loadAlbums()]);
    syncBatchBoxDom();
  }

  async function handleClick(e) {
    const t = e.target;
    if (!(t instanceof Element)) return;

    const tabBtn = t.closest('[data-am-tab]');
    if (tabBtn) {
      st.tab = tabBtn.getAttribute('data-am-tab');
      if (st.tab !== 'albums') st.albumDetail = null;
      if (st.tab === 'photos') void loadPhotos();
      if (st.tab === 'albums') void loadAlbums();
      renderAll();
      return;
    }

    // 网格列数按钮 / 筛选 chip 局部更新
    const actEl = t.closest('[data-act]');
    if (actEl) {
      const act = actEl.getAttribute('data-act');
      if (act === 'grid-mode') { st.mapMode = false; renderPanel(); return; }
      if (act === 'map-mode') { st.mapMode = true; renderPanel(); if (!st.photos.length || st.mapMode) void loadPhotos(); return; }
      if (act === 'set-cols') { st.gridCols = Number(actEl.getAttribute('data-cols')) || 3; win.localStorage.setItem('album.gridCols', String(st.gridCols)); renderPanel(); return; }
      if (act === 'toggle-select') { st.selectMode = !st.selectMode; if (!st.selectMode) st.selectedIds.clear(); renderPanel(); return; }
      if (act === 'toggle-trash') { st.trashMode = !st.trashMode; st.selectMode = false; st.selectedIds.clear(); void loadPhotos(); return; }
      if (act === 'filter-vis') { st.visFilter = actEl.getAttribute('data-vis') || 'all'; void loadPhotos(); renderPanel(); return; }
      if (act === 'load-more-photos') { void loadPhotos({ append: true }); return; }

      // 批量操作
      if (act === 'batch-place') {
        openPlacePicker({
          points: st.points || [], title: `把选中的 ${st.selectedIds.size} 张照片挂到点位`, allowClear: true,
          onPick: (p) => void runBatch(p ? 'link-place' : 'unlink-place', p ? { placeId: p.id } : {}),
        });
        return;
      }
      if (act === 'batch-album') {
        const { albums } = await api.listAlbums('mine');
        openOptionSheet({
          title: '把选中照片加入相册', options: (albums || []).map((a) => ({ value: a.id, label: a.title, hint: `${a.count} 张` })),
          onPick: (albumId) => void runBatch('add-to-album', { albumId }),
        });
        return;
      }
      if (act === 'batch-vis') {
        openOptionSheet({ title: '设置选中照片的可见性', options: VIS_OPTS, onPick: (v) => void runBatch('set-visibility', { visibility: v }) });
        return;
      }
      if (act === 'batch-fav') { void runBatch('favorite'); return; }
      if (act === 'batch-delete') { void runBatch('delete'); return; }
      if (act === 'batch-restore') { void runBatch('restore'); return; }
      if (act === 'batch-purge') {
        openOptionSheet({
          title: '彻底删除选中的照片？', hint: '彻底删除后无法恢复，确定继续吗？',
          options: [{ value: 'yes', label: '确认彻底删除' }, { value: 'no', label: '取消' }],
          onPick: (v) => { if (v === 'yes') void runBatch('purge'); },
        });
        return;
      }

      // 相册相关
      if (act === 'new-album') {
        openOptionSheet({
          title: '新相册可见性', hint: '先选可见性创建，再到「导入」上传照片或「添加已有照片」',
          options: [{ value: 'private', label: '创建：仅自己可见（默认）' }, { value: 'team', label: '创建：团队可见' }, { value: 'public', label: '创建：公开' }],
          onPick: async (vis) => {
            const title = `我的相册 ${new Date().toLocaleDateString('zh-CN')}`;
            try {
              const r = await api.createAlbum({ title, visibility: vis });
              await loadAlbums();
              await openAlbumDetail(r.album.id);
            } catch (err) { toast(err.message || '创建失败'); }
          },
        });
        return;
      }
      if (act === 'auto-draft') {
        st.draftState = { drafts: [], selected: new Set(), loading: true };
        renderPanel();
        try {
          const r = await api.autoDraftAlbums();
          st.draftState = { drafts: r.drafts || [], selected: new Set((r.drafts || []).map((_, i) => i).filter((i) => (r.drafts[i].count || 0) >= 2)), loading: false };
        } catch (err) {
          st.draftState = { drafts: [], selected: new Set(), loading: false };
          toast(err.message || '草稿生成失败');
        }
        renderPanel();
        return;
      }
      if (act === 'close-drafts') { st.draftState = null; renderPanel(); return; }
      if (act === 'create-drafts') {
        if (!st.draftState) return;
        const drafts = st.draftState.drafts.filter((_, i) => st.draftState.selected.has(i));
        st.draftState = null;
        let created = 0;
        for (const d of drafts) {
          try {
            await api.createAlbum({ title: d.title, visibility: 'private', photoIds: d.photoIds });
            created++;
          } catch { /* 单项失败继续 */ }
        }
        toast(`已创建 ${created} 个相册（默认私有）`);
        await loadAlbums();
        renderPanel();
        return;
      }
      if (act === 'album-back') { st.albumDetail = null; await loadAlbums(); renderAll(); return; }
      if (act === 'album-vis-menu') {
        e.stopPropagation();
        const albId = actEl.getAttribute('data-album');
        const alb = st.albums.find((x) => x.id === albId) || (st.albumDetail && st.albumDetail.album);
        if (!alb || !alb.mine) return;
        openOptionSheet({
          title: '相册入口可见性', hint: '只控制这个相册入口出现在谁的列表里；照片本身可见性不变（可在下方一键同步）',
          options: VIS_OPTS,
          onPick: async (v) => {
            try {
              await api.updateAlbum(albId, { visibility: v });
              await loadAlbums();
              if (st.albumDetail) await openAlbumDetail(albId);
              renderAll();
            } catch (err) { toast(err.message || '修改失败'); }
          },
        });
        return;
      }
      if (act === 'delete-album') {
        const id = st.albumDetail?.album?.id;
        openOptionSheet({
          title: '解散这个相册？', hint: '只删除这个合集分组；里面的照片不会删除，点位挂图也全部保留。',
          options: [{ value: 'yes', label: '确认解散相册（保留照片）' }, { value: 'no', label: '取消' }],
          onPick: async (v) => {
            if (v !== 'yes' || !id) return;
            await api.deleteAlbum(id);
            st.albumDetail = null;
            toast('相册已解散，照片已保留在媒体库');
            await loadAlbums();
            renderAll();
          },
        });
        return;
      }
      if (act === 'add-existing-photos' && st.albumDetail) {
        const aid = st.albumDetail.album.id;
        openPhotoPicker({
          api, multi: true, title: '选择要加入本相册的照片',
          onPick: async (chosen) => {
            try {
              await api.addAlbumItems(aid, chosen.map((p) => p.id));
              toast(`已加入 ${chosen.length} 张照片`);
              await openAlbumDetail(aid);
              await loadAlbums();
            } catch (err) { toast(err.message || '加入失败'); }
          },
        });
        return;
      }
      if (act === 'upload-into-album') {
        st.uploadTarget.albumId = actEl.getAttribute('data-album') || '';
        st.tab = 'import';
        renderAll();
        return;
      }
      if (act === 'toggle-album-sort' && st.albumDetail) {
        const next = st.albumDetail.album.sortMode === 'taken' ? 'manual' : 'taken';
        await api.updateAlbum(st.albumDetail.album.id, { sortMode: next });
        await openAlbumDetail(st.albumDetail.album.id);
        return;
      }
      if (act === 'sync-album-vis' && st.albumDetail) {
        const aid = st.albumDetail.album.id;
        const vis = st.albumDetail.album.visibility;
        const r = await api.syncAlbumVisibility(aid, vis);
        toast(`已把 ${r.updated} 张照片同步为「${VIS_OPTS.find((x) => x.value === vis)?.label || vis}」`);
        await openAlbumDetail(aid);
        return;
      }

      // 上传相关
      if (act === 'native-pick-upload') { void runNativePickUpload(); return; }
      if (act === 'pick-upload-files') { const inp = doc.querySelector('[data-am-file-input]'); if (inp) inp.click(); return; }
      if (act === 'pick-upload-place') {
        openPlacePicker({
          points: st.points || [], title: '上传照片关联点位（可选）', allowClear: true,
          onPick: (p) => { st.uploadTarget.placeId = p ? p.id : ''; st.uploadTarget.placeName = p ? p.name : ''; renderPanel(); },
        });
        return;
      }
      if (act === 'clear-upload-place') { st.uploadTarget.placeId = ''; st.uploadTarget.placeName = ''; renderPanel(); return; }
      if (act === 'apply-batch-settings') { void applyBatchSettings(); return; }
      if (act === 'batch-pick-place') {
        openPlacePicker({
          points: st.points || [], title: '批量挂到点位（应用到本批照片）', allowClear: false,
          onPick: (p) => { if (p) { st.batchTarget.placeId = p.id; st.batchTarget.placeName = p.name; st.batchTarget.unlinkPlace = false; } st.batchSavedInfo = ''; renderPanel(); },
        });
        return;
      }
      if (act === 'batch-clear-place') { st.batchTarget.placeId = ''; st.batchTarget.placeName = ''; renderPanel(); return; }
      if (act === 'retry-failed-uploads') {
        const retry = failedJobs.map((x) => x.job);
        if (retry.length) void runUploadQueue(retry);
        return;
      }
    }

    // 原生上传队列操作按钮（非 data-act 属性，独立处理）
    const nuRetryAll = t.closest('[data-nu-retry-all]');
    if (nuRetryAll) { retryAllNativeUploads().then(() => refreshNativeQueue()).catch((e) => toast(e.message || '操作失败')); return; }
    const nuRetry = t.closest('[data-nu-retry]');
    if (nuRetry) { retryNativeUpload(nuRetry.getAttribute('data-nu-retry')).then(() => refreshNativeQueue()).catch((e) => toast(e.message || '重试失败')); return; }
    const nuCancel = t.closest('[data-nu-cancel]');
    if (nuCancel) { cancelNativeUpload(nuCancel.getAttribute('data-nu-cancel')).then(() => refreshNativeQueue()).catch((e) => toast(e.message || '取消失败')); return; }

    // 点击照片卡（多选切换或打开大图）
    const phCard = t.closest('[data-photo-card]');
    if (phCard) {
      const pid = phCard.getAttribute('data-photo-card');
      if (st.selectMode) {
        if (st.selectedIds.has(pid)) st.selectedIds.delete(pid); else st.selectedIds.add(pid);
        renderPanel();
      } else {
        const list = st.trashMode ? st.photos.map((p) => ({ ...p, visibility: p.visibility })) : st.photos;
        openViewerForList(list, pid);
      }
      return;
    }

    const albPhotoCard = t.closest('[data-album-photo]');
    if (albPhotoCard && st.albumDetail) {
      const pid = albPhotoCard.getAttribute('data-album-photo');
      const photos = st.albumDetail.photos || [];
      // 在相册详情大图动作里追加「移出本相册」能力通过 onAction 扩展
      openPhotoViewer({
        items: photos, index: Math.max(0, photos.findIndex((p) => p.id === pid)),
        actions: [...FULL_VIEWER_ACTIONS, { id: 'remove-from-album', label: '移出本相册' }],
        placeNameFor,
        onAction: async (actId, photo, viewer) => {
          if (actId === 'remove-from-album') {
            try {
              await api.removeAlbumItem(st.albumDetail.album.id, photo.id);
              viewer.removeById(photo.id);
              toast('已移出本相册（照片仍保留在媒体库）');
              await openAlbumDetail(st.albumDetail.album.id);
            } catch (err) { toast(err.message || '操作失败'); }
          } else {
            await handleViewerActionWithAlbumContext(actId, photo, viewer);
          }
        },
        onClose: () => { if (!disposed && st.tab === 'albums' && st.albumDetail) void loadAlbums(); },
      });
      return;
    }

    const albCard = t.closest('[data-album-card]');
    if (albCard) {
      void openAlbumDetail(albCard.getAttribute('data-album-card'));
    }
  }

  async function handleChange(e) {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.matches('[data-am-file-input]')) {
      const files = Array.from(t.files || []);
      t.value = '';
      if (files.length) void runUploadQueue(files.map((file) => ({ file })));
      return;
    }
    if (t.matches('[data-up-field]')) {
      const k = t.getAttribute('data-up-field');
      st.uploadTarget[k] = t.value;
      if (k === 'albumId') renderPanel();
      return;
    }
    if (t.matches('[data-up-check]')) {
      const k = t.getAttribute('data-up-check');
      st.uploadTarget[k] = !!t.checked;
      return;
    }
    if (t.matches('[data-batch-field]')) {
      st.batchTarget[t.getAttribute('data-batch-field')] = t.value;
      st.batchSavedInfo = '';
      syncBatchBoxDom();
      return;
    }
    if (t.matches('[data-batch-check]')) {
      const k = t.getAttribute('data-batch-check');
      st.batchTarget[k] = !!t.checked;
      if (k === 'unlinkPlace' && t.checked) { st.batchTarget.placeId = ''; st.batchTarget.placeName = ''; }
      st.batchSavedInfo = '';
      renderPanel();
      return;
    }
    if (t.matches('[data-draft-idx]')) {
      const i = Number(t.getAttribute('data-draft-idx'));
      if (st.draftState) {
        if (t.checked) st.draftState.selected.add(i); else st.draftState.selected.delete(i);
      }
    }
  }

  const onClick = (e) => { void handleClick(e); };
  const onChange = (e) => { void handleChange(e); };
  appEl.addEventListener('click', onClick);
  appEl.addEventListener('change', onChange);
  disposers.push(() => {
    appEl.removeEventListener('click', onClick);
    appEl.removeEventListener('change', onChange);
  });
  if (st.nativeUploadKit) {
    const nuIv = setInterval(() => { if (!disposed) void refreshNativeQueue(); }, 2500);
    disposers.push(() => clearInterval(nuIv));
    disposers.push(onNativeUploadChanged(() => { if (!disposed) void refreshNativeQueue(); }));
  }
  void bindPlaceTileCoverLoader(appEl, disposers);

  const ready = (async () => {
    try {
      const meRes = await apiFetch('/api/v1/auth/me', { timeoutMs: 8000 }).catch(() => null);
      st.me = meRes && (meRes.user || meRes.me) || null;
      st.loggedIn = !!st.me;
      const pts = await getPlaceDirectory().getAll().catch(() => []);
      st.points = Array.isArray(pts) ? pts : [];
      st.pointsById = new Map(st.points.map((p) => [p.id, p]));
      if (!st.loggedIn) st.visFilter = 'all';
      await Promise.all([loadAlbums(), loadPhotos()]);
      const openId = new URLSearchParams(win.location.search).get('open');
      if (openId) await openAlbumDetail(openId);
      else renderAll();
      if (ctx.onReady) ctx.onReady(st);
    } catch (e) {
      appEl.innerHTML = `<div class="am-empty">相册加载失败：${(e && e.message) || '请刷新重试'}</div>`;
    }
  })();

  return {
    ready,
    getState: () => st,
    refresh: () => loadPhotos(),
    dispose() {
      if (disposed) return;
      disposed = true;
      closeActivePhotoViewer();
      photoMap.destroy();
      for (const fn of disposers) { try { fn(); } catch { /* ignore */ } }
      for (const t of timers) clearTimeout(t);
      timers.clear();
      try { disposeBack && disposeBack(); } catch { /* ignore */ }
    },
  };
}
