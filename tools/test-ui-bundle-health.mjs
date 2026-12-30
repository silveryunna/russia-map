// 界面更新包健康证明回归（防「字数 >10 把报错页误判健康」回归）：健康才 confirm，报错/reject/超时立即回滚
import assert from 'node:assert/strict';
import { installUiBundleHealth } from '../src/shared/ui-bundle-health.js';

const fakeDoc = {};

// 1) 健康启动 → 只 confirm 不 rollback
{
  let confirmed = 0, rolledBack = 0;
  const h = installUiBundleHealth({
    localBundle: true, doc: fakeDoc, ready: Promise.resolve(),
    isHealthy: () => true,
    confirmFn: async () => { confirmed++; }, rollbackFn: async () => { rolledBack++; },
    timeoutMs: 1000,
  });
  await new Promise((r) => setTimeout(r, 220));
  assert.equal(confirmed, 1, '健康页面调一次 confirmUiBundle');
  assert.equal(rolledBack, 0);
  h.dispose();
}

// 2) ready 完成但渲染出错误兜底页（isHealthy=false）→ 立即回滚，绝不 confirm
{
  let confirmed = 0, rolledBack = 0;
  installUiBundleHealth({
    localBundle: true, doc: fakeDoc, ready: Promise.resolve(),
    isHealthy: () => false, // 模拟「加载失败：Cannot read…」报错画面
    confirmFn: async () => { confirmed++; }, rollbackFn: async () => { rolledBack++; },
    timeoutMs: 1000,
  });
  await new Promise((r) => setTimeout(r, 220));
  assert.equal(confirmed, 0, '错误兜底页绝不确认界面更新包');
  assert.equal(rolledBack, 1, '错误兜底页立即触发回滚到内置界面');
}

// 3) ready reject → 立即回滚
{
  let confirmed = 0, rolledBack = 0;
  installUiBundleHealth({
    localBundle: true, doc: fakeDoc, ready: Promise.reject(new Error('boot fail')),
    isHealthy: () => true,
    confirmFn: async () => { confirmed++; }, rollbackFn: async () => { rolledBack++; },
    timeoutMs: 1000,
  });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(confirmed, 0);
  assert.equal(rolledBack, 1);
}

// 4) ready 永不 resolve（卡死/白屏）→ 到 timeoutMs 主动回滚
{
  let confirmed = 0, rolledBack = 0;
  installUiBundleHealth({
    localBundle: true, doc: fakeDoc, ready: new Promise(() => {}),
    isHealthy: () => true,
    confirmFn: async () => { confirmed++; }, rollbackFn: async () => { rolledBack++; },
    timeoutMs: 120,
  });
  await new Promise((r) => setTimeout(r, 220));
  assert.equal(confirmed, 0);
  assert.equal(rolledBack, 1, '启动超时未完成健康确认自动回滚');
}

// 5) 非本地包环境不介入
{
  let calls = 0;
  const h = installUiBundleHealth({ localBundle: false, confirmFn: async () => { calls++; } });
  assert.equal(h.active, false);
  assert.equal(calls, 0);
}

console.log('PASS ui bundle health handshake (healthy confirm / error rollback / reject rollback / timeout rollback)');
