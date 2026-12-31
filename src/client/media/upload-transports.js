// 大一统照片上传传输适配器层（可插拔、可独立开关；只做「把单张照片/原生选图传给服务端」这一件事，不持有批次业务状态）。
// - WebPhotoTransport：浏览器/任意环境通用；压缩 Blob 按 clientId 缓存供重试复用（不重复压缩），POST /photos 显式固定 clientId 幂等；
// - NativePhotoTransport：委托 App build≥13 原生后台队列（支持 HEIC 原图、锁屏后台续传），入队同步拿回全量 clientId 清单、状态带 serverPhotoId。

import { createPhotosApi } from '../api/modules/photos.js';
import {
  pickNativePhotoBatchUpload, getNativeUploadStatus, retryNativeUpload, cancelNativeUpload, onNativeUploadChanged,
} from '../offline/native-offline-service.js';

export function createWebPhotoTransport({ api = createPhotosApi(), prepareImpl = null } = {}) {
  const prepCache = new Map(); // clientId -> prepared blobs（重试不重复压缩，成功后清理释放内存）

  async function prepareFor(item, file, snapshot) {
    let prep = prepCache.get(item.clientId);
    if (!prep) {
      const fn = prepareImpl || ((f, o) => import('./image-prepare.js').then(({ preparePhotoBlobsForUpload }) => preparePhotoBlobsForUpload(f, o)));
      prep = await fn(file, { keepOriginal: snapshot.keepOriginal === true });
      prepCache.set(item.clientId, prep);
    }
    return prep;
  }

  return {
    kind: 'web',
    /** 上传单个文件项；snapshot 必须是入批时冻结的快照（不读表单实时值）；固定 item.clientId 重试幂等 */
    async uploadOne({ item, file, snapshot, onStage = () => {} }) {
      onStage('preparing');
      const prep = await prepareFor(item, file, snapshot);
      onStage('uploading');
      const res = await api.uploadPrepared(prep, snapshot, item.clientId);
      prepCache.delete(item.clientId);
      const pid = res && res.photo && res.photo.id ? String(res.photo.id) : String(item.clientId);
      return { serverPhotoId: pid, duplicate: !!(res && res.duplicate) };
    },
    hasPrepared(clientId) { return prepCache.has(String(clientId || '')); },
    forget(clientId) { prepCache.delete(String(clientId || '')); },
    dispose() { prepCache.clear(); },
  };
}

export function createNativePhotoTransport({
  bridge = {
    pickNativePhotoBatchUpload, getNativeUploadStatus, retryNativeUpload, cancelNativeUpload, onNativeUploadChanged,
  },
} = {}) {
  return {
    kind: 'native',
    /** 拉起系统相册选图并同步骨架入队；返回 { canceled, batchId, items:[{id,clientId,label,status,createdAt}] } */
    pickAndEnqueue({ batchId, snapshot }) {
      return bridge.pickNativePhotoBatchUpload({
        batchId,
        visibility: snapshot.visibility,
        placeId: snapshot.placeId || '',
        albumId: snapshot.albumId || '',
        note: snapshot.note || '',
        isFavorite: snapshot.isFavorite === true,
        keepOriginal: snapshot.keepOriginal === true,
      });
    },
    fetchStatus(opts = {}) { return bridge.getNativeUploadStatus(opts); },
    retryOne(id) { return bridge.retryNativeUpload(String(id || '')); },
    cancelOne(id) { return bridge.cancelNativeUpload(String(id || '')); },
    onChanged(handler) { return bridge.onNativeUploadChanged(handler); },
  };
}
