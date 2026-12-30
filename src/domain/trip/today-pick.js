// 今日执行「默认打开哪份行程」与「非游览节点过滤」纯领域规则（零 DOM/storage，Node 可单测）

/** 非游览节点（交通站点 transit.*、住宿 stay.* 等不作为行程游览点位排入，交通由通行估算负责） */
export function isNonVisitSpotPoint(p) {
  if (!p) return true;
  const cat = String(p.categoryId || '');
  if (cat.startsWith('transit.') || cat.startsWith('stay.')) return true;
  const t = String(p.type || '');
  if (/地铁|火车站|机场|口岸|住宿|酒店/.test(t)) return true;
  return false;
}

/**
 * 选择今日默认执行的行程：
 * 1) 用户上次明确选择并持久化的 savedActiveId（最高优先级，用户切到 B 后重开不被抢回 trips[0]）；
 * 2) status === 'active' 的行程；
 * 3) 日期范围包含今天的行程；
 * 4) trips[0]。空列表返回 null。
 */
export function pickDefaultTodayTrip(trips, savedActiveId, todayStr) {
  const list = Array.isArray(trips) ? trips : [];
  if (!list.length) return null;
  if (savedActiveId) {
    const hit = list.find((t) => t && t.id === savedActiveId);
    if (hit) return hit;
  }
  return list.find((t) => t && t.status === 'active')
    || list.find((t) => t && t.startDate && t.endDate && t.startDate <= todayStr && todayStr <= t.endDate)
    || list[0];
}
