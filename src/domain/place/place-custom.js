// P4 私有自定义点位 CustomPlace（cp_<id>）领域模型（纯函数，零 DOM/storage/外部 npm 依赖；前后端共用）
// 概念与边界（A1 拍板）：
//  - 私有自定义点只对本人可见：游客存本机主库 customPlaces（syncOutbox=false 零上云），登录成员库同事务入 SyncCore Outbox；
//  - visibility 恒为 'private'（服务端 adapter 双重强制；表结构预留 visibility 列供未来可选团队共享升级）；
//  - 挂到私有 cp_ 点位上的评分/照片默认私有，评分服务端 adapter 强制 cp_ 行 visibility='private'，不进公共/团队聚合池；
//  - 复用 place-draft / place-validator 同一套归一与校验，杜绝「私有建点一套规则、公共建点另一套规则」。
import { normalizePlaceDraft } from './place-draft.js';
import { validatePlaceDraft } from './place-validator.js';

export const CUSTOM_PLACE_ID_RE = /^cp_[A-Za-z0-9_-]{1,60}$/;
export const CUSTOM_PLACE_VISIBILITY = 'private';

export function createCustomPlaceId() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return 'cp_' + c.randomUUID().replace(/-/g, '').slice(0, 18);
  return 'cp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function cleanOptionalFields(src, out) {
  for (const k of ['name_en', 'name_local', 'shortLabel', 'shortNote', 'highlight', 'note', 'url', 'hours']) {
    if (src[k] !== undefined && src[k] !== null && String(src[k]).trim() !== '') out[k] = String(src[k]).trim();
  }
  if (Array.isArray(src.aliases) && src.aliases.length) out.aliases = src.aliases.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()).slice(0, 20);
  if (Array.isArray(src.tags) && src.tags.length) out.tags = src.tags.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()).slice(0, 12);
  if (src.externalRefs && typeof src.externalRefs === 'object' && Object.keys(src.externalRefs).length) out.externalRefs = { ...src.externalRefs };
  if (src.openCalendar !== undefined && src.openCalendar !== null && src.openCalendar !== '' && src.openCalendar !== 'unknown') out.openCalendar = src.openCalendar;
  if (src.ticket !== undefined && src.ticket !== null && String(src.ticket).trim() && src.ticket !== 'unknown') out.ticket = String(src.ticket).trim();
  if (src.sourceHashes && typeof src.sourceHashes === 'object' && Object.keys(src.sourceHashes).length) out.sourceHashes = { ...src.sourceHashes };
  if (src.confidence !== undefined && [0, 75, 100].includes(Number(src.confidence))) out.confidence = Number(src.confidence);
}

export function customPlaceSyncData(rec = {}) {
  const out = {
    id: String(rec.id || ''),
    name: String(rec.name || '').trim(),
    city: String(rec.city || '').trim(),
    lat: Number(rec.lat),
    lon: Number(rec.lon),
    type: String(rec.type || ''),
    categoryId: String(rec.categoryId || ''),
    cluster: String(rec.cluster || '独立点位'),
    estimatedDuration: Number(rec.estimatedDuration),
    durationBasis: rec.durationBasis === 'measured' ? 'measured' : 'estimate',
    visibility: CUSTOM_PLACE_VISIBILITY,
  };
  if (rec.country) out.country = String(rec.country);
  if (rec.region) out.region = String(rec.region);
  cleanOptionalFields(rec, out);
  return out;
}

/** 构造本地主库 customPlaces 标准记录（合并 existing 保留未修改字段与 createdAt/serverRevision） */
export function buildCustomPlaceRecord(input = {}, { now, existing = null, id } = {}) {
  const ts = Number.isFinite(now) ? now : 0;
  const cid = String(id || input.id || existing?.id || '');
  const mergedInput = { ...(existing || {}), ...(input || {}), id: cid };
  if (input.estimatedDuration !== undefined && input.durationBasis === undefined) {
    // 手动改了时长但未声明依据 → 诚实按估算标未核实（用户显式传 measured 才标实测）
    mergedInput.durationBasis = 'estimate';
  } else if (!input.durationBasis && existing && input.estimatedDuration === undefined) {
    mergedInput.durationBasis = existing.durationBasis || 'estimate';
  }
  const { draft } = normalizePlaceDraft(mergedInput);
  const rec = {
    id: cid,
    name: draft.name || '',
    city: draft.city || '',
    lat: Number(draft.lat),
    lon: Number(draft.lon),
    type: draft.type || '其他',
    categoryId: draft.categoryId || 'uncategorized',
    cluster: draft.cluster || '独立点位',
    estimatedDuration: draft.estimatedDuration,
    durationBasis: draft.durationBasis || 'estimate',
    visibility: CUSTOM_PLACE_VISIBILITY,
    createdAt: Number.isFinite(existing?.createdAt) ? existing.createdAt : (Number.isFinite(input.createdAt) ? input.createdAt : ts),
    updatedAt: ts,
  };
  if (draft.country) rec.country = draft.country;
  if (draft.region) rec.region = draft.region;
  cleanOptionalFields(draft, rec);
  const srvRev = Number.isInteger(input.serverRevision) && input.serverRevision >= 0 ? input.serverRevision : existing?.serverRevision;
  if (Number.isInteger(srvRev) && srvRev >= 0) rec.serverRevision = srvRev;
  const delAt = Number.isFinite(input.deletedAt) && input.deletedAt > 0 ? input.deletedAt : (Number.isFinite(existing?.deletedAt) ? existing.deletedAt : null);
  if (delAt) rec.deletedAt = delAt;
  return rec;
}

/** SyncCore 业务写入校验（返回空串表示通过，非空字符串为错误原因；签名与 validatePlaceRatingData 一致） */
export function validateCustomPlaceData(data, id) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return '自定义点位数据必须是对象';
  const sid = String(id || '');
  if (!CUSTOM_PLACE_ID_RE.test(sid)) return '自定义点位 id 格式非法（应为 cp_ 开头字母数字下划线短横线）';
  if (data.id !== undefined && String(data.id) !== sid) return '自定义点位 id 必须与变更 id 一致';
  if (data.visibility !== undefined && data.visibility !== CUSTOM_PLACE_VISIBILITY) return '私有自定义点位 visibility 只能是 private';
  const v = validatePlaceDraft(data, { requireCoords: true });
  if (!v.ok) return v.errors[0] ? v.errors[0].message : '自定义点位未通过校验';
  if (data.lat === undefined || data.lon === undefined || !Number.isFinite(Number(data.lat)) || !Number.isFinite(Number(data.lon))) {
    return '自定义点位缺少有效坐标';
  }
  return '';
}

/** 转为 PlaceDirectory / 地图 / 详情卡消费的 point 对象（剥离同步内部元数据，打 isCustomPlace 标记） */
export function customPlaceToPoint(rec = {}) {
  if (!rec || rec.deletedAt || !rec.id) return null;
  const p = {};
  for (const [k, v] of Object.entries(rec)) {
    if (['serverRevision', 'deletedAt', 'createdAt', 'updatedAt', 'sourceHashes', 'visibility'].includes(k)) continue;
    if (v !== undefined) p[k] = v;
  }
  p.id = String(rec.id);
  p.isCustomPlace = true;
  p.confidence = rec.confidence !== undefined ? rec.confidence : 75; // 私有自建未标实测坐标默认待核提示，不冒充官方核实
  return p;
}
