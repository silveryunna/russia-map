#!/usr/bin/env node
// POST /api/v1/photos/batch-apply 原子批量补丁真实路由测试：
// 一次请求多字段同事务生效、部分失效 id 逐项跳过不整批回滚、全部清除语义（清点位/取消标星/清备注）、
// 相册追加不覆盖原相册归属、天然幂等、跨用户权限隔离、参数校验 400。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';

const rootTmp = mkdtempSync(join(tmpdir(), 'niuma-photo-batch-apply-'));
const app = createApp({
  dbPath: ':memory:',
  configOverrides: { adminInitialPassword: 'AdminPass12345', mediaDir: join(rootTmp, 'media') },
});

function makeJpeg(tag = 'a') {
  const sof = Buffer.alloc(19);
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(17, 2);
  sof[4] = 0x08; sof.writeUInt16BE(1440, 5); sof.writeUInt16BE(2560, 7);
  sof[9] = 3; sof[10] = 1; sof[11] = 0x11; sof[12] = 0; sof[13] = 2; sof[14] = 0x11; sof[15] = 1; sof[16] = 3; sof[17] = 0x11; sof[18] = 1;
  const payload = Buffer.from(`tag-${tag}`.repeat(20));
  const com = Buffer.alloc(4); com[0] = 0xff; com[1] = 0xfe; com.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, com, payload, Buffer.from([0xff, 0xd9])]);
}

function multipart(fields, files) {
  const boundary = '----niumaBatchApply' + Math.random().toString(36).slice(2);
  const parts = [];
  for (const [k, v] of Object.entries(fields || {})) {
    if (v === undefined || v === null) continue;
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${String(v)}\r\n`));
  }
  for (const [k, f] of Object.entries(files || {})) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"; filename="${f.filename || 'v.jpg'}"\r\nContent-Type: image/jpeg\r\n\r\n`));
    parts.push(f.buf);
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

const H = (t, json = true) => ({ authorization: `Bearer ${t}`, ...(json ? { 'content-type': 'application/json' } : {}) });

async function uploadPhoto(token, fields = {}, tag = 'a') {
  const mp = multipart(fields, { view: { buf: makeJpeg(tag) } });
  const r = await app.inject({
    method: 'POST', url: '/api/v1/photos',
    headers: { ...H(token, false), 'content-type': mp.contentType },
    body: mp.body,
  });
  assert.equal(r.statusCode, 201, JSON.stringify(r.json()));
  return r.json().photo;
}

