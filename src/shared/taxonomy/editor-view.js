// 可复用的双层分类编辑器视图（不 import Leaflet、不依赖 map.js，只操作自身 [data-tax-root] 容器内 DOM）
// 双层语义：
//  - 我的偏好（personal）：游客存本机 guest 分区不上云；登录成员自动云端同步，仅自己可见。
//  - 公共 Git 提案（public，仅 isAdmin 渲染）：P2.3 起不再在线直写公共表，只生成 Git 提案 JSON 供合入仓库后 publish 全员生效。
import { CATEGORY_NODES } from '../../domain/taxonomy/registry.js';
import { EDITABLE_FACET_DEFS } from '../../domain/taxonomy/facets.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function formHtml(kind, draft, { caption, saveLabel, resetLabel = '恢复默认', showImportGuest = false, syncStatusText = '', withExport = false } = {}) {
  const catOpts = CATEGORY_NODES.filter((c) => c.filterableInExplorer).map((c) =>
    '<option value="' + esc(c.id) + '"' + (draft && draft.categoryId === c.id ? ' selected' : '') + '>' + esc(c.label) + '</option>'
  ).join('');
  const facSet = new Set((draft && draft.facets) || []);
  const facBoxes = EDITABLE_FACET_DEFS.map((f) =>
    '<label style="display:flex;align-items:center;gap:4px;font-size:11px;line-height:1.5;cursor:pointer">' +
    '<input type="checkbox" data-pf-facet="' + esc(f.key) + '"' + (facSet.has(f.key) ? ' checked' : '') + '><span>' + esc(f.label) + '</span></label>'
  ).join('');

  return '<div data-tax-section="' + kind + '" style="display:' + (kind === 'personal' ? 'block' : 'none') + '">'
    + '<div style="font-size:11px;color:var(--text-2);margin-bottom:4px">' + esc(caption) + '</div>'
    + '<div style="font-size:11px;color:var(--text-2);margin-bottom:2px">主分类</div>'
    + '<select data-pf-cat style="width:100%;font-size:12px;padding:3px;margin-bottom:5px">' + catOpts + '</select>'
    + '<div style="font-size:11px;color:var(--text-2);margin-bottom:2px">受控标签（周一闭馆由日历自动推导）</div>'
    + '<div style="display:grid;grid-template-columns:1fr 1fr;gap:2px 6px;max-height:92px;overflow:auto;background:var(--surface);padding:4px;border-radius:6px">' + facBoxes + '</div>'
    + '<div style="display:flex;gap:6px;margin-top:6px">'
    + '<button type="button" data-pf-save style="font-size:12px;background:var(--accent);color:var(--surface);border:0;border-radius:6px;padding:4px 10px;cursor:pointer">' + esc(saveLabel) + '</button>'
    + '<button type="button" data-pf-reset style="font-size:12px;background:var(--surface);color:var(--text-1);border:1px solid var(--border);border-radius:6px;padding:4px 8px;cursor:pointer">' + esc(resetLabel) + '</button>'
    + '</div>'
    + (showImportGuest ? '<button type="button" data-tax-import-guest style="margin-top:5px;font-size:11px;background:var(--surface);color:var(--text-1);border:1px solid var(--border);border-radius:6px;padding:3px 7px;cursor:pointer">导入本机游客时的调整</button>' : '')
    + (kind === 'personal' ? '<div data-pf-sync style="font-size:11px;color:var(--text-3);margin-top:4px">' + esc(syncStatusText) + '</div>' : '')
    + '<div data-pf-status style="font-size:11px;color:var(--text-2);margin-top:2px"></div>'
    + (withExport ? '<details style="margin-top:4px;font-size:11px;color:var(--text-2)"><summary style="cursor:pointer">查看/复制完整提案 JSON（可直接更新仓库 data/category-overrides.json）</summary><textarea data-pf-export readonly rows="2" style="width:100%;font-size:11px;margin-top:3px;box-sizing:border-box"></textarea></details>' : '')
    + '</div>';
}

