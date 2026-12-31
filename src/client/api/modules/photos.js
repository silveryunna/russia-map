// V2 统一照片库 API 客户端（照片 + 相册合集 + 点位封面汇总；JSON 走 apiFetch，上传走原生 FormData 自动带 Bearer）
import { apiFetch, apiBase } from '../../../shared/http.js';
import { readToken } from '../../../shared/auth-session.js';
import { preparePhotoBlobsForUpload } from '../../media/image-prepare.js';

/** 唯一照片上传 FormData 组装器（合并旧 uploadPhotoFile / uploadPrepared 两份重复实现，clientId 支持外部固定传入保证重试幂等） */
export function buildPhotoFormData(prep, fields = {}, clientId = '') {
  const fd = new FormData();
  const cid = String(clientId || '').trim() || (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : '');
  if (cid) fd.append('clientId', cid);
  fd.append('view', prep.viewBlob, 'view.jpg');
  fd.append('thumb', prep.thumbBlob, 'thumb.jpg');
  if (prep.origBlob) fd.append('orig', prep.origBlob, prep.origBlob.name || 'orig.jpg');
  fd.append('visibility', fields.visibility || 'private');
  if (fields.placeId) fd.append('placeId', fields.placeId);
  if (fields.albumId) fd.append('albumId', fields.albumId);
  if (fields.note) fd.append('note', String(fields.note).slice(0, 300));
  if (fields.isFavorite) fd.append('isFavorite', '1');
  if (prep.lat !== null && prep.lat !== undefined && prep.lon !== null && prep.lon !== undefined) {
    fd.append('lat', String(prep.lat)); fd.append('lon', String(prep.lon));
  }
  if (prep.takenAtMs) fd.append('takenAtMs', String(prep.takenAtMs));
  fd.append('showGpsPublic', fields.showGpsPublic ? '1' : '0');
  return fd;
}

export function createPhotosApi({ fetchImpl, token } = {}) {
  const opt = { ...(fetchImpl ? { fetchImpl } : {}), ...(token !== undefined ? { token } : {}) };
  const enc = encodeURIComponent;

  async function uploadForm(fd, { timeoutMs = 120000 } = {}) {
    const f = fetchImpl || globalThis.fetch;
    const tok = token !== undefined ? token : readToken();
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ac ? setTimeout(() => ac.abort(), timeoutMs) : null;
    try {
      const r = await f(`${apiBase()}/api/v1/photos`, {
        method: 'POST',
        headers: tok ? { Authorization: `Bearer ${tok}` } : {},
        body: fd,
        ...(ac ? { signal: ac.signal } : {}),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw Object.assign(new Error(j.error || `上传失败（HTTP ${r.status}）`), { status: r.status || 0, code: j.code || '' });
      return j;
    } catch (e) {
      if (e && typeof e.status === 'number' && e.status !== 0) throw e;
      throw Object.assign(new Error(e && e.name === 'AbortError' ? '上传超时，请检查网络后重试' : '网络连接失败，照片未上传'), { status: 0 });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  const uploadPreparedImpl = (prep, fields = {}, clientId = '') => uploadForm(buildPhotoFormData(prep, fields, clientId));

  return {
    uploadPhotoFile(file, opts = {}, prepared = null) {
      const { keepOriginal = false, onPrepare, ...fields } = opts || {};
      const runWith = (prep) => uploadPreparedImpl(prep, fields, opts.clientId || '');
      if (prepared) return runWith(prepared);
      return preparePhotoBlobsForUpload(file, { keepOriginal }).then((prep) => { if (onPrepare) onPrepare(prep); return runWith(prep); });
    },
    // clientId 可选显式传入：同一上传任务重试必须复用同一 clientId（服务端以其为主键幂等，防超时重传出两张）
    uploadPrepared(prep, fields = {}, clientId = '') {
      return uploadPreparedImpl(prep, fields, clientId);
    },
    // 相册导入「应用到本批照片」专用原子批量补丁接口（单事务多字段、逐项跳过失效 id、返回最新 DTO）
    batchApplyPhotos(body) { return apiFetch('/api/v1/photos/batch-apply', { method: 'POST', body, timeoutMs: 30000, ...opt }); },

    listPhotos(params = {}) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
      return apiFetch(`/api/v1/photos?${qs.toString()}`, { timeoutMs: 15000, ...opt });
    },
    getPhoto(id) { return apiFetch(`/api/v1/photos/${enc(id)}`, { timeoutMs: 15000, ...opt }); },
    patchPhoto(id, body) { return apiFetch(`/api/v1/photos/${enc(id)}`, { method: 'PATCH', body, timeoutMs: 15000, ...opt }); },
    deletePhoto(id) { return apiFetch(`/api/v1/photos/${enc(id)}`, { method: 'DELETE', timeoutMs: 15000, ...opt }); },
    batchPhotos(body) { return apiFetch('/api/v1/photos/batch', { method: 'POST', body, timeoutMs: 30000, ...opt }); },
    placeSummaries(ids) { return apiFetch('/api/v1/photos/place-summaries', { method: 'POST', body: { ids }, timeoutMs: 10000, ...opt }); },

    listAlbums(scope) { return apiFetch(`/api/v1/albums${scope ? `?scope=${enc(scope)}` : ''}`, { timeoutMs: 15000, ...opt }); },
    getAlbum(id) { return apiFetch(`/api/v1/albums/${enc(id)}`, { timeoutMs: 15000, ...opt }); },
    createAlbum(body) { return apiFetch('/api/v1/albums', { method: 'POST', body, timeoutMs: 15000, ...opt }); },
    updateAlbum(id, body) { return apiFetch(`/api/v1/albums/${enc(id)}`, { method: 'PATCH', body, timeoutMs: 15000, ...opt }); },
    deleteAlbum(id) { return apiFetch(`/api/v1/albums/${enc(id)}`, { method: 'DELETE', timeoutMs: 15000, ...opt }); },
    addAlbumItems(id, photoIds) { return apiFetch(`/api/v1/albums/${enc(id)}/items`, { method: 'POST', body: { photoIds }, timeoutMs: 20000, ...opt }); },
    removeAlbumItem(id, photoId) { return apiFetch(`/api/v1/albums/${enc(id)}/items/${enc(photoId)}`, { method: 'DELETE', timeoutMs: 15000, ...opt }); },
    syncAlbumVisibility(id, visibility) { return apiFetch(`/api/v1/albums/${enc(id)}/sync-visibility`, { method: 'POST', body: { visibility }, timeoutMs: 30000, ...opt }); },
    autoDraftAlbums() { return apiFetch('/api/v1/albums/auto-draft', { method: 'POST', body: {}, timeoutMs: 20000, ...opt }); },
  };
}
