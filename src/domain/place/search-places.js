// 统一点位本地搜索（纯函数零依赖，地图 matchPoints 与 PlaceDirectory.query 共用）
// 覆盖域：name / shortLabel / name_local / aliases / name_en / type / 分类标签与分类 terms / cluster / tags / city / highlight / note。
// 多词按空白 AND 匹配；确定性打分排序（前缀命中优先于子串，主名优先于标签/正文），相同分数按名称稳定排序。

import { findCategoryNode, categoryIdForPoint } from '../taxonomy/registry.js';

export function normalizeSearchText(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    .replace(/[，、;；|/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function haystackFor(point, effectiveCategoryId) {
  const cid = effectiveCategoryId || (point && point.categoryId) || categoryIdForPoint(point || {});
  const catNode = findCategoryNode(cid);
  const catLabel = catNode && catNode.id !== 'uncategorized' ? catNode.label : '';
  const catTerms = catNode && Array.isArray(catNode.terms) ? catNode.terms.join(' ') : '';
  const aliases = Array.isArray(point.aliases) ? point.aliases.join(' ') : '';
  const tags = Array.isArray(point.tags) ? point.tags.join(' ') : String(point.tags || '');
  return {
    name: normalizeSearchText(point.name),
    short: normalizeSearchText(point.shortLabel),
    local: normalizeSearchText(point.name_local),
    aliases: normalizeSearchText(aliases),
    en: normalizeSearchText(point.name_en),
    typeCat: normalizeSearchText([point.type, catLabel, catTerms, point.cluster].filter(Boolean).join(' ')),
    tags: normalizeSearchText(tags),
    body: normalizeSearchText([point.city, point.highlight, point.note].filter(Boolean).join(' ')),
  };
}

function termTier(h, term) {
  if (!term) return 0;
  if (h.name === term || h.short === term || h.local === term || h.aliases.split(' ').includes(term)) return 1;
  if (h.name.startsWith(term) || h.short.startsWith(term)) return 2;
  if (h.local.includes(term) || h.aliases.includes(term)) return 3;
  if (h.name.includes(term)) return 4;
  if (h.en && (h.en.startsWith(term) || h.en.includes(term))) return 5;
  if (h.typeCat.includes(term)) return 6;
  if (h.tags.includes(term)) return 7;
  if (h.body.includes(term)) return 8;
  return 0;
}

/**
 * 搜索点位。options:
 *  - withScore: true 返回 [{ p, score }]，否则返回 [point]
 *  - effectiveCategoryIdOf: (point) => string  可选注入生效分类（使搜索跟随个人分类覆盖）
 */
export function searchPlaces(points, query, options = {}) {
  const q = normalizeSearchText(query);
  if (!q || !Array.isArray(points)) return [];
  const terms = q.split(' ').filter(Boolean);
  const out = [];
  for (const p of points) {
    if (!p) continue;
    const cid = typeof options.effectiveCategoryIdOf === 'function' ? options.effectiveCategoryIdOf(p) : '';
    const h = haystackFor(p, cid);
    let maxTier = 0;
    let ok = true;
    for (const term of terms) {
      const t = termTier(h, term);
      if (!t) { ok = false; break; }
      if (t > maxTier) maxTier = t;
    }
    if (!ok) continue;
    const exactBonus = h.name === q || h.local === q || h.en === q ? -0.5 : 0;
    out.push({ p, score: Math.round((maxTier + exactBonus) * 100) / 100 });
  }
  out.sort((a, b) => a.score - b.score || String(a.p.name || '').localeCompare(String(b.p.name || '')));
  return options.withScore ? out : out.map((x) => x.p);
}
