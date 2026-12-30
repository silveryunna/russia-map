#!/usr/bin/env node
// 分类与个人偏好接口下线守卫（公共 Git 单源 + 下线无前端消费者的旧 REST 兼容壳）：
//  - 在线公共分类读写接口一律 404，且 catalog_category_overrides 表保持零写入（公共分类只走 Git → build:data → publish）；
//  - 旧个人偏好/分类 REST 兼容壳已彻底下线返回 404（含 admin），个人同步只走 /sync/v2。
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
  await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'taxm', password: 'TaxPassM!12345' } });
  const tokM = (await call('POST', '/api/v1/auth/login', { body: { username: 'taxm', password: 'TaxPassM!12345' } })).json().token;

  for (const tok of [undefined, tokM, adminTok]) {
    assert.equal((await call('GET', '/api/v1/catalog/taxonomy-overrides', { token: tok })).statusCode, 404, '在线公共覆盖 GET 404');
    assert.equal((await call('PUT', '/api/v1/admin/catalog/taxonomy-overrides', { token: tok, body: {} })).statusCode, 404, '在线公共覆盖 PUT 404（含 admin）');
  }
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM catalog_category_overrides').get().c, 0, '在线公共覆盖表保持零写入');

  for (const [m, u] of [
    ['GET', '/api/v1/me/preferences'], ['PUT', '/api/v1/me/preferences'],
    ['GET', '/api/v1/me/taxonomy-overrides'], ['PUT', '/api/v1/me/taxonomy-overrides'],
  ]) {
    for (const tok of [tokM, adminTok]) {
      assert.equal((await call(m, u, { token: tok, body: m === 'PUT' ? {} : undefined })).statusCode, 404, `旧兼容壳已下线 404：${m} ${u}`);
    }
  }
  console.log('分类/偏好路由边界测试通过（公共在线接口 404 零写入；4 条旧 REST 兼容壳已下线 404 不回潮）');
} finally {
  await app.close();
}
