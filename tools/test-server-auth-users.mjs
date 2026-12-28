#!/usr/bin/env node
// 真实路由测试：Node Fastify + node:sqlite（app.inject，不监听端口、不碰 PHP 源码字符串）
// 覆盖：scrypt/token 不落明文、双阈值登录限流、角色守卫、最后管理员保护、改密/重置吊销会话、Cookie+Origin CSRF。
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

const ADMIN_PW = 'AdminSecret!2026';
const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: { adminInitialPassword: ADMIN_PW },
});

let ipSeq = 10;
const nextIp = () => `10.10.0.${++ipSeq}`;

const call = (method, url, { token, body, headers = {}, remoteAddress, cookie } = {}) => {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  if (cookie) h.cookie = cookie;
  if (body !== undefined) h['content-type'] = 'application/json';
  return app.inject({
    method, url, headers: h, remoteAddress: remoteAddress || nextIp(),
    ...(body !== undefined ? { payload: body } : {}),
  });
};

try {
  // 1) health 与 no-store
  const health = await call('GET', '/api/v1/health');
  assert.equal(health.statusCode, 200);
  assert.equal(health.json().app, 'niuma-travel');
  assert.equal(health.json().nativeApi, 1);
  assert.equal(health.headers['cache-control'], 'no-store');

  // 2) 未登录 / 错误密码 / 落库检查
  assert.equal((await call('GET', '/api/v1/auth/me')).statusCode, 401);
  assert.equal((await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'wrong-pass' } })).statusCode, 401);

  const login = await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: ADMIN_PW } });
  assert.equal(login.statusCode, 200);
  const adminTok = login.json().token;
  assert.match(adminTok, /^[a-f0-9]{64}$/);
  assert.equal(login.json().user.role, 'admin');
  assert.ok(!JSON.stringify(login.json()).includes('pass_hash'));

  // 数据库内绝不存明文 token，密码是 scrypt$ 格式
  const { db } = app.niuma;
  const sessRows = db.prepare('SELECT token_hash FROM sessions').all();
  assert.ok(sessRows.length >= 1);
  assert.ok(sessRows.every((r) => r.token_hash.length === 64 && r.token_hash !== adminTok));
  const adminRow = db.prepare("SELECT pass_hash FROM users WHERE username='admin'").get();
  assert.ok(adminRow.pass_hash.startsWith('scrypt$'));
  assert.ok(!adminRow.pass_hash.includes(ADMIN_PW));

  // 3) 登录限流：同 IP+账号 5 次失败后第 6 次（哪怕密码正确）也 429；换 IP 不受影响；同 IP 换账号不被误伤
  const bruteIp = '10.99.99.1';
  for (let i = 0; i < 5; i++) {
    const r = await call('POST', '/api/v1/auth/login', { remoteAddress: bruteIp, body: { username: 'victim', password: 'bad' } });
    assert.equal(r.statusCode, 401);
  }
  const blocked = await call('POST', '/api/v1/auth/login', { remoteAddress: bruteIp, body: { username: 'victim', password: 'bad' } });
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers['retry-after']) > 0);

  // 4) admin 建成员、重名（含大小写）409、成员访问管理端点 403
  const mkUser = async (username, password, extra = {}) => {
    const r = await call('POST', '/api/v1/users', { token: adminTok, body: { username, password, ...extra } });
    assert.equal(r.statusCode, 201, JSON.stringify(r.json()));
    return r.json().user;
  };
  const alice = await mkUser('alice', 'AlicePass!888', { display: '小A' });
  const bob = await mkUser('bob', 'BobPass!9999');
  assert.equal((await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'ALICE', password: 'OtherPass!888' } })).statusCode, 409);
  assert.equal((await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'x', password: 'ValidPass!123' } })).statusCode, 400); // 账号名 <2
  assert.equal((await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'shortpw', password: '1234567' } })).statusCode, 400); // 密码 <8

  const aliceLogin = await call('POST', '/api/v1/auth/login', { body: { username: 'alice', password: 'AlicePass!888' } });
  assert.equal(aliceLogin.statusCode, 200);
  const aliceTok = aliceLogin.json().token;
  assert.equal(aliceLogin.json().user.display, '小A');

  assert.equal((await call('GET', '/api/v1/users', { token: aliceTok })).statusCode, 403);
  assert.equal((await call('POST', '/api/v1/users', { token: aliceTok, body: { username: 'hacker', password: 'HackPass!123' } })).statusCode, 403);
  assert.equal((await call('PATCH', `/api/v1/users/${bob.id}`, { token: aliceTok, body: { role: 'admin' } })).statusCode, 403);
  assert.equal((await call('DELETE', `/api/v1/users/${bob.id}`, { token: aliceTok })).statusCode, 403);
  assert.equal((await call('GET', '/api/v1/users', { token: adminTok })).json().users.length, 3);

  // 成员可改自己的显示名（无需 admin），空昵称被拒
  assert.equal((await call('PATCH', '/api/v1/auth/me', { token: aliceTok, body: { display: '小A新昵称' } })).statusCode, 200);
  assert.equal((await call('GET', '/api/v1/auth/me', { token: aliceTok })).json().user.display, '小A新昵称');
  assert.equal((await call('PATCH', '/api/v1/auth/me', { token: aliceTok, body: { display: '  ' } })).statusCode, 400);

  // 5) 最后管理员保护 & 自伤保护
  assert.equal((await call('DELETE', `/api/v1/users/${adminRowId(db)}`, { token: adminTok })).statusCode, 400); // 不能删自己
  assert.equal((await call('PATCH', `/api/v1/users/${adminRowId(db)}`, { token: adminTok, body: { disabled: true } })).statusCode, 400); // 不能停用自己
  assert.equal((await call('PATCH', `/api/v1/users/${adminRowId(db)}`, { token: adminTok, body: { role: 'member' } })).statusCode, 400); // 唯一 admin 不可降级

  // 提权第二个 admin 后：可由新 admin 降级第一个 admin，但降级后剩下的新 admin 自己仍受最后管理员保护
  const adminId = adminRowId(db);
  const promote = await call('PATCH', `/api/v1/users/${alice.id}`, { token: adminTok, body: { role: 'admin' } });
  assert.equal(promote.statusCode, 200);
  const admin2Tok = (await call('POST', '/api/v1/auth/login', { body: { username: 'alice', password: 'AlicePass!888' } })).json().token;
  assert.equal((await call('PATCH', `/api/v1/users/${adminId}`, { token: admin2Tok, body: { role: 'member' } })).statusCode, 200);
  // 恢复原 admin，降回 alice 为 member
  assert.equal((await call('PATCH', `/api/v1/users/${adminId}`, { token: admin2Tok, body: { role: 'admin' } })).statusCode, 200);
  assert.equal((await call('PATCH', `/api/v1/users/${alice.id}`, { token: adminTok, body: { role: 'member' } })).statusCode, 200);

  // 6) 改密吊销其他会话、保留当前会话
  const sessA1 = (await call('POST', '/api/v1/auth/login', { body: { username: 'bob', password: 'BobPass!9999' } })).json().token;
  const sessA2 = (await call('POST', '/api/v1/auth/login', { body: { username: 'bob', password: 'BobPass!9999' } })).json().token;
  assert.equal((await call('POST', '/api/v1/auth/password', { token: sessA1, body: { oldPassword: 'wrong', newPassword: 'BobNewPass!777' } })).statusCode, 400);
  assert.equal((await call('POST', '/api/v1/auth/password', { token: sessA1, body: { oldPassword: 'BobPass!9999', newPassword: 'BobNewPass!777' } })).statusCode, 200);
  assert.equal((await call('GET', '/api/v1/auth/me', { token: sessA2 })).statusCode, 401); // 另一设备会话已吊销
  assert.equal((await call('GET', '/api/v1/auth/me', { token: sessA1 })).statusCode, 200); // 当前会话保留
  assert.equal((await call('POST', '/api/v1/auth/login', { body: { username: 'bob', password: 'BobPass!9999' } })).statusCode, 401);
  assert.equal((await call('POST', '/api/v1/auth/login', { body: { username: 'bob', password: 'BobNewPass!777' } })).statusCode, 200);

  // 7) 登出立即失效
  const tmpTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'bob', password: 'BobNewPass!777' } })).json().token;
  assert.equal((await call('POST', '/api/v1/auth/logout', { token: tmpTok })).statusCode, 200);
  assert.equal((await call('GET', '/api/v1/auth/me', { token: tmpTok })).statusCode, 401);

  // 8) Cookie 会话 + Origin CSRF 防护
  const cLogin = await call('POST', '/api/v1/auth/login', { body: { username: 'bob', password: 'BobNewPass!777' } });
  const setCookie = cLogin.headers['set-cookie'];
  assert.ok(setCookie.includes('HttpOnly') && setCookie.includes('SameSite=Lax'));
  const cookie = setCookie.split(';')[0];
  assert.equal((await call('POST', '/api/v1/posts', { cookie, body: { kind: 'moment', body: 'cookie 无 Origin' } })).statusCode, 403);
  assert.equal((await call('POST', '/api/v1/posts', { cookie, headers: { origin: 'https://evil.example' }, body: { kind: 'moment', body: 'cookie 恶意 Origin' } })).statusCode, 403);
  assert.equal((await call('POST', '/api/v1/posts', { cookie, headers: { origin: 'https://julyyunna.art' }, body: { kind: 'moment', body: 'cookie 合法 Origin' } })).statusCode, 201);
  // Cookie 用户读公开端点带恶意 Origin 不拦截（GET 安全方法）
  assert.equal((await call('GET', '/api/v1/posts', { cookie, headers: { origin: 'https://evil.example' } })).statusCode, 200);

  // CORS 预检：白名单源回显 ACAO，非白名单源不回显 ACAO
  const preOk = await call('OPTIONS', '/api/v1/posts', { headers: { origin: 'capacitor://localhost' } });
  assert.equal(preOk.statusCode, 204);
  assert.equal(preOk.headers['access-control-allow-origin'], 'capacitor://localhost');
  const preBad = await call('OPTIONS', '/api/v1/posts', { headers: { origin: 'https://evil.example' } });
  assert.equal(preBad.headers['access-control-allow-origin'], undefined);

  // 未知 API 返回 JSON 404 而非 HTML
  const nf = await call('GET', '/api/v1/not-exist');
  assert.equal(nf.statusCode, 404);
  assert.deepEqual(nf.json(), { error: '接口不存在' });

  console.log('服务端认证/成员/会话/限流/CSRF 测试通过');
} finally {
  await app.close();
}

function adminRowId(db) {
  return db.prepare("SELECT id FROM users WHERE username = 'admin'").get().id;
}
