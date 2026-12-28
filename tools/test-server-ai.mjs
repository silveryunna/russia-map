#!/usr/bin/env node
// 服务端 AI 代理测试（注入 mock fetch，零真实出网）：
// 覆盖：需登录、Key 只发往硬编码 TokenHub URL 且不泄露、模型白名单、提示词裁剪、幻觉过滤、
// 日配额原子预约与失败退回、idem 重放与并发去重、无 idem 防连点、超时/上游错误处理。
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { TOKENHUB_CHAT_URL } from '../server/modules/ai.js';

const SECRET = 'test-tokenhub-secret-key-DO-NOT-LEAK';

function makeUpstreamMock(behavior) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (behavior.delayMs) await new Promise((r) => setTimeout(r, behavior.delayMs));
    if (behavior.networkError) throw new Error('socket hang up');
    const status = behavior.status || 200;
    const defaultPlan = {
      name: '莫斯科测试行程',
      days: [{ day: 1, slots: { morning: ['红场', '幻觉编造景点'], afternoon: ['克里姆林宫'], evening: [] }, tip: '早点出发' }],
    };
    const rawPlan = behavior.rawPlan || defaultPlan;
    const bodyObj = behavior.bodyObj || {
      choices: [{ message: { content: '```json\n' + JSON.stringify(rawPlan) + '\n```' } }],
    };
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => bodyObj,
    };
  };
  return { calls, fetchImpl };
}

const VALID_BODY = (idem = '') => ({
  params: { city: '莫斯科', days: 2, date: '2027-05-01', interests: ['历史'] },
  context: {
    points: [
      { city: '莫斯科', name: '红场', type: '景点', estimatedDuration: 120, secretField: 'PAYLOAD_LEAK_SENTINEL' },
      { city: '莫斯科', name: '克里姆林宫', type: '景点', openCalendar: { alwaysOpen: true } },
      { city: '莫斯科', name: '待核点', pending: true },
      { city: '圣彼得堡', name: '冬宫' },
    ],
    routes: [],
  },
  model: 'unauthorized-expensive-model', // 不在白名单 → 必须回退默认模型
  idem,
});

async function loginAdmin(app, pw = 'AdminSecret!2026') {
  const r = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: pw } });
  assert.equal(r.statusCode, 200);
  return r.json().token;
}

