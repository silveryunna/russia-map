// 第一方评分只读聚合 API（写/改/删一律走统一 SyncCore Outbox，不在本模块开写接口）
import { apiFetch } from '../../../shared/http.js';

export function createPlaceRatingApi({ fetchImpl, token } = {}) {
  const opt = {
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(token !== undefined ? { token } : {}),
  };
  return {
    /** 单点位评分聚合：{ placeId, mine, publicSummary, teamSummary, friends } */
    async getPlaceRatings(placeId) {
      return apiFetch(`/api/v1/places/${encodeURIComponent(String(placeId))}/ratings`, { timeoutMs: 15000, ...opt });
    },
    /** 批量摘要（最多 100 个 id）：{ items: { [placeId]: { mine, publicSummary, teamSummary } } } */
    async getPlaceRatingsSummary(placeIds = []) {
      const ids = (Array.isArray(placeIds) ? placeIds : []).slice(0, 100).map(String);
      if (!ids.length) return { items: {} };
      return apiFetch(`/api/v1/place-ratings/summary?placeIds=${encodeURIComponent(ids.join(','))}`, { timeoutMs: 15000, ...opt });
    },
  };
}
