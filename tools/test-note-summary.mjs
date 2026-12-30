// 笔记纯领域摘要与图片提取回归（防卡片/阅读页裸显 ##、** 与危险协议图片）
import assert from 'node:assert/strict';
import { extractNoteImages, stripMarkdownImages, plainTextSummary, noteDisplayTitle, normalizePhotoUrls } from '../src/domain/note/summary.js';

const body = [
  '## 能看到什么',
  '- **公开**内容：任何人（包括游客）都能看',
  '![红场夜景](https://julyyunna.art/api/v1/photos/abc/image?size=view)',
  '中间夹一句话 [官网](https://example.com)',
  '![第二图](./photos/local.webp "标题")',
  '![坏图](javascript:alert(1))',
  '![首图重复](https://julyyunna.art/api/v1/photos/abc/image?size=view)',
].join('\n');

const imgs = extractNoteImages(body);
assert.deepEqual(imgs, [
  '/api/v1/photos/abc/image?size=view',
  './photos/local.webp',
], '只提取安全且不重复的图片 URL');

const stripped = stripMarkdownImages(body);
assert.ok(!stripped.includes('![') && !stripped.includes('photos/abc') && !stripped.includes('local.webp') && stripped.includes('官网'), '去图片语法后移除图片但保留普通链接');

const summary = plainTextSummary(body, 120);
assert.ok(!summary.includes('#') && !summary.includes('**') && !summary.includes('!['), '摘要不得含 Markdown 标记');
assert.ok(summary.includes('能看到什么') && summary.includes('公开内容：任何人'), '摘要保留正文语义');

assert.equal(plainTextSummary('## 标题\n正文内容', 30), '标题 正文内容');
assert.equal(plainTextSummary('一二三四五六七八九十', 6), '一二三四五…', '超长摘要按上限截断');

assert.equal(noteDisplayTitle({ title: '  我的莫斯科  ', body: '别的' }), '我的莫斯科');
assert.equal(noteDisplayTitle({ title: '', body: '## 克里姆林宫实测\n排队一小时' }), '克里姆林宫实测', '无显式标题时取第一行派生，不把多段正文拼进标题');
assert.equal(noteDisplayTitle({ title: '', body: '' }), '旅行笔记');
assert.ok(noteDisplayTitle({ title: '', body: '这是一段完全没有标题但是很长的正文内容用来测试派生标题截断效果' }, 12).endsWith('…'));

assert.equal(normalizePhotoUrls('![](https://julyyunna.art/api/v1/photos/x1/image?size=view)'), '![](/api/v1/photos/x1/image?size=view)');
assert.deepEqual(extractNoteImages('![](https://www.julyyunna.art/api/v1/photos/x2/image?size=thumb)'), ['/api/v1/photos/x2/image?size=thumb'], '提取图片时绝对主域归一为相对路径');

console.log('PASS note summary / image extraction / title derivation');
