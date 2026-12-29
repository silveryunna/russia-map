#!/usr/bin/env node
// Prefs 偏好统一经 SyncCore 同步的回归测试（P1.3 取代旧 prefs/cloud-sync.js 多轨协调器测试）：
// 保留纯模型白名单/LWW 与原生 Preferences 本机镜像用例；同步链路全部在真实 Fastify /api/v1/sync/v2 上实证：
//  - 本地编辑对账进统一 Outbox、只请求 /sync/v2 绝不发 /me/preferences、device 字段服务端剥离；
//  - 跨设备拉取收敛且零回声入队、fieldMerge 跨设备不同字段合并并通过 push serverData 即时回写本机；
//  - 「localStorage 已改但未来得及入队即崩溃」由下次引擎 start() 基线对账自动补入 Outbox；
//  - Discard 扩展实体用服务端权威快照恢复本地未推修改且更新基线（不立即反弹重传）；静态守卫旧轨零残留。
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createApp } from '../server/app.js';
import {
  accountCloudPayload, mergeAccountPayloads, sanitizeCloudPayload, prefsFromLegacy, defaultPreferences,
} from '../src/domain/prefs/model.js';
import { openTripStore, createMemoryDriver } from '../src/client/storage/trip-store.js';
import { createSyncEngine } from '../src/client/storage/sync-engine.js';
import { createSyncApi } from '../src/client/api/modules/sync.js';
import { createEntityExtensions } from '../src/client/storage/entity-extensions.js';
import { writeNativePrefsDoc, readNativePrefsDoc } from '../src/shared/prefs/native-device.js';

const T0 = 1700000000000;
const mkAppearance = (preset = 'lemon', warmth = 0) => ({ preset, params: { yellowWarmth: warmth, paperTone: 50, gridStrength: 50, cardTopBand: true } });
function ok(msg) { console.log('✅ ' + msg); }

// 1) 云端白名单绝不包含设备字段
const doc = defaultPreferences(T0);
doc.device.miniCardsEnabled = true;
const cp = accountCloudPayload(doc, T0);
assert.ok(!JSON.stringify(cp).includes('device') && !JSON.stringify(cp).includes('miniCardsEnabled') && !JSON.stringify(cp).includes('savedAtMs'));
ok('1) 云端投影白名单严格剥离设备开关与本地时间戳');

// 2) 按字段时钟 LWW（保留原纯模型用例）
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
ok('2) 字段级时钟合并、平手服务端优先、防时钟毒化与旧键迁移全部正确');

// 隔离模拟每台设备各自独立的内存 PrefsService（带 applyMergedAccount 无回声特性 + 可控本地时钟 edit）
function makePrefsHarness(initial) {
  let cur = JSON.parse(JSON.stringify(initial || defaultPreferences(T0)));
  const applied = [];
  return {
    applied,
    store: {
      getLocalDoc: () => JSON.parse(JSON.stringify(cur)),
      applyMergedAccount: (payload) => {
        applied.push(payload);
        if (!payload || !payload.appearance) return;
        cur = { ...cur, appearance: payload.appearance, sublineMode: payload.sublineMode, clusterSummary: payload.clusterSummary, clocks: { ...payload.clocks } };
      },
    },
    edit(field, value, clock) {
      cur = { ...cur, [field]: value, clocks: { ...cur.clocks, [field]: clock } };
    },
  };
}

const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026' } });
async function makeUserDeps(username, pw) {
  const adminTok = (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  await app.inject({ method: 'POST', url: '/api/v1/users', headers: { authorization: `Bearer ${adminTok}` }, payload: { username, password: pw } });
  const j = (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password: pw } })).json();
  const urls = [];
  const fetchImpl = async (url, init = {}) => {
    urls.push((init.method || 'GET') + ' ' + String(url).split('?')[0]);
    const u = new URL(url, 'http://local.test');
    const r = await app.inject({
      method: init.method || 'GET', url: u.pathname + u.search,
      headers: { ...(init.headers || {}), authorization: `Bearer ${j.token}` },
      ...(init.body !== undefined ? { payload: init.body } : {}),
    });
    return { ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, json: async () => r.json() };
  };
  return { userId: j.user.id, token: j.token, fetchImpl, urls };
}

