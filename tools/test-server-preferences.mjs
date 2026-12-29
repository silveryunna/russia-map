#!/usr/bin/env node
// 成员偏好云同步服务端契约测试（真实 Fastify app.inject + 迁移 008 + 内存 SQLite）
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

const samplePrefs = (preset = 'pure', subline = 'smart', clock = Date.now()) => ({
  version: 1,
  appearance: { preset, params: { yellowWarmth: preset === 'pure' ? 100 : 0, paperTone: 55, gridStrength: 40, cardTopBand: true } },
  sublineMode: subline,
  clusterSummary: true,
  clocks: { appearance: clock, sublineMode: clock, clusterSummary: clock },
});

try {
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mkUser = async (u, p) => {
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p } });
    return (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json().token;
  };
  const tokA = await mkUser('prefusera', 'PrefPassA!123');
  const tokB = await mkUser('prefuserb', 'PrefPassB!123');

  // 1) 游客全拒：GET / PUT 401
  assert.equal((await call('GET', '/api/v1/me/preferences')).statusCode, 401);
  assert.equal((await call('PUT', '/api/v1/me/preferences', { body: { baseRevision: 0, preferences: samplePrefs() } })).statusCode, 401);

  // 2) 初始 revision=0、preferences=null；非法 baseRevision / 缺 appearance 400
  const g0 = await call('GET', '/api/v1/me/preferences', { token: tokA });
  assert.equal(g0.statusCode, 200);
  assert.equal(g0.json().revision, 0);
  assert.equal(g0.json().preferences, null);
  assert.equal((await call('PUT', '/api/v1/me/preferences', { token: tokA, body: { baseRevision: -1, preferences: samplePrefs() } })).statusCode, 400);
  assert.equal((await call('PUT', '/api/v1/me/preferences', { token: tokA, body: { baseRevision: 0, preferences: { sublineMode: 'tags' } } })).statusCode, 400);

  // 3) 写入成功且服务端白名单剥离 device 开关与未知字段，防时钟毒化
  const evil = { ...samplePrefs('pure', 'tags'), device: { miniCardsEnabled: true }, miniCardsEnabled: true, clocks: { appearance: 9e15, sublineMode: 9e15, clusterSummary: 9e15 } };
  const p1 = await call('PUT', '/api/v1/me/preferences', { token: tokA, body: { baseRevision: 0, preferences: evil } });
  assert.equal(p1.statusCode, 200);
  assert.equal(p1.json().revision, 1);
  const clean = p1.json().preferences;
  assert.ok(!('device' in clean) && !('miniCardsEnabled' in clean), '服务端不得落库设备级小卡开关');
  assert.equal(clean.appearance.preset, 'pure');
  assert.equal(clean.sublineMode, 'tags');
  assert.ok(clean.clocks.appearance < Date.now() + 6 * 60 * 1000, '未来毒化时钟被钳制到服务器当前时间附近');

  // 4) baseRevision 冲突 409 零写入并携带当前版本
  const stale = await call('PUT', '/api/v1/me/preferences', { token: tokA, body: { baseRevision: 0, preferences: samplePrefs('lemon') } });
  assert.equal(stale.statusCode, 409);
  assert.equal(stale.json().code, 'revision-conflict');
  assert.equal(stale.json().revision, 1);
  assert.equal((await call('GET', '/api/v1/me/preferences', { token: tokA })).json().preferences.appearance.preset, 'pure');

  // 5) 账号隔离：B 看不到 A 的偏好，各自 revision 独立
  assert.equal((await call('GET', '/api/v1/me/preferences', { token: tokB })).json().preferences, null);
  await call('PUT', '/api/v1/me/preferences', { token: tokB, body: { baseRevision: 0, preferences: samplePrefs('lemon', 'score') } });
  assert.equal((await call('GET', '/api/v1/me/preferences', { token: tokA })).json().preferences.sublineMode, 'tags');
  assert.equal((await call('GET', '/api/v1/me/preferences', { token: tokB })).json().preferences.sublineMode, 'score');

  // 6) 9KB 垃圾未知字段在服务端被白名单剥离，不会撑爆存储
  const big = samplePrefs('pure', 'smart');
  big.extra = 'x'.repeat(9000);
  const pb = await call('PUT', '/api/v1/me/preferences', { token: tokA, body: { baseRevision: 1, preferences: big } });
  assert.equal(pb.statusCode, 200);
  assert.ok(!('extra' in pb.json().preferences) && JSON.stringify(pb.json().preferences).length < 2048);

  // 7) 删号级联清理偏好行
  const rowB = app.niuma.db.prepare('SELECT id FROM users WHERE username = ?').get('prefuserb');
  assert.ok(rowB);
  const del = await call('DELETE', `/api/v1/users/${rowB.id}`, { token: adminTok });
  assert.equal(del.statusCode, 200);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM user_preferences WHERE user_id = ?').get(rowB.id).c, 0);

  console.log('成员偏好云同步服务端契约测试通过');
} finally {
  await app.close();
}