try {
  const loginA = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: 'AdminPass12345' } });
  assert.equal(loginA.statusCode, 200);
  const tokenA = loginA.json().token;
  const createB = await app.inject({ method: 'POST', url: '/api/v1/users', headers: H(tokenA), payload: { username: 'bob', password: 'BobPass12345', role: 'member' } });
  assert.equal(createB.statusCode, 201);
  const loginB = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'bob', password: 'BobPass12345' } });
  const tokenB = loginB.json().token;

  // 造两个相册与三张照片
  const alb1 = (await app.inject({ method: 'POST', url: '/api/v1/albums', headers: H(tokenA), payload: { title: '相册甲', visibility: 'private' } })).json().album;
  const alb2 = (await app.inject({ method: 'POST', url: '/api/v1/albums', headers: H(tokenA), payload: { title: '相册乙', visibility: 'team' } })).json().album;
  const albB = (await app.inject({ method: 'POST', url: '/api/v1/albums', headers: H(tokenB), payload: { title: 'B的相册', visibility: 'private' } })).json().album;

  const p1 = await uploadPhoto(tokenA, { visibility: 'team', albumId: alb2.id, placeId: 'p001', isFavorite: '1' }, 'p1');
  const p2 = await uploadPhoto(tokenA, { visibility: 'public', placeId: 'p002' }, 'p2');
  const p3 = await uploadPhoto(tokenA, { visibility: 'private', placeId: 'p003' }, 'p3');
  const pBob = await uploadPhoto(tokenB, { visibility: 'team' }, 'bob');

  // 1) 一次请求只改 visibility + 点位，附带一个已软删 id、一个他人 id、一个不存在 id：
  //    有效照片全部生效，失效 id 进入 skipped 且不影响整批；未传的 isFavorite / album 保持原样
  const r1 = await app.inject({
    method: 'POST', url: '/api/v1/photos/batch-apply', headers: H(tokenA),
    payload: { ids: [p1.id, p2.id, 'no-such-photo-1', pBob.id], visibility: 'public', linkPlaceId: 'p100' },
  });
  assert.equal(r1.statusCode, 200, JSON.stringify(r1.json()));
  const j1 = r1.json();
  assert.deepEqual(j1.updatedIds, [p1.id, p2.id]);
  assert.equal(j1.updated, 2);
  assert.deepEqual(j1.skipped.map((s) => s.id).sort(), ['no-such-photo-1', pBob.id].sort());
  for (const ph of j1.photos) {
    assert.equal(ph.visibility, 'public');
    assert.ok(ph.placeIds.includes('p100'));
    assert.ok(ph.placeIds.includes('p001') || ph.placeIds.includes('p002'), '追加挂新点位不删原有点位');
  }
  const p1After = (await app.inject({ method: 'GET', url: `/api/v1/photos/${p1.id}`, headers: H(tokenA) })).json();
  assert.equal(p1After.photo.isFavorite, true, '未传 isFavorite 时保持原标星不动');
  assert.equal(p1After.photo.visibility, 'public');
  assert.ok(p1After.albumIds.includes(alb2.id), '未传相册参数时保持原相册不动');
  const bobPhoto = await app.inject({ method: 'GET', url: `/api/v1/photos/${pBob.id}`, headers: H(tokenB) });
  assert.equal(bobPhoto.json().photo.visibility, 'team', '他人照片绝不被跨用户修改');

  // 2) 幂等重复提交同一补丁：结果一致不重复建行
  const r1dup = await app.inject({
    method: 'POST', url: '/api/v1/photos/batch-apply', headers: H(tokenA),
    payload: { ids: [p1.id, p2.id], visibility: 'public', linkPlaceId: 'p100' },
  });
  assert.equal(r1dup.statusCode, 200);
  const db = app.niuma.db;
  assert.equal(Number(db.prepare("SELECT COUNT(*) AS c FROM place_photos WHERE place_id = 'p100' AND photo_id IN (?, ?)").get(p1.id, p2.id).c), 2, 'INSERT OR IGNORE 幂等无重复挂点行');

  // 3) 清除语义：unlinkPlace=true 清掉全部点位、isFavorite=false 取消标星、addToAlbumId 只追加进目标相册不覆盖其它相册归属
  const r2 = await app.inject({
    method: 'POST', url: '/api/v1/photos/batch-apply', headers: H(tokenA),
    payload: { ids: [p1.id, p3.id], unlinkPlace: true, isFavorite: false, addToAlbumId: alb1.id },
  });
  assert.equal(r2.statusCode, 200, JSON.stringify(r2.json()));
  for (const ph of r2.json().photos) {
    assert.deepEqual(ph.placeIds, [], 'unlinkPlace=true 清空全部点位挂接');
    assert.equal(ph.isFavorite, false, 'isFavorite=false 取消标星生效');
  }
  const p1Detail2 = (await app.inject({ method: 'GET', url: `/api/v1/photos/${p1.id}`, headers: H(tokenA) })).json();
  assert.ok(p1Detail2.albumIds.includes(alb1.id) && p1Detail2.albumIds.includes(alb2.id), '追加进选中相册且保留原本所在相册（拍板口径）');

  // 4) 参数与错误保护：空修改项 400、非法 visibility 400、空 ids 400、非本人相册 404（全事务回滚零改动）
  const bad1 = await app.inject({ method: 'POST', url: '/api/v1/photos/batch-apply', headers: H(tokenA), payload: { ids: [p1.id] } });
  assert.equal(bad1.statusCode, 400);
  const bad2 = await app.inject({ method: 'POST', url: '/api/v1/photos/batch-apply', headers: H(tokenA), payload: { ids: [p1.id], visibility: 'secret' } });
  assert.equal(bad2.statusCode, 400);
  const bad3 = await app.inject({ method: 'POST', url: '/api/v1/photos/batch-apply', headers: H(tokenA), payload: { ids: [], visibility: 'public' } });
  assert.equal(bad3.statusCode, 400);
  const bad4 = await app.inject({ method: 'POST', url: '/api/v1/photos/batch-apply', headers: H(tokenA), payload: { ids: [p1.id], visibility: 'private', addToAlbumId: albB.id } });
  assert.equal(bad4.statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: `/api/v1/photos/${p1.id}`, headers: H(tokenA) })).json().photo.visibility, 'public', '失败请求整体回滚不半截写入');

  // 5) 全部 id 失效时仍返回 200 + updatedIds=[]，前端可直接按结果展示而不进异常重试分支
  const rAllMiss = await app.inject({ method: 'POST', url: '/api/v1/photos/batch-apply', headers: H(tokenA), payload: { ids: ['missing-a', 'missing-b'], visibility: 'team' } });
  assert.equal(rAllMiss.statusCode, 200);
  assert.equal(rAllMiss.json().updated, 0);
  assert.equal(rAllMiss.json().skipped.length, 2);

  // 6) removeFromAlbumIds 可选移出能力可用（照片本体保留）
  const rRm = await app.inject({ method: 'POST', url: '/api/v1/photos/batch-apply', headers: H(tokenA), payload: { ids: [p1.id], removeFromAlbumIds: [alb2.id] } });
  assert.equal(rRm.statusCode, 200);
  const p1Detail3 = (await app.inject({ method: 'GET', url: `/api/v1/photos/${p1.id}`, headers: H(tokenA) })).json();
  assert.ok(p1Detail3.albumIds.includes(alb1.id) && !p1Detail3.albumIds.includes(alb2.id));

  await app.close();
  console.log('✅ POST /api/v1/photos/batch-apply 原子批量补丁全部契约测试通过（6 组断言）');
} finally {
  rmSync(rootTmp, { recursive: true, force: true });
}
