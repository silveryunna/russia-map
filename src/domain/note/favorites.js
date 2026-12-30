// 笔记收藏 LWW 同步模型（纯函数，零 DOM/storage/时钟硬编码——nowMs 显式注入，前后端与 SyncCore 共用）：
// 结构：{ version: 1, items: { [postId]: { on: boolean, ts: number } }, clock: number }
// - 单值/集合混合 LWW：按 postId 记录 on 状态与最后修改时间戳 ts；取消收藏保留 { on:false, ts } 墓碑防多端旧快照复活；
// - ts 夹紧到 nowMs + 60s 内，防异常未来时钟导致某条收藏永远无法取消。

export const NOTE_FAV_MAX_ITEMS = 2000;

const VALID_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

function clampTs(v, nowMs) {
  const maxTs = nowMs + 60_000;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.floor(n), maxTs);
}

export function sanitizeNoteFavPayload(raw, nowMs = Date.now()) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: '收藏数据必须是对象' };
  if (raw.items !== undefined && (!raw.items || typeof raw.items !== 'object' || Array.isArray(raw.items))) {
    return { ok: false, error: '收藏 items 必须是键值对象' };
  }
  const entries = [];
  const srcItems = raw.items || {};
  for (const [k, v] of Object.entries(srcItems)) {
    if (!VALID_ID_RE.test(k)) continue;
    if (!v || typeof v !== 'object') continue;
    const ts = clampTs(v.ts, nowMs);
    if (!ts) continue;
    entries.push([k, { on: v.on === true, ts }]);
  }
  entries.sort((a, b) => b[1].ts - a[1].ts);
  const capped = entries.slice(0, NOTE_FAV_MAX_ITEMS);
  const items = {};
  let maxTs = 0;
  for (const [k, v] of capped) { items[k] = v; if (v.ts > maxTs) maxTs = v.ts; }
  const clock = Math.max(clampTs(raw.clock, nowMs), maxTs);
  return { ok: true, value: { version: 1, items, clock } };
}

export function emptyNoteFavDoc() {
  return { version: 1, items: {}, clock: 0 };
}

/** LWW 合并两份收藏文档（existing 为当前服务端/本地快照，平局保留 existing 稳定不抖动） */
export function mergeNoteFavPayloads(incoming, existing, nowMs = Date.now()) {
  const a = sanitizeNoteFavPayload(incoming, nowMs).value || emptyNoteFavDoc();
  const b = sanitizeNoteFavPayload(existing, nowMs).value || emptyNoteFavDoc();
  const keys = new Set([...Object.keys(a.items), ...Object.keys(b.items)]);
  const items = {};
  for (const k of keys) {
    const va = a.items[k], vb = b.items[k];
    if (va && vb) items[k] = va.ts > vb.ts ? va : vb;
    else items[k] = va || vb;
  }
  const clock = Math.max(a.clock || 0, b.clock || 0);
  return sanitizeNoteFavPayload({ version: 1, items, clock }, nowMs).value || emptyNoteFavDoc();
}

/** 兼容读取 localStorage 里可能存在的旧版 string[] 数组格式 */
export function coerceLegacyFavArray(raw, nowMs = Date.now()) {
  if (!Array.isArray(raw)) return sanitizeNoteFavPayload(raw, nowMs).value || emptyNoteFavDoc();
  const items = {};
  raw.forEach((id, i) => {
    if (typeof id === 'string' && VALID_ID_RE.test(id)) items[id] = { on: true, ts: nowMs - (raw.length - i) };
  });
  return sanitizeNoteFavPayload({ version: 1, items, clock: nowMs }, nowMs).value || emptyNoteFavDoc();
}

export function favPostIds(doc) {
  const items = (doc && doc.items) || {};
  return Object.keys(items).filter((k) => items[k] && items[k].on === true);
}

export function isFavInDoc(doc, id) {
  const it = doc && doc.items ? doc.items[String(id || '')] : null;
  return !!(it && it.on === true);
}

/** 构造本地单篇收藏变更后的新文档（返回新 doc，不修改入参） */
export function withNoteFavToggle(doc, postId, nowMs = Date.now()) {
  const cur = doc || emptyNoteFavDoc();
  const id = String(postId || '');
  if (!VALID_ID_RE.test(id)) return cur;
  const nextOn = !isFavInDoc(cur, id);
  const prevTs = cur.items && cur.items[id] ? cur.items[id].ts : 0;
  const ts = Math.max(Math.floor(nowMs), prevTs + 1); // 同毫秒连点也严格递增，保证本端最新意图不被自己的旧时间戳盖住
  const next = {
    version: 1,
    items: { ...(cur.items || {}), [id]: { on: nextOn, ts } },
    clock: Math.max(Number(cur.clock) || 0, ts),
  };
  return sanitizeNoteFavPayload(next, nowMs).value || cur;
}
