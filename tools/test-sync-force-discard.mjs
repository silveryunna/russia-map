// Discard / 冲突「保留服务端」对扩展实体（note_fav / prefs）的 force 权威覆盖回归：
// 真实 Fastify /api/v1/sync/v2 服务端 + 真实 createSyncEngine + createEntityExtensions + 内存主库，
// 跑通 discardItem / resolveConflict('server') → restoreEntityFromServer 完整链路：
//  - note_fav：本地 ts 更大也必须被服务端快照整体覆盖（不做 LWW 合并）；云端 404 墓碑清空本地；冲突保留服务端同样真覆盖；
//  - prefs：云端 404 Discard 重置为服务端默认态（全 0 时钟）且有快照时正常覆盖；
//  - 所有 force 场景在 reconcileExtensions({ schedule:false }) 后 Outbox 必须保持为空（零反推入队）；
//  - 非 force 增量 pull 下 note_fav 的 LWW 合并不退化（本地 ts 更大的收藏遇到旧远端快照仍保留）。
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { accountCloudPayload, defaultPreferences } from '../src/domain/prefs/model.js';
import { readNoteFavDoc } from '../src/client/storage/note-fav-store.js';
import { isFavInDoc } from '../src/domain/note/favorites.js';
import { openTripStore, createMemoryDriver } from '../src/client/storage/trip-store.js';
import { createSyncEngine } from '../src/client/storage/sync-engine.js';
import { createSyncApi } from '../src/client/api/modules/sync.js';
import { createEntityExtensions } from '../src/client/storage/entity-extensions.js';

const T0 = 1700000000000;
function ok(msg) { console.log('✅ ' + msg); }

// note_fav 读写都经 note-fav-store 默认 storage（globalThis.localStorage），用内存 Map mock 并在结束时彻底清理
function mkStorage(init = {}) {
  const mem = new Map(Object.entries(init));
  return { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };
}
const prevLs = globalThis.localStorage;
globalThis.localStorage = mkStorage();

// 隔离的内存 PrefsService（与 test-preferences-sync 同款 harness）
function makePrefsHarness(initial) {
  let cur = JSON.parse(JSON.stringify(initial || defaultPreferences(T0)));
  return {
    store: {
      getLocalDoc: () => JSON.parse(JSON.stringify(cur)),
      applyMergedAccount: (payload) => {
        if (!payload || !payload.appearance) return;
        cur = { ...cur, appearance: payload.appearance, sublineMode: payload.sublineMode, clusterSummary: payload.clusterSummary, clocks: { ...payload.clocks } };
      },
    },
    edit(field, value, clock) { cur = { ...cur, [field]: value, clocks: { ...cur.clocks, [field]: clock } }; },
  };
}

