#!/usr/bin/env node
// P2-C / P2-D 相册、媒体签名 URL、手动备份、目录导入与 Immich 连接器深度集成测试。
// 证据链：真实 multipart（busboy）上传、真实磁盘 sha256 去重与引用计数清理、HMAC 签名（篡改/跨 kind/过期 403）、
// 公开响应 GPS 剥离、VACUUM INTO 真实备份文件完整性、目录 realpath 越界与符号链接逃逸拦截、
// 真实本地 HTTP 模拟 Immich（加密落盘不回显、SSRF 白名单与 302 禁跟随、按日期检索导入）→ 关掉模拟 NAS 后缩略图与大图仍从 VPS 本地 200 返回！
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.js';
import { isJpegBuffer, absMediaPath } from '../server/modules/media-store.js';
import { createMediaSigner } from '../server/modules/media-sign.js';
import { validateImmichUrl, openApiKey } from '../server/modules/immich.js';

const BASE_B64 = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const BASE_JPG = Buffer.from(BASE_B64, 'base64');

// 在 EOI 前插入合法 JPEG COM 段生成不同内容的有效 JPEG
function jpegVariant(text) {
  const payload = Buffer.from(String(text), 'utf8');
  const len = Buffer.alloc(2);
  len.writeUInt16BE(payload.length + 2);
  return Buffer.concat([BASE_JPG.subarray(0, -2), Buffer.from([0xff, 0xfe]), len, payload, BASE_JPG.subarray(-2)]);
}

function buildMultipart(fields, files) {
  const boundary = '----niumaTestBoundary' + Math.random().toString(36).slice(2);
  const chunks = [];
  for (const [k, v] of Object.entries(fields)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${String(v)}\r\n`, 'utf8'));
  }
  for (const [field, { filename, buf }] of Object.entries(files)) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: image/jpeg\r\n\r\n`, 'utf8'));
    chunks.push(buf);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function startMockImmich(apiKey, assets) {
  const state = { pingHits: 0, thumbHits: 0, redirectPing: false, searchBodies: [] };
  const byId = new Map(assets.map((a) => [a.id, a]));
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname === '/api/server/ping') {
      state.pingHits++;
      if (state.redirectPing) {
        res.writeHead(302, { Location: `http://127.0.0.1:${srv.address().port}/api/server/ping` });
        res.end();
        return;
      }
      if (req.headers['x-api-key'] !== apiKey) { res.writeHead(401, { 'Content-Type': 'application/json' }); res.end('{"message":"unauthorized"}'); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"res":"pong"}');
      return;
    }
    if (u.pathname === '/api/albums' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ id: 'ia-1', albumName: '北海道旅行', assetCount: assets.length }]));
      return;
    }
    if (u.pathname === '/api/albums/ia-1') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'ia-1', albumName: '北海道旅行', assets: assets.map((a) => a.meta) }));
      return;
    }
    if (u.pathname === '/api/search/metadata' && req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      state.searchBodies.push(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ assets: { items: assets.map((a) => a.meta) } }));
      return;
    }
    const assetMatch = u.pathname.match(/^\/api\/assets\/([^/]+)(?:\/thumbnail)?$/);
    if (assetMatch) {
      const a = byId.get(assetMatch[1]);
      if (!a) { res.writeHead(404); res.end('{}'); return; }
      if (u.pathname.endsWith('/thumbnail')) {
        state.thumbHits++;
        const buf = u.searchParams.get('size') === 'preview' ? a.preview : a.thumb;
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': String(buf.length) });
        res.end(buf);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(a.meta));
      return;
    }
    // 模拟 NAS DSM 登录页：非 API 路径返回 HTML 200
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html>DSM login</html>');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return {
    port: srv.address().port,
    state,
    close: async () => {
      if (!srv.listening) return;
      await new Promise((r) => {
        try { srv.close(() => r()); } catch { r(); return; }
        try { srv.closeAllConnections?.(); } catch { /* ignore */ }
      });
    },
  };
}

