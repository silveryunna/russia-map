// SyncCore EntityAdapter 注册表（服务端单一实体映射真相源）
// 规则：
//  - table / columnNames 全部来自本文件的硬编码白名单，SQL 语句在 createSyncCore 启动时一次性预编译，绝不拼接任何用户输入；
//  - 实体类型是否在白名单内由应用层 registry.get(entityType) 判定，不在 SQL 层做 CHECK 枚举；
//  - baseRevision 型实体（trip/visit/leg）走乐观锁；mergeData 型实体（供后续 prefs/taxonomy 注册）走 fieldMerge 合并，天然不互踩；
//  - P1.1 先注册 trip / visit / leg（Leg 补上 D1 通行先验跨设备同步），后续实体按同接口注册进同一注册表，严禁另开同步通道。

import { validateTrip, validateVisit, validateTransitLeg, TRIP_VISIBILITIES } from '../../src/domain/trip/schema.js';
import { placeRatingSyncData, validatePlaceRatingData } from '../../src/domain/place-rating.js';
import { personalTaxonomySyncData, validatePersonalTaxonomyData } from '../../src/domain/taxonomy/model.js';
import { createPrefsAdapter, createTrackMetaAdapter, createNoteFavAdapter } from './extra-adapters.js';
import { customPlaceSyncData, validateCustomPlaceData } from '../../src/domain/place/place-custom.js';

/** SyncCore 默认完整实体注册表（共 9 类（含 custom_place）：trip/visit/leg + place_rating/taxonomy_personal 标准行实体 + prefs/track_meta/note_fav 自定义表实体；唯一注册表入口） */
export function createDefaultSyncAdapters(db) {
  return [
    ...createBaseRevisionAdapters(db),
    createPrefsAdapter(db),
    createTrackMetaAdapter(db),
    createNoteFavAdapter(db),
  ];
}

function parseRowJson(row) {
  try { return JSON.parse(row.data_json) || {}; } catch { return {}; }
}

function baseDto(row) {
  const out = { ...parseRowJson(row), serverRevision: row.revision };
  if (row.deleted_at) out.deletedAt = row.deleted_at;
  else delete out.deletedAt;
  return out;
}

function cleanCommon(data) {
  const clean = { ...data };
  delete clean.serverRevision;
  delete clean.deletedAt;
  return clean;
}

function checkEnvelope(data, id, maxBytes) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'data 必须是对象';
  if (data.id !== id) return 'data.id 必须与变更 id 一致';
  if (JSON.stringify(data).length > maxBytes) return '实体数据过大';
  return '';
}

function domainErrorMessage(v) {
  return v.ok ? '' : (v.errors?.[0]?.message || '实体未通过领域校验');
}

