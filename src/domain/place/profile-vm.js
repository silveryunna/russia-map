// 点位详情统一视图模型 buildPointProfileVM（纯函数，零 DOM/storage/时钟）
// 版式基准：用户拍板的「完整档案」紧凑骨架（旧版信息密度与秩序）+ 完整文字量 + 内嵌分类/照片 + 评分手风琴去噪音。
import { buildPlaceCardViewModel } from '../map/place-card-model.js';
import { pickFieldsForLayout, pickFieldsForPlacement, effectiveCategoryLabel } from './place-schema.js';
import { navHref, navLinks, secondaryNavLinks } from './navigation.js';

export function buildPointProfileVM({
  point = {}, effectiveCategoryId = '', platformEntry = null, ratingData = null, localMine = null, loggedIn = false,
} = {}) {
  const baseVm = buildPlaceCardViewModel({ point, platformEntry, ratingData, localMine, loggedIn, effectiveCategoryId });
  const base = baseVm;
  // 副标题接通 FieldSpec 布局槽位 detail.subtitle（布局声明组内回退与组间拼接，不再在 VM 手拼）
  const slotCtx = { effectiveCategoryId, effectiveCategoryLabel: effectiveCategoryLabel(point, effectiveCategoryId) };
  const categoryLabel = slotCtx.effectiveCategoryLabel;

  const subtitleText = pickFieldsForLayout('detail.subtitle', point, slotCtx).text;
  const foreignArr = pickFieldsForPlacement('foreign', point, slotCtx);
  const bodyArr = pickFieldsForPlacement('body', point, slotCtx);
  const noteArr = pickFieldsForPlacement('note', point, slotCtx);
  const tagArr = pickFieldsForPlacement('tags', point, slotCtx);
  const metaItems = pickFieldsForPlacement('meta', point, slotCtx);
  const moreMetaItems = pickFieldsForPlacement('moreMeta', point, slotCtx);

  // 标签 chips 与分类标签合并展示：分类小标（生效分类名）放最前，后接公共 tags（不重复）
  const chips = [];
  if (categoryLabel) chips.push({ text: categoryLabel, isCategory: true });
  const rawTags = tagArr.length && tagArr[0].tags ? tagArr[0].tags : [];
  for (const t of rawTags) if (t && !chips.some((c) => c.text === t)) chips.push({ text: t, isCategory: false });

  const nav = navLinks(point);
  const primaryNav = navHref(point, nav);

  // 评分手风琴摘要：去噪音——有分显示分，全无可读提示
  const rParts = [];
  if (base.platformScore) rParts.push(`平台 ${base.platformScore} 分`);
  if (base.friendSummary && base.friendSummary.count > 0 && base.friendSummary.overall !== null) rParts.push(`朋友 ${base.friendSummary.overall} 分`);
  const mineDimVals = localMine && localMine.dims ? Object.values(localMine.dims).map(Number).filter((n) => Number.isFinite(n) && n > 0) : [];
  const mineScore = localMine && localMine.overall !== null && localMine.overall !== undefined
    ? Number(localMine.overall)
    : (mineDimVals.length ? Math.round((mineDimVals.reduce((a, b) => a + b, 0) / mineDimVals.length) * 10) / 10 : null);
  if (mineScore !== null && Number.isFinite(mineScore)) rParts.push(`我 ${mineScore} 分`);
  const ratingsSummary = rParts.length ? rParts.join(' · ') : '来打第一分';

  return {
    id: String(point.id || ''),
    title: point.name || '未命名点位',
    foreignText: foreignArr.length ? foreignArr[0].text : '',
    subtitleText,
    chips,
    highlight: bodyArr.length ? bodyArr[0].text : '',
    note: noteArr.length ? noteArr[0].text : '',
    metaItems, // 每项 { key, label, text, muted, subText? }（停留未人工实证带 subText「（未核实）」），各字段至多一项不重复
    moreMetaItems,
    primaryNav, // { href, label, appKey, blank }
    secondaryLinks: secondaryNavLinks(point, { includeMapLocate: false }),
    ratingsSummary,
    hasAnyRating: rParts.length > 0,
    point,
    // 评分相关原始模型透传（供评分手风琴 section 渲染平台列表/朋友摘要/我的表单）
    platforms: base.platforms,
    friendSummary: base.friendSummary,
    friends: base.friends,
    mine: localMine || null,
    dimsSpec: base.dimsSpec,
    weighted: base.weighted,
    loggedIn: !!loggedIn,
  };
}
