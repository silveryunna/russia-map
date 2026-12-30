// 点位草稿统一校验（纯函数，浏览器表单 / Node 入库 CLI / 后端共用同一份规则）
// name 不做全库唯一硬校验：同名异地或同品牌分店合法，疑似重复交给 place-merge 软确认。
import { CONTROLLED_TYPES, isValidCategoryId } from '../taxonomy/registry.js';

export const PUBLIC_POINT_ID_RE = /^p\d{3,4}$/;
export const CUSTOM_POINT_ID_RE = /^cp_[A-Za-z0-9_-]{1,60}$/;

export function validatePlaceDraft(input = {}, options = {}) {
  const errors = [];
  const warnings = [];
  const push = (field, message) => errors.push({ field, message });

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: [{ field: '', message: '点位草稿必须是对象' }], warnings };
  }
  if (typeof input.name !== 'string' || !input.name.trim()) push('name', '请填写点位名称');
  else if (input.name.trim().length > 120) push('name', '名称最长 120 字');

  if (typeof input.city !== 'string' || !input.city.trim()) push('city', '请填写或选择城市');

  const hasLat = input.lat !== undefined && input.lat !== null && input.lat !== '';
  const hasLon = input.lon !== undefined && input.lon !== null && input.lon !== '';
  if (hasLat !== hasLon) {
    push(hasLat ? 'lon' : 'lat', '经纬度需要成对填写');
  } else if (hasLat && hasLon) {
    const lat = Number(input.lat), lon = Number(input.lon);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) push('lat', '纬度必须是 -90 到 90 的数字');
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) push('lon', '经度必须是 -180 到 180 的数字');
  } else if (!input.pending) {
    if (options.requireCoords !== false) push('lat', '缺少坐标（可地图选点、搜索带入或粘贴经纬度）');
    else warnings.push('当前无坐标，点位将标记为待核坐标');
  }

  if (input.type !== undefined && input.type !== '' && !CONTROLLED_TYPES.includes(input.type)) {
    push('type', `细分类型「${input.type}」不在受控类型词表内`);
  }
  if (input.categoryId === 'uncategorized') {
    push('type', '请指定细分类型 type（如 餐饮/博物馆/公园自然）或主分类 categoryId（或用 --default-type 指定整批默认分类），当前未能自动归类');
  } else if (input.categoryId !== undefined && input.categoryId !== '') {
    if (!isValidCategoryId(input.categoryId, { filterableOnly: options.allowUncategorized ? false : true })) {
      push('categoryId', `主分类「${input.categoryId}」非法或不可筛选`);
    }
  }
  if (input.estimatedDuration !== undefined && input.estimatedDuration !== null && input.estimatedDuration !== '') {
    const d = Number(input.estimatedDuration);
    if (!Number.isInteger(d) || d < 1 || d > 720) push('estimatedDuration', '停留时长须为 1–720 的整数分钟');
  }
  if (input.durationBasis !== undefined && input.durationBasis !== '' && !['estimate', 'measured'].includes(input.durationBasis)) {
    push('durationBasis', '停留依据只能是 estimate 或 measured');
  }
  if (input.url !== undefined && input.url !== null && String(input.url).trim() !== '') {
    if (!/^https?:\/\//i.test(String(input.url).trim())) push('url', '官网链接必须以 http:// 或 https:// 开头');
  }
  for (const k of ['aliases', 'tags']) {
    if (input[k] !== undefined && input[k] !== null && (!Array.isArray(input[k]) || input[k].some((x) => typeof x !== 'string'))) {
      push(k, `${k === 'aliases' ? '别名' : '标签'}必须是字符串列表`);
    }
  }
  if (input.id !== undefined && input.id !== null && String(input.id) !== '') {
    const id = String(input.id);
    if (!PUBLIC_POINT_ID_RE.test(id) && !CUSTOM_POINT_ID_RE.test(id)) {
      push('id', `点位 id 格式非法：${id}（公共为 pNNN/pNNNN，私有点为 cp_ 前缀）`);
    }
    if (Array.isArray(options.existingPoints) && options.existingPoints.some((p) => p && String(p.id) === id && String(p.id) !== String(options.ignoreId || ''))) {
      push('id', `点位 id 已存在：${id}`);
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

export function formatDraftErrors(validation) {
  return ((validation && validation.errors) || []).map((e) => (e.field ? `${e.field}: ${e.message}` : e.message));
}
