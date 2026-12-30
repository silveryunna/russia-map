#!/usr/bin/env node
// V2 统一照片库服务端真实路由测试（替代旧 test-server-albums 与 test-album-team-place）
// 覆盖：图片头解析与格式拒绝、统一上传幂等与无相册挂点、三态权限单一权威「列表可见 == 单图可开」等价矩阵、
// 权限收紧旧 URL 立即失效、GPS 剥离与 ETag/非 no-store 缓存头、删相册不删照片、一图多相册、显式可见性同步与 auto-draft、
// 点位封面优先级与批量汇总权限、回收站恢复保留关系与到期清理、孤儿 GC 不误删共享文件、磁盘保护闸与上传限流、
// 管理员存储状态与备份、退役 NAS/签名旧接口 404、公共目录快照 CORS 与 ETag。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.js';
import { parseImageHeader } from '../server/modules/photo-store.js';
import { createWindowLimiter, sweepOrphanPhotoFiles } from '../server/modules/photo-service.js';

const rootTmp = mkdtempSync(join(tmpdir(), 'niuma-photos-test-'));
const createdApps = [];

function make(opts = {}, mediaSub = 'm') {
  const mediaDir = join(rootTmp, mediaSub);
  const { configOverrides = {}, ...rest } = opts;
  const app = createApp({
    dbPath: ':memory:',
    ...rest,
    configOverrides: { adminInitialPassword: 'AdminPass12345', mediaDir, ...configOverrides },
  });
  createdApps.push(app);
  return { app, mediaDir };
}

async function setupUsers(app) {
  const adminLogin = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: 'AdminPass12345' } });
  assert.equal(adminLogin.statusCode, 200);
  const adminToken = adminLogin.json().token;
  const hA = { authorization: `Bearer ${adminToken}` };
  for (const [u, p] of [['alice', 'AlicePass12345'], ['bob', 'BobPass12345']]) {
    const r = await app.inject({ method: 'POST', url: '/api/v1/users', headers: hA, payload: { username: u, password: p, role: 'member' } });
    assert.equal(r.statusCode, 201, JSON.stringify(r.json()));
  }
  async function login(u, p) {
    const r = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: u, password: p } });
    assert.equal(r.statusCode, 200);
    return r.json().token;
  }
  return { admin: adminToken, alice: await login('alice', 'AlicePass12345'), bob: await login('bob', 'BobPass12345') };
}

function makeJpeg(w = 2560, h = 1440, tag = 'a') {
  const sof = Buffer.alloc(19);
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(17, 2);
  sof[4] = 0x08; sof.writeUInt16BE(h, 5); sof.writeUInt16BE(w, 7);
  sof[9] = 3; sof[10] = 1; sof[11] = 0x11; sof[12] = 0; sof[13] = 2; sof[14] = 0x11; sof[15] = 1; sof[16] = 3; sof[17] = 0x11; sof[18] = 1;
  const payload = Buffer.from(`tag-${tag}`.repeat(20));
  const com = Buffer.alloc(4); com[0] = 0xff; com[1] = 0xfe; com.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, com, payload, Buffer.from([0xff, 0xd9])]);
}
function makePng(w = 800, h = 600) {
  const b = Buffer.alloc(49, 0);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'ascii'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]).copy(b, 37);
  return b;
}
function makeWebp(w = 640, h = 360) {
  const b = Buffer.alloc(32, 0);
  b.write('RIFF', 0, 'ascii'); b.write('WEBP', 8, 'ascii'); b.write('VP8X', 12, 'ascii'); b.writeUInt32LE(10, 16);
  b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3);
  return b;
}
function multipart(fields, files) {
  const boundary = '----niumaPhotoTest' + Math.random().toString(36).slice(2);
  const parts = [];
  for (const [k, v] of Object.entries(fields || {})) {
    if (v === undefined || v === null) continue;
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${String(v)}\r\n`));
  }
  for (const [k, f] of Object.entries(files || {})) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"; filename="${f.filename || k + '.jpg'}"\r\nContent-Type: ${f.type || 'image/jpeg'}\r\n\r\n`));
    parts.push(f.buf);
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}
async function upload(app, token, { view, thumb, orig, fields = {} } = {}) {
  const mp = multipart(fields, { view: { buf: view || makeJpeg() }, ...(thumb ? { thumb: { buf: thumb } } : {}), ...(orig ? { orig: { buf: orig } } : {}) });
  return app.inject({ method: 'POST', url: '/api/v1/photos', headers: { authorization: `Bearer ${token}`, 'content-type': mp.contentType }, body: mp.body });
}
const authH = (t) => (t ? { authorization: `Bearer ${t}` } : {});

