// 公开行程白名单投影（纯函数）：对外分享只给排程骨架与点位引用，
// 绝不携带私人备注 notes、origin 表单上下文、currency、members、actualVisitId 等私有/内部字段。
// 用白名单重建而非黑名单删除：以后 Trip 新增任何私人字段也默认不外泄。

export function projectPublicTripSummary(trip, author = '') {
  const days = Array.isArray(trip.days) ? trip.days : [];
  let placeCount = 0;
  for (const d of days) {
    for (const it of (Array.isArray(d.items) ? d.items : [])) {
      if (it && it.type === 'visit' && it.refId) placeCount++;
    }
  }
  return {
    id: String(trip.id),
    title: String(trip.title || '未命名行程'),
    cities: Array.isArray(trip.cities) ? trip.cities.map(String).slice(0, 20) : [],
    startDate: trip.startDate || '',
    endDate: trip.endDate || '',
    dateMode: trip.dateMode || 'relative',
    status: trip.status || 'draft',
    dayCount: days.length,
    placeCount,
    author: String(author || ''),
    visibility: 'public',
    updatedAt: Number(trip.updatedAt || 0),
  };
}

export function projectPublicTrip(trip, author = '') {
  const summary = projectPublicTripSummary(trip, author);
  const days = (Array.isArray(trip.days) ? trip.days : []).map((d) => ({
    index: d.index,
    date: d.date || '',
    city: d.city || '',
    startTime: d.startTime || '09:00',
    endTime: d.endTime || '21:00',
    transportMode: d.transportMode === 'taxi' ? 'taxi' : 'transit',
    items: (Array.isArray(d.items) ? d.items : []).map((it) => ({
      id: String(it.id || ''),
      type: String(it.type || 'visit'),
      refId: it.refId || null,
      order: Number.isInteger(it.order) ? it.order : 0,
      startLocal: it.startLocal || '',
      endLocal: it.endLocal || '',
      estimatedDuration: Number.isInteger(it.estimatedDuration) ? it.estimatedDuration : null,
      period: it.period || '',
      mustVisit: it.mustVisit !== false,
      placeNameSnapshot: String(it.placeNameSnapshot || ''),
    })),
  }));
  return { ...summary, days };
}
