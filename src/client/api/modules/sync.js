// 客户端同步 API 封装（SyncCore v2 正式路径；只依赖 http.js 与 domain 契约常量）
import { apiFetch } from '../../../shared/http.js';
import { SYNC_SCHEMA_VERSION } from '../../../domain/sync-constants.js';

export function createSyncApi({ fetchImpl, token } = {}) {
  const opt = {
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(token !== undefined ? { token } : {}),
  };
  return {
    async pushMutations(mutations, clientSchemaVersion = SYNC_SCHEMA_VERSION) {
      return apiFetch('/api/v1/sync/v2/push', {
        method: 'POST',
        body: { clientSchemaVersion, mutations },
        timeoutMs: 35000,
        ...opt,
      });
    },
    async pullChanges(cursor = 0, limit = 200) {
      const qs = `cursor=${encodeURIComponent(Math.max(0, Math.trunc(cursor)))}&limit=${encodeURIComponent(Math.max(1, Math.trunc(limit)))}`;
      return apiFetch(`/api/v1/sync/v2/pull?${qs}`, {
        timeoutMs: 30000,
        ...opt,
      });
    },
    // 单实体服务端权威快照（Discard / 保留服务端精确覆盖本地用，不受游标越过影响；服务端不存在时 status=404 抛出）
    async getEntitySnapshot(entity, id) {
      const qs = `entity=${encodeURIComponent(String(entity))}&id=${encodeURIComponent(String(id))}`;
      return apiFetch(`/api/v1/sync/v2/entity?${qs}`, {
        timeoutMs: 20000,
        ...opt,
      });
    },
  };
}
