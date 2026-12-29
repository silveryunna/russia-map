// 全仓唯一允许读取旧 localStorage（travel-plans-v1 / travel-checkin-v2 / travel-checkin-v1）的模块。
// 纪律（架构蓝图铁律 5）：旧键只读一次，迁移成功写入 IndexedDB 分区库后才删除 localStorage 旧键，
// 绝不向这些键写入任何新内容。迁移结果先备份进 IndexedDB meta，损坏原文备份在 IDB meta，永不丢用户数据。
import { migratePlansV1, migrateCheckinsToVisits } from '../../domain/trip/migrate.js';
import { validateTrip, validateVisit } from '../../domain/trip/schema.js';

export const LEGACY_PLANS_KEY = 'travel-plans-v1';
export const LEGACY_CHECKIN_KEY = 'travel-checkin-v2';
export const LEGACY_CHECKIN_V1_KEY = 'travel-checkin-v1';
export const META_LEGACY_IMPORT_DONE = 'legacy:import:done';
export const META_LEGACY_CORRUPT_BACKUP = 'legacy:corrupt:travel-plans-v1';
export const META_GUEST_IMPORT_DONE = 'guest:import:done';

const SLOTS = ['morning', 'afternoon', 'evening'];

export function migrateLegacyPlanItem(p) {
  if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id) return null;
  if (!Array.isArray(p.days)) return null;
  const days = p.days
    .filter((d) => d && typeof d === 'object' && d.slots && typeof d.slots === 'object')
    .map((d, i) => ({
      day: Number.isFinite(d.day) ? d.day : i + 1,
      slots: Object.fromEntries(SLOTS.map((s) => [s, Array.isArray(d.slots[s]) ? d.slots[s].filter((x) => typeof x === 'string' && x) : []])),
      tip: typeof d.tip === 'string' ? d.tip : '',
    }));
  if (!days.length) return null;
  return {
    ...p,
    schemaVersion: Number.isFinite(p.schemaVersion) ? p.schemaVersion : 1,
    source: p.source === 'ai' ? 'ai' : 'rule',
    days,
  };
}

/** 纯函数：解析 travel-plans-v1 原文（裸数组或 {plans:[...]} 信封兼容）。不写 storage。 */
export function parseLegacyPlans(raw) {
  if (!raw) return { plans: [], recovered: false, corruptRaw: null };
  let list;
  try {
    const data = JSON.parse(raw);
    list = Array.isArray(data) ? data : (data && Array.isArray(data.plans) ? data.plans : null);
    if (!list) throw new Error('数据结构不是计划数组');
  } catch {
    return { plans: [], recovered: true, corruptRaw: String(raw) };
  }
  return { plans: list.map(migrateLegacyPlanItem).filter(Boolean), recovered: false, corruptRaw: null };
}

/** 纯函数：从 localStorage 只读提取旧打卡对象（v2 优先，v1 数组兜底）。 */
export function readLegacyCheckinsRaw(storage) {
  if (!storage) return {};
  try {
    const raw = storage.getItem(LEGACY_CHECKIN_KEY);
    if (raw) {
      const o = JSON.parse(raw);
      if (o && typeof o === 'object' && !Array.isArray(o)) return o;
    }
    const raw1 = storage.getItem(LEGACY_CHECKIN_V1_KEY);
    if (raw1) {
      const arr = JSON.parse(raw1) || [];
      const out = {};
      for (const id of Array.isArray(arr) ? arr : []) if (id) out[id] = { n: 1, last: '' };
      return out;
    }
  } catch { /* 损坏返回空 */ }
  return {};
}

/**
 * 一次性把旧 localStorage 迁入当前 store（按当前分区库执行），成功落库后删除旧 localStorage 键。
 * 用 migratePlansV1/migrateCheckinsToVisits 纯函数先校验再单事务落库，避免 store.migrateLegacy 内部写 TRIP_STORES 的事务范围限制。
 */
