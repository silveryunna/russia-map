// 相册「导入」Tab 控制器（连接 PhotoUploadManager 单例与视图 DOM；事件局部委托、表单控件零打断同步）。
// 纪律：
//  - 表单值与 dirty 小签以 manager 为唯一事实源；进度轮询绝不重建上方表单 DOM（保护光标/下拉焦点）；
//  - 批次托盘只在「结构/状态签名」变化时才重绘，稳态轮询零 innerHTML 重绘（缩略图不闪烁）；
//  - 切走导入 Tab 只暂停本面板 UI 刷新，PhotoUploadManager 后台上传与自动补应用照常继续。
import { importHtml, batchPanelHtml, batchMessage, dirtyChipHtml, otherNativeTasksHtml } from './import-view.js';

export function createImportController({
  doc, appEl, manager, toast,
  getAlbums = () => [], getPoints = () => [], isLoggedIn = () => true,
  onRefreshPhotos = null, onRefreshAlbums = null, openPlacePicker = null,
}) {
  let active = false;
  let disposed = false;
  let localMsg = '';
  let lastPanelSig = '';
  let lastOtherSig = '';
  let otherTasks = [];
  let otherTimer = null;

  function refreshCallbacks() {
    manager.setCallbacks({
      onPhotosSettled: () => { if (typeof onRefreshPhotos === 'function') onRefreshPhotos(); },
      onAlbumsChanged: () => { if (typeof onRefreshAlbums === 'function') onRefreshAlbums(); },
    });
  }

  function buildVm() {
    const s = manager.getState();
    return {
      loggedIn: !!isLoggedIn(),
      mode: manager.mode,
      draft: s.draft,
      activeBatch: s.activeBatch,
      batches: s.batches,
      activeBatchId: s.activeBatchId,
      summary: s.summary,
      albums: getAlbums() || [],
      otherTasks,
      message: localMsg,
    };
  }

  function panelSig(vm) {
    const b = vm.activeBatch;
    if (!b) return `none:${vm.activeBatchId}:${vm.batches.map((x) => x.id).join(',')}`;
    return JSON.stringify({
      id: b.id,
      n: vm.batches.length,
      ids: vm.batches.map((x) => x.id),
      tp: b.targetPatch ? b.targetPatch.patchId : '',
      err: b.lastPatchError || '',
      sum: [vm.summary.landed, vm.summary.inflight, vm.summary.failed, vm.summary.patchApplied],
      items: b.items.map((it) => [it.clientId, it.status, it.serverPhotoId, it.error, it.appliedPatchId]),
    });
  }

  function html() { return importHtml(buildVm()); }

  function syncNewAlbumRow(box, values) {
    const row = box.querySelector('[data-new-album-field]');
    if (row) {
      const wantShow = values.albumId === '__new__';
      row.hidden = !wantShow;
      const inp = row.querySelector('[data-up-field="newAlbumTitle"]');
      if (inp && (!row.ownerDocument || row.ownerDocument.activeElement !== inp) && inp.value !== (values.newAlbumTitle || '')) inp.value = values.newAlbumTitle || '';
    }
  }

  function syncAlbumOptions(box, values, albums) {
    const sel = box.querySelector('select[data-up-field="albumId"]');
    if (!sel) return;
    const sig = albums.map((a) => `${a.id}:${a.title}`).join('|');
    if (sel.getAttribute('data-opts-sig') !== sig) {
      sel.innerHTML = ['<option value="">不放进相册（仅入媒体库）</option>']
        .concat(albums.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.title)}</option>`))
        .concat(['<option value="__new__">＋ 新建相册…</option>']).join('');
      sel.setAttribute('data-opts-sig', sig);
    }
    if (sel.value !== (values.albumId || '')) sel.value = values.albumId || '';
  }

  function syncDom() {
    if (disposed || !active || !appEl) return;
    const box = appEl.querySelector('[data-am-import-box]');
    if (!box) return;
    const s = manager.getState();
    const d = s.draft;
    const v = d.values || {};
    const hasBatch = !!(s.activeBatch && s.activeBatch.items && s.activeBatch.items.length);

    // 1) 表单控件值同步（仅当值不同且非当前焦点文本输入时赋值，绝不重建表单 DOM）
    syncAlbumOptions(box, v, getAlbums() || []);
    box.querySelectorAll('[data-up-field]').forEach((el) => {
      const k = el.getAttribute('data-up-field');
      if (k === 'newAlbumTitle') return; // 由 syncNewAlbumRow 专门处理焦点保护
      const val = String(v[k] ?? '');
      if (el.value !== val) el.value = val;
    });
    box.querySelectorAll('[data-up-check]').forEach((el) => {
      const k = el.getAttribute('data-up-check');
      const want = !!v[k];
      if (el.checked !== want) el.checked = want;
    });
    syncNewAlbumRow(box, v);

    // 点位按钮与清除按钮
    const placeBtn = box.querySelector('[data-act="pick-upload-place"]');
    if (placeBtn) {
      const want = v.placeName || '选择点位';
      if (placeBtn.textContent !== want) placeBtn.textContent = want;
    }
    const clearBtn = box.querySelector('[data-act="clear-upload-place"]');
    if (clearBtn) clearBtn.hidden = !v.placeId;

    // 2) 四个 dirty 小签 + isFavorite 小签（只替换独立的小签插槽 span，不碰 label 控件）
    for (const f of ['albumId', 'visibility', 'placeId', 'isFavorite']) {
      const slot = box.querySelector(`[data-chip-slot="${f}"]`);
      if (!slot) continue;
      const chipHtml = dirtyChipHtml(d, f, hasBatch);
      if (slot.getAttribute('data-chip-html') !== chipHtml) {
        slot.innerHTML = chipHtml;
        slot.setAttribute('data-chip-html', chipHtml);
      }
    }

    // 3) 批次托盘：签名不变则零 DOM 重绘（图片不闪）；提示文案始终轻量更新 textContent
    const vm = buildVm();
    const slot = box.querySelector('[data-am-batch-panel-slot]');
    const sig = panelSig(vm);
    if (slot && sig !== lastPanelSig) {
      slot.innerHTML = batchPanelHtml(vm);
      lastPanelSig = sig;
    } else {
      // 状态签名未变时只刷新 summary 数字与消息文本（避免连点保存提示不及时）
      const sumEl = box.querySelector('[data-am-batch-summary]');
      if (sumEl && s.summary) {
        const txt = `已上传 ${s.summary.landed}/${s.summary.total} 张${s.summary.inflight ? ` · 传输中 ${s.summary.inflight}` : ''}${s.summary.failed ? ` · 失败 ${s.summary.failed}` : ''}${s.activeBatch && s.activeBatch.targetPatch ? ` · 已生效 ${s.summary.patchApplied} 张` : ''}`;
        if (sumEl.textContent !== txt) sumEl.textContent = txt;
      }
      const fillEl = box.querySelector('[data-am-batch-fill]');
      if (fillEl && s.summary) {
        const pct = s.summary.total ? Math.round((s.summary.landed / s.summary.total) * 100) : 0;
        fillEl.style.width = `${pct}%`;
      }
    }
    const msgEl = box.querySelector('[data-am-batch-msg]');
    if (msgEl) {
      const wantMsg = localMsg || batchMessage(vm);
      if (msgEl.textContent !== wantMsg) msgEl.textContent = wantMsg;
    }

    // 4) 非本批遗留后台任务（原生模式）
    const otherSlot = box.querySelector('[data-am-other-slot]');
    const oSig = JSON.stringify(otherTasks.map((x) => [x.id, x.status, x.error]));
    if (otherSlot && oSig !== lastOtherSig) {
      otherSlot.innerHTML = otherNativeTasksHtml(otherTasks);
      lastOtherSig = oSig;
    }
  }

  async function loadOtherTasks() {
    if (manager.mode !== 'native') return;
    try { otherTasks = await manager.fetchOtherNativeTasks(); syncDom(); } catch { /* ignore */ }
  }

  function renderInto(panel) {
    if (!panel) return;
    refreshCallbacks();
    lastPanelSig = '';
    lastOtherSig = '';
    panel.innerHTML = html();
    lastPanelSig = panelSig(buildVm());
    active = true;
    syncDom();
    void loadOtherTasks();
  }

  function setActive(flag) {
    active = !!flag;
    if (!active) { localMsg = ''; }
  }

  function prefillAlbum(albumId) {
    manager.prefillUploadDefaults({ albumId: String(albumId || '') });
    localMsg = '';
  }

  async function handleClick(e) {
    const t = e.target;
    if (!(t instanceof Element)) return false;
    const box = t.closest('[data-am-import-box]');
    if (!box) return false;

    const chip = t.closest('[data-draft-toggle]');
    if (chip) { localMsg = ''; manager.toggleField(chip.getAttribute('data-draft-toggle')); return true; }

    const rmBtn = t.closest('[data-tray-remove]');
    if (rmBtn) { await manager.removeItemFromBatch(manager.getState().activeBatchId, rmBtn.getAttribute('data-tray-remove')); return true; }

    const retryBtn = t.closest('[data-tray-retry]');
    if (retryBtn) { await manager.retryItem(manager.getState().activeBatchId, retryBtn.getAttribute('data-tray-retry')); return true; }

    const otherRetry = t.closest('[data-other-retry]');
    if (otherRetry) { await manager.retryOtherNativeTask(otherRetry.getAttribute('data-other-retry')); await loadOtherTasks(); return true; }
    const otherCancel = t.closest('[data-other-cancel]');
    if (otherCancel) { await manager.cancelOtherNativeTask(otherCancel.getAttribute('data-other-cancel')); await loadOtherTasks(); return true; }

    const actEl = t.closest('[data-act]');
    if (!actEl) return false;
    const act = actEl.getAttribute('data-act');
    if (act === 'import-pick-photos') {
      localMsg = '';
      if (manager.mode === 'native') {
        const r = await manager.startNativePickAndUpload();
        if (r && r.message) { toast(r.message); localMsg = r.message; }
        void loadOtherTasks();
      } else {
        const inp = box.querySelector('[data-am-file-input]');
        if (inp) inp.click();
      }
      return true;
    }
    if (act === 'apply-batch-settings') {
      const r = await manager.applyToBatch();
      if (r && r.patchId) {
        // 已进入 targetPatch 自动补应用流程：常驻提示交给实时 batchMessage 随进度刷新（晚落库自动补完后自动显示全批已生效）
        localMsg = '';
        if (r.message) toast(r.message);
      } else if (r && r.message) {
        localMsg = r.message; // 非进度类引导提示（如未标 dirty 项）常驻显示
        toast(r.message);
      }
      syncDom();
      return true;
    }
    if (act === 'import-new-batch') {
      manager.startNewBatchView();
      localMsg = '';
      toast('已回到纯上传模式：现在改设置是下一批上传默认值；后台正在传的照片不受影响');
      syncDom();
      return true;
    }
    if (act === 'import-mark-all') { manager.setAllPatchable(true); return true; }
    if (act === 'import-clear-all') { manager.setAllPatchable(false); return true; }
    if (act === 'import-retry-failed') { await manager.retryFailedInBatch(); return true; }
    if (act === 'pick-upload-place') {
      if (typeof openPlacePicker === 'function') {
        openPlacePicker({
          points: getPoints() || [], title: '关联点位（可选）', allowClear: true,
          onPick: (p) => {
            manager.updateField('placeId', p ? p.id : '');
            manager.updateField('placeName', p ? p.name : '');
          },
        });
      }
      return true;
    }
    if (act === 'clear-upload-place') {
      manager.updateField('placeId', '');
      manager.updateField('placeName', '');
      return true;
    }
    return false;
  }

  function handleChange(e) {
    const t = e.target;
    if (!(t instanceof Element)) return false;
    if (!t.closest('[data-am-import-box]')) return false;

    if (t.matches('[data-am-file-input]')) {
      const files = Array.from(t.files || []);
      t.value = '';
      if (files.length) {
        localMsg = '';
        void manager.enqueueWebFiles(files).then((r) => {
          if (r && r.message) { toast(r.message); localMsg = r.message; }
        });
      }
      return true;
    }
    if (t.matches('[data-batch-select]')) {
      manager.selectBatch(t.value);
      localMsg = '';
      return true;
    }
    if (t.matches('[data-up-check]')) {
      localMsg = '';
      manager.updateField(t.getAttribute('data-up-check'), !!t.checked);
      return true;
    }
    if (t.matches('[data-up-field]')) {
      localMsg = '';
      manager.updateField(t.getAttribute('data-up-field'), t.value);
      return true;
    }
    return false;
  }

  function handleInput(e) {
    const t = e.target;
    if (!(t instanceof Element)) return false;
    if (!t.closest('[data-am-import-box]')) return false;
    if (t.matches('input[type="text"][data-up-field]')) {
      localMsg = '';
      manager.updateField(t.getAttribute('data-up-field'), t.value);
      return true;
    }
    return false;
  }

  const onClick = (e) => { void handleClick(e); };
  const onChange = (e) => { handleChange(e); };
  const onInput = (e) => { handleInput(e); };
  appEl.addEventListener('click', onClick);
  appEl.addEventListener('change', onChange);
  appEl.addEventListener('input', onInput);
  const unsub = manager.subscribe(() => { if (active) syncDom(); });
  otherTimer = setInterval(() => { if (active && !disposed) void loadOtherTasks(); }, 8000);

  return {
    html,
    renderInto,
    syncDom,
    setActive,
    prefillAlbum,
    getManager: () => manager,
    dispose() {
      if (disposed) return;
      disposed = true;
      active = false;
      appEl.removeEventListener('click', onClick);
      appEl.removeEventListener('change', onChange);
      appEl.removeEventListener('input', onInput);
      unsub();
      if (otherTimer) clearInterval(otherTimer);
      manager.setCallbacks({ onPhotosSettled: null, onAlbumsChanged: null });
    },
  };
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
