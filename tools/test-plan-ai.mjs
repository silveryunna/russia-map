#!/usr/bin/env node
// PlannerAI 客户端质量门（Phase 1 本机持久化自定义配置 + /api/v1/ai/plan 站内通道）
// 覆盖：统一 token 键、自定义 localStorage 持久化与清除、OpenAI 格式直连请求体（无 idem）、
// 幻觉点位剔除、站内请求形态与配额回写、错误分支、指数退避与重试共用 idem、4xx/429 不重试。
import { createAIClient, AI_MODEL_KEY, AI_CUSTOM_KEY, LEGACY_AI_KEY, SITE_PLAN_ENDPOINT, SITE_POLICY_ENDPOINT } from '../src/pages/plan/ai.js';
import { TOKEN_KEY } from '../src/shared/auth-session.js';

let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad++; };
const ok = (m) => console.log('✅ ' + m);
const assert = (cond, msg) => (cond ? ok(msg) : fail(msg));

function memStorage(init = {}) {
  const map = new Map(Object.entries(init));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

const jsonResp = (body, { ok = true, status = 200 } = {}) => ({ ok, status, json: async () => body });
const planBody = { plan: { name: '', days: [{ day: 1, slots: { morning: ['红场'], afternoon: [], evening: [] }, tip: '' }] }, model: 'server-model', remaining: 4 };
const ctxFor = (names) => ({ points: names.map((name) => ({ city: '莫斯科', name, type: '景点' })), routes: [] });

// 1) 登录态只认统一 token 键
{
  const none = createAIClient({ storage: memStorage(), readLegacy: false });
  assert(none.siteToken() === '' && none.ready === false, '无 token 时 siteToken 为空且站内不可用');
  assert(none.buttonLabel() === '✨ AI 生成（需登录）', '未登录按钮写明需登录');
  const legacyOnly = createAIClient({ storage: memStorage({ 'friend-token': 'old-dead-token' }), readLegacy: false });
  assert(legacyOnly.siteToken() === '', '旧 PHP friend-token 不再被当作站内凭证');
  const okTok = createAIClient({ storage: memStorage({ [TOKEN_KEY]: 't1' }), readLegacy: false });
  assert(okTok.siteToken() === 't1' && okTok.ready === true, 'niuma-token-v1 生效');
}

// 2) 自定义接入持久化到 localStorage 并跨实例恢复 + clearCustom 清除
{
  const storage = memStorage();
  const c = createAIClient({ storage, readLegacy: false });
  c.custom = { endpoint: 'https://api.example.com/v1/chat/completions', key: 'sk-custom', model: 'my-model' };
  assert(JSON.parse(storage.getItem(AI_CUSTOM_KEY)).key === 'sk-custom', '自定义 Key 写入 localStorage（本机持久）');
  const c2 = createAIClient({ storage, readLegacy: false });
  assert(c2.custom.endpoint === 'https://api.example.com/v1/chat/completions' && c2.custom.key === 'sk-custom', '新建实例后从 localStorage 恢复自定义配置');
  assert(c2.ready === true && c2.buttonLabel() === '✨ AI 生成（自定义接口）', '有自定义接口时未登录也可生成');
  c2.clearCustom();
  assert(storage.getItem(AI_CUSTOM_KEY) === null && c2.custom.endpoint === undefined, 'clearCustom 从 localStorage 删除配置');
}

// 3) 旧会话级键一次性迁入本机持久化并删除旧键
{
  const storage = memStorage({ [LEGACY_AI_KEY]: JSON.stringify({ endpoint: 'https://old.example/v1/chat/completions', key: 'old-key', model: 'old-model' }) });
  const msgs = [];
  const c = createAIClient({ storage, fetchImpl: null, toast: (m) => msgs.push(m) });
  assert(c.custom.endpoint === 'https://old.example/v1/chat/completions' && c.custom.key === 'old-key', '旧配置迁入 custom');
  assert(storage.getItem(LEGACY_AI_KEY) === null && storage.getItem(AI_CUSTOM_KEY) !== null, '旧键已删、新键已落盘');
  assert(msgs.length === 1 && msgs[0].includes('本机持久保存'), '提示迁移到本机持久保存');
}

// 4) 策略接口与模型回填 + quotaHint
{
  const calls = [];
  const c = createAIClient({
    storage: memStorage({ [TOKEN_KEY]: 't', [AI_MODEL_KEY]: 'ghost' }), readLegacy: false,
    fetchImpl: async (url, init) => { calls.push({ url, init }); return jsonResp({ quota: 10, remaining_today: 7, models: ['m1', 'm2'], site_enabled: true }); },
  });
  const info = await c.loadInfo();
  assert(calls[0].url === SITE_POLICY_ENDPOINT && calls[0].init.headers.Authorization === 'Bearer t', '登录后请求策略带 Bearer');
  assert(info && c.model === 'm1' && c.quotaHint().text.includes('今日剩余 7/10'), '模型回填首个可用且配额文案正确');
  const broken = createAIClient({ storage: memStorage(), readLegacy: false, fetchImpl: async () => { throw new Error('offline'); } });
  assert(await broken.loadInfo() === null && broken.info === null, '策略断网降级 null 不抛错');
}

// 5) generate：站内请求形态 + 剩余次数回写
{
  const calls = [];
  const cSite = createAIClient({
    storage: memStorage({ [TOKEN_KEY]: 't', [AI_MODEL_KEY]: 'm2' }), readLegacy: false,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (url === SITE_POLICY_ENDPOINT) return jsonResp({ remaining_today: 9, quota: 10, models: ['m2'] });
      return jsonResp(planBody);
    },
  });
  await cSite.loadInfo();
  const plan = await cSite.generate({ city: '莫斯科', date: '2026-11-01' }, { points: [], routes: [] });
  assert(calls[1].url === SITE_PLAN_ENDPOINT && calls[1].init.method === 'POST', '默认走 /api/v1/ai/plan POST');
  assert(calls[1].init.headers.Authorization === 'Bearer t', '站内通道带 Bearer token');
  const body = JSON.parse(calls[1].init.body);
  assert(body.params.city === '莫斯科' && body.model === 'm2' && typeof body.idem === 'string' && body.idem.startsWith('a'), '请求体带 params/model/idem');
  assert(plan.source === 'ai' && plan.channel === 'site' && plan.model === 'server-model' && plan.name === '莫斯科行程', '返回计划字段按约定组装（默认名兜底）');
  assert(cSite.info.remaining_today === 4, '生成后用服务端 remaining 回写剩余次数');
}

