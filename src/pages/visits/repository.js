// Visit repository：打卡事实的唯一写入入口（IndexedDB 分区库 visits 为事实源）。
// - 不再向 localStorage 写 travel-checkin-v2 投影（旧 localStorage 只由 legacy-import.js 一次性读取迁移）。
// - 取消打卡＝软删除（store.softDeleteVisitsByPlace 标记 deletedAt），5 分钟内可 undoDelete 恢复，历史永不物理删除。

import { createMemoryDriver, openTripStore } from '../../client/storage/trip-store.js';
import { openLocalDatabase } from '../../client/storage/local-db.js';
import { createVisit, isDateString } from '../../domain/trip/schema.js';
import { legacyRatingToPlaceFields } from '../../domain/place-rating.js';
import { dateInZone } from '../../domain/local-date.js';
import { projectVisits, hasCheckin, totalVisits } from '../../domain/trip/visit-projection.js';
import { runLegacyImport } from '../../client/storage/legacy-import.js';

export { projectVisits, hasCheckin, totalVisits };

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const clampCount = (n) => Math.max(1, Math.min(99, Number(n) || 1));
export const UNDO_WINDOW_MS = 5 * 60 * 1000;

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

function buildVisits(placeId, info, existing, now, idFn) {
  const count = clampCount(info.n);
  const date = isDateString(info.last) ? info.last : '';
  const note = typeof info.note === 'string' ? info.note.slice(0, 500) : '';
  const old = new Map((Array.isArray(existing) ? existing : []).map((v) => [v.countIndex, v]));
  const visits = [];
  for (let index = 1; index <= count; index += 1) {
    const prev = old.get(index);
    const isLast = index === count;
    visits.push(createVisit({
      id: prev?.id || `v_${placeId}_${index}`,
      placeId,
      tripId: prev?.tripId || null,
      plannedItemId: prev?.plannedItemId || null,
      date: isLast ? date : '',
      dateSource: isLast && date ? (prev?.dateSource && prev.dateSource !== 'unknown' ? prev.dateSource : 'manual') : 'unknown',
      note: isLast ? note : '',
      countIndex: index,
      source: prev?.source || 'manual',
      ...(prev && prev.serverRevision !== undefined ? { serverRevision: prev.serverRevision } : {}),
      createdAt: Number.isFinite(prev?.createdAt) ? prev.createdAt : now(),
    }, idFn, now()));
  }
  return visits;
}

export async function createVisitRepository({
  store, storage = defaultStorage(), now = () => Date.now(), idFn, onChange, timeZone = '', skipLegacyImport = false,
} = {}) {
  if (!store) throw new Error('createVisitRepository 需要 Trip store');
  let cache = {};
  let lastDelete = null; // { placeId, at, removed }：仅内存撤销指针；记录本身长期留档
  const listeners = new Set();
  if (typeof onChange === 'function') listeners.add(onChange);
  const emit = () => {
    const state = getCheckins();
    for (const listener of listeners) {
      try { listener(state); } catch { /* 页面渲染异常不影响 repository */ }
    }
  };

  async function refresh() {
    cache = projectVisits(await store.listVisits());
    emit();
    return getCheckins();
  }

  if (typeof store.subscribe === 'function') {
    store.subscribe((change) => {
      if (!change) return;
      if (change.area === 'sync-remote') { refresh(); return; }
      if (change.origin === store.clientId) return;
      if (change.area === 'visits' || change.area === 'placeRatings' || change.area === 'sync-remote' || change.area === 'import' || change.area === 'migration') refresh();
    });
  }

  async function initialize() {
    if (!skipLegacyImport) {
      await runLegacyImport({ store, storage, points: [], now });
    }
    return refresh();
  }

  function getCheckins() {
    return clone(cache) || {};
  }

  async function toggle(placeId) {
    if (!placeId) return false;
    if (cache[placeId]) {
      const at = now();
      const r = await store.softDeleteVisitsByPlace(placeId, at);
      lastDelete = r.ok && r.removed ? { placeId, at, removed: r.removed } : null;
      await refresh();
      return false;
    }
    const visits = buildVisits(placeId, { n: 1, last: dateInZone(now(), timeZone), note: '' }, [], now, idFn);
    const result = await store.replaceVisitsForPlace(placeId, visits);
    if (!result.ok) throw new Error(result.errors?.[0]?.message || '打卡写入失败');
    await refresh();
    return true;
  }

  async function undoDelete(placeId = lastDelete && lastDelete.placeId) {
    if (!lastDelete || !placeId || lastDelete.placeId !== placeId) return { ok: false, reason: 'none' };
    if (now() - lastDelete.at > UNDO_WINDOW_MS) {
      lastDelete = null;
      return { ok: false, reason: 'expired' };
    }
    const r = await store.restoreVisitsByPlace(placeId, { since: lastDelete.at });
    lastDelete = null;
    await refresh();
    return { ok: r.ok, restored: r.restored };
  }

  function undoable() {
    if (!lastDelete) return null;
    if (now() - lastDelete.at > UNDO_WINDOW_MS) { lastDelete = null; return null; }
    return { ...lastDelete };
  }

  async function update(placeId, info = {}) {
    if (!placeId) return getCheckins();
    const current = cache[placeId] || { n: 1, last: '', note: '' };
    const next = {
      n: info.n !== undefined ? info.n : current.n,
      last: info.last !== undefined ? info.last : current.last,
      note: info.note !== undefined ? info.note : current.note,
    };
    const existing = await store.listVisits({ placeId });
    const visits = buildVisits(placeId, next, existing, now, idFn);
    const result = await store.replaceVisitsForPlace(placeId, visits);
    if (!result.ok) throw new Error(result.errors?.[0]?.message || '打卡更新失败');
    // P2.1 评分三分离：兼容调用方传入 info.rating 时自动分流到 placeRatings（绝不写入 Visit）
    if (info.rating !== undefined && typeof store.savePlaceRating === 'function') {
      if (info.rating === null) {
        await store.deletePlaceRating(placeId);
      } else {
        const f = legacyRatingToPlaceFields(info.rating);
        if (f.overall !== null || Object.keys(f.dims).length) {
          await store.savePlaceRating({ placeId, overall: f.overall, dims: f.dims });
        }
      }
    }
    return refresh();
  }

  await initialize();
  return {
    getCheckins,
    refresh,
    toggle,
    undoDelete,
    undoable,
    update,
    store,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export async function openVisitRepository({ now = () => Date.now(), idFn, storage = defaultStorage(), onChange, timeZone = '' } = {}) {
  let store;
  let degraded = false;
  try {
    store = await openLocalDatabase({ now, idFn });
    await store.getMeta('__probe');
  } catch {
    store = await openTripStore({ driver: createMemoryDriver(), now, idFn, syncOutbox: false });
    degraded = true;
  }
  const repo = await createVisitRepository({ store, storage, now, idFn, onChange, timeZone });
  repo.degraded = degraded;
  // 登录成员在后台启动云端同步（不阻塞本地首屏；游客/降级内存模式不启动）
  if (!degraded && typeof globalThis.window !== 'undefined') {
    import('../../client/storage/runtime-sync.js').then((m) => m.getUserSyncEngine()).catch(() => {});
  }
  return repo;
}
