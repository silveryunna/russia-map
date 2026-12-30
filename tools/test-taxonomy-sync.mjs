#!/usr/bin/env node
// 个人分类行级实体重构（刀 1）测试：
// 1) 双层内存视图优先级与 persist:false 视图模式；
// 2) 服务端迁移 015 纯 SQL 展开旧表/清理 self 流水/播种新行流水 + 开库幂等；
// 3) 主库 personalTaxonomy 同事务 Outbox（成员入队/游客零入队）、快照导出导入；
// 4) 真实 SyncCore 端到端：零 Handler（默认分支）、无 index 页 pull 直接落主库（P0 回归：不丢拉不反推）、跨设备并发与删除墓碑收敛、视图订阅自动刷新、Discard 恢复；
// 5) 旧 localStorage/旧 self Outbox 一次性迁移；旧 id='self' 拒绝；公共分类 Git 提案不变；静态单轨守卫。
import assert from 'node:assert/strict';
import { readFileSync, existsSync, unlinkSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db/client.js';
import { createTaxonomyIndex } from '../src/shared/taxonomy/index-store.js';
import { createTaxonomyRuntime } from '../src/shared/taxonomy/runtime.js';
import { bootstrapTaxonomySync } from '../src/shared/taxonomy/cloud-bootstrap.js';
import { buildCategoryOverrideProposal } from '../src/domain/taxonomy/git-proposal.js';
import { validateDraftsMap } from '../src/domain/taxonomy/model.js';
import { openTripStore, createMemoryDriver } from '../src/client/storage/trip-store.js';
import { createSyncEngine } from '../src/client/storage/sync-engine.js';
import { createSyncApi } from '../src/client/api/modules/sync.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const allPoints = JSON.parse(readFileSync(resolve(repoRoot, 'data/points.json'), 'utf8'));
const pts = allPoints.filter((p) => !p.pending).slice(0, 60);
const clone = (x) => JSON.parse(JSON.stringify(x));

// 1) 双层优先级纯内存视图：base → public → personal；persist:false 不写端口
{
  const p = pts.find((x) => x.type !== '餐饮');
  const baseCid = createTaxonomyIndex({ points: [p] }).categoryIdOfPoint(p);
  let persistCount = 0;
  const idx = createTaxonomyIndex({ points: [p], onPersist: () => { persistCount++; return true; } });
  idx.replacePublicDrafts({ [p.id]: { categoryId: 'food.dining', facets: [] } });
  assert.equal(idx.categoryIdOfPoint(p), 'food.dining');
  assert.equal(persistCount, 0);
  idx.applyDraft(p.id, { categoryId: 'culture.museum', facets: ['feature.free'] }, { persist: false });
  assert.equal(idx.categoryIdOfPoint(p), 'culture.museum', '内存视图立即生效');
  assert.equal(persistCount, 0, 'persist:false 视图更新绝不写旧 localStorage 端口');
  idx.resetDraft(p.id, { persist: false });
  assert.equal(idx.categoryIdOfPoint(p), 'food.dining', '恢复默认回落公共层');
  idx.replacePublicDrafts({});
  assert.equal(idx.categoryIdOfPoint(p), baseCid);
  assert.equal(validateDraftsMap({ a: { categoryId: 'food.dining', facets: [] } }).ok, true);
}

// 2) 服务端迁移 015：纯 SQL 原子展开 + 清 self 流水 + 播种新流水 + openDb 幂等
{
  const sql015 = readFileSync(resolve(repoRoot, 'server/db/migrations/015_personal_taxonomy_rows.sql'), 'utf8');
  const d = new DatabaseSync(':memory:');
  d.exec('PRAGMA foreign_keys = ON');
  d.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY);
    INSERT INTO users(id) VALUES ('u_old');
    CREATE TABLE member_taxonomy_overrides (owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data_json TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, updated_at_ms INTEGER NOT NULL);
    CREATE TABLE sync_ops (seq INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, op TEXT NOT NULL, revision INTEGER NOT NULL, created_at_ms INTEGER NOT NULL);
  `);
  const ins = d.prepare('INSERT INTO member_taxonomy_overrides(owner_id, data_json, revision, updated_at_ms) VALUES (?, ?, ?, ?)');
  ins.run('u_old', JSON.stringify({ [pts[0].id]: { categoryId: 'food.dining', facets: ['feature.free'] }, [pts[1].id]: { categoryId: 'culture.museum', facets: [] } }), 3, 1700000000000);
  // 第二行模拟 {drafts:{...}} 历史包装（先插入用户）
  d.exec("INSERT INTO users(id) VALUES ('u_wrap')");
  ins.run('u_wrap', JSON.stringify({ drafts: { [pts[2].id]: { categoryId: 'nature.park', facets: [] }, bad_item: { categoryId: 123 } } }), 2, 1700000001000);
  const insOp = d.prepare('INSERT INTO sync_ops(user_id, entity_type, entity_id, op, revision, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)');
  insOp.run('u_old', 'taxonomy_personal', 'self', 'upsert', 3, 1700000000000);
  insOp.run('u_old', 'trip', 'trip_keep', 'upsert', 1, 1700000000000);

  d.exec(sql015);
  const rowsOld = d.prepare('SELECT * FROM personal_taxonomy_rows WHERE owner_id = ? ORDER BY id').all('u_old');
  assert.equal(rowsOld.length, 2, '纯 drafts 字典格式两行全部展开迁入');
  assert.equal(JSON.parse(rowsOld.find((r) => r.id === pts[0].id).data_json).categoryId, 'food.dining');
  const rowWrap = d.prepare('SELECT * FROM personal_taxonomy_rows WHERE owner_id = ? AND id = ?').get('u_wrap', pts[2].id);
  assert.ok(rowWrap && rowWrap.category_id === 'nature.park', '{drafts} 包装格式同样展开迁入');
  assert.equal(d.prepare('SELECT COUNT(*) AS c FROM personal_taxonomy_rows WHERE owner_id = ?').get('u_wrap').c, 1, '非对象草稿不写入新表');
  assert.equal(d.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type = 'taxonomy_personal' AND entity_id = 'self'").get().c, 0, '旧 self 流水已清理');
  assert.ok(d.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type = 'taxonomy_personal' AND entity_id = ?").get(pts[0].id).c === 1, '新行级流水已播种');
  assert.ok(d.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type = 'trip' AND entity_id = 'trip_keep'").get().c === 1, '其它实体流水不受影响');
  d.close();

  const tmpDb = resolve(tmpdir(), `tax-mig-015-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.db`);
  const a1 = openDb(tmpDb);
  a1.close();
  const a2 = openDb(tmpDb); // schema_migrations 记录已应用，二次打开不重跑
  assert.ok(a2.db.prepare('SELECT name FROM schema_migrations WHERE name = ?').get('015_personal_taxonomy_rows.sql'), '015 已登记');
  a2.close();
  for (const ext of ['', '-wal', '-shm']) { try { unlinkSync(tmpDb + ext); } catch { /* ignore */ } }
}

// 3) 主库 personalTaxonomy CRUD + 同事务 Outbox（成员入队 / 游客零入队）
{
  const memberStore = await openTripStore({ driver: createMemoryDriver(), syncOutbox: true });
  const guestStore = await openTripStore({ driver: createMemoryDriver(), syncOutbox: false });
  const p = pts[3];
  const r1 = await memberStore.savePersonalTaxonomy(p.id, { categoryId: 'food.dining', facets: ['feature.free'] });
  assert.equal(r1.ok, true);
  const ob1 = (await memberStore.listOutbox()).filter((o) => o.entity === 'taxonomy_personal');
  assert.equal(ob1.length, 1);
  assert.equal(ob1[0].entityId, p.id);
  assert.equal(ob1[0].op, 'upsert');
  assert.equal(ob1[0].data.categoryId, 'food.dining');
  await guestStore.savePersonalTaxonomy(p.id, { categoryId: 'food.dining', facets: [] });
  assert.equal((await guestStore.listOutbox()).length, 0, '游客主库分类变更绝不入 Outbox');

  const rBad = await memberStore.savePersonalTaxonomy(p.id, { categoryId: 'bad.cat', facets: [] });
  assert.equal(rBad.ok, false, '非法分类草稿本地拦截');
  const del = await memberStore.deletePersonalTaxonomy(p.id);
  assert.equal(del.deleted, true);
  const obDel = (await memberStore.listOutbox()).find((o) => o.entity === 'taxonomy_personal');
  assert.equal(obDel.op, 'delete', '恢复默认转为统一 op:delete 行墓碑');
  const exp = await memberStore.exportAll({ localExtras: null });
  assert.ok(Array.isArray(exp.personalTaxonomy) && exp.personalTaxonomy.length === 0, '墓碑不进入有效导出草稿');
}

// 4) 端到端真实 SyncCore（默认行 adapter + 客户端零 extensions Handler 默认分支）
const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026' } });
let seq = 0;
async function makeDevice(username, pw, { sharedUser = null, onlineRef = { ok: true }, extensions = {} } = {}) {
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
    if (!onlineRef.ok) throw Object.assign(new Error('offline'), { status: 0 });
    urls.push((init.method || 'GET') + ' ' + String(url).split('?')[0]);
    const u = new URL(url, 'http://local.test');
    const r = await app.inject({
      method: init.method || 'GET', url: u.pathname + u.search,
      headers: { ...(init.headers || {}), authorization: `Bearer ${token}` },
      ...(init.body !== undefined ? { payload: init.body } : {}),
    });
    return { ok: r.statusCode >= 200 && r.statusCode < 300, status: r.statusCode, json: async () => r.json() };
  };
  const d = createMemoryDriver(); d.lockName = 'tax-row-t-' + (++seq);
  const store = await openTripStore({ driver: d, syncOutbox: true });
  const engine = createSyncEngine({ store, userId, api: createSyncApi({ fetchImpl }), onlineFn: () => onlineRef.ok, extensions, autoFlush: false });
  return { userId, token, urls, store, engine };
}
const waitUntil = async (fn, ms = 2000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 40)); }
  return false;
};

try {
  const pA = pts[1].id, pB = pts[2].id, pC = pts[3].id, pD = pts[4].id, pE = pts[5].id;
  const dev1 = await makeDevice('taxu1', 'TaxPass!1234');
  const userInfo = { token: dev1.token, userId: dev1.userId };
  // 设备 2 故意不挂任何 extensions，模拟「无分类 index 的笔记/我的页」只跑主库同步引擎
  const dev2NoPage = await makeDevice('taxu2b', 'TaxPass!1234', { sharedUser: userInfo });

  // a) 离线本机改 → 主库事务入队 → 重启新引擎实例联网补推
  const offRef = { ok: false };
  const offStore = await openTripStore({ driver: createMemoryDriver(), syncOutbox: true });
  const offlineNet = async () => { throw Object.assign(new Error('offline'), { status: 0 }); };
  const offEngine = createSyncEngine({ store: offStore, userId: dev1.userId, api: createSyncApi({ fetchImpl: offlineNet }), onlineFn: () => false, autoFlush: false });
  await offStore.savePersonalTaxonomy(pA, { categoryId: 'food.dining', facets: ['feature.free'] });
  assert.ok((await offStore.listOutbox()).some((i) => i.entity === 'taxonomy_personal' && i.entityId === pA), '离线个人分类同事务进入统一 Outbox');
  void offEngine;
  const retryEngine = createSyncEngine({ store: offStore, userId: dev1.userId, api: createSyncApi({ fetchImpl: async (url, init = {}) => {
    const u = new URL(url, 'http://local.test');
    const r = await app.inject({ method: init.method || 'GET', url: u.pathname + u.search, headers: { ...(init.headers || {}), authorization: `Bearer ${dev1.token}` }, ...(init.body !== undefined ? { payload: init.body } : {}) });
    return { ok: r.statusCode < 300, status: r.statusCode, json: async () => r.json() };
  } }), onlineFn: () => true, extensions: {}, autoFlush: false });
  await retryEngine.syncNow();
  const srvRowA = app.niuma.db.prepare('SELECT * FROM personal_taxonomy_rows WHERE owner_id = ? AND id = ?').get(dev1.userId, pA);
  assert.ok(srvRowA && JSON.parse(srvRowA.data_json).categoryId === 'food.dining' && srvRowA.deleted_at === null, '离线重启后个人分类直接落服务端行表');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type = ? AND entity_id = ?').get('taxonomy_personal', pA).c, 1, '服务端写入唯一 sync_ops 流水');

  // b) P0 核心回归：无 index 页（dev2NoPage）后台 pull → 直接落主库、零回声 Outbox；随后打开地图/清单视图绝不反推
  await dev2NoPage.engine.syncNow();
  const draftsOnNoPage = await dev2NoPage.store.listPersonalTaxonomyDrafts();
  assert.equal(draftsOnNoPage[pA]?.categoryId, 'food.dining', '无 index 页 pull 直接把远端个人分类落进本机主库');
  assert.equal((await dev2NoPage.store.listOutbox()).length, 0, 'pull 落主库零回声 Outbox');

  // 模拟打开地图/清单页：挂载 bootstrapTaxonomySync 视图（订阅主库自动刷新）
  const view2 = bootstrapTaxonomySync({ points: pts, userId: dev2NoPage.userId, personalDrafts: await dev2NoPage.store.listPersonalTaxonomyDrafts(), store: dev2NoPage.store });
  assert.equal(view2.index.serializeDrafts()[pA]?.categoryId, 'food.dining', '页面水合拿到服务端最新个人草稿');
  await new Promise((r) => setTimeout(r, 80));
  await dev2NoPage.engine.syncNow();
  const obAfterCycle = (await dev2NoPage.store.listOutbox()).filter((o) => o.entity === 'taxonomy_personal');
  assert.equal(obAfterCycle.length, 0, 'P0 防护：加载视图并周期同步后绝不生成反推 Outbox');
  const srvRowAAfter = app.niuma.db.prepare('SELECT * FROM personal_taxonomy_rows WHERE owner_id = ? AND id = ? AND deleted_at IS NULL').get(dev1.userId, pA);
  assert.ok(srvRowAAfter, 'P0 防护：服务端新分类未被旧草稿反推删除');

  // c) 两端并发改不同点位（dev2 用视图保存）：主库各自事务入队 → 推送 → 最终两端主库与内存视图一致
  const save1 = await dev1.store.savePersonalTaxonomy(pB, { categoryId: 'culture.museum', facets: [] });
  assert.equal(save1.ok, true);
  await dev1.engine.syncNow();
  const save2 = await view2.savePersonalDraft(pC, { categoryId: 'stay.lodging', facets: [] });
  assert.equal(save2.ok, true, '视图 savePersonalDraft 先落主库事务再更新内存');
  assert.equal(view2.index.serializeDrafts()[pC]?.categoryId, 'stay.lodging');
  await dev2NoPage.engine.syncNow(); // dev2 push pC + pull pB（outbox 无 pB busy）
  await dev1.engine.syncNow(); // dev1 pull pC
  const d2DraftsAfter = await dev2NoPage.store.listPersonalTaxonomyDrafts();
  assert.ok(d2DraftsAfter[pB] && d2DraftsAfter[pC], 'dev2 主库同时具备两端写入的 pB 与 pC');
  assert.ok(dev1.store && (await dev1.store.listPersonalTaxonomyDrafts())[pC], 'dev1 主库 pull 到 dev2 的 pC');
  assert.ok(await waitUntil(() => view2.index.serializeDrafts()[pB]?.categoryId === 'culture.museum'), '主库订阅在 pull 落库后自动刷新当前页内存视图');

  // d) 恢复默认删除走行级墓碑，跨端同步删除不复活、不误伤其它点
  const rDel = await dev1.store.deletePersonalTaxonomy(pA);
  assert.equal(rDel.deleted, true);
  await dev1.engine.syncNow();
  const tombA = app.niuma.db.prepare('SELECT deleted_at FROM personal_taxonomy_rows WHERE owner_id = ? AND id = ?').get(dev1.userId, pA);
  assert.ok(tombA && tombA.deleted_at, '服务端写软删墓碑');
  await dev2NoPage.engine.syncNow();
  const d2AfterDel = await dev2NoPage.store.listPersonalTaxonomyDrafts();
  assert.equal(d2AfterDel[pA], undefined, '对端 pull 到墓碑后个人分类移除');
  assert.ok(d2AfterDel[pC] && d2AfterDel[pB], '删除 pA 不影响 pB/pC');

  // e) Discard（保留服务端）走主库默认 applyRemoteChanges(force:true) 分支
  await view2.savePersonalDraft(pD, { categoryId: 'food.dining', facets: [] }); // dev2 本地未推草稿入 Outbox
  // 服务端直接写入一个更高 revision 的权威行（模拟其它端已改并推到云端）
  const { createSyncCore } = await import('../server/sync/core.js');
  const core = createSyncCore({ db: app.niuma.db, tx: app.niuma.tx });
  app.niuma.tx(() => core.applySingle(dev1.userId, {
    mutationId: 'row-tax-core-' + Date.now(), entity: 'taxonomy_personal', id: pD, op: 'upsert',
    baseRevision: 0, data: { id: pD, categoryId: 'nature.park', facets: [] },
  }));
  // 构造 conflict 或直接调 discardItem 测试权威快照覆盖（先把该 Outbox 项标 conflict）
  const obRow = (await dev2NoPage.store.listOutbox()).find((o) => o.entity === 'taxonomy_personal' && o.entityId === pD);
  await dev2NoPage.store.putOutboxRecord({ ...obRow, status: 'conflict', serverRevision: 5, lastError: '模拟版本冲突' });
  const disc = await dev2NoPage.engine.discardItem(obRow.id);
  assert.equal(disc.ok, true, 'Discard 经默认分支成功拉权威快照覆盖本地');
  assert.equal((await dev2NoPage.store.listPersonalTaxonomyDrafts())[pD]?.categoryId, 'nature.park', 'Discard 后本地主库等于服务端最新分类');
  assert.ok(!(await dev2NoPage.store.listOutbox()).some((o) => o.entityId === pD), 'Discard 后该队列项出队');

  // f) 旧协议拒绝与旧接口 404
  const legacyPush = await app.inject({
    method: 'POST', url: '/api/v1/sync/v2/push',
    headers: { authorization: `Bearer ${dev1.token}`, 'content-type': 'application/json' },
    payload: { clientSchemaVersion: 1, mutations: [{ mutationId: 'old-self-push-1', entity: 'taxonomy_personal', id: 'self', op: 'upsert', baseRevision: 0, data: { drafts: { [pE]: { categoryId: 'food.dining', facets: [] } } } }] },
  });
  assert.equal(legacyPush.statusCode, 200);
  const legRes = legacyPush.json().results.find((r) => r.mutationId === 'old-self-push-1');
  assert.equal(legRes.status, 'rejected', '旧 id=self 单例格式写入被新行级 validate 拒绝（零污染）');
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM personal_taxonomy_rows WHERE owner_id = ? AND id = ?').get(dev1.userId, pE).c, 0, '被拒绝旧格式不落库');
  const restPut = await app.inject({ method: 'PUT', url: '/api/v1/me/taxonomy-overrides', headers: { authorization: `Bearer ${dev1.token}` }, payload: { drafts: {} } });
  assert.equal(restPut.statusCode, 404);

  // 请求路径单轨：无 PUT /me/taxonomy*
  assert.deepEqual([...dev1.urls, ...dev2NoPage.urls].filter((u) => u.startsWith('PUT') && u.includes('/me/taxonomy')), []);
  view2.dispose();

  // g) 本地旧 localStorage 草稿与旧 self Outbox 一次性迁移到主库 + 成员 Outbox 上云
  {
    const migStore = await openTripStore({ driver: createMemoryDriver(), syncOutbox: true });
    // 预塞一条旧格式 self Outbox 残留项
    await migStore.putOutboxRecord({
      id: 'm_old_1', entityKey: 'taxonomy_personal:self', mutationId: 'm_old_1', entity: 'taxonomy_personal', entityId: 'self', op: 'upsert',
      data: { drafts: { [pE]: { categoryId: 'food.dining', facets: [] } } }, baseRevision: 0, status: 'pending', attempts: 0, orderSeq: 1, clientSchemaVersion: 1,
    });
    const m1 = await migStore.migrateLegacyPersonalTaxonomy({ [pts[6].id]: { categoryId: 'nature.park', facets: [] } });
    assert.equal(m1.ran, true);
    assert.equal(m1.droppedLegacyQueue, 1, '旧 self 队列残留被清除');
    const md = await migStore.listPersonalTaxonomyDrafts();
    assert.ok(md[pE] && md[pts[6].id], '旧 Outbox 草稿与 localStorage 草稿合并入主库');
    const obMig = (await migStore.listOutbox()).filter((o) => o.entity === 'taxonomy_personal');
    assert.ok(obMig.length >= 2 && obMig.every((o) => o.entityId !== 'self' && o.data && o.data.categoryId), '迁移后 Outbox 全部为新行级格式');
    const m2 = await migStore.migrateLegacyPersonalTaxonomy({ [pts[7].id]: { categoryId: 'food.dining', facets: [] } });
    assert.equal(m2.ran, false, '迁移 meta 标记保证只跑一次，二次调用不重复导入');
    assert.equal((await migStore.listPersonalTaxonomyDrafts())[pts[7].id], undefined);
  }
} finally {
  await app.close();
}

// 5) 公共分类 Git 单源提案与纯内存视图无 localStorage 耦合
{
  const target = pts[3];
  const p1 = buildCategoryOverrideProposal({ currentOverrides: { p_ext: 'stay.lodging' }, placeId: target.id, draft: { categoryId: 'food.dining', facets: ['feature.free'] } });
  assert.equal(p1.ok, true);
  const p2 = buildCategoryOverrideProposal({ currentOverrides: p1.categoryOverrides, placeId: target.id, draft: null });
  assert.ok(!(target.id in p2.categoryOverrides), 'draft=null 撤销该点公共提案');
  const fakePoints = [Object.assign({}, pts[0]), Object.assign({}, target, { categoryId: 'food.dining' })];
  const ctl = bootstrapTaxonomySync({ points: fakePoints, userId: null, gitCategoryOverrides: { [target.id]: 'food.dining' } });
  assert.equal(ctl.index.categoryIdOfPoint(fakePoints[1]), 'food.dining');
  const r = await ctl.publishPublicChange({ placeId: fakePoints[0].id, draft: { categoryId: 'nature.park', facets: [] }, downloadFile: false });
  assert.equal(r.ok, true);
  assert.deepEqual(ctl.index.serializeDrafts(), {}, '公共提案绝不写入个人偏好层');
  ctl.dispose();

  // 纯内存 createTaxonomyRuntime 不读写 localStorage
  const rt = createTaxonomyRuntime(pts, { initialPersonalDrafts: { [pts[0].id]: { categoryId: 'food.dining', facets: [] } } });
  assert.equal(rt.categoryIdOfPoint(pts[0]), 'food.dining');
  void clone;
}

// 6) 静态单轨守卫：旧 controller/ref/Handler/localStorage 草稿链已清除
{
  for (const gone of [
    'src/shared/taxonomy/sync-personal.js',
    'src/shared/taxonomy/public-publish.js',
    'src/client/api/modules/taxonomy.js',
    'src/client/storage/taxonomy-sync-controller.js',
  ]) assert.ok(!existsSync(resolve(repoRoot, gone)), '退役文件必须已删除：' + gone);
  const stripC = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n');
  const cb = stripC(readFileSync(resolve(repoRoot, 'src/shared/taxonomy/cloud-bootstrap.js'), 'utf8'));
  assert.ok(!cb.includes('sync-personal.js') && !cb.includes('public-publish') && !cb.includes('taxonomy-overrides'), 'cloud-bootstrap 不得引用旧在线接口');
  assert.ok(!cb.includes('personalSyncFactory') && !cb.includes('taxonomy-sync-controller'), 'cloud-bootstrap 不得再含旧 controller 注入链');
  const ee = stripC(readFileSync(resolve(repoRoot, 'src/client/storage/entity-extensions.js'), 'utf8'));
  assert.ok(!ee.includes('taxonomy_personal') && !ee.includes('sharedTaxonomyRef'), 'entity-extensions 不再含个人分类 Handler 或共享 index ref');
  const rt = stripC(readFileSync(resolve(repoRoot, 'src/shared/taxonomy/runtime.js'), 'utf8'));
  assert.ok(!rt.includes('setItem(') && !rt.includes('getItem('), 'runtime.js 纯内存视图不触碰 localStorage');
  // 文档防旧口径回潮（防下一个 AI 按过期描述接回已删链路）
  const agTxt = readFileSync(resolve(repoRoot, 'AGENTS.md'), 'utf8');
  assert.ok(!agTxt.includes('travel-taxonomy-public-cache-v1` 供离线首屏'), 'AGENTS 不得再把已删公共缓存键写成供离线首屏');
  assert.ok(!agTxt.includes('`src/client/storage/taxonomy-sync-controller.js` 的 `createTaxonomyPersonalSyncController`'), 'AGENTS 不得再保留已删 controller 接线描述');
  assert.ok(!agTxt.includes('`account.js` 登录/退出负责启停'), 'AGENTS 不得再写 account.js 手动启停同步引擎');
  assert.ok(!agTxt.includes('`prefs`/`taxonomy_personal`/`track_meta`**（全部走'), 'AGENTS 不得再把 taxonomy_personal 写成 extension 对账扩展');
  const hTxt = readFileSync(resolve(repoRoot, 'HANDOFF.md'), 'utf8');
  assert.ok(!hTxt.includes('`user_preferences`/`member_taxonomy_overrides`/`track_sessions`'), 'HANDOFF 不得再把 taxonomy_personal 归为 extra-adapters 自定义 storage 复用旧表');
}

console.log('PASS 个人分类行级实体化（迁移 015 + 主库同事务 Outbox + 零 Handler 默认同步 + P0 无 index 页回归 + 一次性本地迁移 + Git 单源）全部通过');