// 6) generate：自定义通道浏览器直连 OpenAI 格式（不带 idem）+ 幻觉过滤
{
  const calls = [];
  const rawPlan = { name: '自定义计划', days: [{ day: 1, slots: { morning: ['红场', '编造点位'], afternoon: [], evening: [] }, tip: 'hi' }] };
  const c = createAIClient({
    storage: memStorage(), readLegacy: false,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return jsonResp({ model: 'resp-model', choices: [{ message: { content: '```json\n' + JSON.stringify(rawPlan) + '\n```' } }] });
    },
  });
  c.custom = { endpoint: 'https://custom.example/v1/chat/completions', key: 'sk-custom', model: 'my-model' };
  const plan = await c.generate({ city: '莫斯科', date: '2027-01-02' }, ctxFor(['红场']));
  assert(calls[0].url === 'https://custom.example/v1/chat/completions', '自定义请求直连自定义 endpoint');
  assert(calls[0].init.headers.Authorization === 'Bearer sk-custom', '自定义请求带自定义 Key');
  const body = JSON.parse(calls[0].init.body);
  assert(Array.isArray(body.messages) && body.messages.length === 2 && body.model === 'my-model', '自定义请求体为 OpenAI chat messages 格式');
  assert(!('idem' in body) && !('params' in body), '自定义 OpenAI 请求不污染 idem/params 字段');
  assert(plan.channel === 'custom' && plan.model === 'resp-model' && plan.title === undefined, '结果标注 custom 且不臆造 title 字段');
  assert(plan.days[0].slots.morning.join(',') === '红场' && plan.note.includes('编造点位'), '自定义结果同样剔除幻觉点位');
}

