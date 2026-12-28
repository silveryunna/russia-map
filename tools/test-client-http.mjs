#!/usr/bin/env node
// 客户端 HTTP / 登录会话与前后端边界守卫（Phase 1）：
// - auth-session：token/user 存取、旧 PHP token 键一次性清理、退出清理；
// - apiFetch：Bearer 自动附带、__NUMA_API_BASE__ 覆盖、非 JSON 502 响应不炸、HTTP 错误带 .status、网络错误 .status=0；
// - 架构守卫：src/pages 与 src/modules 不再出现 api/index.php；PHP 时代孤儿模块已删除；SW 不缓存 /api/。
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOKEN_KEY, USER_KEY, readToken, readUser, saveSession, clearSession } from '../src/shared/auth-session.js';
import { apiFetch } from '../src/shared/http.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _dump: () => Object.fromEntries(m),
  };
}

// 1) auth-session
{
  const s = memStorage({ 'friend-token': 'old-f', 'admin-token': 'old-a' });
  assert.equal(readToken(s), ''); // 首次读即清理旧 PHP token（新后端不认可旧 token）
  assert.equal(s.getItem('friend-token'), null);
  assert.equal(s.getItem('admin-token'), null);

  saveSession('tok123', { id: 'u1', username: 'alice', display: '小A', role: 'member' }, s);
  assert.equal(readToken(s), 'tok123');
  assert.equal(readUser(s).display, '小A');
  assert.ok(s.getItem(USER_KEY));
  clearSession(s);
  assert.equal(s.getItem(TOKEN_KEY), null);
  assert.equal(s.getItem(USER_KEY), null);
}

// 2) apiFetch
{
  globalThis.__NUMA_API_BASE__ = 'https://api.example.test';
  try {
    const s = memStorage({ [TOKEN_KEY]: 'my-bearer' });
    let seen = null;
    const fetchImpl = async (url, init) => {
      seen = { url, init };
      return { ok: true, status: 200, json: async () => ({ ok: true, got: true }) };
    };
    // readToken() 默认读 globalThis.localStorage；注入全局替身验证自动附带 Bearer
    globalThis.localStorage = s;
    try {
      const r = await apiFetch('/api/v1/ping', { method: 'POST', body: { a: 1 }, fetchImpl });
      assert.equal(r.got, true);
      assert.equal(seen.url, 'https://api.example.test/api/v1/ping');
      assert.equal(seen.init.headers.Authorization, 'Bearer my-bearer');
      assert.equal(seen.init.headers['Content-Type'], 'application/json');
      assert.equal(seen.init.body, '{"a":1}');

      // HTTP 业务错误透传 .status 与 error 文案
      await assert.rejects(
        apiFetch('/api/v1/x', { fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({ error: '今日已达上限' }) }) }),
        (e) => e.status === 429 && e.message === '今日已达上限',
      );
      // 非 JSON HTML 502 也不炸，报 HTTP 502
      await assert.rejects(
        apiFetch('/api/v1/x', { fetchImpl: async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('bad json'); } }) }),
        (e) => e.status === 502 && /502/.test(e.message),
      );
      // 网络层抛错归一为 status=0
      await assert.rejects(
        apiFetch('/api/v1/x', { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }),
        (e) => e.status === 0,
      );
    } finally {
      delete globalThis.localStorage;
    }
  } finally {
    delete globalThis.__NUMA_API_BASE__;
  }
}

// 3) 架构守卫
{
  const walk = (dir) => (!existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = resolve(dir, e.name);
    return e.isDirectory() ? walk(p) : (e.name.endsWith('.js') ? [p] : []);
  }));
  const uiFiles = [...walk(resolve(root, 'src/pages')), ...walk(resolve(root, 'src/modules'))];
  const phpRefs = uiFiles.filter((f) => readFileSync(f, 'utf8').includes('api/index.php'));
  assert.deepEqual(phpRefs, [], `页面/模块层不得再直连 PHP api/index.php：${phpRefs.join(', ')}`);

  for (const orphan of ['src/shared/report.js', 'src/shared/ai-key-status.js', 'src/modules/ai-models.js', 'src/modules/checkin.js', 'src/pages/plan/store.js', 'src/shared/storage-persist.js']) {
    assert.ok(!existsSync(resolve(root, orphan)), `孤儿模块应已删除：${orphan}`);
  }

  const sw = readFileSync(resolve(root, 'sw.js'), 'utf8');
  assert.ok(sw.includes("pathname.startsWith('/api/')") && sw.includes('!isApi'), 'SW 必须继续跳过 /api/ 响应缓存');
}

console.log('客户端 HTTP/会话与前后端边界守卫测试通过');
