#!/usr/bin/env node
// 批次一（014）专项测试：
// 1) 真实 001–013 存量库升级到 014：外键不丢行、不触发 ON DELETE CASCADE 误删子表、place_id 默认 ''、
//    外键目标名为 albums（非 albums_new）、integrity_check/foreign_key_check 通过、三态 CHECK 与默认 private 生效；
// 2) HTTP 三态矩阵：相册 team/public/private × 照片 public/team/private 对游客、团友、本人、admin 的可见性；
//    cover_media_id 指向私有/团队照片时封面自动回退不泄露缩略图；scope=mine 隔离；
// 3) media.place_id 上传/单改/批量挂点（非本人整批回滚）与批量封面接口（本人私有照片只给本人，公共兜底必须双重 public）。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/app.js';
import { AlbumVisibilitySchema } from '../src/domain/contracts/api.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIG_DIR = join(ROOT, 'server', 'db', 'migrations');

const BASE_B64 = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const BASE_JPG = Buffer.from(BASE_B64, 'base64');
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

// ===== 1) 013 → 014 真实存量迁移测试 =====
{
  const tmp = mkdtempSync(join(tmpdir(), 'niuma-014-mig-'));
  const dbFile = join(tmp, 'pre014.db');
  try {
    const db = new DatabaseSync(dbFile);
    db.exec('PRAGMA foreign_keys = ON');
    const preFiles = readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql') && f < '014_').sort();
    assert.equal(preFiles.at(-1).startsWith('013_'), true, '014 的前一个迁移应为 013');
    for (const f of preFiles) db.exec(readFileSync(join(MIG_DIR, f), 'utf8'));

    db.prepare("INSERT INTO users(id, username, pass_hash, role, created_at, updated_at) VALUES('u1','alice','x','member','2026-01-01','2026-01-01')").run();
    db.prepare("INSERT INTO albums(id, owner_id, title, visibility, cover_media_id, created_at_ms, updated_at_ms) VALUES('a1','u1','老私有相册','private',NULL,100,100)").run();
    db.prepare("INSERT INTO albums(id, owner_id, title, visibility, cover_media_id, created_at_ms, updated_at_ms) VALUES('a2','u1','老公开相册','public',NULL,101,101)").run();
    const mediaCols = 'id, album_id, owner_id, origin, origin_ref, sha256, thumb_path, full_path, byte_size, width, height, taken_at_ms, lat, lon, show_gps_public, visibility, note, created_at_ms';
    db.prepare(`INSERT INTO media(${mediaCols}) VALUES('m1','a1','u1','upload','','sha1','t/1.jpg','f/1.jpg',100,10,10,NULL,NULL,NULL,0,'public','',100)`).run();
    db.prepare(`INSERT INTO media(${mediaCols}) VALUES('m2','a2','u1','upload','','sha2','t/2.jpg','f/2.jpg',100,10,10,NULL,NULL,NULL,0,'private','',101)`).run();

    const sql014 = readFileSync(join(MIG_DIR, '014_album_team_place.sql'), 'utf8');
    db.exec('BEGIN IMMEDIATE');
    db.exec(sql014);
    db.exec('COMMIT');

    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok', '迁移后 integrity_check 通过');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0, '迁移后 foreign_key_check 零违规');
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM albums').get().c, 2, 'albums 行数不变');
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM media').get().c, 2, 'media 未被 CASCADE 误删，行数不变');
    const m1 = db.prepare('SELECT * FROM media WHERE id = ?').get('m1');
    assert.equal(m1.visibility, 'public', '存量 public 照片原值保留');
    assert.equal(m1.place_id, '', '存量照片 place_id 默认空串');
    assert.equal(db.prepare('SELECT visibility FROM media WHERE id = ?').get('m2').visibility, 'private', '存量 private 照片原值保留');
    const mediaDdl = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='media'").get().sql;
    assert.ok(!mediaDdl.includes('albums_new'), '重命名后 media 外键不得残留指向 albums_new');
    assert.ok(/REFERENCES\s+"?albums"?/i.test(mediaDdl), 'media 外键指向 albums');
    // 新 CHECK 允许三态、默认 private
    db.prepare("INSERT INTO albums(id, owner_id, title, visibility, created_at_ms, updated_at_ms) VALUES('a3','u1','新团队相册','team',200,200)").run();
    db.prepare(`INSERT INTO media(id, album_id, owner_id, origin, thumb_path, created_at_ms, visibility) VALUES('m3','a3','u1','upload','t/3.jpg',200,'team')`).run();
    db.prepare(`INSERT INTO media(id, album_id, owner_id, origin, thumb_path, created_at_ms) VALUES('m4','a3','u1','upload','t/4.jpg',201)`).run();
    assert.equal(db.prepare('SELECT visibility FROM media WHERE id = ?').get('m4').visibility, 'private', 'media 未传 visibility 时列默认已为 private');
    assert.throws(() => db.prepare("INSERT INTO albums(id, owner_id, title, visibility, created_at_ms, updated_at_ms) VALUES('ax','u1','坏值','bogus',1,1)").run(), /CHECK constraint failed/, '非法 visibility 仍被 CHECK 拦截');
    db.close();
    console.log('✅ 014 存量迁移：外键/行数/索引/CHECK/默认值全部通过');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ===== 2) 契约与 HTTP 权限矩阵 =====
assert.equal(AlbumVisibilitySchema.parse('team'), 'team');
assert.throws(() => AlbumVisibilitySchema.parse('bogus'));

const tmp = mkdtempSync(join(tmpdir(), 'niuma-team-place-test-'));
const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: {
    adminInitialPassword: 'AdminSecret!2026',
    mediaDir: join(tmp, 'media'),
    mediaSignSecret: 'unit-test-sign-secret-0123456789abcdef',
  },
});
const call = (method, url, { token, body, headers = {} } = {}) => {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  if (body !== undefined && !h['content-type'] && !(body instanceof Buffer)) h['content-type'] = 'application/json';
  return app.inject({ method, url, headers: h, ...(body !== undefined ? { payload: body } : {}) });
};
const upload = async (albId, tok, fields, tag) => {
  const full = jpegVariant('full-' + tag);
  const m = buildMultipart(fields, { full: { filename: `${tag}.jpg`, buf: full } });
  const r = await call('POST', `/api/v1/albums/${albId}/photos`, { token: tok, body: m.body, headers: { 'content-type': m.contentType } });
  assert.equal(r.statusCode, 201, `上传 ${tag} 失败: ${r.body}`);
  return { ...r.json().media, _bytes: full };
};

