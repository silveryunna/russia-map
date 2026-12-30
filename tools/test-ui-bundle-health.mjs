// 界面更新包健康证明回归（v2.0.3 防闪烁铁律）：
// - 内置模式（bundled 或 pendingConfirm=false）下即使健康函数返回 false 也绝不启动 timer、绝不 confirm、绝不 rollback（根绝线上内置页无限 loadUrl 重载闪烁）；
// - 仅外部模式且待确认（mode='external' && pendingConfirm=true）才做健康确认或失败回滚（且只动作一次）。
import assert from 'node:assert/strict';
import { installUiBundleHealth } from '../src/shared/ui-bundle-health.js';

const fakeDoc = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1) 核心防闪烁回归：内置模式 bundled + pendingConfirm=false 时，健康检查即便 false、ready 即使卡住，也绝不 rollback 不 confirm
for (const st of [
  { mode: 'bundled', pendingConfirm: false },
  { mode: 'external', pendingConfirm: false },
]) {
  let confirmed = 0, rolledBack = 0, statusReads = 0;
  const h = installUiBundleHealth({
    localBundle: true, doc: fakeDoc, ready: Promise.resolve(),
    getStatus: async () => { statusReads++; return st; },
    isHealthy: () => false, // 模拟最糟糕情况：误判为不健康！也不允许在内置模式下回滚重载
    confirmFn: async () => { confirmed++; }, rollbackFn: async () => { rolledBack++; },
    timeoutMs: 80, settleDelayMs: 10,
  });
  await h.ready;
  await sleep(220);
  assert.equal(h.active, false, `状态 ${JSON.stringify(st)} 不应激活健康监控`);
  assert.equal(confirmed, 0, '内置/非待确认状态绝不 confirm');
  assert.equal(rolledBack, 0, '内置/非待确认状态即便 isHealthy=false 也绝不 rollback（杜绝无限重载闪烁）');
  h.dispose();
}

// 2) 外部包 + 待确认，健康页面（含地图瓦片容器锚点）→ 正常 confirm 一次，不回滚
{
  let confirmed = 0, rolledBack = 0;
  const h = installUiBundleHealth({
    localBundle: true, doc: fakeDoc, ready: Promise.resolve(),
    getStatus: async () => ({ mode: 'external', pendingConfirm: true }),
    isHealthy: () => true,
    confirmFn: async () => { confirmed++; }, rollbackFn: async () => { rolledBack++; },
    timeoutMs: 1500, settleDelayMs: 30,
  });
  await h.ready;
  assert.equal(h.active, true);
  await sleep(180);
  assert.equal(confirmed, 1);
  assert.equal(rolledBack, 0);
  h.dispose();
}

// 3) 外部包 + 待确认，报错页（isHealthy=false）→ 回滚一次不 confirm，且只回滚一次
{
  let confirmed = 0, rolledBack = 0;
  const h = installUiBundleHealth({
    localBundle: true, doc: fakeDoc, ready: Promise.resolve(),
    getStatus: async () => ({ mode: 'external', pendingConfirm: true }),
    isHealthy: () => false,
    confirmFn: async () => { confirmed++; }, rollbackFn: async () => { rolledBack++; },
    timeoutMs: 600, settleDelayMs: 30,
  });
  await h.ready;
  await sleep(200);
  assert.equal(confirmed, 0);
  assert.equal(rolledBack, 1);
  h.dispose();
}

// 4) 外部包 + 待确认，ready reject → 回滚一次
{
  let confirmed = 0, rolledBack = 0;
  const h = installUiBundleHealth({
    localBundle: true, doc: fakeDoc, ready: Promise.reject(new Error('boot fail')),
    getStatus: async () => ({ mode: 'external', pendingConfirm: true }),
    isHealthy: () => true,
    confirmFn: async () => { confirmed++; }, rollbackFn: async () => { rolledBack++; },
    timeoutMs: 1000, settleDelayMs: 20,
  });
  await h.ready;
  await sleep(80);
  assert.equal(confirmed, 0);
  assert.equal(rolledBack, 1);
  h.dispose();
}

// 5) 外部包 + 待确认，ready 永不 resolve（JS 卡死）→ 前端超时主动回滚一次
{
  let confirmed = 0, rolledBack = 0;
  const h = installUiBundleHealth({
    localBundle: true, doc: fakeDoc, ready: new Promise(() => {}),
    getStatus: async () => ({ mode: 'external', pendingConfirm: true }),
    isHealthy: () => true,
    confirmFn: async () => { confirmed++; }, rollbackFn: async () => { rolledBack++; },
    timeoutMs: 120, settleDelayMs: 20,
  });
  await h.ready;
  await sleep(250);
  assert.equal(confirmed, 0);
  assert.equal(rolledBack, 1);
  h.dispose();
}

// 6) 原生状态读取抛异常时保守不动作（宁可不自动确认也不在内置误回滚）
{
  let calls = 0;
  const h = installUiBundleHealth({
    localBundle: true, doc: fakeDoc, ready: Promise.resolve(),
    getStatus: async () => { throw new Error('bridge missing'); },
    isHealthy: () => false,
    confirmFn: async () => { calls++; }, rollbackFn: async () => { calls++; },
  });
  await h.ready;
  await sleep(60);
  assert.equal(calls, 0, '读不到原生状态时保守不动作，绝不误回滚');
  h.dispose();
}

console.log('PASS ui bundle health handshake v2.0.3 (bundled never rolls back, external pending confirm/rollback/timeout once-only)');
