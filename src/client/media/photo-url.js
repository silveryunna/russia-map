// 全站统一照片展示 URL 工厂（唯一出口，禁止组件里手拼 /api/v1/media 或带签名参数的 URL）
// - 网页版（含旧远程加载壳 App）：固定同源相对路径 /api/v1/photos/<id>/image?size=...（HttpOnly Cookie 鉴权 + 服务端实时权限 + 浏览器缓存）；
// - 新本地包 App（里程碑二启用 isNativeLocalBundle()）：原生虚拟媒体域 https://media.niuma.local/<id>/<size>，
//   由原生 PhotoCache 拦截带 Bearer 拉流并落盘缓存（离线可看、跨源不裂图、不受 SameSite Cookie 限制）。
import { isNativeAppShell } from '../../shared/native-safe-area.js';

export const PHOTO_SERVER_ORIGIN = 'https://julyyunna.art';
export const PHOTO_VIRTUAL_ORIGIN = 'https://media.niuma.local';

export function isLocalBundleEnv() {
  return isNativeAppShell();
}

export function photoImageUrl(photoOrId, size = 'thumb', { localBundle = isLocalBundleEnv() } = {}) {
  const id = typeof photoOrId === 'string' ? photoOrId : (photoOrId && photoOrId.id);
  if (!id) return '';
  const s = size === 'orig' ? 'orig' : (size === 'thumb' ? 'thumb' : 'view');
  const eid = encodeURIComponent(String(id));
  if (localBundle) return `${PHOTO_VIRTUAL_ORIGIN}/${eid}/${s}`;
  return `/api/v1/photos/${eid}/image?size=${s}`;
}

/** 笔记/心得 Markdown 插图片段：写服务器主域永久固定绝对 URL（网页与新旧 App 域名统一，且原生拦截可识别补 Bearer） */
export function photoMarkdownSnippet(photoOrId, alt = '照片') {
  const id = typeof photoOrId === 'string' ? photoOrId : (photoOrId && photoOrId.id);
  if (!id) return '';
  const cleanAlt = String(alt || '照片').replace(/[\[\]]/g, '').slice(0, 60) || '照片';
  return `![${cleanAlt}](${PHOTO_SERVER_ORIGIN}/api/v1/photos/${encodeURIComponent(String(id))}/image?size=view)`;
}
