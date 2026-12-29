#!/usr/bin/env node
// 点位分类双层覆盖测试（P1.3）：
// - 保留：双层优先级合成、本地键按身份分区、公共发布器（public-publish，公共在线直写留待 P2 收口）；
// - 替换原个人多轨协调器（已退役 sync-personal.js）为：个人分类经统一 SyncCore `taxonomy_personal` 实体同步 ——
//   deletedKeys 删除意图、跨设备按键 fieldMerge 合并、无回声入队、断网重启补推、旧 REST PUT 壳写同一 sync_ops 流水、静态单轨守卫。
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';
import { createTaxonomyIndex } from '../src/shared/taxonomy/index-store.js';
import { createTaxonomyRuntime, taxonomyDraftStorageKey, TAXONOMY_PUBLIC_CACHE_KEY } from '../src/shared/taxonomy/runtime.js';
import { createPublicCatalogPublisher, refreshPublicCatalog } from '../src/shared/taxonomy/public-publish.js';
import { validateDraftsMap } from '../src/domain/taxonomy/model.js';
import { openTripStore, createMemoryDriver } from '../src/client/storage/trip-store.js';
import { createSyncEngine } from '../src/client/storage/sync-engine.js';
import { createSyncApi } from '../src/client/api/modules/sync.js';
import { createEntityExtensions, createTaxonomyPersonalSyncController } from '../src/client/storage/entity-extensions.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const allPoints = JSON.parse(readFileSync(resolve(repoRoot, 'data/points.json'), 'utf8'));
const pts = allPoints.filter((p) => !p.pending).slice(0, 60);

function memStorage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => m.delete(k) };
}
const clone = (x) => JSON.parse(JSON.stringify(x));

// 1) 双层优先级：base → public → personal，清除上层逐层回落；公共批量替换不触发个人持久化
{
  const p = pts.find((x) => x.type !== '餐饮');
  const baseCid = createTaxonomyIndex({ points: [p] }).categoryIdOfPoint(p);
  let persistCount = 0; const batchEvents = [];
  const idx = createTaxonomyIndex({
    points: [p],
    onPersist: () => { persistCount++; return true; },
  });
  idx.onChange((ids) => batchEvents.push(ids));
  idx.replacePublicDrafts({ [p.id]: { categoryId: 'food.dining', facets: [] } });
  assert.equal(idx.categoryIdOfPoint(p), 'food.dining', '公共层覆盖基础层');
  assert.equal(persistCount, 0, '公共层替换绝不写个人持久化端口');
  idx.applyDraft(p.id, { categoryId: 'culture.museum', facets: ['feature.free'] });
  assert.equal(idx.categoryIdOfPoint(p), 'culture.museum', '个人层覆盖公共层');
  assert.equal(persistCount, 1);
  idx.resetDraft(p.id);
  assert.equal(idx.categoryIdOfPoint(p), 'food.dining', '清除个人层后回落到公共层而非基础层');
  idx.replacePublicDrafts({});
  assert.equal(idx.categoryIdOfPoint(p), baseCid, '清除公共层后回落到基础分类');
  assert.ok(batchEvents.every((arr) => Array.isArray(arr)), 'onChange 统一传变更 id 数组');

  assert.equal(validateDraftsMap({ a: { categoryId: 'food.dining', facets: [] } }).ok, true);
  assert.equal(validateDraftsMap({ a: { categoryId: 'bad.cat', facets: [] } }).ok, false);
  assert.equal(validateDraftsMap([]).ok, false);
}

// 2) 本地键按身份分区（游客与成员、成员 A 与 B 互不串键）
{
  const s = memStorage();
  assert.notEqual(taxonomyDraftStorageKey(null), taxonomyDraftStorageKey('u1'));
  assert.notEqual(taxonomyDraftStorageKey('u1'), taxonomyDraftStorageKey('u2'));
  const rGuest = createTaxonomyRuntime(pts, { storage: s, userId: null });
  const rU1 = createTaxonomyRuntime(pts, { storage: s, userId: 'u1' });
  const p = pts[0];
  rGuest.applyDraft(p.id, { categoryId: 'food.dining', facets: [] });
  assert.equal(rU1.hasPersonalDraft(p.id), false, '游客草稿不污染成员分区');
  rU1.applyDraft(p.id, { categoryId: 'culture.museum', facets: [] });
  assert.equal(rGuest.categoryIdOfPoint(p), 'food.dining');
  assert.notEqual(taxonomyDraftStorageKey(null), TAXONOMY_PUBLIC_CACHE_KEY);
}

