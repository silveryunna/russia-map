// 分类编辑器与 taxCloud / taxRuntime 的回调桥（唯一实现；详情卡内嵌面板与非地图页共用，替代旧 popupopen 内联绑定）
import { mountTaxonomyEditor, taxonomyEditorMountHtml } from './editor-view.js';

export function mountTaxonomyForPlace(container, taxCloud, pid, { onSaved } = {}) {
  if (!container || !taxCloud || !taxCloud.index) return null;
  const index = taxCloud.index;
  const html = taxonomyEditorMountHtml(pid, {
    personalDraft: index.formDraftFor(pid, 'personal'),
    publicDraft: taxCloud.publicDraftFor ? taxCloud.publicDraftFor(pid, index.formDraftFor(pid, 'effective')) : index.formDraftFor(pid, 'effective'),
    hasPersonalDraft: index.hasPersonalDraft(pid),
    hasPublicDraft: taxCloud.hasGitCategoryOverride ? taxCloud.hasGitCategoryOverride(pid) : false,
    mode: taxCloud.mode,
    isAdmin: taxCloud.isAdmin,
    showImportGuest: taxCloud.mode === 'member' && taxCloud.guestDraftCount() > 0,
    syncStatusText: taxCloud.personalStatusText(),
  });
  container.innerHTML = html;
  const handle = mountTaxonomyEditor(container, {
    getPersonalFormDraft: () => index.formDraftFor(pid, 'personal'),
    getPublicFormDraft: () => (taxCloud.publicDraftFor ? taxCloud.publicDraftFor(pid, index.formDraftFor(pid, 'effective')) : index.formDraftFor(pid, 'effective')),
    getPublicOverridesText: () => (taxCloud.publicOverridesPayload ? taxCloud.publicOverridesPayload() : { version: 1, categoryOverrides: {} }),
    getSyncStatusText: () => taxCloud.personalStatusText(),
    getBadgeState: () => {
      const per = index.hasPersonalDraft(pid);
      const pub = taxCloud.hasGitCategoryOverride ? taxCloud.hasGitCategoryOverride(pid) : false;
      return { text: per ? '个人已定制' : (pub ? '含公共修正' : '默认分类'), custom: per || pub };
    },
    onApplyPersonal: async (draft) => {
      const r = await taxCloud.savePersonalDraft(pid, draft);
      if (!r.ok) return { ok: false, message: '保存失败：' + ((r.errors || ['本机数据库写入失败']).join('；')) };
      if (onSaved) { try { onSaved(pid); } catch { /* ignore */ } }
      return { ok: true, message: taxCloud.mode === 'member' ? '已保存个人偏好（统一队列自动同步云端）' : '已保存到本机数据库（游客不上云）' };
    },
    onResetPersonal: async () => {
      const r = await taxCloud.deletePersonalDraft(pid);
      if (r.ok && onSaved) { try { onSaved(pid); } catch { /* ignore */ } }
      return { ok: r.ok, message: r.ok ? '已恢复默认分类归属' : ('恢复默认失败：' + (r.message || '本机写入异常')) };
    },
    onImportGuest: async () => {
      const r = await taxCloud.importGuestDrafts();
      if (r.ok && r.count && onSaved) { try { onSaved(pid); } catch { /* ignore */ } }
      return { ok: r.ok, message: r.count ? ('已导入 ' + r.count + ' 条游客本机调整（仅当前账号可见）') : '本机暂无可导入的游客调整' };
    },
    onApplyPublic: async (draft) => taxCloud.publishPublicChange({ placeId: pid, draft }),
    onResetPublic: async () => taxCloud.publishPublicChange({ placeId: pid, draft: null }),
  });
  return handle;
}