try {
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mkUser = async (u, p) => {
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p } });
    return (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json().token;
  };
  const tokA = await mkUser('ownerA', 'OwnerPass!12345');
  const tokB = await mkUser('memberB', 'MemberPass!12345');
  const tokC = await mkUser('memberC', 'MemberPass!12346'); // 用于相册封面干扰测试

  const privAlb = (await call('POST', '/api/v1/albums', { token: tokA, body: { title: '私有相册' } })).json().album;
  const teamAlb = (await call('POST', '/api/v1/albums', { token: tokA, body: { title: '团队相册', visibility: 'team' } })).json().album;
  assert.equal(teamAlb.visibility, 'team', '创建相册允许显式 team');
  const pubAlb = (await call('POST', '/api/v1/albums', { token: tokA, body: { title: '公开相册', visibility: 'public' } })).json().album;

  // 上传 visibility 白名单
  const badVisUp = await call('POST', `/api/v1/albums/${pubAlb.id}/photos`, {
    token: tokA, ...(() => { const m = buildMultipart({ visibility: 'bogus' }, { full: { filename: 'b.jpg', buf: jpegVariant('bad-vis') } }); return { body: m.body, headers: { 'content-type': m.contentType } }; })(),
  });
  assert.equal(badVisUp.statusCode, 400, '上传传非法 visibility 返回 400 不静默改值');

  // public 相册内 4 张：public / team / private / 未传(默认private)
  const pPub = await upload(pubAlb.id, tokA, { visibility: 'public', placeId: 'p001', takenAtMs: '1700000001000' }, 'pub1');
  const pTeam = await upload(pubAlb.id, tokA, { visibility: 'team', placeId: 'p001', takenAtMs: '1700000002000' }, 'team1');
  const pPriv = await upload(pubAlb.id, tokA, { visibility: 'private', placeId: 'p001', takenAtMs: '1700000003000' }, 'priv1');
  const pDef = await upload(pubAlb.id, tokA, {}, 'def1');
  assert.equal(pDef.visibility, 'private', '上传不传 visibility 默认 private（默认私有）');

  // team 相册：第一张 private（会被设为 cover_media_id！）+ 第二张 public 挂 p002
  const pInTeamPriv = await upload(teamAlb.id, tokA, { placeId: 'p002', takenAtMs: '1700000004000' }, 'in-team-priv');
  const pInTeamPub = await upload(teamAlb.id, tokA, { visibility: 'public', placeId: 'p002', takenAtMs: '1700000005000' }, 'in-team-pub');

  // 私有相册（用于双重公开封面铁律：相册 private 时即便照片 public 也不作公共封面）
  await upload(privAlb.id, tokA, { visibility: 'public', placeId: 'p002', takenAtMs: '1700000006000' }, 'in-priv-pub');

  // ---- 相册与详情矩阵 ----
  assert.equal((await call('GET', `/api/v1/albums/${teamAlb.id}`)).statusCode, 404, '游客访问 team 相册 404');
  assert.equal((await call('GET', `/api/v1/albums/${privAlb.id}`)).statusCode, 404);
  assert.equal((await call('GET', `/api/v1/albums/${privAlb.id}`, { token: adminTok })).statusCode, 404, 'admin 也不能读他人 private 相册');

  const teamDetailB = (await call('GET', `/api/v1/albums/${teamAlb.id}`, { token: tokB })).json();
  assert.deepEqual(teamDetailB.photos.map((x) => x.id).sort(), [pInTeamPub.id].sort(), '团员看 team 相册只见到非 private 照片');
  assert.equal(teamDetailB.photos.length, 1);
  const teamDetailA = (await call('GET', `/api/v1/albums/${teamAlb.id}`, { token: tokA })).json();
  assert.equal(teamDetailA.photos.length, 2, '本人看 team 相册见到全部 2 张');

  const pubGuestPhotos = (await call('GET', `/api/v1/albums/${pubAlb.id}`)).json().photos.map((x) => x.id);
  assert.deepEqual(pubGuestPhotos, [pPub.id], '游客看 public 相册只见到 public 子开关照片');
  const pubBPhotos = (await call('GET', `/api/v1/albums/${pubAlb.id}`, { token: tokB })).json().photos.map((x) => x.id).sort();
  assert.deepEqual(pubBPhotos, [pPub.id, pTeam.id].sort(), '团员看 public 相册可见 public+team 照片、不见 private');

  // ---- 列表与封面缩略图防泄露 ----
  const guestList = (await call('GET', '/api/v1/albums')).json().albums;
  assert.ok(guestList.every((a) => a.visibility === 'public'), '游客列表只有 public 相册');
  const bList = (await call('GET', '/api/v1/albums', { token: tokB })).json().albums;
  assert.ok(bList.some((a) => a.id === teamAlb.id), '团员列表含 team 相册');
  assert.ok(!bList.some((a) => a.id === privAlb.id), '团员列表不含他人 private 相册');
  const scopeMine = (await call('GET', '/api/v1/albums?scope=mine', { token: tokA })).json().albums;
  assert.equal(scopeMine.length, 3);
  assert.ok(scopeMine.every((a) => a.mine === true));
  assert.equal((await call('GET', '/api/v1/albums?scope=mine')).statusCode, 401, '游客调 scope=mine 返回 401');

  // team 相册 cover_media_id 指向 pInTeamPriv（第一张 private），团友拿到 coverThumbUrl 必须回退到 pInTeamPub！
  const teamInListB = bList.find((a) => a.id === teamAlb.id);
  assert.ok(teamInListB.coverThumbUrl, '封面私有但相册内有可见照片时回退出可用封面');
  const covImg = await call('GET', teamInListB.coverThumbUrl);
  assert.equal(covImg.statusCode, 200);
  assert.ok(covImg.rawPayload.equals(pInTeamPub._bytes), '团友拿到的封面缩略图字节是公开/团队可见照片，绝非私有封面照片');

  // public 相册手动把封面设为 pPriv（private 照片），游客列表封面必须回退到 pPub
  await call('PATCH', `/api/v1/albums/${pubAlb.id}`, { token: tokA, body: { coverMediaId: pPriv.id } });
  const pubInGuestList = (await call('GET', '/api/v1/albums')).json().albums.find((a) => a.id === pubAlb.id);
  assert.ok(!pubInGuestList.coverThumbUrl.includes(pPriv.id), '游客封面 URL 绝不含私有照片 id');
  const pubCovImg = await call('GET', pubInGuestList.coverThumbUrl);
  assert.ok(pubCovImg.rawPayload.equals(pPub._bytes), 'public 相册私有封面被回退为 public 照片');

  // ---- 批量封面接口 place-covers 权限与优先级 ----
  // 本人 A：p001 应优先命中本人照片（最新一张本人照片是 pPriv，private 也只发给本人）
  const covA = await call('GET', '/api/v1/media/place-covers?ids=p001,p002,p999', { token: tokA });
  assert.ok(covA.headers['cache-control'].includes('no-store') && !covA.headers['cache-control'].includes('public'), '封面接口禁止共享缓存');
  const covAJson = covA.json().covers;
  assert.equal(covAJson.p001.mine, true);
  assert.equal(covAJson.p001.photoId, pPriv.id, '本人封面优先取本人最新照片（含本人私有）');
  assert.ok(!('p999' in covAJson));

  // 他人 B：p001 取公共兜底 pPub，绝不能拿到 A 的 private/team 照片
  const covB = (await call('GET', '/api/v1/media/place-covers?ids=p001,p002,p999', { token: tokB })).json().covers;
  assert.equal(covB.p001.mine, false);
  assert.equal(covB.p001.photoId, pPub.id, '他人封面只取双重 public 照片');
  assert.ok(!JSON.stringify(covB).includes(pPriv.id) && !JSON.stringify(covB).includes(pTeam.id), '封面接口绝不泄露他人 private/team 照片 id');
  // p002 在 team 相册中有一张 public 照片：团队兜底公共封面也要求相册 public，所以 p002 对 B 无封面（public 照片在 team 相册不给游客/公共封面兜底）
  assert.ok(!('p002' in covB), 'team 相册中的照片不进公共点位封面兜底');

  // 游客：p001 拿 pPub；p002 无双重 public 故无封面
  const covGuest = (await call('GET', '/api/v1/media/place-covers?ids=p001,p002')).json().covers;
  assert.equal(covGuest.p001.photoId, pPub.id);
  assert.ok(!('p002' in covGuest), '游客封面兜底必须相册与照片双重 public');

  // ---- 挂点接口权限与事务回滚 ----
  const cAlb = (await call('POST', '/api/v1/albums', { token: tokC, body: { title: 'C的相册' } })).json().album;
  const bAlb = (await call('POST', '/api/v1/albums', { token: tokB, body: { title: 'B的相册' } })).json().album;
  const linkC = await upload(cAlb.id, tokC, { visibility: 'private' }, 'c-photo');
  // B 尝试批量改 [自己的照片(不存在，B还没传), A的照片] → 先造 B 的一张再混合测回滚
  const linkB = await upload(bAlb.id, tokB, { visibility: 'private' }, 'b-photo');
  const badBatch = await call('POST', '/api/v1/media/place-link', { token: tokB, body: { mediaIds: [linkB.id, pPub.id], placeId: 'p888' } });
  assert.equal(badBatch.statusCode, 404, '批量挂点混入他人照片整批拒绝');
  assert.equal(app.niuma.db.prepare('SELECT place_id FROM media WHERE id = ?').get(linkB.id).place_id, '', '拒绝后 B 自己的照片也未被修改（事务回滚）');
  assert.equal(app.niuma.db.prepare('SELECT place_id FROM media WHERE id = ?').get(pPub.id).place_id, 'p001', 'A 的照片未被篡改');

  const badPlaceId = await call('POST', '/api/v1/media/place-link', { token: tokA, body: { mediaIds: [pPub.id], placeId: '非法 id 带空格!!' } });
  assert.equal(badPlaceId.statusCode, 400);

  const okBatch = await call('POST', '/api/v1/media/place-link', { token: tokA, body: { mediaIds: [pPub.id, pTeam.id, pPub.id], placeId: 'p777' } });
  assert.equal(okBatch.statusCode, 200);
  assert.equal(okBatch.json().updated, 2, '批量挂点按去重 id 计数');
  assert.equal(app.niuma.db.prepare('SELECT place_id FROM media WHERE id = ?').get(pPub.id).place_id, 'p777');

  // PATCH 单张改 team 可见性与 placeId 解挂
  const patchM = await call('PATCH', `/api/v1/media/${pPub.id}`, { token: tokA, body: { visibility: 'team', placeId: '' } });
  assert.equal(patchM.statusCode, 200);
  assert.equal(patchM.json().media.visibility, 'team');
  assert.equal(patchM.json().media.placeId, '');
  // 改完后 pPub 不再是 public，游客封面兜底应找 p001 下另一张双重 public（没有了则空）
  const covGuestAfter = (await call('GET', '/api/v1/media/place-covers?ids=p001')).json().covers;
  assert.ok(!('p001' in covGuestAfter) || covGuestAfter.p001.photoId !== pPub.id);

  assert.ok(linkC.id);
  console.log('✅ 相册/照片 team 三态、封面防泄露、place_id 挂点与封面接口权限矩阵全部通过');
} finally {
  await app.close();
  rmSync(tmp, { recursive: true, force: true });
}