export function createBaseRevisionAdapters(db) {
  return [
    {
      entityType: 'trip',
      table: 'trips',
      maxBytes: 400_000,
      columnNames: ['visibility'],
      validate(data, id) {
        const env = checkEnvelope(data, id, this.maxBytes);
        if (env) return env;
        return domainErrorMessage(validateTrip(data));
      },
      cleanData(data, { visibility, existingRow }) {
        const rawVis = visibility || data.visibility || (existingRow ? existingRow.visibility : 'private');
        const vis = TRIP_VISIBILITIES.includes(rawVis) ? rawVis : 'private';
        return { ...cleanCommon(data), visibility: vis };
      },
      columnValues(_clean, ctx) {
        return [ctx.visibilityResolved];
      },
      resolveContext(clean) {
        return { visibilityResolved: clean.visibility };
      },
      toDto(row) {
        return { ...baseDto(row), visibility: row.visibility };
      },
    },
    {
      entityType: 'visit',
      table: 'visits',
      maxBytes: 100_000,
      columnNames: ['place_id', 'trip_id'],
      validate(data, id) {
        const env = checkEnvelope(data, id, this.maxBytes);
        if (env) return env;
        return domainErrorMessage(validateVisit(data));
      },
      cleanData(data) {
        return cleanCommon(data);
      },
      columnValues(clean) {
        return [String(clean.placeId || ''), clean.tripId || null];
      },
      resolveContext() {
        return {};
      },
      toDto(row) {
        return baseDto(row);
      },
    },
    {
      entityType: 'leg',
      table: 'transit_legs',
      maxBytes: 32_000,
      columnNames: ['trip_id', 'day_id', 'mode', 'actual_minutes'],
      validate(data, id) {
        const env = checkEnvelope(data, id, this.maxBytes);
        if (env) return env;
        return domainErrorMessage(validateTransitLeg(data));
      },
      cleanData(data) {
        return cleanCommon(data);
      },
      columnValues(clean) {
        return [
          String(clean.tripId || ''),
          String(clean.dayId || ''),
          String(clean.mode || 'other'),
          Number.isInteger(clean.actualMinutes) ? clean.actualMinutes : null,
        ];
      },
      resolveContext() {
        return {};
      },
      toDto(row) {
        return baseDto(row);
      },
    },
    {
      entityType: 'taxonomy_personal',
      table: 'personal_taxonomy_rows',
      maxBytes: 8_000,
      columnNames: ['category_id'],
      ignoreVisibilityInRow: true,
      validate(data, id) {
        const env = checkEnvelope(data, id, this.maxBytes);
        if (env) return env;
        return validatePersonalTaxonomyData(data, id);
      },
      cleanData(data) {
        return personalTaxonomySyncData(data, data.id);
      },
      columnValues(clean) {
        return [String(clean.categoryId || '')];
      },
      resolveContext() {
        return {};
      },
      toDto(row) {
        return baseDto(row);
      },
    },
    {
      entityType: 'custom_place',
      table: 'custom_places',
      maxBytes: 32_000,
      columnNames: ['visibility', 'name', 'lat', 'lon'],
      validate(data, id) {
        const env = checkEnvelope(data, id, this.maxBytes);
        if (env) return env;
        return validateCustomPlaceData(data, id);
      },
      cleanData(data) {
        return customPlaceSyncData({ ...data, visibility: 'private' });
      },
      columnValues(clean) {
        return ['private', String(clean.name || ''), Number(clean.lat), Number(clean.lon)];
      },
      resolveContext() {
        return {};
      },
      toDto(row) {
        return { ...baseDto(row), visibility: 'private' };
      },
      // 服务端同事务原子解挂与评分墓碑清理，离线删点同步上云时天然生效，不依赖前端事后补刀：
      //  1) place_photos 只是关联表（place_id 是关联主键的一部分、无可 NULL 语义），正确解挂是 DELETE 关联行，
      //     绝不删 photos 照片资产行、不动照片 visibility（照片只解挂不删的资产语义）；
      //  2) 评分必须走 SyncCore 标准软删（softDeleteEntity 递归 applySingle 的 delete 分支）：
      //     写墓碑 + 写 sync_ops 的 'delete' 流水，其它设备 pull 才能收到删除，重推也不会复活。
      // 本钩子在 applySingle 的 delete 分支、实体软删与流水写入成功之后调用，与删点同一 tx 提交（失败整体回滚）。
      afterSoftDeleteInTx(userId, placeId, { softDeleteEntity }) {
        db.prepare('DELETE FROM place_photos WHERE owner_id = ? AND place_id = ?').run(userId, String(placeId));
        const rows = db.prepare('SELECT id FROM place_ratings WHERE owner_id = ? AND place_id = ? AND deleted_at IS NULL').all(userId, String(placeId));
        for (const r of rows) softDeleteEntity('place_rating', r.id);
      },
    },
    {
      entityType: 'place_rating',
      table: 'place_ratings',
      maxBytes: 32_000,
      columnNames: ['place_id', 'visibility', 'overall', 'dims_json', 'note'],
      validate(data, id) {
        const env = checkEnvelope(data, id, this.maxBytes);
        if (env) return env;
        if (String(id || '').startsWith('cp_') && data.visibility !== undefined && data.visibility !== 'private') {
          return '私有自定义点位的评分仅支持本人私有（visibility=private）';
        }
        return validatePlaceRatingData(data, id);
      },
      cleanData(data, { visibility }) {
        const isCustomPid = String(data.placeId || data.id || '').startsWith('cp_');
        return placeRatingSyncData({ ...data, ...(visibility ? { visibility } : {}), ...(isCustomPid ? { visibility: 'private' } : {}) });
      },
      columnValues(clean) {
        return [String(clean.placeId), clean.visibility, clean.overall, JSON.stringify(clean.dims || {}), clean.note || ''];
      },
      resolveContext() {
        return {};
      },
      toDto(row) {
        return { ...baseDto(row), visibility: row.visibility };
      },
    },
  ];
}

export function createEntityRegistry(adapters) {
  const map = new Map();
  for (const a of adapters || []) {
    if (!a || !a.entityType || (!a.table && !a.storage)) throw new Error('非法 EntityAdapter 定义');
    if (map.has(a.entityType)) throw new Error(`EntityAdapter 重复注册：${a.entityType}`);
    map.set(a.entityType, a);
  }
  return {
    get: (entityType) => map.get(entityType) || null,
    has: (entityType) => map.has(entityType),
    list: () => [...map.values()],
    types: () => [...map.keys()],
  };
}
