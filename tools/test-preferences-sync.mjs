#!/usr/bin/env node
// 偏好云同步协调器 + 原生镜像 + 纯合并模型回归测试（全部注入假依赖，零真实网络）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  accountCloudPayload, mergeAccountPayloads, sanitizeCloudPayload, prefsFromLegacy, defaultPreferences,
} from '../src/domain/prefs/model.js';
import { createPrefsCloudSync } from '../src/shared/prefs/cloud-sync.js';
import { readNativePrefsDoc, writeNativePrefsDoc } from '../src/shared/prefs/native-device.js';

const T0 = 1700000000000;
const mkAppearance = (preset = 'lemon', warmth = 0) => ({ preset, params: { yellowWarmth: warmth, paperTone: 50, gridStrength: 50, cardTopBand: true } });

// 1) 云端白名单绝不包含设备字段
const doc = defaultPreferences(T0);
doc.device.miniCardsEnabled = true;
const cp = accountCloudPayload(doc, T0);
const cpStr = JSON.stringify(cp);
assert.ok(!cpStr.includes('device') && !cpStr.includes('miniCardsEnabled') && !cpStr.includes('savedAtMs'));
ok('云端投影白名单严格剥离设备开关与本地时间戳');

// 2) 按字段时钟 LWW：两台设备改不同字段互不覆盖；相同时钟服务端优先
const local = { ...cp, appearance: mkAppearance('lemon', 0), sublineMode: 'tags', clocks: { appearance: T0 - 5000, sublineMode: T0, clusterSummary: 0 } };
const remote = { ...cp, appearance: mkAppearance('pure', 100), sublineMode: 'smart', clocks: { appearance: T0 - 1000, sublineMode: T0 - 5000, clusterSummary: 0 } };
const m = mergeAccountPayloads(local, remote, T0);
assert.equal(m.merged.appearance.preset, 'pure');
assert.equal(m.merged.sublineMode, 'tags');
assert.equal(m.changedLocal, true);
assert.equal(m.needPush, true);

const tieLocal = { ...local, sublineMode: 'tags', clocks: { ...local.clocks, sublineMode: T0 } };
const tieRemote = { ...remote, sublineMode: 'score', clocks: { ...remote.clocks, sublineMode: T0 } };
assert.equal(mergeAccountPayloads(tieLocal, tieRemote, T0).merged.sublineMode, 'score');
const poison = sanitizeCloudPayload({ appearance: mkAppearance(), clocks: { appearance: 9e15, sublineMode: 9e15, clusterSummary: 9e15 } }, T0).value;
assert.equal(poison.clocks.appearance, T0 + 5 * 60 * 1000);
const legacy = prefsFromLegacy(JSON.stringify({ preset: 'pure', params: { yellowWarmth: 100 }, sublineMode: 'tags' }), '1', T0);
assert.equal(legacy.device.miniCardsEnabled, true);
assert.equal(legacy.appearance.preset, 'pure');
ok('字段级时钟合并、平手服务端优先、防时钟毒化与旧键迁移全部正确');

function makeStoreHarness(initialDoc) {
  let cur = sanitizePrefsDoc(initialDoc);
  let cb = null;
  const applied = [];
  return {
    store: {
      getLocalDoc: () => JSON.parse(JSON.stringify(cur)),
      applyMergedAccount: (payload) => {
        applied.push(payload);
        cur = { ...cur, appearance: payload.appearance, sublineMode: payload.sublineMode, clusterSummary: payload.clusterSummary, clocks: { ...payload.clocks } };
      },
      onAccountPrefsChanged: (fn) => { cb = fn; return () => { cb = null; }; },
    },
    applied,
    editAppearance(preset, clock) {
      cur = { ...cur, appearance: mkAppearance(preset, preset === 'pure' ? 100 : 0) };
      cur.clocks.appearance = clock;
      if (cb) cb('appearance');
    },
  };
}
function sanitizePrefsDoc(d) { return JSON.parse(JSON.stringify(d)); }
function ok(msg) { console.log('✅ ' + msg); }

// 3) 游客全程零请求（start + 本地改动 + flush 都不触发 request）
{
  const calls = [];
  const h = makeStoreHarness(defaultPreferences(T0));
  const sync = createPrefsCloudSync({
    request: async (...args) => { calls.push(args); return { revision: 1, preferences: null }; },
    getToken: () => '', getUser: () => null, store: h.store, now: () => T0, debounceMs: 100000,
  });
  sync.start();
  h.editAppearance('pure', T0);
  await sync.flush();
  assert.equal(calls.length, 0, '游客偏好同步不得发出任何网络请求');
  sync.stop();
}
ok('游客 start/edit/flush 全路径 0 网络调用');

