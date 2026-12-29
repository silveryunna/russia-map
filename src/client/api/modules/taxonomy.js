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
    async getPersonalOverrides() {
      return apiFetch('/api/v1/me/taxonomy-overrides', { timeoutMs: 15000, ...opt });
    },
    async putPersonalOverrides(drafts, baseRevision) {
      return apiFetch('/api/v1/me/taxonomy-overrides', { method: 'PUT', body: { drafts, baseRevision }, timeoutMs: 20000, ...opt });
    },
  };
}