export async function runLegacyImport({ store, storage, points = [], now = () => Date.now(), idFn } = {}) {
  if (!store) throw new Error('runLegacyImport 需要 store');
  const doneMeta = await store.getMeta(META_LEGACY_IMPORT_DONE);
  if (doneMeta) return { ran: false, skipped: true };

  let rawPlans = null;
  try { rawPlans = storage ? storage.getItem(LEGACY_PLANS_KEY) : null; } catch { rawPlans = null; }
  const parsedPlans = parseLegacyPlans(rawPlans);
  const checkins = readLegacyCheckinsRaw(storage);

  const hasPlans = parsedPlans.plans.length > 0;
  const hasCheckins = checkins && Object.keys(checkins).length > 0;

  if (!hasPlans && !hasCheckins) {
    // 损坏或空的计划原文也先备份进 IndexedDB meta，再清 localStorage（绝不直接丢原文）
    if (parsedPlans.recovered && parsedPlans.corruptRaw) {
      await store.setMeta('backup:travel-plans-v1', String(rawPlans));
      await store.setMeta(META_LEGACY_CORRUPT_BACKUP, { at: now(), raw: parsedPlans.corruptRaw });
    }
    try {
      storage && storage.removeItem(LEGACY_PLANS_KEY);
      storage && storage.removeItem(LEGACY_CHECKIN_KEY);
      storage && storage.removeItem(LEGACY_CHECKIN_V1_KEY);
    } catch { /* ignore */ }
    await store.setMeta(META_LEGACY_IMPORT_DONE, { at: now(), migrated: 0, recovered: !!parsedPlans.recovered });
    return { ran: false, migrated: 0, recovered: !!parsedPlans.recovered };
  }

  // 先算好迁移结果并全量校验，失败则绝不删 localStorage 原文（可下次重试或人工导出）
  let trips = [];
  let visits = [];
  if (hasPlans) {
    const r = migratePlansV1({ plans: parsedPlans.plans, points, idFn, now: now() });
    const bad = r.trips.map(validateTrip).filter((x) => !x.ok);
    if (bad.length) return { ran: false, error: '旧计划迁移未通过校验，已保留原始数据' };
    trips = r.trips;
  }
  if (hasCheckins) {
    const r = migrateCheckinsToVisits({ checkins, now: now() });
    const bad = r.visits.map(validateVisit).filter((x) => !x.ok);
    if (bad.length) return { ran: false, error: '旧打卡迁移未通过校验，已保留原始数据' };
    visits = r.visits;
  }

  // 备份原文进 IndexedDB meta + 落库（同一 store 事务经 importAll merge 原子写入）
  if (rawPlans !== null) await store.setMeta('backup:travel-plans-v1', String(rawPlans));
  if (hasCheckins) await store.setMeta('backup:travel-checkin-v2', JSON.stringify(checkins));
  if (parsedPlans.recovered && parsedPlans.corruptRaw) {
    await store.setMeta(META_LEGACY_CORRUPT_BACKUP, { at: now(), raw: parsedPlans.corruptRaw });
  }

  const existingTrips = await store.listTrips({ includeDeleted: true });
  const existingVisitIds = new Set((await store.listVisits({ includeDeleted: true })).map((v) => v.id));
  const newTrips = trips.filter((t) => !existingTrips.some((e) => e.id === t.id));
  const newVisits = visits.filter((v) => !existingVisitIds.has(v.id));
  const ok = await store.importAll({ trips: newTrips, visits: newVisits, events: [], legs: [] }, { mode: 'merge' });
  if (!ok.ok) return { ran: false, error: ok.error || '迁移落库失败' };

  await store.setMeta('migrate:travel-plans-v1', hasPlans ? { at: now(), viaLegacyImport: true } : { at: now(), none: true });
  await store.setMeta('migrate:travel-checkin-v2', hasCheckins ? { at: now(), viaLegacyImport: true } : { at: now(), none: true });
  await store.setMeta(META_LEGACY_IMPORT_DONE, { at: now(), trips: newTrips.length, visits: newVisits.length, recovered: parsedPlans.recovered });

  try {
    storage && storage.removeItem(LEGACY_PLANS_KEY);
    storage && storage.removeItem(LEGACY_CHECKIN_KEY);
    storage && storage.removeItem(LEGACY_CHECKIN_V1_KEY);
  } catch { /* 删除失败也不影响事实源已在 IndexedDB */ }

  return { ran: true, migratedTrips: newTrips.length, migratedVisits: newVisits.length, recovered: parsedPlans.recovered, trips: newTrips, visits: newVisits };
}

/**
 * 首次登录某用户分区库时，把本机游客库（travel-trips）里的行程/打卡单向合并进来一次。
 * 只复制、绝不删游客库、绝不反向把用户私有数据写回游客库（防换号串隐私）。
 */
export async function importGuestIntoUserOnce({ userStore, openGuestStore, now = () => Date.now() }) {
  if (!userStore) return { imported: false };
  const done = await userStore.getMeta(META_GUEST_IMPORT_DONE);
  if (done) return { imported: false, skipped: true };
  const guest = await openGuestStore();
  const gTrips = await guest.listTrips({ includeDeleted: true });
  const gVisits = await guest.listVisits({ includeDeleted: true });
  const gLegs = guest.listLegs ? await guest.listLegs({ includeDeleted: true }) : [];
  const gEvents = guest.listEvents ? await guest.listEvents() : [];
  if (!gTrips.length && !gVisits.length && !gLegs.length && !gEvents.length) {
    await userStore.setMeta(META_GUEST_IMPORT_DONE, { at: now(), empty: true });
    return { imported: false, trips: 0, visits: 0 };
  }
  const uTripIds = new Set((await userStore.listTrips({ includeDeleted: true })).map((t) => t.id));
  const uVisitIds = new Set((await userStore.listVisits({ includeDeleted: true })).map((v) => v.id));
  const uLegIds = new Set((await userStore.listLegs({ includeDeleted: true })).map((l) => l.id));
  const addTrips = gTrips.filter((t) => !uTripIds.has(t.id));
  const addVisits = gVisits.filter((v) => !uVisitIds.has(v.id));
  const addLegs = gLegs.filter((l) => !uLegIds.has(l.id));
  // importAll merge 在成员库内与 Outbox 入队同一事务提交（新增项自动进用户上云队列，无需外部再手动 enqueue）
  const r = await userStore.importAll({ trips: addTrips, visits: addVisits, legs: addLegs, events: gEvents }, { mode: 'merge' });
  if (!r.ok) return { imported: false, error: r.error }; // 失败不写完成标记，下次可重试（merge 幂等）
  await userStore.setMeta(META_GUEST_IMPORT_DONE, { at: now(), trips: addTrips.length, visits: addVisits.length, legs: addLegs.length });
  return { imported: true, trips: addTrips.length, visits: addVisits.length, legs: addLegs.length, newTrips: addTrips, newVisits: addVisits };
}