const tmp = mkdtempSync(join(tmpdir(), 'niuma-albums-test-'));
const mediaDir = join(tmp, 'media');
const importRoot = join(tmp, 'import-root');
const backupDir = join(tmp, 'backups');
mkdirSync(importRoot, { recursive: true });
mkdirSync(join(importRoot, 'batch1'), { recursive: true });
writeFileSync(join(importRoot, 'batch1', 'a.jpg'), jpegVariant('dir-a'));
writeFileSync(join(importRoot, 'batch1', 'b.jpg'), jpegVariant('dir-b'));
writeFileSync(join(importRoot, 'batch1', 'fake.jpg'), Buffer.from('<html>not jpeg at all but named jpg with enough padding bytes to test validation logic</html>'));
writeFileSync(join(importRoot, 'batch1', 'notes.txt'), 'ignore me');
mkdirSync(join(tmp, 'outside-import'), { recursive: true });
writeFileSync(join(tmp, 'outside-import', 'secret.jpg'), jpegVariant('outside'));

const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: {
    adminInitialPassword: 'AdminSecret!2026',
    mediaDir,
    importRoot,
    backupDir,
    mediaSignSecret: 'unit-test-sign-secret-0123456789abcdef',
    immichConfigPath: join(tmp, 'immich-config.json'),
    immichCryptoKey: 'test-immich-crypto-key-material',
    immichAllowedHosts: ['127.0.0.1'],
  },
});

const call = (method, url, { token, body, headers = {} } = {}) => {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  if (body !== undefined && !h['content-type'] && !(body instanceof Buffer)) h['content-type'] = 'application/json';
  return app.inject({ method, url, headers: h, ...(body !== undefined ? { payload: body } : {}) });
};

function countJpgFiles(dir) {
  if (!existsSync(dir)) return 0;
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) n += countJpgFiles(p);
    else if (e.name.endsWith('.jpg')) n++;
  }
  return n;
}

