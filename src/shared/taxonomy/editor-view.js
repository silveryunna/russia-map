// 内嵌分类编辑器视图（不 import Leaflet、不依赖 map.js；渲染在传入容器内并返回可 dispose 句柄）
// 双层语义：
//  - 我的偏好（personal）：游客存本机库（不上云）；登录成员存主库 personalTaxonomy 表并经 SyncCore 自动上云；
//  - 公共 Git 提案（public，仅 isAdmin 渲染）：只生成 Git 提案 JSON，绝不直写线上公共表。
import { CATEGORY_NODES } from '../../domain/taxonomy/registry.js';
import { EDITABLE_FACET_DEFS } from '../../domain/taxonomy/facets.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function formHtml(kind, draft, { caption, saveLabel, resetLabel = '恢复默认', showImportGuest = false, syncStatusText = '', withExport = false } = {}) {
  const catOpts = CATEGORY_NODES.filter((c) => c.filterableInExplorer).map((c) =>
    `<option value="${esc(c.id)}"${draft && draft.categoryId === c.id ? ' selected' : ''}>${esc(c.label)}</option>`).join('');
  const facSet = new Set((draft && draft.facets) || []);
  const facBoxes = EDITABLE_FACET_DEFS.map((f) =>
    `<label class="tx-facet-item"><input type="checkbox" data-pf-facet="${esc(f.key)}"${facSet.has(f.key) ? ' checked' : ''}><span>${esc(f.label)}</span></label>`).join('');

  return `<div data-tax-section="${kind}" class="tx-section"${kind === 'personal' ? '' : ' hidden'}>`
    + `<div class="tx-cap">${esc(caption)}</div>`
    + '<span class="tx-lbl">主分类</span>'
    + `<select data-pf-cat class="tx-select">${catOpts}</select>`
    + '<span class="tx-lbl">我的受控标签（个人视图标签，非点位公共 tags）</span>'
    + `<div class="tx-facets">${facBoxes}</div>`
    + '<div class="tx-ops">'
    + `<button type="button" class="tx-btn tx-pri" data-pf-save>${esc(saveLabel)}</button>`
    + `<button type="button" class="tx-btn" data-pf-reset>${esc(resetLabel)}</button>`
    + '</div>'
    + (showImportGuest ? '<button type="button" class="tx-btn" data-tax-import-guest style="margin-top:var(--sp-2)">导入本机游客时的调整</button>' : '')
    + (kind === 'personal' ? `<div data-pf-sync class="tx-cap" style="margin-top:var(--sp-2)">${esc(syncStatusText)}</div>` : '')
    + '<div data-pf-status class="tx-status" role="status"></div>'
    + (withExport ? `<details style="margin-top:var(--sp-2)"><summary class="tx-cap">查看/复制完整提案 JSON（可直接更新仓库 data/category-overrides.json）</summary><textarea data-pf-export readonly rows="3" class="tx-export"></textarea></details>` : '')
    + '</div>';
}

export function taxonomyEditorMountHtml(pid, opts = {}) {
  const mode = opts.mode || 'guest';
  const isAdmin = !!opts.isAdmin;
  const initialBadge = opts.hasPersonalDraft ? '个人已定制' : (opts.hasPublicDraft ? '含公共修正' : '默认分类');
  const personalCaption = mode === 'guest'
    ? '仅保存在本机数据库分区，不上云、他人不可见'
    : '仅对自己的浏览视图生效，自动云端同步、跨设备一致';

  return `<div data-tax-root="${esc(pid)}" class="tx-root" data-embedded="1">`
    + `<div class="tx-badge-row"><span>当前分类来源</span><b data-tax-state>${esc(initialBadge)}</b></div>`
    + (isAdmin
      ? '<div class="tx-tabs" role="tablist">'
        + '<button type="button" class="tx-tab is-on" data-tax-tab="personal">我的偏好</button>'
        + '<button type="button" class="tx-tab" data-tax-tab="public">公共 Git 提案</button></div>'
      : '')
    + formHtml('personal', opts.personalDraft, {
      caption: personalCaption,
      saveLabel: mode === 'guest' ? '保存到本机' : '保存我的偏好',
      showImportGuest: !!opts.showImportGuest,
      syncStatusText: opts.syncStatusText || '',
    })
    + (isAdmin
      ? formHtml('public', opts.publicDraft, {
        caption: '官方公共分类 Git 提案：只生成主分类提案 JSON，合入 Git 发布后全员生效',
        saveLabel: '生成并下载提案 JSON',
        resetLabel: '撤销该点覆盖提案',
        withExport: true,
      })
      : '')
    + '</div>';
}

