// 轨迹只读分享快照 API 封装（复用 apiFetch；公开读取接口游客也可调）
import { apiFetch } from '../../../shared/http.js';

export function createTrackShareApi({ fetchImpl, token } = {}) {
  const opt = {
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(token !== undefined ? { token } : {}),
  };
  const tok = (t) => encodeURIComponent(String(t));
  return {
    async createShare(body) {
      return apiFetch('/api/v1/me/track-shares', { method: 'POST', body, timeoutMs: 30000, ...opt });
    },
    async listShares() {
      return apiFetch('/api/v1/me/track-shares', { timeoutMs: 15000, ...opt });
    },
    async revokeShare(shareToken) {
      return apiFetch(`/api/v1/me/track-shares/${tok(shareToken)}`, { method: 'DELETE', timeoutMs: 15000, ...opt });
    },
    async getPublicShare(shareToken) {
      return apiFetch(`/api/v1/public/track-shares/${tok(shareToken)}`, { timeoutMs: 20000, ...opt });
    },
  };
}
