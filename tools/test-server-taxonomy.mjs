#!/usr/bin/env node
// 分类服务端路由契约测试（P2.3 公共分类 Git 单源版）：
//  - 在线公共覆盖读/写接口（/api/v1/catalog/taxonomy-overrides 与 /api/v1/admin/catalog/taxonomy-overrides）已退役：任何身份一律 404，
//    且数据库 catalog_category_overrides 表保持零写入（公共分类只走 Git data/category-overrides.json → build:data → publish）；
//  - 个人偏好层：强制登录、owner_id 严格隔离、同点位各成员互不覆盖、baseRevision 409 零写入、PUT 兼容壳同写 sync_ops、删号级联清理。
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

  // 1) 在线公共覆盖接口彻底退役：游客 / 普通成员 / 管理员 GET 与 PUT 全部 404，绝不写公共表
  for (const tok of [undefined, tokA, adminTok]) {
    assert.equal((await call('GET', '/api/v1/catalog/taxonomy-overrides', { token: tok })).statusCode, 404, '在线公共覆盖 GET 已退役 404');
    assert.equal((await call('PUT', '/api/v1/admin/catalog/taxonomy-overrides', {
      token: tok, body: { overrides: { p029: { categoryId: 'food.dining', facets: ['feature.free'] } }, baseRevision: 0 },
    })).statusCode, 404, '在线公共覆盖 PUT 已退役 404（含 admin 也不能直写）');
  }
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM catalog_category_overrides').get().c, 0, '在线公共覆盖表保持零写入');
  assert.equal(app.niuma.db.prepare('SELECT revision FROM catalog_taxonomy_state WHERE id=1').get().revision, 0);

  // 2) 个人覆盖：未登录 401；A 写入后 B 不可见；同点位各自隔离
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

  // 3) 个人层 baseRevision 冲突 409 零写入；整表置空可删除已同步条目；写同一 sync_ops 流水
  const pc = await call('PUT', '/api/v1/me/taxonomy-overrides', { token: tokA, body: { drafts: { p029: { categoryId: 'nature.park', facets: [] } }, baseRevision: 0 } });
  assert.equal(pc.statusCode, 409);
  assert.equal((await call('GET', '/api/v1/me/taxonomy-overrides', { token: tokA })).json().drafts.p029.categoryId, 'culture.museum');
  const clearA = await call('PUT', '/api/v1/me/taxonomy-overrides', { token: tokA, body: { drafts: {}, baseRevision: 1 } });
  assert.equal(clearA.statusCode, 200);
  assert.deepEqual((await call('GET', '/api/v1/me/taxonomy-overrides', { token: tokA })).json().drafts, {});
  assert.ok(app.niuma.db.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type='taxonomy_personal'").get().c >= 1, '个人分类兼容壳同写统一 sync_ops 流水');

  // 4) 删号级联清理个人覆盖行
  const userBRow = app.niuma.db.prepare('SELECT id FROM users WHERE username = ?').get('taxuserb');
  assert.ok(userBRow);
  const del = await call('DELETE', `/api/v1/users/${userBRow.id}`, { token: adminTok });
  assert.equal(del.statusCode, 200);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM member_taxonomy_overrides WHERE owner_id = ?').get(userBRow.id).c, 0, '删除用户后其个人覆盖行级联清除');

  console.log('分类服务端契约测试通过（在线公共接口 404 退役零写入，个人层隔离/乐观锁/同流水/级联正常）');
} finally {
  await app.close();
}