// 3) 统一 SyncCore taxonomy_personal 全流程（真实 Fastify + node:sqlite）
const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026' } });
let seq = 0;
async function makeDevice(username, pw, { sharedUser = null } = {}) {
  let token = sharedUser ? sharedUser.token : null;
  let userId = sharedUser ? sharedUser.userId : null;
  if (!sharedUser) {
    const adminTok = (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
    await app.inject({ method: 'POST', url: '/api/v1/users', headers: { authorization: `Bearer ${adminTok}` }, payload: { username, password: pw } });
    const j = (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username, password: pw } })).json();
    token = j.token; userId = j.user.id;
  }
  const urls = [];
  const fetchImpl = async (url, init = {}) => {
    urls.push((init.method || 'GET') + ' ' + String(url).split('?')[0]);
    const u = new URL(url, 'http://local.test');
    const r = await app.inject({
      method: init.method || 'GET', url: u.pathname + u.search,
      headers: { ...(init.headers || {}), authorization: `Bearer ${token}` },
      ...(init.body !== undefined ? { payload: init.body } : {}),
    });
    return { ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, json: async () => r.json() };
  };
  const d = createMemoryDriver(); d.lockName = 'tax-t-' + (++seq);
  const store = await openTripStore({ driver: d, syncOutbox: true });
  const taxonomyRef = { current: null, applying: 0 }; // 每台模拟设备独立 ref（模拟不同浏览器上下文）
  const extensions = createEntityExtensions({ store, taxonomyRef }).extensions;
  const engine = createSyncEngine({ store, userId, api: createSyncApi({ fetchImpl }), extensions, autoFlush: false });
  const storage = memStorage(); // 该设备独立 localStorage
  const index = createTaxonomyRuntime(pts, { storage, userId });
  const controller = createTaxonomyPersonalSyncController({
    index, taxonomyRef,
    engineProvider: async () => engine,
  });
  await controller.start();
  return { userId, token, urls, store, engine, index, controller };
}

