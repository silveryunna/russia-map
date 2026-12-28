// 离线写入边界与缓存淘汰规则（纯函数，v2 方案 §5.3.2 / §5.3.5）

// 离线可写：打卡 Visit 新增/软删/时间与感想评分修改、点位心得 moment 草稿、行程内已有条目的微调。
// 必须联网：创建全新行程（对云端分区库而言）、跨天大幅重排结构生成、照片原图上传。
export function canGenerateNewTrip({ online, loggedIn }) {
  if (online || !loggedIn) {
    // 未登录游客在本机游客库离线规则生成依然允许（不上云、不与他人冲突）
    return { allowed: true, reason: '' };
  }
  return {
    allowed: false,
    reason: '离线状态下暂不能新建/大幅重排云端行程（联网后可用）。你仍可离线修改已有行程备注与打卡，联网后会自动同步。',
  };
}

/** 缓存淘汰白名单：结束超过 maxIdleDays 天的行程才可清本地只读缓存，且 outbox 非空的对象一律跳过。 */
export function evictableTripIds({ trips = [], outboxItems = [], now = Date.now(), maxIdleDays = 7 } = {}) {
  const cutoff = now - maxIdleDays * 86400_000;
  const busyTripIds = new Set(
    (outboxItems || [])
      .filter((i) => i && (i.entity === 'trip' || String(i.entityKey || '').startsWith('trip:')))
      .map((i) => i.entityId || String(i.entityKey).slice(5)),
  );
  // outbox 非空的对象本身（含任意未决项）一律视为忙碌；这里同时保护有未决 Visit/Trip 关联的行程
  const anyOutboxForTrip = (t) => busyTripIds.has(t.id) || (outboxItems || []).some((i) => i && i.data && i.data.tripId === t.id);

  const ids = [];
  for (const t of Array.isArray(trips) ? trips : []) {
    if (!t || t.deletedAt || !t.endDate) continue;
    const endMs = Date.parse(`${t.endDate}T23:59:59Z`);
    if (!Number.isFinite(endMs) || endMs >= cutoff) continue;
    if (anyOutboxForTrip(t)) continue; // 硬检查：outbox 有它的记录绝不清
    ids.push(t.id);
  }
  return ids;
}