const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026' } });
async function makeUserDeps(username, pw) {
  const adminTok = (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  await app.inject({ method: 'POST', url: '/api/v1/users', headers: { authorization: `Bearer ${adminTok}` }, payload: { username, password: pw } });
  const j = (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password: pw } })).json();
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url, 'http://local.test');
    const r = await app.inject({
      method: init.method || 'GET', url: u.pathname + u.search,
      headers: { ...(init.headers || {}), authorization: `Bearer ${j.token}` },
      ...(init.body !== undefined ? { payload: init.body } : {}),
    });
    return { ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, json: async () => r.json() };
  };
  return { userId: j.user.id, token: j.token, fetchImpl };
}
async function seedServer(token, entity, data, mutationId) {
  const r = await app.inject({
    method: 'POST', url: '/api/v1/sync/v2/push',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    payload: JSON.stringify({ clientSchemaVersion: 1, mutations: [{ mutationId, entity, id: 'self', op: 'upsert', baseRevision: 0, data }] }),
  });
  assert.equal(r.statusCode, 200, `seed ${entity} push HTTP 200: ${r.body}`);
  assert.equal(r.json().results[0].status, 'applied', `seed ${entity} applied: ${r.body}`);
}
let drvSeq = 0;
function freshStore() {
  const d = createMemoryDriver();
  d.lockName = 'force-discard-t-' + (++drvSeq);
  return openTripStore({ driver: d, syncOutbox: true });
}
function makeEngine(store, userId, fetchImpl, prefsStore) {
  return createSyncEngine({
    store, userId, api: createSyncApi({ fetchImpl }),
    extensions: createEntityExtensions({ store, prefsStore }).extensions,
    autoFlush: false, autoPullOnStart: false,
    timerSet: (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  });
}
const setFavLocal = (doc) => globalThis.localStorage.setItem('note.favs.v1', JSON.stringify(doc));
const obItems = (store, entity) => store.listOutbox().then((l) => l.filter((i) => i.entity === entity));

try {
  // ── 用例 A：note_fav 本地 ts 更大，Discard 必须整体覆盖为云端快照（不 LWW 合并）、零反推 ──
  {
    const u = await makeUserDeps('fdusera', 'FdUserA!123456');
    const serverDoc = { version: 1, items: { n1: { on: false, ts: 1000 } }, clock: 1000 };
    await seedServer(u.token, 'note_fav', serverDoc, 'fd-a-seed-1');
    setFavLocal({ version: 1, items: { n1: { on: true, ts: 900000 } }, clock: 900000 }); // 本地 ts 更大且 on:true
    const store = await freshStore();
    const h = makePrefsHarness();
    const engine = makeEngine(store, u.userId, u.fetchImpl, h.store);
    await engine.reconcileExtensions({ schedule: false });
    const pend = (await obItems(store, 'note_fav')).filter((i) => i.status === 'pending');
    assert.equal(pend.length, 1, '本地较新收藏已入 Outbox');
    const r = await engine.discardItem(pend[0].id);
    assert.equal(r.ok, true, JSON.stringify(r));
    const local = readNoteFavDoc();
    assert.deepEqual(local, { version: 1, items: { n1: { on: false, ts: 1000 } }, clock: 1000 }, 'Discard 后本地与云端快照完全一致（ts 更大的本地收藏被丢弃）');
    assert.equal(isFavInDoc(local, 'n1'), false);
    assert.equal((await store.listOutbox()).length, 0, 'Discard 后 Outbox 清空');
    await engine.reconcileExtensions({ schedule: false });
    assert.equal((await store.listOutbox()).length, 0, 'Discard 后 reconcile 零反推（Outbox 仍为空）');
    ok('A) note_fav 本地 ts 更大 Discard 真覆盖云端快照且零反推');
  }

  // ── 用例 B：note_fav 云端 404，Discard 清空本地收藏、零反推 ──
  {
    const u = await makeUserDeps('fduserb', 'FdUserB!123456');
    // 不 seed 服务端 → getEntitySnapshot 404
    setFavLocal({ version: 1, items: { n9: { on: true, ts: 5000 }, n8: { on: true, ts: 6000 } }, clock: 6000 });
    const store = await freshStore();
    const h = makePrefsHarness();
    const engine = makeEngine(store, u.userId, u.fetchImpl, h.store);
    await engine.reconcileExtensions({ schedule: false });
    const pend = await obItems(store, 'note_fav');
    assert.equal(pend.length, 1, '本地收藏已入 Outbox');
    const r = await engine.discardItem(pend[0].id);
    assert.equal(r.ok, true, JSON.stringify(r));
    const local = readNoteFavDoc();
    assert.deepEqual(local, { version: 1, items: {}, clock: 0 }, '云端 404 Discard 后本地收藏清空为空文档');
    assert.equal((await store.listOutbox()).length, 0, 'Discard 后 Outbox 清空');
    await engine.reconcileExtensions({ schedule: false });
    assert.equal((await store.listOutbox()).length, 0, '云端 404 Discard 后 reconcile 零反推');
    ok('B) note_fav 云端 404 Discard 清空本地为空文档且零反推');
  }

  // ── 用例 C：冲突项 resolveConflict(id, 'server') 同样真覆盖、零反推 ──
  {
    const u = await makeUserDeps('fduserc', 'FdUserC!123456');
    const serverDoc = { version: 1, items: { n1: { on: false, ts: 1000 }, n2: { on: true, ts: 2000 } }, clock: 2000 };
    await seedServer(u.token, 'note_fav', serverDoc, 'fd-c-seed-1');
    const localDoc = { version: 1, items: { n1: { on: true, ts: 900000 } }, clock: 900000 };
    setFavLocal(localDoc);
    const store = await freshStore();
    const h = makePrefsHarness();
    const engine = makeEngine(store, u.userId, u.fetchImpl, h.store);
    const rec = await engine.outbox.enqueue({ entity: 'note_fav', entityId: 'self', op: 'upsert', data: localDoc, baseRevision: 1 });
    await engine.outbox.patch(rec.id, { status: 'conflict', serverRevision: 2, serverData: serverDoc, lastError: '远端已有更新版本' });
    const r = await engine.resolveConflict(rec.id, 'server');
    assert.equal(r.ok, true, JSON.stringify(r));
    const local = readNoteFavDoc();
    assert.deepEqual(local, { version: 1, items: { n1: { on: false, ts: 1000 }, n2: { on: true, ts: 2000 } }, clock: 2000 }, '冲突保留服务端后本地整体等于服务端快照');
    assert.equal((await store.listOutbox()).length, 0, '冲突项处理后出队');
    await engine.reconcileExtensions({ schedule: false });
    assert.equal((await store.listOutbox()).length, 0, '冲突保留服务端后 reconcile 零反推');
    ok("C) 冲突项 resolveConflict('server') 真覆盖不反推");
  }

  // ── 用例 D：prefs 云端 404 Discard 重置为默认态；有快照时 force 覆盖正常 ──
  {
    const u = await makeUserDeps('fduserd', 'FdUserD!123456');
    setFavLocal({ version: 1, items: {}, clock: 0 }); // 隔离其它用例的收藏残留，本用例只验 prefs
    const h = makePrefsHarness();
    h.edit('sublineMode', 'tags', T0 + 1000); // 本地未推修改
    const store = await freshStore();
    const engine = makeEngine(store, u.userId, u.fetchImpl, h.store);
    await engine.reconcileExtensions({ schedule: false });
    const pend = await obItems(store, 'prefs');
    assert.equal(pend.length, 1, '本地偏好修改已入 Outbox');
    const r = await engine.discardItem(pend[0].id);
    assert.equal(r.ok, true, JSON.stringify(r));
    const doc = h.store.getLocalDoc();
    assert.equal(doc.sublineMode, 'smart', '云端 404 Discard 后 sublineMode 重置为服务端默认态');
    assert.equal(doc.clusterSummary, true, '云端 404 Discard 后 clusterSummary 重置为默认态');
    assert.ok(Object.values(doc.clocks).every((c) => Number(c) === 0), '云端 404 Discard 后 clocks 全 0（不触发反推）');
    assert.equal((await store.listOutbox()).length, 0, 'prefs Discard 后 Outbox 清空');
    await engine.reconcileExtensions({ schedule: false });
    assert.equal((await store.listOutbox()).length, 0, 'prefs 云端 404 Discard 后 reconcile 零反推');

    // D2：有云端快照时 prefs force 覆盖正常
    const seedDoc = defaultPreferences(T0);
    seedDoc.appearance = { preset: 'pure', params: { yellowWarmth: 100, paperTone: 50, gridStrength: 50, cardTopBand: true }, dialFinish: 'silver' };
    seedDoc.sublineMode = 'score';
    seedDoc.clusterSummary = false;
    seedDoc.clocks = { appearance: T0 + 100, sublineMode: T0 + 100, clusterSummary: T0 + 100 };
    await seedServer(u.token, 'prefs', accountCloudPayload(seedDoc, T0), 'fd-d-seed-1');
    h.edit('sublineMode', 'tags', T0 + 9000); // 本地又改成未推的脏值
    await engine.reconcileExtensions({ schedule: false });
    const pend2 = await obItems(store, 'prefs');
    assert.equal(pend2.length, 1, '第二轮本地脏修改已入 Outbox');
    const r2 = await engine.discardItem(pend2[0].id);
    assert.equal(r2.ok, true, JSON.stringify(r2));
    const doc2 = h.store.getLocalDoc();
    assert.equal(doc2.sublineMode, 'score', '有快照时 prefs Discard 恢复服务端 sublineMode');
    assert.equal(doc2.appearance.preset, 'pure', '有快照时 prefs Discard 恢复服务端 appearance');
    assert.equal(doc2.clusterSummary, false);
    await engine.reconcileExtensions({ schedule: false });
    assert.equal((await store.listOutbox()).length, 0, 'prefs 有快照 Discard 后 reconcile 零反推');
    ok('D) prefs 云端 404 重置默认态零反推 + 有快照 force 覆盖正常');
  }

  // ── 用例 E：非 force 增量 pull 下 note_fav LWW 合并不退化（本地较新收藏保留）──
  {
    const u = await makeUserDeps('fdusere', 'FdUserE!123456');
    const serverDoc = { version: 1, items: { n1: { on: false, ts: 1000 }, n2: { on: true, ts: 2000 } }, clock: 2000 };
    await seedServer(u.token, 'note_fav', serverDoc, 'fd-e-seed-1');
    setFavLocal({ version: 1, items: { n1: { on: true, ts: 900000 } }, clock: 900000 }); // 本地 n1 ts 更大
    const store = await freshStore();
    const h = makePrefsHarness();
    const engine = makeEngine(store, u.userId, u.fetchImpl, h.store);
    await engine.pull();
    const local = readNoteFavDoc();
    assert.equal(isFavInDoc(local, 'n1'), true, '非 force 增量 pull：本地 ts 更大的收藏不被旧远端快照覆盖');
    assert.equal(isFavInDoc(local, 'n2'), true, '非 force 增量 pull：远端新收藏正常合并进本地');
    ok('E) 非 force 增量 pull 的 note_fav LWW 合并未退化');
  }
} finally {
  await app.close();
  if (prevLs === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevLs;
}

console.log('\nPASS sync force discard：扩展实体 Discard/保留服务端真覆盖、404 重置、零反推、增量 LWW 不退化');