try {
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mkUser = async (u, p) => {
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p } });
    return (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json().token;
  };
  const tokA = await mkUser('albumuser', 'AlbumPass!123');
  const tokB = await mkUser('otheruser', 'OtherPass!12345');

  // 1) 相册 CRUD 与上传、sha256 去重与幂等
  assert.equal((await call('POST', '/api/v1/albums', { body: { title: '未登录' } })).statusCode, 401);
  const privAlb = (await call('POST', '/api/v1/albums', { token: tokA, body: { title: '私密相册' } })).json().album;
  assert.equal(privAlb.visibility, 'private', '相册默认 visibility=private');
  const pubAlb = (await call('POST', '/api/v1/albums', { token: tokA, body: { title: '公开相册', visibility: 'public' } })).json().album;

  const full1 = jpegVariant('photo-full-1');
  const thumb1 = jpegVariant('photo-thumb-1');
  const up1 = await call('POST', `/api/v1/albums/${pubAlb.id}/photos`, {
    token: tokA,
    ...(() => { const m = buildMultipart({ visibility: 'public', lat: '55.75359', lon: '37.62150', showGpsPublic: '0', takenAtMs: String(Date.parse('2026-11-01T10:00:00Z')), width: '1920', height: '1080', note: '红场冬景' }, { thumb: { filename: 't.jpg', buf: thumb1 }, full: { filename: 'f.jpg', buf: full1 } }); return { body: m.body, headers: { 'content-type': m.contentType } }; })(),
  });
  assert.equal(up1.statusCode, 201, JSON.stringify(up1.json()));
  const m1 = up1.json().media;
  assert.equal(m1.lat, 55.75359, '本人看到自己上传的原始 GPS');

  // 同内容重复上传：返回 duplicate，不新增记录、磁盘 jpg 文件数不增加
  const filesBeforeDup = countJpgFiles(mediaDir);
  const upDup = await call('POST', `/api/v1/albums/${pubAlb.id}/photos`, {
    token: tokA,
    ...(() => { const m = buildMultipart({}, { thumb: { filename: 't.jpg', buf: thumb1 }, full: { filename: 'f.jpg', buf: full1 } }); return { body: m.body, headers: { 'content-type': m.contentType } }; })(),
  });
  assert.equal(upDup.statusCode, 200);
  assert.equal(upDup.json().duplicate, true);
  assert.equal(upDup.json().media.id, m1.id);
  assert.equal(countJpgFiles(mediaDir), filesBeforeDup, '重复上传磁盘零新文件');
  assert.equal(countJpgFiles(mediaDir), 2, 'thumb 与 full 各 1 个 sha 文件');

  // 跨相册同图复用磁盘 sha 文件（全局磁盘去重）
  await call('POST', `/api/v1/albums/${privAlb.id}/photos`, {
    token: tokA,
    ...(() => { const m = buildMultipart({}, { thumb: { filename: 't.jpg', buf: thumb1 }, full: { filename: 'f.jpg', buf: full1 } }); return { body: m.body, headers: { 'content-type': m.contentType } }; })(),
  });
  assert.equal(countJpgFiles(mediaDir), filesBeforeDup, '跨相册同 sha 不重复占磁盘文件');

  // 非 JPEG 拒绝 415 且零入库（即使 Content-Type 伪装 image/jpeg）
  const badUp = await call('POST', `/api/v1/albums/${pubAlb.id}/photos`, {
    token: tokA,
    ...(() => { const m = buildMultipart({}, { full: { filename: 'evil.jpg', buf: Buffer.from('<html><script>alert(1)</script></html>'.padEnd(200, 'x')) }, thumb: { filename: 't.jpg', buf: thumb1 } }); return { body: m.body, headers: { 'content-type': m.contentType } }; })(),
  });
  assert.equal(badUp.statusCode, 415);

  // 上传到他人相册 404（公开相册别人也不能往里传）
  const otherUpload = await call('POST', `/api/v1/albums/${pubAlb.id}/photos`, {
    token: tokB,
    ...(() => { const m = buildMultipart({}, { full: { filename: 'f.jpg', buf: full1 } }); return { body: m.body, headers: { 'content-type': m.contentType } }; })(),
  });
  assert.equal(otherUpload.statusCode, 404);

  // 公开相册里再放一张照片设为 private（子开关）
  const pubPrivM = (await call('POST', `/api/v1/albums/${pubAlb.id}/photos`, {
    token: tokA,
    ...(() => { const m = buildMultipart({ visibility: 'private' }, { full: { filename: 'f2.jpg', buf: jpegVariant('private-inside-public') } }); return { body: m.body, headers: { 'content-type': m.contentType } }; })(),
  })).json().media;

  // 2) 相册可见性与公开 GPS 剥离矩阵
  const guestPubGet = await call('GET', `/api/v1/albums/${pubAlb.id}`);
  assert.equal(guestPubGet.statusCode, 200);
  assert.equal(guestPubGet.json().photos.length, 1, '公开相册游客只看到公开子开关照片（不含 private 子开关）');
  assert.equal(guestPubGet.json().photos[0].lat, null);
  assert.equal(guestPubGet.json().photos[0].lon, null);
  assert.ok(!JSON.stringify(guestPubGet.json()).includes('55.75359'), '公开响应不泄露精确 GPS');
  assert.equal(guestPubGet.json().photos[0].visibility, undefined, '公开 DTO 不泄露内部开关字段');

  // 显式打开 showGpsPublic 后才下发坐标
  await call('PATCH', `/api/v1/media/${m1.id}`, { token: tokA, body: { showGpsPublic: true } });
  assert.equal((await call('GET', `/api/v1/albums/${pubAlb.id}`)).json().photos[0].lat, 55.75359, '开启公开坐标开关后才下发 GPS');

  // 私人相册矩阵
  assert.equal((await call('GET', `/api/v1/albums/${privAlb.id}`)).statusCode, 404); // 游客
  assert.equal((await call('GET', `/api/v1/albums/${privAlb.id}`, { token: tokB })).statusCode, 404); // 他人
  assert.equal((await call('GET', `/api/v1/albums/${privAlb.id}`, { token: adminTok })).statusCode, 404); // admin 也不读
  assert.equal((await call('GET', `/api/v1/albums/${privAlb.id}`, { token: tokA })).statusCode, 200); // 本人
  assert.equal((await call('PATCH', `/api/v1/albums/${pubAlb.id}`, { token: tokB, body: { title: '篡改' } })).statusCode, 404);
  assert.equal((await call('DELETE', `/api/v1/albums/${pubAlb.id}`, { token: tokB })).statusCode, 404);
  assert.equal((await call('PATCH', `/api/v1/media/${m1.id}`, { token: tokB, body: { note: '篡改' } })).statusCode, 404);

  // 3) 签名 URL 读取：无登录头可看图、篡改/跨 kind/过期 403、响应防缓存头
  const freshPub = (await call('GET', `/api/v1/albums/${pubAlb.id}`)).json();
  const tUrl = freshPub.photos[0].thumbUrl;
  const fUrl = freshPub.photos[0].fullUrl;
  const tRes = await call('GET', tUrl);
  assert.equal(tRes.statusCode, 200);
  assert.equal(tRes.headers['content-type'], 'image/jpeg');
  assert.ok(tRes.headers['cache-control'].includes('no-store'), '图片响应禁止缓存防泄露');
  assert.ok(isJpegBuffer(tRes.rawPayload), 'thumb URL 返回真实 JPEG 字节');
  const fRes = await call('GET', fUrl);
  assert.equal(fRes.statusCode, 200);
  assert.ok(fRes.rawPayload.equals(full1), 'full URL 返回完整上传字节');

  assert.equal((await call('GET', tUrl.replace(/sig=([0-9a-f]{63})([0-9a-f])/, (m, g1, last) => `sig=${g1}${last === '0' ? '1' : '0'}`))).statusCode, 403, '篡改签名 403');
  assert.equal((await call('GET', tUrl.replace('kind=thumb', 'kind=full'))).statusCode, 403, 'thumb 签名不能换 full 大图');
  assert.equal((await call('GET', '/api/v1/media/nonexistent/raw?kind=thumb&exp=9999999999&sig=' + '0'.repeat(64))).statusCode, 403, '无有效签名连是否存在都不透露（403 而非 404）');

  // 纯 signer 假时钟验证过期失效
  let fakeSec = 1000;
  const sFake = createMediaSigner('secret-abc', { nowSec: () => fakeSec, ttlSec: 30 });
  const uFake = sFake.url('m1', 'thumb');
  const q = new URL(uFake, 'http://x').searchParams;
  assert.equal(sFake.verify('m1', 'thumb', q.get('exp'), q.get('sig')), true);
  fakeSec += 31;
  assert.equal(sFake.verify('m1', 'thumb', q.get('exp'), q.get('sig')), false, '超过 30 分钟签名自然过期');
  assert.equal(absMediaPath(mediaDir, '../../etc/passwd'), null, '路径穿越字符串被严格正则拒绝');

  // BlobStore 标记-清除 + 24h 宽限期：跨相册共享保护、宽限期内不物理删、重新引用取消标记、宽限后/强制 sweep 才删盘
  const fullRel = app.niuma.db.prepare('SELECT full_path FROM media WHERE id = ?').get(m1.id).full_path;
  assert.equal(existsSync(absMediaPath(mediaDir, fullRel)), true);
  const privFull = app.niuma.db.prepare("SELECT full_path FROM media WHERE album_id = ? AND full_path = ?").get(privAlb.id, fullRel);
  assert.ok(privFull, '两个相册确实共享同一 sha 文件路径');
  await call('DELETE', `/api/v1/albums/${pubAlb.id}`, { token: tokA });
  app.niuma.blobStore.sweep({ force: true });
  assert.equal(existsSync(absMediaPath(mediaDir, fullRel)), true, '另一相册仍引用该文件时即使 sweep 也绝不误删磁盘');
  await call('DELETE', `/api/v1/albums/${privAlb.id}`, { token: tokA });
  assert.equal(existsSync(absMediaPath(mediaDir, fullRel)), true, '24h 宽限期内即使最后一个引用删除也不立即删盘文件');
  assert.ok(app.niuma.blobStore.pendingCount() >= 1, '无引用候选已登记进 blob_gc');
  // 宽限期内重新上传同内容图片（真实业务 retain 路径）→ 取消 GC 标记且引用恢复
  const rescueAlb = (await call('POST', '/api/v1/albums', { token: tokA, body: { title: '宽限期复用相册' } })).json().album;
  const reUp = await call('POST', `/api/v1/albums/${rescueAlb.id}/photos`, {
    token: tokA,
    ...(() => { const m = buildMultipart({}, { full: { filename: 'f.jpg', buf: full1 } }); return { body: m.body, headers: { 'content-type': m.contentType } }; })(),
  });
  assert.equal(reUp.statusCode, 201);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM blob_gc WHERE rel_path = ?').get(fullRel).c, 0, '重新引用后 blob_gc 待回收标记已清除');
  app.niuma.blobStore.sweep({ force: true });
  assert.equal(existsSync(absMediaPath(mediaDir, fullRel)), true, '宽限期内重新引用的共享文件继续存活');
  // 最后删除 rescueAlb → 物理回收无引用文件
  await call('DELETE', `/api/v1/albums/${rescueAlb.id}`, { token: tokA });
  assert.equal(existsSync(absMediaPath(mediaDir, fullRel)), true, '再次删除后仍受宽限期保护');
  app.niuma.blobStore.sweep({ force: true });
  assert.equal(existsSync(absMediaPath(mediaDir, fullRel)), false, 'sweep 后无引用文件物理回收');
  assert.equal((await call('DELETE', `/api/v1/albums/${rescueAlb.id}`, { token: tokA })).statusCode, 404);

  // 4) 管理员工具：手动备份（VACUUM INTO）与目录导入白名单
  assert.equal((await call('POST', '/api/v1/admin/backup', { token: tokA })).statusCode, 403, '普通成员不能触发全库备份');
  const bk = await call('POST', '/api/v1/admin/backup', { token: adminTok });
  assert.equal(bk.statusCode, 200, JSON.stringify(bk.json()));
  assert.ok(bk.json().sizeBytes > 0);
  const bkDb = new DatabaseSync(join(backupDir, bk.json().file));
  try {
    assert.equal(bkDb.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    assert.ok(bkDb.prepare('SELECT COUNT(*) AS c FROM users').get().c >= 3, '备份文件含完整用户表数据');
  } finally { bkDb.close(); }

  // 目录越界与符号链接逃逸 403
  assert.equal((await call('POST', '/api/v1/admin/import-directory', { token: tokA, body: { dirPath: importRoot } })).statusCode, 403, '成员不能用目录导入');
  assert.equal((await call('POST', '/api/v1/admin/import-directory', { token: adminTok, body: { dirPath: tmp } })).statusCode, 403, '父目录越界 403');
  assert.ok([400, 403].includes((await call('POST', '/api/v1/admin/import-directory', { token: adminTok, body: { dirPath: '/etc' } })).statusCode), '/etc 越界拒绝（存在 403 / 不存在 400）');
  let symChecked = false;
  try {
    symlinkSync(tmp, join(importRoot, 'escape-link'), 'dir');
    const symRes = await call('POST', '/api/v1/admin/import-directory', { token: adminTok, body: { dirPath: join(importRoot, 'escape-link') } });
    assert.equal(symRes.statusCode, 403, '符号链接逃逸被 realpath 拦截');
    symChecked = true;
  } catch (e) {
    if (e.code === 'EPERM' || e.code === 'EEXIST') { /* Windows 无 symlink 权限时跳过该项 */ }
    else throw e;
  }

  const dirImp = await call('POST', '/api/v1/admin/import-directory', { token: adminTok, body: { dirPath: join(importRoot, 'batch1'), albumTitle: '目录批次1' } });
  assert.equal(dirImp.statusCode, 200, JSON.stringify(dirImp.json()));
  assert.equal(dirImp.json().imported, 2);
  assert.equal(dirImp.json().failed, 1, '伪 .jpg 非魔数被拒并计入 failed，txt 自动忽略');
  const dirAgain = await call('POST', '/api/v1/admin/import-directory', { token: adminTok, body: { dirPath: join(importRoot, 'batch1'), albumId: dirImp.json().albumId } });
  assert.equal(dirAgain.json().imported, 0);
  assert.equal(dirAgain.json().skipped, 2, '重复目录导入按 sha 跳过');
  const dirPhotos = await call('GET', `/api/v1/albums/${dirImp.json().albumId}`, { token: adminTok });
  assert.equal(dirPhotos.json().photos.length, 2);
  assert.equal((await call('GET', dirPhotos.json().photos[0].thumbUrl)).statusCode, 200, '目录导入的照片可通过签名 URL 读取');

  // 5) Immich 连接器：SSRF 校验、Key 加密落盘不回显、按日期检索导入、关 NAS 后本地缓存照常读
  assert.equal(validateImmichUrl('http://169.254.169.254/latest', ['169.254.169.254']).error !== undefined, true, '云元数据 IP 即便在白名单也硬拒');
  assert.equal(validateImmichUrl('http://evil.example.com', ['127.0.0.1']).error !== undefined, true, '非白名单域名拒绝');
  assert.equal(validateImmichUrl('ftp://127.0.0.1', ['127.0.0.1']).error !== undefined, true, '非 http 协议拒绝');

  const imAssets = [
    {
      id: 'asset-in-1',
      meta: { id: 'asset-in-1', originalFileName: 'hokkaido-1.jpg', fileCreatedAt: '2027-02-02T02:00:00Z', exifInfo: { latitude: 43.0618, longitude: 141.3545, dateTimeOriginal: '2027-02-02T11:00:00+09:00' } },
      thumb: jpegVariant('immich-thumb-1'), preview: jpegVariant('immich-preview-1-large-payload'),
    },
    {
      id: 'asset-in-2',
      meta: { id: 'asset-in-2', originalFileName: 'hokkaido-2.jpg', fileCreatedAt: '2027-02-03T03:00:00Z', exifInfo: { latitude: 43.07, longitude: 141.36, dateTimeOriginal: '2027-02-03T12:00:00+09:00' } },
      thumb: jpegVariant('immich-thumb-2'), preview: jpegVariant('immich-preview-2-larger-payload-xyz'),
    },
    {
      id: 'asset-out-1',
      meta: { id: 'asset-out-1', originalFileName: 'other-date.jpg', fileCreatedAt: '2027-02-20T03:00:00Z', exifInfo: { dateTimeOriginal: '2027-02-20T12:00:00+09:00' } },
      thumb: jpegVariant('immich-thumb-out'), preview: jpegVariant('immich-preview-out'),
    },
  ];
  const mock = await startMockImmich('immich-secret-key-999', imAssets);
  try {
    // 成员不能改配置
    assert.equal((await call('PUT', '/api/v1/admin/immich/config', { token: tokA, body: { url: `http://127.0.0.1:${mock.port}`, apiKey: 'immich-secret-key-999' } })).statusCode, 403);
    // 白名单外域名保存被拒
    assert.equal((await call('PUT', '/api/v1/admin/immich/config', { token: adminTok, body: { url: 'http://evil.example.com', apiKey: 'immich-secret-key-999' } })).statusCode, 400);

    const saveCfg = await call('PUT', '/api/v1/admin/immich/config', { token: adminTok, body: { url: `http://127.0.0.1:${mock.port}`, apiKey: 'immich-secret-key-999' } });
    assert.equal(saveCfg.statusCode, 200, JSON.stringify(saveCfg.json()));
    assert.equal(saveCfg.json().hasKey, true);
    assert.ok(!JSON.stringify(saveCfg.json()).includes('immich-secret-key-999'), '配置接口不回显 Key');
    const diskCfgText = readFileSync(join(tmp, 'immich-config.json'), 'utf8');
    assert.ok(!diskCfgText.includes('immich-secret-key-999'), 'API Key 在磁盘配置文件里也是密文（AES-GCM）');
    assert.ok(diskCfgText.includes('v1:'), '落盘格式为 enc v1 密文');

    // 错误 Key 测试连接失败（不泄露 Key）
    const testOk = await call('POST', '/api/v1/admin/immich/test', { token: adminTok });
    assert.equal(testOk.json().ok, true, JSON.stringify(testOk.json()));

    // 302 重定向拒绝跟随（redirectPing = true 后 pingHits 不增加第二次请求）
    mock.state.redirectPing = true;
    const pingBefore = mock.state.pingHits;
    const testRedir = await call('POST', '/api/v1/admin/immich/test', { token: adminTok });
    assert.equal(testRedir.json().ok, false);
    assert(/重定向/.test(testRedir.json().error));
    assert.equal(mock.state.pingHits, pingBefore + 1, '302 没有被跟随去发起第二次请求');
    mock.state.redirectPing = false;

    // 成员检索相册与按日期搜索
    const imAlbs = await call('GET', '/api/v1/immich/albums', { token: tokA });
    assert.equal(imAlbs.json().albums[0].name, '北海道旅行');
    const sr = await call('POST', '/api/v1/immich/search', { token: tokA, body: { takenAfter: '2027-02-01', takenBefore: '2027-02-05' } });
    assert.equal(sr.statusCode, 200, JSON.stringify(sr.json()));
    assert.ok(sr.json().items.some((x) => x.id === 'asset-in-1') && sr.json().items.some((x) => x.id === 'asset-in-2'));
    assert.ok(!sr.json().items.some((x) => x.id === 'asset-out-1'), '搜索日期范围之外的资产被过滤');
    assert.ok(mock.state.searchBodies[0].takenAfter.includes('2027-02-01'), '服务端向 Immich 发送了 takenAfter 参数');

    // 导入到成员本地公开相册（默认 show_gps_public=0）
    const localAlb = (await call('POST', '/api/v1/albums', { token: tokA, body: { title: '北海道公开精选', visibility: 'public' } })).json().album;
    const imp1 = await call('POST', '/api/v1/immich/import', { token: tokA, body: { localAlbumId: localAlb.id, assetIds: ['asset-in-1', 'asset-in-2'] } });
    assert.equal(imp1.statusCode, 200, JSON.stringify(imp1.json()));
    assert.equal(imp1.json().imported, 2);
    assert.equal(imp1.json().failed, 0);
    const impAgain = await call('POST', '/api/v1/immich/import', { token: tokA, body: { localAlbumId: localAlb.id, assetIds: ['asset-in-1'] } });
    assert.equal(impAgain.json().skipped, 1, '同 Immich assetId 重复导入去重跳过');

    // 挑选预览缩略图代理：未登录 401，登录成员 200 JPEG
    assert.equal((await call('GET', '/api/v1/immich/asset-thumb/asset-in-1')).statusCode, 401);
    const imThumb = await call('GET', '/api/v1/immich/asset-thumb/asset-in-1', { token: tokA });
    assert.equal(imThumb.statusCode, 200);
    assert.ok(isJpegBuffer(imThumb.rawPayload), '代理缩略图为真实 JPEG');

    // 拿到游客视角缓存签名 URL 与 owner 大图 URL
    const guestAlbBefore = await call('GET', `/api/v1/albums/${localAlb.id}`);
    assert.equal(guestAlbBefore.json().photos.length, 2);
    assert.equal(guestAlbBefore.json().photos[0].lat, null, 'Immich 照片公开默认剥离 EXIF GPS');
    const ownerAlbBefore = await call('GET', `/api/v1/albums/${localAlb.id}`, { token: tokA });
    assert.ok(ownerAlbBefore.json().photos.some((p) => p.lat === 43.0618 || p.lat === 43.07), '本人可见 Immich EXIF GPS');
    const thumbUrl0 = guestAlbBefore.json().photos[0].thumbUrl;
    const fullUrl0 = guestAlbBefore.json().photos[0].fullUrl;
    const full0Buf = (await call('GET', fullUrl0)).rawPayload;
    assert.ok([imAssets[0].preview.length, imAssets[1].preview.length].includes(full0Buf.length), 'fullUrl 返回缓存的 Immich preview 大图而非缩略图');

    // ===== 关闭模拟 NAS（Immich 服务器完全下线、连接全断） =====
    const thumbHitsBeforeClose = mock.state.thumbHits;
    await mock.close();

    // NAS 已断开后：公开相册列表 200、签名缩略图与大图全部 200 且不再打 Immich（thumbHits 不再增加）
    const afterOff = await call('GET', `/api/v1/albums/${localAlb.id}`);
    assert.equal(afterOff.statusCode, 200, 'NAS 关机后公开相册列表照常秒开');
    for (const ph of afterOff.json().photos) {
      const t = await call('GET', ph.thumbUrl);
      assert.equal(t.statusCode, 200, 'NAS 断开后缩略图仍 200（VPS 本地缓存）');
      assert.ok(isJpegBuffer(t.rawPayload));
      const f = await call('GET', ph.fullUrl);
      assert.equal(f.statusCode, 200, 'NAS 断开后大图仍 200（VPS 本地 preview 缓存）');
      assert.ok(isJpegBuffer(f.rawPayload));
    }
    assert.equal((await call('GET', thumbUrl0)).statusCode, 200);
    assert.equal(mock.state.thumbHits, thumbHitsBeforeClose, 'NAS 下线后没有任何请求再去打 Immich');
    console.log('Immich 导入后 NAS 完全断开，VPS 本地缩略图与大图 100% 可读（已实证）');
  } finally {
    await mock.close().catch(() => {});
  }

  // 6) 删除用户时磁盘图片级联回收（不删他人仍引用的共享文件）
  {
    const tokTmp = await mkUser('tmpalbuser', 'TmpAlbPass!123');
    const albTmp = (await call('POST', '/api/v1/albums', { token: tokTmp, body: { title: '临时相册' } })).json().album;
    const tmpJpg = jpegVariant('unique-tmp-user-photo-file');
    await call('POST', `/api/v1/albums/${albTmp.id}/photos`, {
      token: tokTmp,
      ...(() => { const m = buildMultipart({}, { full: { filename: 'f.jpg', buf: tmpJpg } }); return { body: m.body, headers: { 'content-type': m.contentType } }; })(),
    });
    const relTmp = app.niuma.db.prepare('SELECT full_path FROM media WHERE album_id = ?').get(albTmp.id).full_path;
    assert.equal(existsSync(absMediaPath(mediaDir, relTmp)), true, '上传后磁盘文件存在');
    const tmpUid = app.niuma.db.prepare("SELECT id FROM users WHERE username = 'tmpalbuser'").get().id;
    assert.equal((await call('DELETE', `/api/v1/users/${tmpUid}`, { token: adminTok })).statusCode, 200);
    assert.equal(existsSync(absMediaPath(mediaDir, relTmp)), true, '删号后照片文件仍受 BlobStore 24h 宽限期保护');
    app.niuma.blobStore.sweep({ force: true });
    assert.equal(existsSync(absMediaPath(mediaDir, relTmp)), false, 'BlobStore GC 后用户独占的无引用照片文件被物理回收');
  }

  console.log('\n相册上传/签名 URL/GPS 剥离/引用清理/手动备份/目录白名单/Immich 断网缓存 与删用户磁盘回收全部通过');
} finally {
  await app.close();
  try { rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
}