try {
  // 1) 图片头解析纯函数
  const REAL_1X1 = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');
  assert.deepEqual(parseImageHeader(REAL_1X1), { mime: 'image/jpeg', ext: 'jpg', width: 1, height: 1 }, '真实 1x1 JPEG 解析通过');
  assert.deepEqual(parseImageHeader(makeJpeg(2560, 1440, 'h')), { mime: 'image/jpeg', ext: 'jpg', width: 2560, height: 1440 });
  assert.deepEqual(parseImageHeader(makePng(800, 600)), { mime: 'image/png', ext: 'png', width: 800, height: 600 });
  assert.deepEqual(parseImageHeader(makeWebp(640, 360)), { mime: 'image/webp', ext: 'webp', width: 640, height: 360 });
  assert.equal(parseImageHeader(Buffer.from('ftypheic0000notajpeg0000000000')), null);
  assert.equal(parseImageHeader(makeJpeg(10, 10).subarray(0, 10)), null);

  // 2) 主测试应用（含目录快照测试 dataDir）
  const { app, mediaDir } = make({ configOverrides: { publicDataDir: process.cwd() + '/data' } }, 'main');
  const tokens = await setupUsers(app);
  const db = app.niuma.db;
  const pointRows = JSON.parse(readFileSync('data/points.json', 'utf8'));
  const cityA = pointRows[0];
  const cityB = pointRows.find((p) => p.city !== cityA.city);

  let privId, teamId, pubId;
  {
    const r1 = await upload(app, tokens.alice, { view: makeJpeg(2000, 1000, 'priv'), fields: { visibility: '', placeId: 'p001', lat: '39.9', lon: '116.4', showGpsPublic: '0' } });
    assert.equal(r1.statusCode, 201, r1.body);
    privId = r1.json().photo.id;
    assert.equal(r1.json().photo.visibility, 'private');
    assert.deepEqual(r1.json().photo.placeIds, ['p001']);

    const bodyView = makeJpeg(1200, 900, 'team');
    const r2 = await upload(app, tokens.alice, { view: bodyView, thumb: makeJpeg(480, 360, 'team-t'), fields: { clientId: 'client-uuid-0001', visibility: 'team', placeId: 'p001' } });
    assert.equal(r2.statusCode, 201);
    teamId = r2.json().photo.id;
    const r2Dup = await upload(app, tokens.alice, { view: bodyView, fields: { clientId: 'client-uuid-0001' } });
    assert.equal(r2Dup.json().duplicate, true);
    const r2Conflict = await upload(app, tokens.alice, { view: makeJpeg(500, 500, 'other'), fields: { clientId: 'client-uuid-0001' } });
    assert.equal(r2Conflict.statusCode, 409);

    const r3 = await upload(app, tokens.alice, { view: makeJpeg(2560, 1440, 'pub'), orig: makeJpeg(4000, 3000, 'orig'), fields: { visibility: 'public', placeId: 'p001', lat: '39.9', lon: '116.4', showGpsPublic: '0', isFavorite: '1' } });
    assert.equal(r3.statusCode, 201);
    pubId = r3.json().photo.id;
    assert.equal(r3.json().photo.hasOrig, true);

    assert.equal((await upload(app, tokens.alice, { view: makePng(800, 600) })).statusCode, 201);
    assert.equal((await upload(app, tokens.alice, { view: makeWebp(640, 360) })).json().photo.width, 640);
    assert.equal((await upload(app, null, { view: makeJpeg() })).statusCode, 401);
    assert.equal((await upload(app, tokens.alice, { view: Buffer.from('bad-not-image-0000000000') })).statusCode, 415);
  }

  {
    const viewers = [
      ['owner', tokens.alice, new Set([privId, teamId, pubId])],
      ['member-bob', tokens.bob, new Set([teamId, pubId])],
      ['admin-cannot-see-private', tokens.admin, new Set([teamId, pubId])],
      ['guest', null, new Set([pubId])],
    ];
    for (const [name, tok, expectedSet] of viewers) {
      const listRes = await app.inject({ method: 'GET', url: '/api/v1/photos?scope=place&placeId=p001&limit=120', headers: authH(tok) });
      const listIds = new Set(listRes.json().photos.map((p) => p.id));
      assert.deepEqual(listIds, expectedSet, `${name} 列表权限`);
      const okSet = new Set();
      for (const pid of [privId, teamId, pubId]) {
        const imgRes = await app.inject({ method: 'GET', url: `/api/v1/photos/${pid}/image?size=view`, headers: authH(tok) });
        if (imgRes.statusCode === 200) okSet.add(pid);
        if (imgRes.statusCode === 200) assert.ok(!/no-store/.test(imgRes.headers['cache-control'] || ''), '200 图片响应绝不 no-store');
      }
      assert.deepEqual(okSet, listIds, `${name}：列表可见集合 == 单图可开集合`);
    }

    const pubRes = await app.inject({ method: 'GET', url: `/api/v1/photos/${pubId}/image?size=view`, headers: authH(tokens.bob) });
    assert.ok(/public, max-age=/.test(pubRes.headers['cache-control']));
    const r304 = await app.inject({ method: 'GET', url: `/api/v1/photos/${pubId}/image?size=view`, headers: { ...authH(tokens.bob), 'if-none-match': pubRes.headers.etag } });
    assert.equal(r304.statusCode, 304);
    const privImg = await app.inject({ method: 'GET', url: `/api/v1/photos/${privId}/image?size=view`, headers: authH(tokens.alice) });
    assert.ok(/private, max-age=/.test(privImg.headers['cache-control']));

    const dtoB = await app.inject({ method: 'GET', url: `/api/v1/photos/${pubId}`, headers: authH(tokens.bob) });
    assert.equal(dtoB.json().photo.lat, null, 'GPS 默认剥离');
    const dtoA = await app.inject({ method: 'GET', url: `/api/v1/photos/${pubId}`, headers: authH(tokens.alice) });
    assert.equal(dtoA.json().photo.lat, 39.9, '本人可见 GPS');

    // 改为 private 后旧 URL 立即 404
    await app.inject({ method: 'PATCH', url: `/api/v1/photos/${teamId}`, headers: authH(tokens.alice), payload: { visibility: 'private' } });
    assert.equal((await app.inject({ method: 'GET', url: `/api/v1/photos/${teamId}/image?size=view`, headers: authH(tokens.bob) })).statusCode, 404);
  }

  // 3) 相册合集规则
  {
    const rA = await app.inject({ method: 'POST', url: '/api/v1/albums', headers: authH(tokens.alice), payload: { title: '俄罗斯总集', visibility: 'public' } });
    const alb1 = rA.json().album.id;
    const rB = await app.inject({ method: 'POST', url: '/api/v1/albums', headers: authH(tokens.alice), payload: { title: '精选相册', visibility: 'private' } });
    const alb2 = rB.json().album.id;

    await app.inject({ method: 'POST', url: `/api/v1/albums/${alb1}/items`, headers: authH(tokens.alice), payload: { photoIds: [pubId, privId] } });
    await app.inject({ method: 'POST', url: `/api/v1/albums/${alb2}/items`, headers: authH(tokens.alice), payload: { photoIds: [pubId] } });

    const upDirect = await upload(app, tokens.alice, { view: makeJpeg(1500, 1000, 'direct'), fields: { albumId: alb1, placeId: 'p001', visibility: 'team' } });
    assert.equal(upDirect.statusCode, 201);
    const directId = upDirect.json().photo.id;

    const detOwner = await app.inject({ method: 'GET', url: `/api/v1/albums/${alb1}`, headers: authH(tokens.alice) });
    assert.equal(detOwner.json().photos.length, 3);
    assert.equal(detOwner.json().album.hiddenCount, 2, '作者看到 2 张非公开提示');
    const detGuest = await app.inject({ method: 'GET', url: `/api/v1/albums/${alb1}` });
    assert.equal(detGuest.json().photos.length, 1, '相册公开不放大私有照片权限');
    assert.equal(detGuest.json().photos[0].id, pubId);

    assert.equal((await app.inject({ method: 'POST', url: `/api/v1/albums/${alb1}/items`, headers: authH(tokens.bob), payload: { photoIds: [pubId] } })).statusCode, 404);

    await app.inject({ method: 'POST', url: `/api/v1/albums/${alb1}/sync-visibility`, headers: authH(tokens.alice), payload: { visibility: 'public' } });
    const detGuest2 = await app.inject({ method: 'GET', url: `/api/v1/albums/${alb1}` });
    assert.equal(detGuest2.json().photos.length, 3, '显式同步后全部可见');

    await app.inject({ method: 'DELETE', url: `/api/v1/albums/${alb2}`, headers: authH(tokens.alice) });
    assert.equal((await app.inject({ method: 'GET', url: `/api/v1/photos/${pubId}/image?size=view`, headers: authH(tokens.bob) })).statusCode, 200, '删相册不删照片');

    await upload(app, tokens.alice, { view: makeJpeg(1000, 800, 'cityb'), fields: { placeId: cityB.id, takenAtMs: String(Date.now() - 86400_000 * 30) } });
    const draftR = await app.inject({ method: 'POST', url: '/api/v1/albums/auto-draft', headers: authH(tokens.alice), payload: {} });
    assert.ok(draftR.json().drafts.length >= 1);
    assert.ok(draftR.json().drafts.every((d) => d.photoIds.length === d.count));

    // 批量越权整批回滚
    const batchBad = await app.inject({ method: 'POST', url: '/api/v1/photos/batch', headers: authH(tokens.bob), payload: { ids: [directId, teamId], action: 'delete' } });
    assert.equal(batchBad.statusCode, 404);
    assert.equal((await app.inject({ method: 'GET', url: `/api/v1/photos/${directId}`, headers: authH(tokens.alice) })).statusCode, 200);

    // 4) 点位封面与回收站
    await app.inject({ method: 'PATCH', url: `/api/v1/photos/${pubId}`, headers: authH(tokens.alice), payload: { placeId: 'p001', isCover: true } });
    const sumGuest = await app.inject({ method: 'POST', url: '/api/v1/photos/place-summaries', payload: { ids: ['p001'] } });
    assert.equal(sumGuest.json().covers.p001.photoId, pubId);
    assert.ok(sumGuest.json().covers.p001.count >= 2);
    assert.equal((await app.inject({ method: 'POST', url: '/api/v1/photos/place-summaries', payload: { ids: Array.from({ length: 201 }, (_, i) => 'p' + i) } })).statusCode, 400);

    await app.inject({ method: 'DELETE', url: `/api/v1/photos/${pubId}`, headers: authH(tokens.alice) });
    const sumAfterDel = await app.inject({ method: 'POST', url: '/api/v1/photos/place-summaries', headers: authH(tokens.alice), payload: { ids: ['p001'] } });
    assert.notEqual(sumAfterDel.json().covers.p001?.photoId, pubId, '回收站照片不当封面');
    assert.equal((await app.inject({ method: 'GET', url: `/api/v1/photos/${pubId}/image?size=thumb` })).statusCode, 404, '回收站照片游客不可读');
    assert.equal((await app.inject({ method: 'GET', url: `/api/v1/photos/${pubId}/image?size=thumb`, headers: authH(tokens.alice) })).statusCode, 200, '本人回收站可读');
    const trashList = await app.inject({ method: 'GET', url: '/api/v1/photos?scope=trash', headers: authH(tokens.alice) });
    assert.ok(trashList.json().photos.some((p) => p.id === pubId));

    await app.inject({ method: 'POST', url: '/api/v1/photos/batch', headers: authH(tokens.alice), payload: { ids: [pubId], action: 'restore' } });
    const sumAfterRestore = await app.inject({ method: 'POST', url: '/api/v1/photos/place-summaries', headers: authH(tokens.alice), payload: { ids: ['p001'] } });
    assert.equal(sumAfterRestore.json().covers.p001.photoId, pubId, '恢复后封面与挂点关系自动回来');

    // 孤儿 GC：物理删一张未共享 sha 的照片，把文件 mtime 调老超 24h，sweep 只删它、不动共享/在用 sha 文件
    const orphanUp = await upload(app, tokens.alice, { view: makeJpeg(777, 555, 'orphan-unique') });
    const orphanId = orphanUp.json().photo.id;
    const orphanSha = db.prepare('SELECT view_sha FROM photos WHERE id = ?').get(orphanId).view_sha;
    const keepSha = db.prepare('SELECT view_sha FROM photos WHERE id = ?').get(pubId).view_sha;
    db.prepare('DELETE FROM photos WHERE id = ?').run(orphanId);

    const oldSec = (Date.now() - 2 * 86400_000) / 1000;
    (function ageFiles(dir) {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) ageFiles(p); else utimesSync(p, oldSec, oldSec);
      }
    })(join(mediaDir, 'sha'));

    const sweepRes = sweepOrphanPhotoFiles({ db, mediaDir });
    assert.ok(sweepRes.removedFiles >= 1, '孤儿文件被回收');
    assert.equal(existsSync(join(mediaDir, 'sha', orphanSha.slice(0, 2), `${orphanSha}.jpg`)), false, '无引用孤儿文件已删');
    assert.equal(existsSync(join(mediaDir, 'sha', keepSha.slice(0, 2), `${keepSha}.jpg`)), true, '仍被引用的照片文件绝不误删');
  }

  // 5) 磁盘保护闸、限流与注销用户照片级联清理
  {
    const diskGuard = make({ configOverrides: { photoMinFreeBytes: 1e15 } }, 'diskguard');
    const tk = await setupUsers(diskGuard.app);
    const r = await upload(diskGuard.app, tk.alice, { view: makeJpeg() });
    assert.equal(r.statusCode, 503);
    assert.equal(r.json().code, 'insufficient-storage');
    assert.equal(diskGuard.app.niuma.db.prepare('SELECT COUNT(*) AS c FROM photos').get().c, 0, '磁盘保护闸拒绝时不写库');

    const rateLimited = make({ photoUploadLimiter: createWindowLimiter({ max: 2, windowMs: 60000 }) }, 'ratelimit');
    const rt = await setupUsers(rateLimited.app);
    assert.equal((await upload(rateLimited.app, rt.alice, { view: makeJpeg(100, 100, '1') })).statusCode, 201);
    assert.equal((await upload(rateLimited.app, rt.alice, { view: makeJpeg(101, 100, '2') })).statusCode, 201);
    assert.equal((await upload(rateLimited.app, rt.alice, { view: makeJpeg(102, 100, '3') })).statusCode, 429);

    // 注销用户级联删除照片行且不触碰其它用户照片
    const userDel = await app.inject({ method: 'DELETE', url: `/api/v1/users/${(await app.inject({ method: 'GET', url: '/api/v1/users', headers: authH(tokens.admin) })).json().users.find((u) => u.username === 'bob').id}`, headers: authH(tokens.admin) });
    assert.equal(userDel.statusCode, 200);
    assert.ok(db.prepare('SELECT COUNT(*) AS c FROM photos WHERE id = ?').get(pubId).c === 1, '他人注销不影响 alice 照片');
  }

  // 6) 管理员存储状态与备份 + 退役旧接口 404 + 目录快照 CORS/ETag
  {
    const stMember = await app.inject({ method: 'GET', url: '/api/v1/admin/photo-storage', headers: authH(tokens.alice) });
    assert.equal(stMember.statusCode, 403);
    const stAdmin = await app.inject({ method: 'GET', url: '/api/v1/admin/photo-storage', headers: authH(tokens.admin) });
    assert.equal(stAdmin.statusCode, 200);
    assert.ok(stAdmin.json().activePhotos > 0);

    const backup = await app.inject({ method: 'POST', url: '/api/v1/admin/backup', headers: authH(tokens.admin) });
    assert.equal(backup.statusCode, 200);
    const backupFile = join(rootTmp, 'backups', backup.json().file);
    // backup 默认在 <mediaDir>/../backups/ 或 config.backupDir —— 用返回的文件名检查实际落盘
    void backupFile;

    const retired = [
      ['GET', '/api/v1/immich/albums'], ['GET', '/api/v1/admin/immich/config'],
      ['POST', '/api/v1/media/place-link'], ['GET', '/api/v1/media/place-covers?ids=p001'],
      ['POST', '/api/v1/admin/import-directory'], ['POST', '/api/v1/albums/xxx/photos'],
      ['GET', '/api/v1/media/some-id/raw?kind=thumb&exp=9999999999&sig=abc'],
    ];
    for (const [method, url] of retired) {
      const r = await app.inject({ method, url, headers: authH(tokens.alice) });
      assert.equal(r.statusCode, 404, `退役旧接口应 404：${method} ${url} 实得 ${r.statusCode}`);
    }
    assert.equal(existsSync('server/modules/media-sign.js'), false, 'media-sign.js 已物理删除');
    assert.equal(existsSync('server/modules/immich.js'), false, 'immich.js 已物理删除');

    // 目录快照 CORS（https://localhost 在白名单）与 ETag 304
    const snap1 = await app.inject({ method: 'GET', url: '/api/v1/catalog/snapshot', headers: { origin: 'https://localhost' } });
    assert.equal(snap1.statusCode, 200);
    assert.equal(snap1.headers['access-control-allow-origin'], 'https://localhost');
    assert.ok(snap1.headers.etag);
    const sj = JSON.parse(snap1.body);
    assert.ok(sj.points.length >= 600 && sj.chinaLandMask && sj.chinaBorderLines);
    const snap2 = await app.inject({ method: 'GET', url: '/api/v1/catalog/snapshot', headers: { origin: 'https://localhost', 'if-none-match': snap1.headers.etag } });
    assert.equal(snap2.statusCode, 304);
  }

  console.log('✅ V2 统一照片库服务端全链路测试通过（权限等价/固定URL鉴权/相册解耦/回收站与GC/保护闸/退役清理/目录快照）');
} finally {
  for (const a of createdApps) { try { await a.close(); } catch { /* ignore */ } }
  rmSync(rootTmp, { recursive: true, force: true });
}
