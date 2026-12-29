// 本地轨迹库适配层（P1.2 起改为读写统一主库 trackSessions store，不再打开独立 travel-tracks 库）
// - 对外方法签名与原 openLocalTrackStore 完全兼容（put/getSession/listSessions/findByFingerprint/deleteSession），
//   调用方（GPX 工具箱、跑步日历、账号统计、GPX-2 云端协调器）零改动即可获得「单一主库」；
// - 跨库一次性迁移由 local-db.js 的 openLocalDatabase 自动执行（含迁移前自动快照与零丢失校验）；
// - IndexedDB 不可用/打开失败时退回内存驱动并置 degraded=true 显式告警（绝不静默降级）。
import { canonicalFingerprintInput } from '../../domain/track/model.js';
import { openLocalDatabase, TRACK_DB_BASE, trackDbNameForUser } from './local-db.js';

export { TRACK_DB_BASE, trackDbNameForUser };
export const PRIVACY_ZONES_KEY_BASE = 'travel-privacy-zones-v1';

export function privacyZonesStorageKey(userId = null) {
  return userId ? `${PRIVACY_ZONES_KEY_BASE}:u-${encodeURIComponent(String(userId))}` : `${PRIVACY_ZONES_KEY_BASE}:guest`;
}

export async function computeTrackFingerprint(session, cryptoObj = globalThis.crypto) {
  const text = canonicalFingerprintInput(session);
  if (cryptoObj && cryptoObj.subtle && typeof TextEncoder !== 'undefined') {
    try {
      const buf = await cryptoObj.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch { /* 回退纯 FNV 摘要 */ }
  }
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 16777619) >>> 0;
    h2 = Math.imul(h2 + text.charCodeAt(i) + (h1 >>> 8), 2246822519) >>> 0;
  }
  return `fnv:${h1.toString(16)}${h2.toString(16)}`;
}

function createMemoryStore({ userId, reason }) {
  const map = new Map();
  const sortOut = (recs) => recs.map((r) => r.session).sort((a, b) => (a.startMs ?? a.createdAtMs ?? 0) - (b.startMs ?? b.createdAtMs ?? 0));
  return {
    mode: 'memory', degraded: true, userId, reason: reason || '本机 IndexedDB 不可用',
    async put(session, fingerprint) { map.set(session.id, { id: session.id, fingerprint, session }); return { ok: true }; },
    async getSession(id) { const r = map.get(id); return r ? r.session : null; },
    async listSessions() { return sortOut([...map.values()]); },
    async findByFingerprint(fp) { const hit = [...map.values()].find((r) => r.fingerprint === fp); return hit ? hit.session : null; },
    async deleteSession(id) { map.delete(id); return { ok: true }; },
  };
}

const sortSessions = (rows) => rows.map((r) => r.session).sort((a, b) => (a.startMs ?? a.createdAtMs ?? 0) - (b.startMs ?? b.createdAtMs ?? 0));

export async function openLocalTrackStore({ userId = null, idb = globalThis.indexedDB, mainStore = null } = {}) {
  let store = mainStore;
  if (!store) {
    try { store = await openLocalDatabase({ userId, idb }); }
    catch (e) { return createMemoryStore({ userId, reason: String(e && e.message || e) }); }
  }
  const dbName = store.dbName || 'travel-trips';
  return {
    mode: 'indexeddb', degraded: !!store.degraded, userId, dbName, mainStore: store,
    async put(session, fingerprint) {
      const prev = await store.getTrackRecord(session.id);
      // 本地覆盖保存轨迹内容时必须保留云端乐观锁版本 serverRevision，避免后续推送退化成 baseRevision=0 假冲突；
      // 指纹已变说明内容已修改，清除旧的云端去重关联标记。
      const rec = { id: session.id, fingerprint, session };
      if (prev && Number.isInteger(prev.serverRevision)) rec.serverRevision = prev.serverRevision;
      if (prev && prev.cloudDedupOf && prev.fingerprint === fingerprint) rec.cloudDedupOf = prev.cloudDedupOf;
      await store.putTrackRecord(rec);
      return { ok: true };
    },
    async getSession(id) {
      const r = await store.getTrackRecord(id);
      return r ? r.session : null;
    },
    async listSessions() {
      return sortSessions(await store.listTrackRecords());
    },
    async findByFingerprint(fp) {
      const rows = await store.listTrackRecords();
      const hit = rows.find((r) => r.fingerprint === fp);
      return hit ? hit.session : null;
    },
    async deleteSession(id) {
      await store.deleteTrackRecord(id);
      return { ok: true };
    },
  };
}
