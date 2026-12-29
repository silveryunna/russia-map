// 分类双层覆盖 API 封装（复用统一 apiFetch：自动带 Bearer token，错误带 status/code/data）
import { apiFetch } from '../../../shared/http.js';

export function createTaxonomyApi({ fetchImpl, token } = {}) {
  const opt = {
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(token !== undefined ? { token } : {}),
  };
  return {
    async getPublicOverrides() {
      return apiFetch('/api/v1/catalog/taxonomy-overrides', { timeoutMs: 15000, ...opt });
    },
    async putPublicOverrides(overrides, baseRevision) {
      return apiFetch('/api/v1/admin/catalog/taxonomy-overrides', { method: 'PUT', body: { overrides, baseRevision }, timeoutMs: 20000, ...opt });
    },
    // 个人分类偏好同步已统一走 SyncCore（/api/v1/sync/v2/push|pull），不再暴露独立个人直写 API 方法。
  };
}
