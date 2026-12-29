// 本地运行时组合根：按登录身份隔离个人草稿 localStorage 键，并提供公共覆盖层的本地离线缓存
// - 游客 userId=null → travel-taxonomy-drafts-v1:guest（永不联网上传）
// - 登录成员 → travel-taxonomy-drafts-v1:u-<userId>（本机缓存，云端同步由统一 SyncCore 引擎（entity-extensions.js 的 taxonomy_personal 扩展）负责）
import { createTaxonomyIndex } from './index-store.js';
import { validateTaxonomyDraft } from '../../domain/taxonomy/model.js';

export const TAXONOMY_DRAFT_STORAGE_KEY = 'travel-taxonomy-drafts-v1';
export const TAXONOMY_PUBLIC_CACHE_KEY = 'travel-taxonomy-public-cache-v1';

function defaultStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function taxonomyDraftStorageKey(userId = null) {
  return userId ? `${TAXONOMY_DRAFT_STORAGE_KEY}:u-${encodeURIComponent(String(userId))}` : `${TAXONOMY_DRAFT_STORAGE_KEY}:guest`;
}

function safeReadDrafts(storage, key) {
  if (!storage) return {};
  try {
    const raw = JSON.parse(storage.getItem(key) || 'null');
    const initial = {};
    if (raw && raw.drafts && typeof raw.drafts === 'object') {
      for (const [id, d] of Object.entries(raw.drafts)) {
        const v = validateTaxonomyDraft(d);
        if (v.ok) initial[id] = v.value;
      }
    }
    return initial;
  } catch { return {}; }
}

export function readPersonalDraftsFromKey(storage, userId = null) {
  return safeReadDrafts(storage, taxonomyDraftStorageKey(userId));
}

export function readCachedPublicOverrides(storage = defaultStorage()) {
  if (!storage) return { revision: 0, overrides: {} };
  try {
    const raw = JSON.parse(storage.getItem(TAXONOMY_PUBLIC_CACHE_KEY) || 'null');
    if (raw && raw.overrides && typeof raw.overrides === 'object') {
      const clean = {};
      for (const [k, val] of Object.entries(raw.overrides)) {
        const v = validateTaxonomyDraft(val);
        if (v.ok && k.length <= 80) clean[k] = v.value;
      }
      return { revision: Number.isInteger(raw.revision) ? raw.revision : 0, overrides: clean };
    }
  } catch { /* 忽略损坏缓存 */ }
  return { revision: 0, overrides: {} };
}

export function writeCachedPublicOverrides(storage, { revision, overrides }) {
  if (!storage) return false;
  try {
    storage.setItem(TAXONOMY_PUBLIC_CACHE_KEY, JSON.stringify({ version: 1, revision: revision || 0, overrides: overrides || {} }));
    return true;
  } catch { return false; }
}

export function createTaxonomyRuntime(points, { storage = defaultStorage(), userId = null, initialPublicDrafts = {} } = {}) {
  const storageKey = taxonomyDraftStorageKey(userId);
  const initialDrafts = safeReadDrafts(storage, storageKey);
  const index = createTaxonomyIndex({
    points,
    personalDrafts: initialDrafts,
    publicDrafts: initialPublicDrafts,
    onPersist: (draftsObj) => {
      if (!storage) return false;
      try {
        storage.setItem(storageKey, JSON.stringify({ version: 1, drafts: draftsObj }));
        return true;
      } catch { return false; }
    },
  });
  return Object.assign(index, { storageKey, userId });
}