// 7) 错误分支与重试策略
{
  const expectThrow = async (client, args, match, msg) => {
    try { await client.generate(...args); fail(msg + '（没有抛错）'); }
    catch (e) { assert(match.test(e.message), msg); }
  };
  const mkSite = (resp) => createAIClient({
    storage: memStorage({ [TOKEN_KEY]: 't' }), readLegacy: false, sleep: async () => {},
    fetchImpl: async () => resp,
  });
  await expectThrow(mkSite(jsonResp({ error: '配额用完' }, { ok: false, status: 429 })), [{ city: 'x' }, {}], /配额用完/, '透传服务端错误文案');
  await expectThrow(mkSite(jsonResp({}, { ok: false, status: 500 })), [{ city: 'x' }, {}], /AI 接口 500|已自动重试/, '500 报错（含重试耗尽提示）');
  await expectThrow(mkSite(jsonResp({ plan: { days: 'nope' } })), [{ city: 'x' }, {}], /AI 返回格式不符/, 'days 非数组报格式错误且不重试');

  // 未登录无 idem 时直接报登录提示
  const anon = createAIClient({ storage: memStorage(), readLegacy: false, fetchImpl: null });
  await expectThrow(anon, [{ city: 'x' }, {}], /不支持网络请求|登录/, '无 fetch 或匿名时明确报错');

  // 指数退避 + 同 idem 重试（站内有 idem）
  const waits = [];
  const bodies = [];
  let n = 0;
  const retryC = createAIClient({
    storage: memStorage({ [TOKEN_KEY]: 't' }), readLegacy: false, sleep: async (ms) => { waits.push(ms); },
    fetchImpl: async (url, init) => {
      n++;
      bodies.push(JSON.parse(init.body));
      if (n < 3) throw new TypeError('network down');
      return jsonResp(planBody);
    },
  });
  const rp = await retryC.generate({ city: '莫斯科' }, {});
  assert(n === 3 && waits.join(',') === '1000,2000' && rp.days.length === 1, '网络失败重试 2 次后成功（1s→2s）');
  assert(bodies[0].idem && bodies[0].idem === bodies[2].idem, '站内同次生成多次重试共用 idem');

  // 持续网络失败耗尽 → 提示改用离线规则
  let n2 = 0;
  const failC = createAIClient({ storage: memStorage({ [TOKEN_KEY]: 't' }), readLegacy: false, sleep: async () => {}, fetchImpl: async () => { n2++; throw new TypeError('down'); } });
  await expectThrow(failC, [{ city: 'x' }, {}], /已自动重试 2 次仍失败.*离线规则/, '重试耗尽提示离线规则');
  assert(n2 === 3, '最多 1+2 次请求');

  // 429 不重试
  let n3 = 0;
  const qC = createAIClient({ storage: memStorage({ [TOKEN_KEY]: 't' }), readLegacy: false, sleep: async () => {}, fetchImpl: async () => { n3++; return jsonResp({ error: '配额用完' }, { ok: false, status: 429 }); } });
  await expectThrow(qC, [{ city: 'x' }, {}], /配额用完/, '429 透传');
  assert(n3 === 1, '429 不重试');

  // 自定义通道非 http(s) 拒绝
  const badEp = createAIClient({ storage: memStorage(), readLegacy: false, fetchImpl: async () => jsonResp({}) });
  badEp.custom = { endpoint: 'javascript:alert(1)', key: '' };
  await expectThrow(badEp, [{ city: 'x' }, {}], /http\(s\):\/\//, '自定义 endpoint 协议白名单拦截非法协议');
}

if (bad) { console.error(`\n${bad} 处 AI 客户端行为不符合约定`); process.exit(1); }
console.log('\nPlannerAI 质量门通过');
