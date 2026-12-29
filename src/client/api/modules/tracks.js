// 成员私有轨迹云端 API 封装（复用统一 apiFetch：自动带 Bearer token，错误带 status/code/data）
import { apiFetch } from '../../../shared/http.js';

export function createTrackApi({ fetchImpl, token } = {}) {
  const opt = {
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(token !== undefined ? { token } : {}),
  };
  const sid = (id) => encodeURIComponent(String(id));
  return {
    async listTracks({ includeDeleted = false, limit = 100, offset = 0 } = {}) {
      const qs = new URLSearchParams({ limit: String(limit), offset: String(offset) });
      if (includeDeleted) qs.set('includeDeleted', '1');
      return apiFetch(`/api/v1/me/tracks?${qs}`, { timeoutMs: 20000, ...opt });
    },
    async putTrackMeta(sessionId, body) {
      return apiFetch(`/api/v1/me/tracks/${sid(sessionId)}`, { method: 'PUT', body, timeoutMs: 20000, ...opt });
    },
    async uploadChunks(sessionId, chunks) {
      return apiFetch(`/api/v1/me/tracks/${sid(sessionId)}/chunks`, { method: 'POST', body: { chunks }, timeoutMs: 60000, ...opt });
    },
    async getChunkManifest(sessionId) {
      return apiFetch(`/api/v1/me/tracks/${sid(sessionId)}/chunks`, { timeoutMs: 20000, ...opt });
    },
    async downloadChunks(sessionId, seqs) {
      return apiFetch(`/api/v1/me/tracks/${sid(sessionId)}/chunks/download`, { method: 'POST', body: { seqs }, timeoutMs: 60000, ...opt });
    },
    async claimFingerprint(fingerprintSha256, sessionId) {
      return apiFetch('/api/v1/me/tracks/claim-fingerprint', { method: 'POST', body: { fingerprintSha256, sessionId }, timeoutMs: 15000, ...opt });
    },
    async softDeleteTrack(sessionId) {
      return apiFetch(`/api/v1/me/tracks/${sid(sessionId)}`, { method: 'DELETE', timeoutMs: 20000, ...opt });
    },
    async restoreTrack(sessionId) {
      return apiFetch(`/api/v1/me/tracks/${sid(sessionId)}/restore`, { method: 'POST', body: {}, timeoutMs: 20000, ...opt });
    },
    async permanentDeleteTrack(sessionId) {
      return apiFetch(`/api/v1/me/tracks/${sid(sessionId)}/permanent`, { method: 'DELETE', body: { confirm: true }, timeoutMs: 20000, ...opt });
    },
  };
}
