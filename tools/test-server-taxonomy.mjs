#!/usr/bin/env node
// 分类双层覆盖服务端路由契约测试（真实 Fastify app.inject + node:sqlite 内存库 + 005 迁移）：
// 覆盖：公共层游客可读、写仅管理员；baseRevision 乐观锁冲突 409 零写入；个人层强制登录、owner_id 严格隔离、
// 不同成员同点位分类互不覆盖、删号 ON DELETE CASCADE 清理个人覆盖。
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

try {
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mkUser = async (u, p) => {
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p } });
    return (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json().token;
  };
  const tokA = await mkUser('taxusera', 'TaxPassA!123');
  const tokB = await mkUser('taxuserb', 'TaxPassB!123');

  // 1) 公共覆盖：初始公开可读（游客无需登录），初始 revision=0
  const g0 = await call('GET', '/api/v1/catalog/taxonomy-overrides');
  assert.equal(g0.statusCode, 200);
  assert.equal(g0.json().revision, 0);
  assert.deepEqual(g0.json().overrides, {});

  // 2) 写公共层权限闸：游客 401、普通成员 403
  assert.equal((await call('PUT', '/api/v1/admin/catalog/taxonomy-overrides', { body: { overrides: {}, baseRevision: 0 } })).statusCode, 401);
  assert.equal((await call('PUT', '/api/v1/admin/catalog/taxonomy-overrides', { token: tokA, body: { overrides: {}, baseRevision: 0 } })).statusCode, 403);

  // 3) 非法分类校验 400 且零写入
  const bad = await call('PUT', '/api/v1/admin/catalog/taxonomy-overrides', { token: adminTok, body: { overrides: { p001: { categoryId: 'bad.type', facets: [] } }, baseRevision: 0 } });
  assert.equal(bad.statusCode, 400);
  assert.equal((await call('GET', '/api/v1/catalog/taxonomy-overrides')).json().revision, 0);

  // 4) 管理员发布公共覆盖 → 游客立即可读；旧 baseRevision 写入 409 且原值不被覆盖
  const pubDraft = { p029: { categoryId: 'food.dining', facets: ['feature.free'] } };
  const p1 = await call('PUT', '/api/v1/admin/catalog/taxonomy-overrides', { token: adminTok, body: { overrides: pubDraft, baseRevision: 0 } });
  assert.equal(p1.statusCode, 200);
  assert.equal(p1.json().revision, 1);
  const g1 = await call('GET', '/api/v1/catalog/taxonomy-overrides');
  assert.equal(g1.json().overrides.p029.categoryId, 'food.dining');
  assert.deepEqual(g1.json().overrides.p029.facets, ['feature.free']);

  const stale = await call('PUT', '/api/v1/admin/catalog/taxonomy-overrides', { token: adminTok, body: { overrides: { p029: { categoryId: 'stay.lodging', facets: [] } }, baseRevision: 0 } });
  assert.equal(stale.statusCode, 409);
  assert.equal(stale.json().code, 'revision-conflict');
  assert.equal(stale.json().overrides.p029.categoryId, 'food.dining', '409 响应携带当前服务端版本供前端刷新');
  assert.equal((await call('GET', '/api/v1/catalog/taxonomy-overrides')).json().overrides.p029.categoryId, 'food.dining');

  // 5) 个人覆盖：未登录 401；A 写入后 B 不可见；同点位各自隔离
  assert.equal((await call('GET', '/api/v1/me/taxonomy-overrides')).statusCode, 401);
  assert.equal((await call('PUT', '/api/v1/me/taxonomy-overrides', { body: { drafts: {}, baseRevision: 0 } })).statusCode, 401);

  const pa1 = await call('PUT', '/api/v1/me/taxonomy-overrides', { token: tokA, body: { drafts: { p029: { categoryId: 'culture.museum', facets: [] } }, baseRevision: 0 } });
  assert.equal(pa1.statusCode, 200);
  assert.equal(pa1.json().revision, 1);

  const gb = await call('GET', '/api/v1/me/taxonomy-overrides', { token: tokB });
  assert.deepEqual(gb.json().drafts, {}, '成员 B 读不到成员 A 的个人分类覆盖');
  assert.equal(gb.json().revision, 0);

  await call('PUT', '/api/v1/me/taxonomy-overrides', { token: tokB, body: { drafts: { p029: { categoryId: 'stay.lodging', facets: [] } }, baseRevision: 0 } });
  assert.equal((await call('GET', '/api/v1/me/taxonomy-overrides', { token: tokA })).json().drafts.p029.categoryId, 'culture.museum', 'B 改同点位不影响 A');
  assert.equal((await call('GET', '/api/v1/me/taxonomy-overrides', { token: tokB })).json().drafts.p029.categoryId, 'stay.lodging');

  // 6) 个人层 baseRevision 冲突 409 零写入；整表置空可删除已同步条目
  const pc = await call('PUT', '/api/v1/me/taxonomy-overrides', { token: tokA, body: { drafts: { p029: { categoryId: 'nature.park', facets: [] } }, baseRevision: 0 } });
  assert.equal(pc.statusCode, 409);
  assert.equal((await call('GET', '/api/v1/me/taxonomy-overrides', { token: tokA })).json().drafts.p029.categoryId, 'culture.museum');
  const clearA = await call('PUT', '/api/v1/me/taxonomy-overrides', { token: tokA, body: { drafts: {}, baseRevision: 1 } });
  assert.equal(clearA.statusCode, 200);
  assert.deepEqual((await call('GET', '/api/v1/me/taxonomy-overrides', { token: tokA })).json().drafts, {});

  // 7) 删号级联清理个人覆盖行（公共表不受个人删号影响）
  const userBRow = app.niuma.db.prepare('SELECT id FROM users WHERE username = ?').get('taxuserb');
  assert.ok(userBRow);
  const del = await call('DELETE', `/api/v1/users/${userBRow.id}`, { token: adminTok });
  assert.equal(del.statusCode, 200);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM member_taxonomy_overrides WHERE owner_id = ?').get(userBRow.id).c, 0, '删除用户后其个人覆盖行级联清除');

  console.log('分类双层覆盖服务端路由契约测试通过');
} finally {
  await app.close();
}
