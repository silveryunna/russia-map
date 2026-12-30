// 客户端相册与媒体 API 封装（JSON 走统一 apiFetch；图片上传走原生 FormData multipart 不带 Content-Type 让浏览器自动带 boundary）
import { apiFetch, apiBase } from '../../../shared/http.js';
import { readToken } from '../../../shared/auth-session.js';

export function createAlbumsApi({ fetchImpl, token } = {}) {
  const opt = {
    ...(fetchImpl ? { fetchImpl } : {}),
    ...(token !== undefined ? { token } : {}),
  };
  const enc = encodeURIComponent;
  return {
    listAlbums(scope) {
      return apiFetch(`/api/v1/albums${scope ? `?scope=${enc(scope)}` : ''}`, { timeoutMs: 15000, ...opt });
    },
    getAlbum(id) {
      return apiFetch(`/api/v1/albums/${enc(id)}`, { timeoutMs: 15000, ...opt });
    },
    createAlbum(body) {
      return apiFetch('/api/v1/albums', { method: 'POST', body, timeoutMs: 15000, ...opt });
    },
    updateAlbum(id, body) {
      return apiFetch(`/api/v1/albums/${enc(id)}`, { method: 'PATCH', body, timeoutMs: 15000, ...opt });
    },
    deleteAlbum(id) {
      return apiFetch(`/api/v1/albums/${enc(id)}`, { method: 'DELETE', timeoutMs: 15000, ...opt });
    },
    linkMediaPlace(mediaIds, placeId) {
      return apiFetch('/api/v1/media/place-link', { method: 'POST', body: { mediaIds, placeId }, timeoutMs: 20000, ...opt });
    },
    updateMedia(id, body) {
      return apiFetch(`/api/v1/media/${enc(id)}`, { method: 'PATCH', body, timeoutMs: 15000, ...opt });
    },
    deleteMedia(id) {
      return apiFetch(`/api/v1/media/${enc(id)}`, { method: 'DELETE', timeoutMs: 15000, ...opt });
    },

    async uploadPhoto(albumId, formData, { timeoutMs = 90000 } = {}) {
      const f = fetchImpl || globalThis.fetch;
      const tok = token !== undefined ? token : readToken();
      const ac = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
      try {
        const r = await f(`${apiBase()}/api/v1/albums/${enc(albumId)}/photos`, {
          method: 'POST',
          headers: tok ? { Authorization: `Bearer ${tok}` } : {},
          body: formData,
          ...(ac ? { signal: ac.signal } : {}),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.error) {
          throw Object.assign(new Error(j.error || `上传失败（HTTP ${r.status}）`), { status: r.status || 0 });
        }
        return j;
      } catch (e) {
        if (e && typeof e.status === 'number' && e.status !== 0) throw e;
        throw Object.assign(new Error(e && e.name === 'AbortError' ? '上传超时，请检查网络后重试' : '网络连接失败，照片未上传'), { status: 0 });
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}