try {
  const pA = pts[1].id, pB = pts[2].id, pC = pts[3].id;
  const dev1 = await makeDevice('taxu1', 'TaxPass!1234');
  const userInfo = { token: dev1.token, userId: dev1.userId };
  const dev2 = await makeDevice('taxu2b', 'TaxPass!1234', { sharedUser: userInfo });

  // a) 离线本地改 → 重启补推（离线时 flush 保留队列，重开新引擎后补推成功）
  dev1.engine.onlineFn = () => false; // 关闭网络
  // createSyncEngine 解构 onlineFn 在工厂参数捕获（不可后赋值）→ 用专用离线设备测离线重启场景
  const offStore = await openTripStore({ driver: createMemoryDriver(), syncOutbox: true });
  let onlineFlag = false;
  const offRef = { current: null, applying: 0 };
  const offExts = createEntityExtensions({ store: offStore, taxonomyRef: offRef }).extensions;
  const offFetch = async () => { throw Object.assign(new Error('offline'), { status: 0 }); };
  const offEngine = createSyncEngine({ store: offStore, userId: dev1.userId, api: createSyncApi({ fetchImpl: offFetch }), onlineFn: () => onlineFlag, extensions: offExts, autoFlush: false });
  const offStorage = memStorage();
  const offIdx = createTaxonomyRuntime(pts, { storage: offStorage, userId: dev1.userId });
  const offCtrl = createTaxonomyPersonalSyncController({ index: offIdx, taxonomyRef: offRef, engineProvider: async () => offEngine });
  await offCtrl.start();
  offIdx.applyDraft(pA, { categoryId: 'food.dining', facets: ['feature.free'] });
  await offEngine.reconcileExtensions({ schedule: false });
  assert.ok((await offStore.listOutbox()).some((i) => i.entity === 'taxonomy_personal'), '离线个人分类变更进入统一 Outbox');
  offCtrl.dispose();
  // 模拟重开页面：同一 localStorage（offStorage）恢复新 index，新引擎启动对账后联网补推
  onlineFlag = true;
  const newIdx = createTaxonomyRuntime(pts, { storage: offStorage, userId: dev1.userId });
  assert.ok(newIdx.hasPersonalDraft(pA), '本机 localStorage 恢复了离线草稿');
  await dev1.engine.syncNow().catch(() => {});
  // 用真实网络引擎直接对该 offStore 续传（同一用户 token）
  const retryEngine = createSyncEngine({ store: offStore, userId: dev1.userId, api: createSyncApi({ fetchImpl: async (url, init = {}) => {
    const u = new URL(url, 'http://local.test');
    const r = await app.inject({ method: init.method || 'GET', url: u.pathname + u.search, headers: { ...(init.headers || {}), authorization: `Bearer ${dev1.token}` }, ...(init.body !== undefined ? { payload: init.body } : {}) });
    return { ok: r.statusCode < 300, status: r.statusCode, json: async () => r.json() };
  } }), onlineFn: () => true, extensions: createEntityExtensions({ store: offStore, taxonomyRef: { current: newIdx, applying: 0 } }).extensions, autoFlush: false });
  await retryEngine.syncNow();
  const rowDataAfterRetry = JSON.parse(app.niuma.db.prepare('SELECT data_json FROM member_taxonomy_overrides WHERE owner_id = ?').get(dev1.userId).data_json);
  assert.equal(rowDataAfterRetry[pA]?.categoryId, 'food.dining', '离线重启后个人分类补推入服务端');
  void offIdx;
  void offEngine;

  // b) 跨设备 pull 收到且零回声入队
  await dev2.engine.syncNow();
  assert.ok(dev2.index.serializeDrafts()[pA], '设备 2 pull 到设备 1 的个人分类草稿');
  assert.equal((await dev2.store.listOutbox()).filter((i) => i.entity === 'taxonomy_personal').length, 0, 'pull 应用远端分类后零回声入队');

  // c) 两端离线并发改不同点位 → 服务端 fieldMerge 合并 + deletedKeys 不丢键 → 两端收敛一致
  dev1.index.applyDraft(pB, { categoryId: 'culture.museum', facets: [] });
  dev2.index.applyDraft(pC, { categoryId: 'stay.lodging', facets: [] });
  await dev1.controller.flush(); // 设备 1 推（含 pA+pB）
  // 设备 2 不先 pull，直接 reconcile + flush（syncNow 内部先 pull 但因 Outbox 有 self 未决项而跳过本地覆盖，push 经服务端 fieldMerge 合并）
  await dev2.engine.reconcileExtensions({ schedule: false });
  await dev2.engine.flush();
  const srvDrafts1 = JSON.parse(app.niuma.db.prepare('SELECT data_json FROM member_taxonomy_overrides WHERE owner_id = ?').get(dev1.userId).data_json);
  assert.ok(srvDrafts1[pB] && srvDrafts1[pC] && srvDrafts1[pA], '服务端合并后同时包含两端各自新增的点位覆盖');
  assert.ok(dev2.index.serializeDrafts()[pB] && dev2.index.serializeDrafts()[pC], '设备 2 通过 serverData 合并结果本地即时同时拥有两端修改');
  await dev1.engine.syncNow();
  assert.ok(dev1.index.serializeDrafts()[pC], '设备 1 随后 pull 也拿到设备 2 的修改，两端收敛一致');

  // d) 恢复默认删除（deletedKeys 显式传递）→ 服务端与对端删除，不复活
  dev1.index.resetDraft(pA);
  await dev1.controller.flush();
  const afterDel = JSON.parse(app.niuma.db.prepare('SELECT data_json FROM member_taxonomy_overrides WHERE owner_id = ?').get(dev1.userId).data_json);
  assert.equal(afterDel[pA], undefined, '服务端已删除恢复默认点位覆盖');
  await dev2.engine.syncNow();
  assert.equal(dev2.index.serializeDrafts()[pA], undefined, '对端 pull 后同步删除不复活');
  assert.ok(dev2.index.serializeDrafts()[pC], '删除 pA 不影响其它保留项 pC');

  // e) 旧 REST PUT 壳（兼容旧缓存页面）写入也走同一 sync_ops 流水 → v2 pull 能拉到
  const curDrafts = JSON.parse(app.niuma.db.prepare('SELECT data_json FROM member_taxonomy_overrides WHERE owner_id = ?').get(dev1.userId).data_json);
  const restPut = await app.inject({
    method: 'PUT', url: '/api/v1/me/taxonomy-overrides',
    headers: { authorization: `Bearer ${dev1.token}`, 'content-type': 'application/json' },
    payload: { drafts: { ...curDrafts, [pts[4].id]: { categoryId: 'nature.park', facets: [] } }, baseRevision: Number(app.niuma.db.prepare('SELECT revision FROM member_taxonomy_overrides WHERE owner_id=?').get(dev1.userId).revision) },
  });
  assert.equal(restPut.statusCode, 200, JSON.stringify(restPut.json()));
  const opsTaxCount = app.niuma.db.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type='taxonomy_personal' AND user_id=?").get(dev1.userId).c;
  assert.ok(opsTaxCount >= 5, '旧 PUT 兼容壳同样写入 sync_ops 流水（次数含合并后真实变化）');
  // 设备 2 本地清干净 Outbox 后直接 pull（不经 push）也能拿到旧 REST PUT 写入的新增项
  await dev2.engine.pull();
  assert.ok(dev2.index.serializeDrafts()[pts[4].id], '旧 REST PUT 写入的修改能被 v2 pull 拉到（无独立流水漏同步）');

  // 请求路径单轨验证：两个模拟设备从未向 /me/taxonomy-overrides 发过 PUT
  const allPut = [...dev1.urls, ...dev2.urls].filter((u) => u.startsWith('PUT') && u.includes('/me/taxonomy'));
  assert.deepEqual(allPut, [], '客户端个人分类同步绝不发旧 REST 直写 PUT');
  dev1.controller.dispose(); dev2.controller.dispose();
} finally {
  await app.close();
}

