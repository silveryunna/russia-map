// 分类个人层运行时组合（刀 1 起纯内存视图工厂）：
// 个人分类唯一事实源是主库 personalTaxonomy 表（src/client/storage/trip-store.js），按身份分库天然隔离；
// 本模块只负责用已加载的个人草稿水合纯内存 index，绝不读写 localStorage 草稿或维护 onPersist 双写。
import { createTaxonomyIndex } from './index-store.js';

// 仅保留常量供旧测试/迁移引用；工作代码不再把它当个人分类事实源使用
export const TAXONOMY_DRAFT_STORAGE_KEY = 'travel-taxonomy-drafts-v1';

export function legacyTaxonomyDraftStorageKey(userId = null) {
  return userId ? `${TAXONOMY_DRAFT_STORAGE_KEY}:u-${encodeURIComponent(String(userId))}` : `${TAXONOMY_DRAFT_STORAGE_KEY}:guest`;
}

export function createTaxonomyRuntime(points, { initialPersonalDrafts = {}, initialPublicDrafts = {} } = {}) {
  return createTaxonomyIndex({
    points,
    personalDrafts: initialPersonalDrafts || {},
    publicDrafts: initialPublicDrafts || {},
    onPersist: null, // 纯内存派生视图：不写 localStorage
  });
}
