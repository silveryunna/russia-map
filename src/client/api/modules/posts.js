// 客户端帖子 API 封装（供页面与 Outbox 离线短评队列共用）
import { apiFetch } from '../../../shared/http.js';

export function createPostsApi({ fetchImpl, token } = {}) {
  const opt = {
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(token !== undefined ? { token } : {}),
  };
  return {
    listPosts(query = {}) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
      }
      return apiFetch(`/api/v1/posts${qs.toString() ? '?' + qs.toString() : ''}`, { timeoutMs: 15000, ...opt });
    },
    getPost(id) {
      return apiFetch(`/api/v1/posts/${encodeURIComponent(id)}`, { timeoutMs: 15000, ...opt }).then((j) => (j && j.post ? j.post : j));
    },
    createPost(payload) {
      return apiFetch('/api/v1/posts', { method: 'POST', body: payload, timeoutMs: 20000, ...opt });
    },
    updatePost(id, payload) {
      return apiFetch(`/api/v1/posts/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload, timeoutMs: 15000, ...opt });
    },
    async deletePost(id) {
      // 幂等删除：404 说明服务端已无此帖，视为达到目标终态（供 Outbox 重放）
      try {
        return await apiFetch(`/api/v1/posts/${encodeURIComponent(id)}`, { method: 'DELETE', timeoutMs: 15000, ...opt });
      } catch (e) {
        if (e && e.status === 404) return { ok: true, alreadyGone: true };
        throw e;
      }
    },
  };
}