// 4) 公共发布器：写前拉新 revision、409 重试一次、保留其它公共点、绝不触碰个人层（保留原用例）
{
  const target = pts[3];
  const pubState = { overrides: { p_ext: { categoryId: 'stay.lodging', facets: [] } }, revision: 1, failOnce: true };
  const api = {
    async getPublicOverrides() { return { overrides: clone(pubState.overrides), revision: pubState.revision }; },
    async putPublicOverrides(overrides, baseRev) {
      if (pubState.failOnce) {
        pubState.failOnce = false;
        pubState.overrides.p_other_admin = { categoryId: 'culture.museum', facets: [] };
        pubState.revision += 1;
        throw Object.assign(new Error('conflict'), { status: 409, code: 'revision-conflict' });
      }
      if (baseRev !== pubState.revision) throw Object.assign(new Error('conflict'), { status: 409, code: 'revision-conflict' });
      pubState.overrides = clone(overrides); pubState.revision += 1;
      return { overrides: clone(pubState.overrides), revision: pubState.revision };
    },
  };
  const idx = createTaxonomyIndex({ points: [target] });
  let cached = null;
  const pub = createPublicCatalogPublisher({ api, index: idx, onCached: (v) => { cached = v; } });
  const r = await pub.publishChange({ placeId: target.id, draft: { categoryId: 'food.dining', facets: [] } });
  assert.equal(r.ok, true);
  assert.equal(pubState.overrides[target.id].categoryId, 'food.dining');
  assert.ok(pubState.overrides.p_other_admin, '管理员并发新增其它公共点被保留');
  assert.ok(pubState.overrides.p_ext, '原有公共点被保留');
  assert.equal(idx.categoryIdOfPoint(target), 'food.dining');
  assert.deepEqual(idx.serializeDrafts(), {}, '公共发布绝不写个人偏好层');
  assert.ok(cached && cached.revision === pubState.revision, '公共缓存回调写入最新版本');

  await refreshPublicCatalog({ api, index: idx, onCached: () => {} });
  assert.equal(idx.categoryIdOfPoint(target), 'food.dining');
}

// 5) 静态单轨守卫：旧个人协调器已删、cloud-bootstrap 不引用旧轨、客户端 taxonomy API 无个人直写方法
{
  assert.ok(!existsSync(resolve(repoRoot, 'src/shared/taxonomy/sync-personal.js')), '旧 sync-personal.js 必须已删除');
  const stripC = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
  const cb = stripC(readFileSync(resolve(repoRoot, 'src/shared/taxonomy/cloud-bootstrap.js'), 'utf8'));
  assert.ok(!cb.includes('sync-personal.js') && !cb.includes('createPersonalTaxonomySync'), 'cloud-bootstrap 不得再装配旧个人协调器');
  const apiSrc = stripC(readFileSync(resolve(repoRoot, 'src/client/api/modules/taxonomy.js'), 'utf8'));
  assert.ok(!apiSrc.includes('/api/v1/me/taxonomy-overrides'), '客户端 taxonomy API 不再包含个人直写接口路径');
}

console.log('分类双层索引与统一 SyncCore 个人分类同步（合并/deletedKeys/重启补推/同流水壳/单轨守卫）测试全部通过');