// 4) 成员合并不同字段 -> 本地落地远端配色、保留本地副行并推回合并结果
{
  const calls = [];
  let serverPrefs = remote;
  let serverRev = 3;
  const h = makeStoreHarness({ ...defaultPreferences(T0), appearance: local.appearance, sublineMode: 'tags', clocks: local.clocks });
  const sync = createPrefsCloudSync({
    request: async (method, url, { body } = {}) => {
      calls.push({ method, body });
      if (method === 'GET') return { revision: serverRev, updatedAtMs: T0, preferences: serverPrefs };
      serverPrefs = body.preferences; serverRev += 1;
      return { revision: serverRev, updatedAtMs: T0, preferences: serverPrefs };
    },
    getToken: () => 'tokA', getUser: () => ({ id: 'uA' }), store: h.store, now: () => T0, debounceMs: 100000,
  });
  sync.start();
  await sync.flush();
  assert.equal(h.applied.length, 1);
  assert.equal(h.applied[0].appearance.preset, 'pure');
  assert.equal(h.applied[0].sublineMode, 'tags');
  const puts = calls.filter((c) => c.method === 'PUT');
  assert.equal(puts.length, 1);
  assert.equal(puts[0].body.baseRevision, 3);
  assert.equal(serverPrefs.sublineMode, 'tags');
  sync.stop();
}
ok('成员首次拉取：远端新配色与本地新副行双保留，合并结果按 baseRevision 回写');

// 5) 409 冲突自动 GET 重合并并重试一次
{
  let serverRev = 5;
  let serverPrefs = { ...remote, revision: undefined };
  let putAttempts = 0;
  const h = makeStoreHarness({ ...defaultPreferences(T0), sublineMode: 'tags', clocks: { ...defaultPreferences(T0).clocks, sublineMode: T0 + 1000 } });
  const sync = createPrefsCloudSync({
    request: async (method, url, { body } = {}) => {
      if (method === 'GET') return { revision: serverRev, preferences: serverPrefs };
      putAttempts++;
      if (putAttempts === 1) throw Object.assign(new Error('conflict'), { status: 409 });
      serverRev += 1; serverPrefs = body.preferences;
      return { revision: serverRev, preferences: serverPrefs };
    },
    getToken: () => 'tokA', getUser: () => ({ id: 'uA' }), store: h.store, now: () => T0, debounceMs: 100000,
  });
  h.editAppearance('pure', T0 + 2000); // 在未 start 前不会进定时器（cb 尚未绑定），随后 flush 直接合并
  await sync.flush();
  assert.ok(putAttempts >= 2, '409 后必须重新拉取并再次 PUT');
  assert.equal(serverPrefs.appearance.preset, 'pure');
  assert.equal(sync.debugState().dirty, false);
  sync.stop();
}
ok('409 revision-conflict 自动拉新、按字段再合并并重试成功');

// 6) token 在请求途中被切换（退出或换号）：迟到响应直接丢弃，不污染新身份
{
  let token = 'tokOld';
  const h = makeStoreHarness(defaultPreferences(T0));
  const sync = createPrefsCloudSync({
    request: async (method) => {
      if (method === 'GET') { token = 'tokNew'; return { revision: 9, preferences: remote }; }
      throw new Error('不应发起 PUT');
    },
    getToken: () => token, getUser: () => ({ id: 'u' }), store: h.store, now: () => T0, debounceMs: 100000,
  });
  await sync.flush();
  assert.equal(h.applied.length, 0, '旧 token 的迟到响应绝不能写回新会话');
  sync.stop();
}
ok('token 中途切换时丢弃迟到云端响应，防止串号覆盖');

// 7) 原生 Preferences 镜像读写（模拟 App 换 origin 后 localStorage 为空）
{
  const mem = new Map();
  const root = { Capacitor: { Plugins: { Preferences: {
    async get({ key }) { return { value: mem.get(key) || null }; },
    async set({ key, value }) { mem.set(key, value); },
  } } } };
  assert.equal(await writeNativePrefsDoc(doc, root), true);
  const got = await readNativePrefsDoc(root);
  assert.equal(got.device.miniCardsEnabled, true);
  assert.equal(await readNativePrefsDoc({}), null, '普通浏览器无原生桥时优雅返回 null');
}
ok('原生 Preferences 本机镜像读写闭环与无桥降级正常');

// 8) 静态架构守护：不走静态 @capacitor import、不耦合旧 Outbox/runtime-sync
const nd = readFileSync(new URL('../src/shared/prefs/native-device.js', import.meta.url), 'utf8')
  .split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
assert.ok(!/import\s+[^'"\n]*['"]@capacitor/.test(nd), '原生桥适配严禁静态 import @capacitor');
const cs = readFileSync(new URL('../src/shared/prefs/cloud-sync.js', import.meta.url), 'utf8')
  .split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
assert.ok(!cs.includes('runtime-sync') && !cs.includes('sync-engine') && !cs.includes('outbox'), '偏好同步不得耦合旧 Outbox 状态机');
ok('静态边界守护通过：无静态 @capacitor 引用、与旧同步引擎完全解耦');