try {
  // 1) 未配置 Key → 503
  {
    const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026', tokenhubKey: '' } });
    const tok = await loginAdmin(app);
    const r = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY() });
    assert.equal(r.statusCode, 503);
    await app.close();
  }

  // 2) 未登录 → 401（即使服务端配置了 Key）
  {
    const mock = makeUpstreamMock({});
    const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026', tokenhubKey: SECRET }, fetchImpl: mock.fetchImpl });
    const r = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', payload: VALID_BODY() });
    assert.equal(r.statusCode, 401);
    assert.equal(mock.calls.length, 0);
    await app.close();
  }

  // 3) 正常生成 + 幻觉过滤 + 配额 + idem 重放 + policy 查询
  {
    const mock = makeUpstreamMock({});
    const app = createApp({
      dbPath: ':memory:', env: { NODE_ENV: 'test' },
      configOverrides: { adminInitialPassword: 'AdminSecret!2026', tokenhubKey: SECRET, aiDailyQuota: 2, tokenhubModels: ['deepseek-v4-pro'] },
      fetchImpl: mock.fetchImpl,
    });
    const tok = await loginAdmin(app);

    const pol0 = await app.inject({ method: 'GET', url: '/api/v1/ai/policy', headers: { authorization: `Bearer ${tok}` } });
    assert.equal(pol0.json().remaining_today, 2);

    const r1 = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY('idem-001') });
    assert.equal(r1.statusCode, 200, JSON.stringify(r1.json()));
    assert.equal(r1.json().remaining, 1);
    assert.equal(r1.json().plan.days.length, 1); // maxDays=2 内，有效 1 天
    assert.deepEqual(r1.json().plan.days[0].slots.morning, ['红场']);
    assert.ok(r1.json().plan.note.includes('幻觉编造景点'));
    assert.ok(!JSON.stringify(r1.json()).includes(SECRET));

    // 上游收到的 URL、模型、提示词裁剪
    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0].url, TOKENHUB_CHAT_URL);
    assert.equal(mock.calls[0].init.headers.Authorization, `Bearer ${SECRET}`);
    const sentPayload = JSON.parse(mock.calls[0].init.body);
    assert.equal(sentPayload.model, 'deepseek-v4-pro'); // 非法模型被白名单回退
    assert.equal(sentPayload.max_tokens, 2000);
    const userMsg = JSON.parse(sentPayload.messages[1].content);
    assert.deepEqual(userMsg.points.map((p) => p.name), ['红场', '克里姆林宫']); // pending 与异域点位被剔除
    assert.equal(userMsg.points[1].hours, '24h');
    assert.ok(!mock.calls[0].init.body.includes('PAYLOAD_LEAK_SENTINEL')); // 未声明字段不外泄
    assert.ok(!('meta' in sentPayload));

    // idem 重放：不再调上游、不再扣配额
    const r2 = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY('idem-001') });
    assert.equal(r2.statusCode, 200);
    assert.equal(r2.json().duplicate, true);
    assert.equal(r2.json().remaining, 1);
    assert.equal(mock.calls.length, 1);

    const pol1 = await app.inject({ method: 'GET', url: '/api/v1/ai/policy', headers: { authorization: `Bearer ${tok}` } });
    assert.equal(pol1.json().remaining_today, 1);

    // 配额耗尽：第 2 次成功，第 3 次 429 且不再调上游
    const r3 = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY('idem-002') });
    assert.equal(r3.statusCode, 200);
    assert.equal(r3.json().remaining, 0);
    const r4 = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY('idem-003') });
    assert.equal(r4.statusCode, 429);
    assert.equal(r4.json().remaining, 0);
    assert.equal(mock.calls.length, 2);
    await app.close();
  }

  // 4) 并发同 idem 只调一次上游 + 无 idem 10s 防连点
  {
    const mock = makeUpstreamMock({ delayMs: 120 });
    const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026', tokenhubKey: SECRET, aiDailyQuota: 10 }, fetchImpl: mock.fetchImpl });
    const tok = await loginAdmin(app);
    const [a, b] = await Promise.all([
      app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY('conc-1') }),
      app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY('conc-1') }),
    ]);
    assert.equal(a.statusCode, 200);
    assert.equal(b.statusCode, 200);
    assert.equal(mock.calls.length, 1); // 并发同 idem 合并为一次真实调用
    assert.equal(app.niuma.db.prepare('SELECT count FROM ai_daily_usage').get().count, 1);

    // 无 idem 连续第二次 → 429 防连点
    const n1 = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY() });
    assert.equal(n1.statusCode, 200);
    const n2 = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY() });
    assert.equal(n2.statusCode, 429);
    await app.close();
  }

  // 5) 上游失败退回配额且不缓存失败幂等（下次可重试成功）+ 不可解析内容返回 502
  {
    let mode = 'fail';
    const calls = [];
    const fetchImpl = async () => {
      calls.push(1);
      if (mode === 'fail') return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: mode === 'badjson' ? '不是JSON' : '{"days":[{"slots":{"morning":["红场"]}}]}' } }] }) };
    };
    const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026', tokenhubKey: SECRET, aiDailyQuota: 5 }, fetchImpl });
    const tok = await loginAdmin(app);

    const f1 = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY('retry-1') });
    assert.equal(f1.statusCode, 502);
    assert.equal(app.niuma.db.prepare('SELECT count FROM ai_daily_usage').get().count, 0, '失败必须退回配额计数');

    mode = 'badjson';
    const f2 = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY('retry-1') });
    assert.equal(f2.statusCode, 502);
    assert.equal(app.niuma.db.prepare('SELECT count FROM ai_daily_usage').get().count, 0);

    mode = 'ok';
    const f3 = await app.inject({ method: 'POST', url: '/api/v1/ai/plan', headers: { authorization: `Bearer ${tok}` }, payload: VALID_BODY('retry-1') });
    assert.equal(f3.statusCode, 200);
    assert.equal(app.niuma.db.prepare('SELECT count FROM ai_daily_usage').get().count, 1);
    assert.equal(calls.length, 3);
    await app.close();
  }

  console.log('服务端 AI 代理（配额/幂等/幻觉过滤/安全边界）测试通过');
} catch (e) {
  console.error(e);
  process.exit(1);
}
