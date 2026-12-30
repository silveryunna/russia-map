// 笔记纯领域摘要工具（零 DOM / 零 storage，供瀑布流封面、标题派生与全屏阅读器共用）：
// 把正文里的 Markdown 图片提取到顶部轮播，卡片摘要剥掉 #、** 等标记，杜绝裸 Markdown 源码外露。
import { safeMarkdownUrl } from '../markdown.js';

const IMG_MD_RE = /!\[[^\]]*\]\(\s*([^)]*?)\s*\)/g;
const SITE_PHOTO_ABS_RE = /https?:\/\/(?:www\.)?julyyunna\.art\/api\/v1\/photos\//gi;

/** 把历史正文里写死主域的图片 URL 归一成相对路径（消除跨站丢 Cookie 与换域名死链） */
export function normalizePhotoUrls(md) {
  return String(md || '').replace(SITE_PHOTO_ABS_RE, '/api/v1/photos/');
}

function extractUrlFromInner(inner) {
  const raw = String(inner || '').trim();
  if (!raw) return '';
  // 支持 <url> 形式与带可选 title 的 url "title" 形式
  if (raw.startsWith('<')) {
    const end = raw.indexOf('>');
    return end > 0 ? raw.slice(1, end).trim() : raw;
  }
  return raw.split(/\s+/)[0] || '';
}

export function extractNoteImages(md) {
  const src = normalizePhotoUrls(md);
  if (!src) return [];
  const out = [];
  const seen = new Set();
  let m;
  IMG_MD_RE.lastIndex = 0;
  while ((m = IMG_MD_RE.exec(src)) !== null) {
    const candidate = extractUrlFromInner(m[1]);
    const safe = safeMarkdownUrl(candidate, { image: true });
    if (safe && !seen.has(safe)) {
      seen.add(safe);
      out.push(safe);
    }
  }
  return out;
}

export function stripMarkdownImages(md) {
  return normalizePhotoUrls(md)
    .replace(IMG_MD_RE, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

export function plainTextSummary(md, maxLen = 80) {
  const limit = Number.isInteger(maxLen) && maxLen > 0 ? maxLen : 80;
  let text = stripMarkdownImages(md);
  text = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/[#*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length > limit) return text.slice(0, Math.max(1, limit - 1)).trimEnd() + '…';
  return text;
}

export function firstNoteLine(md) {
  const lines = stripMarkdownImages(md).split('\n');
  for (const line of lines) {
    const t = plainTextSummary(line, 60);
    if (t) return t;
  }
  return '';
}

export function noteDisplayTitle(post, maxLen = 28) {
  const explicit = post && typeof post.title === 'string' ? post.title.replace(/\s+/g, ' ').trim() : '';
  if (explicit) return explicit.slice(0, 80);
  const body = post && post.body;
  return plainTextSummary(firstNoteLine(body), maxLen) || plainTextSummary(body, maxLen) || '旅行笔记';
}
