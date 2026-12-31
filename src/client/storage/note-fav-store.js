// 笔记收藏本机事实源（localStorage 'note.favs.v1'，兼容旧数组格式自动迁移）+ 订阅门面：
// - UI 订阅（subscribeNoteFav）：本地切换与远端同步回写都通知，保证阅读器与所有列表卡片书签实时一致；
// - 本地编辑订阅（onLocalNoteFavEdit）：仅用户主动切换时触发（供 runtime-sync 防抖 reconcile 入统一 Outbox），
//   远端 applyRemoteNoteFav 回写不触发它，杜绝「拉下来又推上去」回声自激。
import {
  emptyNoteFavDoc, coerceLegacyFavArray, withNoteFavToggle, mergeNoteFavPayloads, isFavInDoc, favPostIds,
  sanitizeNoteFavPayload,
} from '../../domain/note/favorites.js';

export const NOTE_FAVS_KEY = 'note.favs.v1';

const uiSubs = new Set();
const editSubs = new Set();

function defaultStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}

export function readNoteFavDoc(storage = defaultStorage(), nowMs = Date.now()) {
  try {
    const raw = storage && storage.getItem(NOTE_FAVS_KEY);
    if (!raw) return emptyNoteFavDoc();
    return coerceLegacyFavArray(JSON.parse(raw), nowMs);
  } catch { return emptyNoteFavDoc(); }
}

function writeDoc(doc, storage) {
  try { if (storage) storage.setItem(NOTE_FAVS_KEY, JSON.stringify(doc)); } catch { /* 存储满时本次仅内存生效 */ }
}

function emitUi(doc) {
  for (const fn of uiSubs) { try { fn(doc); } catch { /* 单个订阅方异常不影响其它订阅 */ } }
}

export function isNoteFavorite(id, storage = defaultStorage()) {
  return isFavInDoc(readNoteFavDoc(storage), id);
}

export function getFavoriteNoteIds(storage = defaultStorage()) {
  return favPostIds(readNoteFavDoc(storage));
}

export function toggleFavoriteNote(id, storage = defaultStorage(), nowMs = Date.now()) {
  const cur = readNoteFavDoc(storage, nowMs);
  const next = withNoteFavToggle(cur, id, nowMs);
  writeDoc(next, storage);
  emitUi(next);
  for (const fn of editSubs) { try { fn(next); } catch { /* ignore */ } }
  return isFavInDoc(next, id);
}

/** 远端同步合并回写（由 entity-extensions 的 note_fav.applyRemote 调用；只通知 UI，不触发新对账入队） */
export function applyRemoteNoteFav(remoteDoc, storage = defaultStorage(), nowMs = Date.now()) {
  const merged = mergeNoteFavPayloads(remoteDoc, readNoteFavDoc(storage, nowMs), nowMs);
  writeDoc(merged, storage);
  emitUi(merged);
  return merged;
}

/** 服务端权威快照整体替换（Discard/保留服务端 force 路径用，不做 LWW 合并；非法/空快照回退空文档） */
export function replaceNoteFavDoc(remoteDoc, storage = defaultStorage(), nowMs = Date.now()) {
  const doc = sanitizeNoteFavPayload(remoteDoc, nowMs).value || emptyNoteFavDoc();
  writeDoc(doc, storage);
  emitUi(doc);
  return doc;
}

export function subscribeNoteFav(fn) {
  uiSubs.add(fn);
  return () => { uiSubs.delete(fn); };
}

export function onLocalNoteFavEdit(fn) {
  editSubs.add(fn);
  return () => { editSubs.delete(fn); };
}
