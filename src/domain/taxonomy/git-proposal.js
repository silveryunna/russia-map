// 公共分类 Git 补丁提案纯函数（P2.3 公共分类 Git 单源：绝不直写在线公共表，只生成可合并进仓库的提案文件）
import { validateTaxonomyDraft } from './model.js';

export function buildCategoryOverrideProposal({ currentOverrides = {}, placeId, draft = null } = {}) {
  const pid = String(placeId || '').trim();
  if (!pid) return { ok: false, error: '缺少点位 id' };
  const next = {};
  for (const [k, v] of Object.entries(currentOverrides || {})) {
    const cid = typeof v === 'string' ? v : (v && v.categoryId);
    if (typeof cid === 'string' && cid) next[k] = cid;
  }

  if (draft !== null && draft !== undefined) {
    // 公共提案只调整公共主分类 categoryId（facets 标签属个人偏好或点位 tags 账本，不混入公共提案）
    const v = validateTaxonomyDraft({ categoryId: draft.categoryId, facets: Array.isArray(draft.facets) ? draft.facets : [] });
    if (!v.ok) return { ok: false, error: '分类提案校验失败：' + v.errors.join('；') };
    next[pid] = draft.categoryId;
  } else {
    delete next[pid];
  }

  const sorted = {};
  for (const k of Object.keys(next).sort()) sorted[k] = next[k];
  const doc = { version: 1, categoryOverrides: sorted };
  return {
    ok: true,
    categoryOverrides: sorted,
    doc,
    text: JSON.stringify(doc, null, 2) + '\n',
    filename: `category-overrides-${pid}.json`,
  };
}
