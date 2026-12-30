// 全站统一照片展示 URL 工厂（唯一出口，禁止组件里手拼 /api/v1/media 或带签名参数的 URL）
// - 网页版与旧远程壳 App：同源相对路径 /api/v1/photos/<id>/image?size=...（Cookie 同源或 Bearer 由前端 fetch 注入，服务端实时权限）；
// - 新本地包 App（页面跑在 https://localhost 本地源）：同样输出相对路径 /api/v1/photos/<id>/image?size=...，
//   由原生 NiumaWebViewClient 拦截本地源 GET 照片请求走用户隔离的照片磁盘缓存 + Bearer 拉流（离线可看、<img> 自动鉴权）；
//   旧远程壳因页面在公网源，不会误判为本地包，继续走普通同源加载（彻底杜绝旧壳不认识 media.niuma.local 而裂图）。
import { isLocalBundleOrigin } from '../../shared/native-env.js';

export const PHOTO_SERVER_ORIGIN = 'https://julyyunna.art';
export const PHOTO_VIRTUAL_ORIGIN = 'https://media.niuma.local';

export function isLocalBundleEnv() {
  return isLocalBundleOrigin();
}

export function photoImageUrl(photoOrId, size = 'thumb', { localBundle = isLocalBundleEnv() } = {}) {
  const id = typeof photoOrId === 'string' ? photoOrId : (photoOrId && photoOrId.id);
  if (!id) return '';
  const s = size === 'orig' ? 'orig' : (size === 'thumb' ? 'thumb' : 'view');
  const eid = encodeURIComponent(String(id));
  return `/api/v1/photos/${eid}/image?size=${s}`;
}

/** 笔记/心得 Markdown 插图片段：写服务器主域永久固定绝对 URL（网页与新旧 App 域名统一，且原生拦截可识别补 Bearer） */
export function photoMarkdownSnippet(photoOrId, alt = '照片') {
  const id = typeof photoOrId === 'string' ? photoOrId : (photoOrId && photoOrId.id);
  if (!id) return '';
  const cleanAlt = String(alt || '照片').replace(/[\[\]]/g, '').slice(0, 60) || '照片';
  return `![${cleanAlt}](${PHOTO_SERVER_ORIGIN}/api/v1/photos/${encodeURIComponent(String(id))}/image?size=view)`;
}
