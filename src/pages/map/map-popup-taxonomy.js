// 地图职责子模块（P3.3b 从 map.js 按职责拆分；所有共享状态与跨模块函数统一经 ctx 访问，工厂内部不重复 import 页面根模块）
import { apiFetch } from '../../shared/http.js';
import { mountTaxonomyEditor } from '../../shared/taxonomy/editor-view.js';

export function createPopupTaxonomy(ctx) {
  function bindTaxonomyEditor(e) {
    const root = e.popup && e.popup.getElement && e.popup.getElement();
    if (!root || !ctx.taxRuntime || !ctx.taxCloud) return;
    const box = root.querySelector('[data-tax-root]');
    const pid = box && box.getAttribute('data-tax-root');
    if (!pid || !ctx.taxRuntime.bindingOf(pid)) return;
    mountTaxonomyEditor(root, {
      getPersonalFormDraft: () => ctx.taxRuntime.formDraftFor(pid, 'personal'),
      getPublicFormDraft: () => (ctx.taxCloud && ctx.taxCloud.publicDraftFor ? ctx.taxCloud.publicDraftFor(pid, ctx.taxRuntime.formDraftFor(pid, 'effective')) : ctx.taxRuntime.formDraftFor(pid, 'effective')),
      getPublicOverridesText: () => (ctx.taxCloud && ctx.taxCloud.publicOverridesPayload ? ctx.taxCloud.publicOverridesPayload() : { version: 1, categoryOverrides: {} }),
      getSyncStatusText: () => ctx.taxCloud.personalStatusText(),
      getBadgeState: () => {
        const per = ctx.taxRuntime.hasPersonalDraft(pid);
        const pub = ctx.taxCloud && ctx.taxCloud.hasGitCategoryOverride ? ctx.taxCloud.hasGitCategoryOverride(pid) : false;
        return { text: per ? '个人已定制' : (pub ? '含公共修正' : '默认分类'), custom: per || pub };
      },
      onApplyPersonal: async (draft) => {
        const r = await ctx.taxCloud.savePersonalDraft(pid, draft);
        if (!r.ok) return { ok: false, message: '保存失败：' + (r.errors || ['本机数据库写入失败']).join('；') };
        return { ok: true, message: ctx.taxCloud.mode === 'member' ? '已保存个人偏好（统一队列自动同步云端）' : '已保存到本机数据库（游客不上云）' };
      },
      onResetPersonal: async () => {
        const r = await ctx.taxCloud.deletePersonalDraft(pid);
        return { ok: r.ok, message: r.ok ? '已恢复默认分类归属' : ('恢复默认失败：' + (r.message || '本机写入异常')) };
      },
      onImportGuest: async () => {
        const r = await ctx.taxCloud.importGuestDrafts();
        return { ok: r.ok, message: r.count ? ('已导入 ' + r.count + ' 条游客本机调整（仅当前账号可见）') : '本机暂无可导入的游客调整' };
      },
      onApplyPublic: async (draft) => {
        const r = await ctx.taxCloud.publishPublicChange({ placeId: pid, draft });
        return { ok: r.ok, message: r.message };
      },
      onResetPublic: async () => {
        const r = await ctx.taxCloud.publishPublicChange({ placeId: pid, draft: null });
        return { ok: r.ok, message: r.message };
      },
    });
  }

  function bindPopupButtons(e) {
    const root = e.popup && e.popup.getElement && e.popup.getElement();
    if (!root) return;
    root.querySelectorAll('[data-copy-en]').forEach((btn) => {
      if (btn.dataset.bound === '1') return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (typeof window.__copyEn__ === 'function') {
          btn.setAttribute('data-en', btn.getAttribute('data-copy-en') || '');
          window.__copyEn__(btn);
        }
      });
    });
  }

  async function onPopupOpenMoments(e) {
    const root = e.popup && e.popup.getElement && e.popup.getElement();
    const box = root && root.querySelector('[data-moment-box]');
    if (!box) return;
    const pid = box.getAttribute('data-moment-box');
    if (!pid) return;
    let items = [];
    let mr = null;
    const cached = ctx.momentCache.get(pid);
    try {
      if (cached && Date.now() - cached.ts < 60_000) {
        items = cached.items;
        mr = cached.mr || null;
      } else {
        const j = await apiFetch(`/api/v1/public/moments?pointId=${encodeURIComponent(pid)}&limit=5`, { timeoutMs: 8000 });
        items = Array.isArray(j.moments) ? j.moments : [];
        mr = j.memberRating && j.memberRating.count > 0 ? j.memberRating : null;
        ctx.momentCache.set(pid, { ts: Date.now(), items, mr });
      }
    } catch {
      if (cached) { items = cached.items; mr = cached.mr || null; }
    }
    if (!box.isConnected) return;
    if (!items.length && !mr) { box.innerHTML = ''; return; }
    let html = '<div style="margin-top:8px;padding-top:6px;font-size:12px;line-height:1.5">';
    if (mr && mr.count > 0) {
      html += `<div style="font-size:12px;margin-bottom:4px"><b>成员评分 ★${ctx.esc(mr.overall)}</b>（${mr.count} 位成员公开评分）`;
      const dims = Object.entries(mr.dims || {}).map(([k, v]) => `${ctx.esc(k)} ${v}`);
      if (dims.length) html += `<div style="font-size:12px">${dims.join(' · ')}</div>`;
      html += '</div>';
    }
    if (items.length) html += '<div style="font-size:12px;margin-bottom:4px"><b>朋友心得</b></div>';
    for (const m of items.slice(0, 3)) {
      const r = typeof m.rating === 'number' ? `（评分 ${m.rating}）` : '';
      html += `<div style="margin-bottom:4px"><b>${ctx.esc(m.author)}</b>${ctx.esc(r)}：${ctx.esc(m.body)}</div>`;
    }
    html += `<a href="./notes.html?pointId=${encodeURIComponent(pid)}" style="font-size:12px;display:block;margin-top:4px">更多心得 / 写一条 ›</a>`;
    html += `<a href="./notes.html?tab=footprint&place=${encodeURIComponent(pid)}" style="font-size:12px;display:block;margin-top:4px">去打卡评分 / 私人米其林 ›</a>`;
    html += '</div>';
    box.innerHTML = html;
  }

  return { bindTaxonomyEditor, bindPopupButtons, onPopupOpenMoments };
}

