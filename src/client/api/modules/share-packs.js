// SharePack 统一分享快照 API 封装（公开读取显式 token:''，避免本地过期登录态干扰公开链接访问）
import { apiFetch } from '../../../shared/http.js';

export function createSharePackApi({ fetchImpl, token } = {}) {
  const opt = {
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(token !== undefined ? { token } : {}),
  };
  const tok = (t) => encodeURIComponent(String(t));
  return {
    async createShare(body) {
      return apiFetch('/api/v1/me/share-packs', { method: 'POST', body, timeoutMs: 20000, ...opt });
    },
    async listShares() {
      return apiFetch('/api/v1/me/share-packs', { timeoutMs: 15000, ...opt });
    },
    async revokeShare(shareToken) {
      return apiFetch(`/api/v1/me/share-packs/${tok(shareToken)}`, { method: 'DELETE', timeoutMs: 15000, ...opt });
    },
    async getPublicShare(shareToken) {
      return apiFetch(`/api/v1/public/share-packs/${tok(shareToken)}`, { token: '', timeoutMs: 20000, ...opt });
    },
  };
}
