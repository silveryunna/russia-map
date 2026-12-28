#!/usr/bin/env node
// 帖子可见性矩阵测试（真实 SQL 过滤 + 路由链）：
// 核心红线：private 仅作者本人可读，admin 也不读他人 private 正文；公开实况接口只回 5 个白名单字段。
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: { adminInitialPassword: 'AdminSecret!2026' },
});

const call = (method, url, { token, body } = {}) => {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return app.inject({ method, url, headers, ...(body !== undefined ? { payload: body } : {}) });
};

const idsOf = (res) => res.json().posts.map((p) => p.id);

try {
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mk = async (u, p) => {
    const uRes = await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p, display: u + '-昵称' } });
    assert.equal(uRes.statusCode, 201);
    const lRes = await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } });
    return lRes.json().token;
  };
  const tokA = await mk('usera', 'UseraPass!123');
  const tokB = await mk('userb', 'UserbPass!123');

  const post = async (tok, body) => {
    const r = await call('POST', '/api/v1/posts', { token: tok, body });
    assert.equal(r.statusCode, 201, JSON.stringify(r.json()));
    return r.json().post;
  };

  const aPubMoment = await post(tokA, { kind: 'moment', visibility: 'public', body: 'A的公开实况', pointId: 'p001', rating: { 口味: 4.5, 性价比: 4 } });
  const aPrivMoment = await post(tokA, { kind: 'moment', visibility: 'private', body: 'A的私密秘密实况', pointId: 'p001' });
  const bPubNote = await post(tokB, { kind: 'note', title: 'B公开笔记标题', body: 'B公开笔记正文' });
  const bPrivNote = await post(tokB, { kind: 'note', visibility: 'private', title: 'B私密标题', body: 'B的私密笔记正文' });
  const cPrivMoment = await post(adminTok, { kind: 'moment', visibility: 'private', body: '管理员自己的私密实况', pointId: 'p001' });
  const aPubOtherPoint = await post(tokA, { kind: 'moment', visibility: 'public', body: 'A在别点位的公开实况', pointId: 'p999' });

  const expectIds = (res, expected) => {
    assert.equal(res.statusCode, 200);
    assert.deepEqual(new Set(idsOf(res)), new Set(expected), `实际列表不符: ${idsOf(res)}`);
  };

  // 1) GET /posts 四角色矩阵
  expectIds(await call('GET', '/api/v1/posts'), [aPubMoment.id, bPubNote.id, aPubOtherPoint.id]); // 游客
  expectIds(await call('GET', '/api/v1/posts', { token: tokA }), [aPubMoment.id, aPrivMoment.id, bPubNote.id, aPubOtherPoint.id]); // A
  expectIds(await call('GET', '/api/v1/posts', { token: tokB }), [aPubMoment.id, bPubNote.id, bPrivNote.id, aPubOtherPoint.id]); // B
  // admin 也只看到 public + 自己的 private：绝看不到 A/B 的 private！
  expectIds(await call('GET', '/api/v1/posts', { token: adminTok }), [aPubMoment.id, bPubNote.id, cPrivMoment.id, aPubOtherPoint.id]);

  // 2) 详情可见性：他人 private 一律 404（连 admin 也是 404）
  for (const tok of [undefined, tokB, adminTok]) {
    assert.equal((await call('GET', `/api/v1/posts/${aPrivMoment.id}`, { token: tok })).statusCode, 404);
  }
  assert.equal((await call('GET', `/api/v1/posts/${aPrivMoment.id}`, { token: tokA })).statusCode, 200);

  // 3) 修改仅限本人
  assert.equal((await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: tokB, body: { body: '篡改' } })).statusCode, 404);
  assert.equal((await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: adminTok, body: { body: 'admin篡改' } })).statusCode, 404);
  const patched = await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: tokA, body: { visibility: 'private', title: '转私密' } });
  assert.equal(patched.statusCode, 200);
  assert.equal(patched.json().post.visibility, 'private');
  // 改为 private 后游客与 B 立刻不可见
  expectIds(await call('GET', '/api/v1/posts'), [bPubNote.id, aPubOtherPoint.id]);
  // 校验合并后契约：moment body 不能为空；note 有标题时可清空 body
  assert.equal((await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: tokA, body: { body: '' } })).statusCode, 400);
  assert.equal((await call('PATCH', `/api/v1/posts/${bPubNote.id}`, { token: tokB, body: { body: '' } })).statusCode, 200);

  // 恢复 aPubMoment 为 public 供后续公开接口断言
  assert.equal((await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: tokA, body: { visibility: 'public' } })).statusCode, 200);

  // 4) 参数过滤：mine / kind / pointId / 参数白名单防 SQL 注入
  const mineA = await call('GET', '/api/v1/posts?mine=1', { token: tokA });
  assert.ok(mineA.json().posts.every((p) => p.author === 'usera-昵称' && 'ownerId' in p));
  assert.ok(idsOf(mineA).includes(aPrivMoment.id));
  assert.equal((await call('GET', '/api/v1/posts?mine=1')).statusCode, 401);
  const kindNote = await call('GET', '/api/v1/posts?kind=note');
  assert.deepEqual(idsOf(kindNote), [bPubNote.id]);
  assert.equal((await call('GET', `/api/v1/posts?pointId=${encodeURIComponent("' OR 1=1 --")}`)).json().posts.length, 0);

  // 5) 免登录公开实况接口：只回 public moment、按 pointId 过滤、严格 5 字段白名单
  const pub1 = await call('GET', '/api/v1/public/moments?pointId=p001');
  assert.equal(pub1.statusCode, 200);
  assert.equal(pub1.headers['cache-control'], 'no-store');
  assert.deepEqual(pub1.json().moments.map((m) => m.id), [aPubMoment.id]); // 不含 aPrivMoment、不含 note、不含 p999、不含 admin private
  for (const m of pub1.json().moments) {
    assert.deepEqual(Object.keys(m).sort(), ['author', 'body', 'createdAt', 'id', 'rating']);
  }
  assert.equal(pub1.json().moments[0].author, 'usera-昵称');
  assert.deepEqual(pub1.json().moments[0].rating, { 口味: 4.5, 性价比: 4 });
  const allPublicRaw = JSON.stringify((await call('GET', '/api/v1/public/moments')).json());
  assert.ok(!allPublicRaw.includes('秘密') && !allPublicRaw.includes('B的私密笔记正文'));
  assert.ok(!allPublicRaw.includes('ownerId') && !allPublicRaw.includes('visibility'));

  // 6) 删除：他人不可删，本人可删，admin 可删除处置但绝不读取 private 正文
  assert.equal((await call('DELETE', `/api/v1/posts/${bPubNote.id}`, { token: tokA })).statusCode, 404);
  assert.equal((await call('DELETE', `/api/v1/posts/${bPubNote.id}`, { token: tokB })).statusCode, 200);
  assert.equal((await call('DELETE', `/api/v1/posts/${aPrivMoment.id}`, { token: adminTok })).statusCode, 200); // admin 处置删除 private
  assert.equal((await call('GET', `/api/v1/posts/${aPrivMoment.id}`, { token: tokA })).statusCode, 404); // 已真删

  // 7) 删除用户级联清理其 posts 与 sessions
  const tmp = await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'tmpuser', password: 'TmpPass!12345' } });
  const tmpId = tmp.json().user.id;
  const tmpTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'tmpuser', password: 'TmpPass!12345' } })).json().token;
  await post(tmpTok, { kind: 'moment', body: '临时用户帖子' });
  assert.equal((await call('DELETE', `/api/v1/users/${tmpId}`, { token: adminTok })).statusCode, 200);
  assert.equal((await call('GET', '/api/v1/auth/me', { token: tmpTok })).statusCode, 401);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM posts WHERE owner_id = ?').get(tmpId).c, 0);

  console.log('帖子可见性矩阵 / 公开实况白名单 / 级联删除测试通过');
} finally {
  await app.close();
}