let drvSeq = 0;
function freshStore() {
  const d = createMemoryDriver();
  d.lockName = 'pref-sync-t-' + (++drvSeq);
  return openTripStore({ driver: d, syncOutbox: true });
}
function makeEngine(store, userId, fetchImpl, prefsStore, { autoFlush = false, autoPullOnStart = false } = {}) {
  const ext = createEntityExtensions({ store, prefsStore }).extensions;
  return createSyncEngine({
    store, userId, api: createSyncApi({ fetchImpl }), extensions: ext,
    autoFlush, autoPullOnStart,
    timerSet: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  });
}

try {
  const ua = await makeUserDeps('synprefa', 'PrefA!123456');

  // 3) 本地编辑对账 → 统一 Outbox → 只走 /sync/v2 → 写统一流水且剥离 device
  const hA = makePrefsHarness();
  hA.edit('sublineMode', 'tags', T0 + 1000);
  const sA = await freshStore();
  const eA = makeEngine(sA, ua.userId, ua.fetchImpl, hA.store);
  await eA.reconcileExtensions({ schedule: false });
  assert.ok((await sA.listOutbox()).some((i) => i.entity === 'prefs' && i.entityId === 'self'), '对账后 prefs 变更进入统一 Outbox 表');
  await eA.syncNow();
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM user_preferences').get().c, 1);
  assert.ok(app.niuma.db.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type = 'prefs'").get().c >= 1, 'prefs 写入统一 sync_ops 流水');
  const prefsRowJson = app.niuma.db.prepare('SELECT data_json FROM user_preferences').get().data_json;
  assert.ok(!prefsRowJson.includes('device') && !prefsRowJson.includes('miniCardsEnabled'), '服务端落库剥离 device 开关');
  assert.ok(ua.urls.length > 0 && ua.urls.every((u) => u.includes('/api/v1/sync/v2/')), '同步请求全部且只走 /api/v1/sync/v2：' + ua.urls.join(', '));
  ok('3) 本地偏好经对账入统一 Outbox、只走 /sync/v2、写统一流水');

  // 4) 跨设备 pull 收敛零回声 + fieldMerge 并发不同字段合并并回写本机
  const hB = makePrefsHarness();
  const sB = await freshStore();
  const eB = makeEngine(sB, ua.userId, ua.fetchImpl, hB.store);
  await eB.pull();
  assert.equal(hB.store.getLocalDoc().sublineMode, 'tags', '设备 B pull 到 A 的偏好');
  assert.equal((await sB.listOutbox()).filter((i) => i.entity === 'prefs').length, 0, 'pull 应用远端偏好零回声入队');

  hA.edit('appearance', mkAppearance('lemon', 88), T0 + 5000);
  hB.edit('clusterSummary', false, T0 + 6000);
  await eA.reconcileExtensions({ schedule: false });
  await eA.flush(); // A 先推 appearance=lemon
  await eB.reconcileExtensions({ schedule: false });
  await eB.flush(); // B 未 pull 直接推（fieldMerge 免 409 自动合并 A 的 appearance，serverData 回写 B 本地）
  assert.equal(hB.store.getLocalDoc().appearance.preset, 'lemon', 'B push 后通过 serverData 合并快照即时拿到 A 的 appearance 字段');
  assert.equal(hB.store.getLocalDoc().clusterSummary, false, 'B 自身的 clusterSummary 修改保留');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM user_preferences').get().c, 1, '全账号仍只有一行 prefs');
  ok('4) 跨设备并发改不同字段 fieldMerge 无冲突合并、serverData 回写本机、pull 零回声');

  // 5) localStorage 已改但未入 Outbox 即崩溃 → 重启新 engine start() 基线对账自动补传
  hA.edit('sublineMode', 'score', T0 + 9000);
  assert.equal((await sA.listOutbox()).filter((i) => i.entity === 'prefs').length, 0, '模拟崩溃窗口：改动尚未进 Outbox');
  // 同一本地库 store、全新 engine 实例模拟进程重启（内存 store 单库实例保持一致，重跑 start 流程）
  await eA.stop();
  const eARe = makeEngine(sA, ua.userId, ua.fetchImpl, hA.store, { autoFlush: true, autoPullOnStart: true });
  await eARe.start();
  await eARe.syncNow();
  assert.equal(app.niuma.db.prepare("SELECT json_extract(data_json, '$.sublineMode') AS sm FROM user_preferences").get().sm, 'score', '重启对账自动补传了崩溃前未入队的本地修改');
  assert.equal((await sA.listOutbox()).filter((i) => i.entity === 'prefs').length, 0, '补传后队列清空');
  await eARe.stop();
  ok('5) localStorage→Outbox 跨存储崩溃窗口由启动基线对账兜底补传');

  // 6) Discard 扩展实体：本地未推的脏修改恢复为服务端权威值，且更新基线不立即重传
  hA.edit('sublineMode', 'tags', T0 + 12000); // 本地未推改成 tags（服务端是 score）
  await eA.reconcileExtensions({ schedule: false });
  const pend = (await sA.listOutbox()).find((i) => i.entity === 'prefs');
  assert.ok(pend, '未推修改已入 Outbox');
  const rDisc = await eA.discardItem(pend.id);
  assert.equal(rDisc.ok, true, JSON.stringify(rDisc));
  assert.equal(hA.store.getLocalDoc().sublineMode, 'score', 'Discard 后本地脏值被服务端最新值 score 覆盖');
  assert.equal((await sA.listOutbox()).length, 0, 'Discard 后队列清空');
  await eA.reconcileExtensions({ schedule: false });
  assert.equal((await sA.listOutbox()).length, 0, 'Discard 后基线已对齐服务端，reconcile 不会把旧值重新入队');
  ok('6) Discard 扩展实体恢复服务端权威值且基线同步更新不弹回');
} finally {
  await app.close();
}

// 7) 原生 Preferences 镜像读写（保留）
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
ok('7) 原生 Preferences 本机镜像读写闭环与无桥降级正常');

// 8) 静态架构守护：旧独立协调器已删除、PrefsService 不直连网络、不引用旧 cloud-sync
{
  const root = new URL('../', import.meta.url);
  assert.ok(!existsSync(new URL('src/shared/prefs/cloud-sync.js', root)), '旧 src/shared/prefs/cloud-sync.js 必须已删除');
  const serviceSrc = readFileSync(new URL('src/shared/prefs/service.js', root), 'utf8')
    .split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  assert.ok(!serviceSrc.includes('cloud-sync') && !serviceSrc.includes('/api/v1/me/preferences') && !serviceSrc.includes('startAccountPrefsSync'), 'PrefsService 不得再内嵌独立云请求协调器');
  const extSrc = readFileSync(new URL('src/client/storage/entity-extensions.js', root), 'utf8');
  assert.ok(!extSrc.includes('/api/v1/me/preferences'), 'prefs EntityHandler 只经 SyncCore push/pull，不直连旧偏好 PUT 接口');
  const nd = readFileSync(new URL('src/shared/prefs/native-device.js', root), 'utf8')
    .split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  assert.ok(!/import\s+[^'"\n]*['"]@capacitor/.test(nd), '原生桥适配严禁静态 import @capacitor');
}
ok('8) 静态守卫通过：旧协调器文件已删、无独立偏好写接口请求、原生桥纯运行时探测');

console.log('\nPrefs 统一 SyncCore 同步与原生镜像回归测试全部通过');