export function taxonomyEditorMountHtml(pid, opts = {}) {
  const mode = opts.mode || 'guest';
  const isAdmin = !!opts.isAdmin;
  const initialBadge = opts.hasPersonalDraft ? '个人已定制' : (opts.hasPublicDraft ? '含公共修正' : '默认分类');
  const personalCaption = mode === 'guest'
    ? '仅保存在当前浏览器本机分区，不上云、他人不可见'
    : '仅对自己的浏览视图生效，自动云端同步、跨设备一致';
  const toggleLabel = isAdmin ? '分类管理' : '调整分类';
  const tabBar = isAdmin
    ? '<div style="display:flex;gap:5px;margin-bottom:6px">'
      + '<button type="button" data-tax-tab="personal" style="flex:1;font-size:11px;padding:3px;border:1px solid var(--accent);border-radius:5px;background:var(--surface);color:var(--text-1);cursor:pointer;font-weight:700">我的偏好</button>'
      + '<button type="button" data-tax-tab="public" style="flex:1;font-size:11px;padding:3px;border:1px solid var(--border);border-radius:5px;background:var(--surface);color:var(--text-1);cursor:pointer;font-weight:400">公共 Git 提案</button></div>'
    : '';

  return '<div data-tax-root="' + esc(pid) + '" style="margin:6px 0;padding:6px;border:1px solid var(--border);border-radius:8px;background:var(--surface-sunken)">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px">'
    + '<button type="button" data-tax-edit-toggle style="font-size:12px;border:1px solid var(--border);background:var(--surface);color:var(--text-1);border-radius:6px;padding:3px 8px;cursor:pointer">' + toggleLabel + '</button>'
    + '<span data-tax-state style="font-size:11px;color:var(--text-3)">' + initialBadge + '</span>'
    + '</div>'
    + '<div data-tax-panel style="display:none;margin-top:6px">'
    + tabBar
    + formHtml('personal', opts.personalDraft, {
      caption: personalCaption,
      saveLabel: mode === 'guest' ? '保存到本机' : '保存我的偏好',
      showImportGuest: !!opts.showImportGuest,
      syncStatusText: opts.syncStatusText || '',
    })
    + (isAdmin
      ? formHtml('public', opts.publicDraft, {
        caption: '官方公共分类 Git 提案：不直写线上库，只生成主分类提案 JSON（标签请用「我的偏好」）；提交 Git 并发布后全员生效',
        saveLabel: '生成并下载提案 JSON',
        resetLabel: '撤销该点覆盖提案',
        withExport: true,
      })
      : '')
    + '</div></div>';
}

export function mountTaxonomyEditor(popupRoot, cb = {}) {
  const root = popupRoot.querySelector('[data-tax-root]');
  if (!root || root.dataset.bound === '1') return null;
  root.dataset.bound = '1';

  const panel = root.querySelector('[data-tax-panel]');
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
      if (!d) return;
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
    saveBtn.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      const categoryId = sel.value;
      const facets = boxes.filter((i) => i.checked).map((i) => i.getAttribute('data-pf-facet'));
      runAction(saveBtn, () => onApply({ categoryId, facets }), null);
    });
    resetBtn.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      runAction(resetBtn, () => onReset(), () => fillForm(getDraft()));
    });
    const importBtn = section.querySelector('[data-tax-import-guest]');
    if (importBtn) {
      importBtn.addEventListener('click', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        runAction(importBtn, () => cb.onImportGuest(), () => fillForm(getDraft()));
      });
    }
    return { fillForm, refreshAux, setStatus: (t) => { statusEl.textContent = t; } };
  }

  const personalCtl = bindSection(sections.personal, {
    getDraft: cb.getPersonalFormDraft,
    onApply: cb.onApplyPersonal,
    onReset: cb.onResetPersonal,
    getSyncLine: cb.getSyncStatusText,
  });
  const publicCtl = bindSection(sections.public, {
    getDraft: cb.getPublicFormDraft,
    onApply: cb.onApplyPublic,
    onReset: cb.onResetPublic,
    getExport: cb.getPublicOverridesText,
  });

  const switchTab = (name) => {
    for (const [k, el] of Object.entries(sections)) {
      if (el) el.style.display = k === name ? 'block' : 'none';
    }
    for (const btn of root.querySelectorAll('[data-tax-tab]')) {
      const active = btn.getAttribute('data-tax-tab') === name;
      btn.style.fontWeight = active ? '700' : '400';
      btn.style.borderColor = active ? 'var(--accent)' : 'var(--border)';
    }
    if (name === 'public' && publicCtl) publicCtl.refreshAux();
  };
  for (const btn of root.querySelectorAll('[data-tax-tab]')) {
    btn.addEventListener('click', (ev) => {
      ev.preventDefault(); ev.stopPropagation();
      switchTab(btn.getAttribute('data-tax-tab'));
    });
  }

  toggleBtn.addEventListener('click', (ev) => {
    ev.preventDefault(); ev.stopPropagation();
    const open = panel.style.display !== 'none';
    panel.style.display = open ? 'none' : 'block';
    if (!open) {
      syncBadge();
      if (personalCtl) personalCtl.refreshAux();
      if (publicCtl) publicCtl.refreshAux();
    }
  });
  panel.addEventListener('click', (ev) => { ev.stopPropagation(); });
  syncBadge();

  return {
    setSyncLine: (text) => { const el = sections.personal && sections.personal.querySelector('[data-pf-sync]'); if (el) el.textContent = text; },
  };
}
