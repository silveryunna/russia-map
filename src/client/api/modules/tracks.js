// 成员私有轨迹云端 API 封装（复用统一 apiFetch：自动带 Bearer token，错误带 status/code/data）
import { apiFetch } from '../../../shared/http.js';

export function createTrackApi({ fetchImpl, token } = {}) {
  const opt = {
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(token !== undefined ? { token } : {}),
  };
  const sid = (id) => encodeURIComponent(String(id));
  return {
    // 轨迹元数据读写已统一走 SyncCore（/api/v1/sync/v2/push|pull 的 track_meta 实体）；本模块只保留块传输与指纹认领接口。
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
    // 读云端真身 track_meta 当前快照（指纹认领命中归一本地临时行时取权威 revision 与元数据用；404 抛 status=404）
    async getMetaSnapshot(id) {
      const qs = `entity=track_meta&id=${encodeURIComponent(String(id))}`;
      return apiFetch(`/api/v1/sync/v2/entity?${qs}`, { timeoutMs: 20000, ...opt });
    },
    // 轨迹软删/撤销/硬删统一经 SyncCore 的 track_meta 墓碑与生命周期策略处理；个人云接口不再暴露独立软删通道。
  };
}
