// PlaceCard 视图模型（纯函数，零 DOM/storage/时钟；供详情 BottomSheet / PlaceCard 与测试共用）
// 三级权重口径：我的私人米其林（本人 place_rating）> 朋友结构化评分（团队 public+team / 公开 public 按人一行均分）> 第三方平台分。
import { scoreFromRatings } from './callout.js';
import { michelinDimsForPoint, mergeDimsWithExisting, resolveWeightedPlaceScore } from '../place-rating.js';
import { findCategoryNode, categoryIdForPoint } from '../taxonomy/registry.js';
import { effectiveCategoryLabel } from '../place/place-schema.js';

function fmtCount(c) {
  const n = Number(c) || 0;
  if (!n) return '';
  return n >= 10000 ? `${(n / 10000).toFixed(1).replace(/\.0$/, '')}万` : String(n);
}

/** 第三方平台分白名单过滤（平台分文件 ratings.json 只含携程/点评/小红书；第一方评分绝不从这里来） */
export function filterValidPlatformRatings(entry) {
  if (!entry || typeof entry !== 'object') return [];
  const list = Array.isArray(entry.ratings) ? entry.ratings : [entry];
  return list.filter((r) => {
    if (!r || typeof r !== 'object') return false;
    if (r.dims) return false; // 防御：任何带 dims 的第一方卡绝不混入平台分列表
    if (r.src === '小红书') return !!r.verdict;
    return Number(r.score) > 0 && (Number(r.count) >= 10 || (r.src === '大众点评' && Number(r.count) >= 5));
  }).map((r) => ({
    src: String(r.src || '平台').slice(0, 20),
    score: typeof r.score === 'number' && Number.isFinite(r.score) ? Math.round(r.score * 10) / 10 : null,
    countText: fmtCount(r.count),
    verdict: r.verdict ? String(r.verdict).slice(0, 10) : '',
    note: typeof r.note === 'string' ? r.note.slice(0, 80) : '',
    url: typeof r.url === 'string' && /^https?:\/\//.test(r.url) ? r.url : '',
    checked: typeof r.checked === 'string' ? r.checked.slice(0, 16) : '',
  }));
}

import { formatOpenCalendarBrief } from '../place/format-fields.js';
export { formatOpenCalendarBrief } from '../place/format-fields.js';

/**
 * 组装 PlaceCard 视图模型。
 * 约定：mine（我的评分）唯一事实源是本地主库 placeRatings（已经过 Outbox 与云端同步），远端聚合 ratingData 只提供朋友侧 summary/friends。
 */
export function buildPlaceCardViewModel({ point = {}, platformEntry = null, ratingData = null, localMine = null, loggedIn = false, effectiveCategoryId = '' } = {}) {
  const effectiveCid = effectiveCategoryId || point.categoryId || categoryIdForPoint(point);
  const platforms = filterValidPlatformRatings(platformEntry);
  const platformScore = scoreFromRatings(platformEntry);
  const weighted = resolveWeightedPlaceScore({
    mine: localMine,
    teamSummary: ratingData ? ratingData.teamSummary : null,
    publicSummary: ratingData ? ratingData.publicSummary : null,
    platformScore,
  });

  const team = ratingData && ratingData.teamSummary;
  const pub = ratingData && ratingData.publicSummary;
  let friendSummary;
  if (loggedIn && team && team.count > 0) {
    friendSummary = { ...team, label: '朋友评分（团队可见范围）' };
  } else if (pub && pub.count > 0) {
    friendSummary = { ...pub, label: '公开评分（成员公开打分）' };
  } else {
    friendSummary = { count: 0, overall: null, dims: {}, label: loggedIn ? '朋友评分' : '公开评分' };
  }

  const friends = (ratingData && Array.isArray(ratingData.friends) ? ratingData.friends : []).slice(0, 6).map((f) => ({
    author: String(f.author || '成员').slice(0, 30),
    overall: f.overall !== undefined ? f.overall : null,
    dims: (f.dims && typeof f.dims === 'object') ? f.dims : {},
    note: typeof f.note === 'string' ? f.note.slice(0, 200) : '',
    visibility: f.visibility === 'public' ? 'public' : (f.visibility === 'team' ? 'team' : 'private'),
    isMine: !!f.isMine,
  }));

  return {
    id: String(point.id || ''),
    title: point.name || '未命名点位',
    subtitle: [point.city, point.type].filter(Boolean).join(' · '),
    highlight: typeof point.highlight === 'string' ? point.highlight : '',
    note: typeof point.note === 'string' ? point.note : '',
    hours: typeof point.hours === 'string' ? point.hours : '',
    calendarBrief: (typeof point.hours === 'string' && point.hours) ? point.hours : formatOpenCalendarBrief(point.openCalendar),
    hoursUnknown: !point.hours && (!point.openCalendar || point.openCalendar === 'unknown'),
    ticket: typeof point.ticket === 'string' && point.ticket !== 'unknown' ? point.ticket : '',
    categoryLabel: effectiveCategoryLabel(point, effectiveCid),
    tagsText: Array.isArray(point.tags) ? point.tags.filter((t) => typeof t === 'string' && t).slice(0, 4) : [],
    platforms,
    platformScore,
    weighted,
    friendSummary,
    friends,
    mine: localMine || null,
    dimsSpec: mergeDimsWithExisting(michelinDimsForPoint(point, effectiveCid), localMine && localMine.dims),
    loggedIn: !!loggedIn,
  };
}

export const VISIBILITY_LABEL = { private: '仅自己可见', team: '团队可见', public: '公开' };

export function formatDimsText(dims) {
  return Object.entries(dims || {}).map(([k, v]) => `${k} ${v}`).join(' · ');
}