export function mountTaxonomyEditor(container, cb = {}) {
  if (!container) return null;
  const root = container.matches && container.matches('[data-tax-root]') ? container : container.querySelector('[data-tax-root]');
  if (!root) return null;
  if (root.dataset.bound === '1' && root._txHandle) return root._txHandle;
  root.dataset.bound = '1';
  const listeners = [];
  const listen = (el, ev, fn) => {
    if (!el) return;
    el.addEventListener(ev, fn);
    listeners.push(() => el.removeEventListener(ev, fn));
  };

  const panel = root.querySelector('[data-tax-panel]'); // embedded 模式无外层折叠 panel 时默认始终展开
  const toggleBtn = root.querySelector('[data-tax-edit-toggle]');
  const stateBadge = root.querySelector('[data-tax-state]');
  const sections = {
    personal: root.querySelector('[data-tax-section="personal"]'),
    public: root.querySelector('[data-tax-section="public"]'),
  };

  function syncBadge() {
    if (!stateBadge || typeof cb.getBadgeState !== 'function') return;
    const b = cb.getBadgeState() || {};
    stateBadge.textContent = b.text || '默认分类';
    stateBadge.style.color = b.custom ? 'var(--warning-ink)' : 'var(--text-3)';
  }

  function bindSection(section, { getDraft, onApply, onReset, getExport, getSyncLine }) {
    if (!section) return null;
    const sel = section.querySelector('[data-pf-cat]');
    const boxes = [...section.querySelectorAll('input[data-pf-facet]')];
    const saveBtn = section.querySelector('[data-pf-save]');
    const resetBtn = section.querySelector('[data-pf-reset]');
    const statusEl = section.querySelector('[data-pf-status]');
    const syncEl = section.querySelector('[data-pf-sync]');
    const exportBox = section.querySelector('[data-pf-export]');

    const fillForm = (d) => {
      if (!d || !sel) return;
      sel.value = d.categoryId;
      for (const input of boxes) input.checked = (d.facets || []).includes(input.getAttribute('data-pf-facet'));
    };
    const refreshAux = () => {
      if (exportBox && typeof getExport === 'function') exportBox.value = JSON.stringify(getExport());
      if (syncEl && typeof getSyncLine === 'function') syncEl.textContent = getSyncLine();
    };
    const runAction = (btn, fn, afterSuccess) => {
      btn.disabled = true;
      Promise.resolve()
        .then(fn)
        .then((res) => {
          statusEl.textContent = (res && res.message) || '已完成';
          if (afterSuccess && (!res || res.ok !== false)) afterSuccess();
          refreshAux();
          syncBadge();
        })
        .catch((err) => { statusEl.textContent = '操作失败：' + ((err && err.message) || '未知异常'); })
        .finally(() => { btn.disabled = false; });
    };

    fillForm(typeof getDraft === 'function' ? getDraft() : null);
    refreshAux();
    listen(saveBtn, 'click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const categoryId = sel.value;
      const facets = boxes.filter((i) => i.checked).map((i) => i.getAttribute('data-pf-facet'));
      runAction(saveBtn, () => onApply({ categoryId, facets }), null);
    });
    listen(resetBtn, 'click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      runAction(resetBtn, () => onReset(), () => fillForm(getDraft()));
    });
    const importBtn = section.querySelector('[data-tax-import-guest]');
    listen(importBtn, 'click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      runAction(importBtn, () => cb.onImportGuest(), () => fillForm(getDraft()));
    });
    return { fillForm, refreshAux };
  }

  const personalCtl = bindSection(sections.personal, {
    getDraft: cb.getPersonalFormDraft, onApply: cb.onApplyPersonal, onReset: cb.onResetPersonal, getSyncLine: cb.getSyncStatusText,
  });
  const publicCtl = bindSection(sections.public, {
    getDraft: cb.getPublicFormDraft, onApply: cb.onApplyPublic, onReset: cb.onResetPublic, getExport: cb.getPublicOverridesText,
  });

  const switchTab = (name) => {
    for (const [k, el] of Object.entries(sections)) if (el) el.hidden = k !== name;
    for (const btn of root.querySelectorAll('[data-tax-tab]')) {
      btn.classList.toggle('is-on', btn.getAttribute('data-tax-tab') === name);
    }
    if (name === 'public' && publicCtl) publicCtl.refreshAux();
  };
  for (const btn of root.querySelectorAll('[data-tax-tab]')) {
    listen(btn, 'click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      switchTab(btn.getAttribute('data-tax-tab'));
    });
  }

  if (toggleBtn && panel) {
    listen(toggleBtn, 'click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      panel.hidden = !panel.hidden;
      if (!panel.hidden) {
        syncBadge();
        if (personalCtl) personalCtl.refreshAux();
        if (publicCtl) publicCtl.refreshAux();
      }
    });
  }
  syncBadge();

  const handle = {
    setSyncLine: (text) => { const el = sections.personal && sections.personal.querySelector('[data-pf-sync]'); if (el) el.textContent = text; },
    switchTab,
    refresh: () => { if (personalCtl) personalCtl.fillForm(cb.getPersonalFormDraft && cb.getPersonalFormDraft()); if (personalCtl) personalCtl.refreshAux(); syncBadge(); },
    destroy() {
      for (const off of listeners) { try { off(); } catch { /* ignore */ } }
      listeners.length = 0;
      delete root._txHandle;
      root.dataset.bound = '';
    },
  };
  root._txHandle = handle;
  return handle;
}
