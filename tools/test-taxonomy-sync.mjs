#!/usr/bin/env node
// 分类双层索引 + 个人同步协调器 + 公共发布器纯逻辑测试（零真实网络、可控定时器、内存存储模拟）
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTaxonomyIndex } from '../src/shared/taxonomy/index-store.js';
import { createTaxonomyRuntime, taxonomyDraftStorageKey, TAXONOMY_PUBLIC_CACHE_KEY } from '../src/shared/taxonomy/runtime.js';
import { createPersonalTaxonomySync } from '../src/shared/taxonomy/sync-personal.js';
import { createPublicCatalogPublisher, refreshPublicCatalog } from '../src/shared/taxonomy/public-publish.js';
import { validateDraftsMap } from '../src/domain/taxonomy/model.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const allPoints = JSON.parse(readFileSync(resolve(repoRoot, 'data/points.json'), 'utf8'));
const pts = allPoints.filter((p) => !p.pending).slice(0, 60);

function memStorage() {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => m.delete(k) };
}
function fakeTimers() {
  let seq = 0; const map = new Map();
  return {
    setTimer: (fn) => { const id = ++seq; map.set(id, fn); return id; },
    clearTimer: (id) => { map.delete(id); },
    async runAll() { const fns = [...map.values()]; map.clear(); for (const fn of fns) fn(); await Promise.resolve(); },
  };
}
const clone = (x) => JSON.parse(JSON.stringify(x));

function makePersonalApi(initial = {}, initialRev = 0) {
  const state = { drafts: clone(initial), revision: initialRev, puts: 0, gets: 0, failMode: null };
  const api = {
    state,
    async getPersonalOverrides() {
      if (state.failMode === 'network') throw Object.assign(new Error('network down'), { status: 0 });
      state.gets++;
      return { drafts: clone(state.drafts), revision: state.revision };
    },
    async putPersonalOverrides(drafts, baseRevision) {
      if (state.failMode === 'network') throw Object.assign(new Error('network down'), { status: 0 });
      if (state.failMode === 'conflict-once') {
        state.failMode = null;
        state.drafts.p999 = { categoryId: 'nature.park', facets: [] };
        state.revision += 1;
        throw Object.assign(new Error('conflict'), { status: 409, code: 'revision-conflict' });
      }
      if (baseRevision !== state.revision) throw Object.assign(new Error('conflict'), { status: 409, code: 'revision-conflict' });
      state.puts++;
      state.drafts = clone(drafts);
      state.revision += 1;
      return { drafts: clone(state.drafts), revision: state.revision };
    },
  };
  return api;
}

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

// 3) 个人同步全流程：离线脏点跨重启补推 + 拉取远端合并 + 409 自动重拉重试 + 删除同步 + 远端拉取不回环
{
  const target = pts[1]; const otherLocal = pts[2]; const remoteOnly = 'p_remote_other';
  const storage = memStorage();
  const api = makePersonalApi({}, 0);
  api.state.failMode = 'network';
  const t1 = fakeTimers();
  const idx1 = createTaxonomyRuntime(pts, { storage, userId: 'userA' });
  const sync1 = createPersonalTaxonomySync({ index: idx1, api, metaStorage: storage, metaKey: idx1.storageKey + ':sync-meta', ...t1 });
  await sync1.start(); // 离线失败
  idx1.applyDraft(target.id, { categoryId: 'food.dining', facets: ['feature.free'] });
  await t1.runAll();
  await sync1.flush();
  assert.equal(sync1.status(), 'pending', '断网时进入待同步状态');
  assert.equal(sync1.pendingCount(), 1, '断网脏点保留');
  sync1.dispose();

  // 模拟另一台设备在此期间向服务端写入了一个点
  api.state.failMode = null;
  api.state.drafts[remoteOnly] = { categoryId: 'culture.museum', facets: [] };
  api.state.revision = 1;

  // 同一浏览器重新打开页面：本地草稿从分区键恢复，脏标记从 sync-meta 恢复
  const idx2 = createTaxonomyRuntime(pts, { storage, userId: 'userA' });
  assert.ok(idx2.hasPersonalDraft(target.id), '本地持久化恢复了离线草稿');
  const t2 = fakeTimers();
  const sync2 = createPersonalTaxonomySync({ index: idx2, api, metaStorage: storage, metaKey: idx2.storageKey + ':sync-meta', ...t2 });
  const st = await sync2.start();
  assert.equal(st.ok, true, '重连后补推成功');
  assert.equal(api.state.drafts[target.id].categoryId, 'food.dining', '离线修改已推上服务端');
  assert.equal(api.state.drafts[remoteOnly].categoryId, 'culture.museum', '服务端其它设备的新增未被覆盖丢失');
  assert.equal(sync2.pendingCount(), 0);
  assert.equal(sync2.status(), 'synced');

  // 409 冲突：自动拉最新服务端版本、叠加本地脏点并限重试一次
  api.state.failMode = 'conflict-once';
  idx2.applyDraft(otherLocal.id, { categoryId: 'stay.lodging', facets: [] });
  const cf = await sync2.flush();
  assert.equal(cf.ok, true, '409 冲突自动重试后成功');
  assert.equal(api.state.drafts[otherLocal.id].categoryId, 'stay.lodging');
  assert.equal(api.state.drafts.p999.categoryId, 'nature.park', '冲突期间服务端新增项被合并保留');

  // 恢复默认 → 整表快照中移除该点 → 同步删除到服务端
  idx2.resetDraft(otherLocal.id);
  await sync2.flush();
  assert.equal(api.state.drafts[otherLocal.id], undefined, '恢复默认删除意图同步到云端');

  // 干净状态下拉取远端：不触发脏标记、不产生多余 PUT
  const putsBefore = api.state.puts;
  await sync2.start();
  assert.equal(api.state.puts, putsBefore, '纯拉取合并不产生 PUT 回环');
  assert.equal(sync2.pendingCount(), 0);
  sync2.dispose();
}

// 4) 公共发布器：写前拉新 revision、409 重试一次、保留其它公共点、绝不触碰个人层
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

console.log('分类双层索引与云端同步协调器测试通过');
