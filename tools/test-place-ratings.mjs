#!/usr/bin/env node
// P2.1 评分三分离专项测试：
// 1) 纯领域：维度词表、校验（空评分拒绝/id 与 placeId 绑定/三态）、有效综合分、聚合、三级权重优先级、旧格式转换；
// 2) 服务端 013 数据迁移：posts.rating_json 与 visits.data_json.rating 迁入 place_ratings、Post/Visit 剥离评分、墓碑防复活、
//    无法归属点位保留不丢、michelin-manual 归位为站长本人种子、data_migrations 与重跑双幂等；
// 3) 服务端真实路由：/sync/v2 的 place_rating push/pull/entity/乐观锁/未变快路径/跨账号隔离，只读聚合权限矩阵与批量接口；
// 4) 客户端主库：v5 placeRatings CRUD 与 Outbox 同事务可见、旧 Visit.rating 本地迁移零丢失、export/import 携带评分、applyRemoteChanges 不反向入队。
import { pickFieldsForLayout } from '../src/domain/place/place-schema.js';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db/client.js';
import { migrateLegacyRatingsToPlaceRatings } from '../server/db/place-ratings-migrate.js';
import { openTripStore, createMemoryDriver, TRIP_DB_VERSION, TRIP_STORES } from '../src/client/storage/trip-store.js';
import {
  michelinDimsForPoint, validatePlaceRatingData, effectivePlaceRatingOverall,
  summarizePlaceRatings, resolveWeightedPlaceScore, legacyRatingToPlaceFields,
} from '../src/domain/place-rating.js';
import { buildPlaceCardViewModel, formatOpenCalendarBrief } from '../src/domain/map/place-card-model.js';

// ── 1) 纯领域契约 ──
{
  assert.deepEqual(michelinDimsForPoint({ type: '餐厅' }), ['口味', '性价比', '等位', '环境']);
  assert.deepEqual(michelinDimsForPoint({ type: '酒店' }), ['位置', '景观', '服务', '性价比']);
  assert.deepEqual(michelinDimsForPoint({ type: '景点' }), ['出片', '清净', '可达', '票价']);

  assert.equal(validatePlaceRatingData({ placeId: 'p001', overall: 4.5, dims: {}, visibility: 'private' }, 'p001'), '');
  assert.ok(validatePlaceRatingData({ placeId: 'p001', overall: null, dims: {} }, 'p001'), '空评分拒绝');
  assert.ok(validatePlaceRatingData({ placeId: 'p001', overall: 4, dims: {} }, 'p002'), 'id 与 placeId 不一致拒绝');
  assert.ok(validatePlaceRatingData({ placeId: 'p001', overall: 4, visibility: 'friends' }, 'p001'), '非三态可见性拒绝');

  assert.equal(effectivePlaceRatingOverall({ overall: 4.5, dims: { 口味: 1 } }), 4.5);
  assert.equal(effectivePlaceRatingOverall({ overall: null, dims: { 口味: 5, 性价比: 4 } }), 4.5);
  const sum = summarizePlaceRatings([
    { overall: 4, dims: { 口味: 4 } },
    { overall: null, dims: { 口味: 2, 性价比: 5 } },
  ]);
  assert.equal(sum.count, 2);
  assert.equal(sum.overall, 3.8); // eff 分别 4 与 (2+5)/2=3.5 → 均值 3.75 round1=3.8
  assert.equal(sum.dims['口味'], 3);

  // 三级权重：mine > team > public（游客回退）> platform > null；mine 即便低于别人也优先
  assert.equal(resolveWeightedPlaceScore({ mine: { overall: 2, dims: {} }, teamSummary: { count: 5, overall: 4.8 }, platformScore: 4.9 }).source, 'mine');
  assert.equal(resolveWeightedPlaceScore({ mine: null, teamSummary: { count: 3, overall: 4.6 }, publicSummary: { count: 1, overall: 5 }, platformScore: 4.9 }).source, 'team');
  const guestW = resolveWeightedPlaceScore({ mine: null, teamSummary: null, publicSummary: { count: 2, overall: 4.3 }, platformScore: 4.9 });
  assert.equal(guestW.source, 'public');
  assert.equal(guestW.tier, 2);
  assert.equal(resolveWeightedPlaceScore({ platformScore: 4.7 }).tier, 3);
  assert.equal(resolveWeightedPlaceScore({}).score, null);

  const lf = legacyRatingToPlaceFields({ 口味: 4, 性价比: 2, overall: 3 });
  assert.equal(lf.overall, 3);
  assert.ok(!('overall' in lf.dims), 'overall 汇总键绝不混进维度字典');
  assert.deepEqual(lf.dims, { 口味: 4, 性价比: 2 });
  console.log('✅ 1) 评分纯领域模型与三级权重契约通过');
}

// ── 2) 服务端 013 存量数据迁移（独立 DB 直插旧格式数据） ──
{
  const store = openDb(':memory:');
  const { db, tx } = store;
  try {
    db.prepare("INSERT INTO users(id, username, pass_hash, display, role, disabled, created_at, updated_at) VALUES ('u_admin_t', 'admin_t', 'x', '站长', 'admin', 0, '2026-01-01', '2026-01-01')").run();
    db.prepare("INSERT INTO users(id, username, pass_hash, display, role, disabled, created_at, updated_at) VALUES ('u_mem_t', 'mem_t', 'x', '成员', 'member', 0, '2026-01-01', '2026-01-01')").run();

    // posts：公开维度评分帖、私密数值分帖、无 point_id 的孤儿评分帖
    db.prepare("INSERT INTO posts(id, owner_id, kind, visibility, title, body, point_id, rating_json, tags_json, created_at, updated_at) VALUES ('post1', 'u_mem_t', 'moment', 'public', '', '好吃', 'p101', ?, '[]', '2026-01-02', '2026-01-02')").run(JSON.stringify({ 口味: 5, 性价比: 3 }));
    db.prepare("INSERT INTO posts(id, owner_id, kind, visibility, title, body, point_id, rating_json, tags_json, created_at, updated_at) VALUES ('post2', 'u_mem_t', 'note', 'private', '私记', '私藏', 'p102', '4', '[]', '2026-01-02', '2026-01-02')").run();
    db.prepare("INSERT INTO posts(id, owner_id, kind, visibility, title, body, point_id, rating_json, tags_json, created_at, updated_at) VALUES ('post3', 'u_mem_t', 'note', 'private', '无点位', '感想', '', '5', '[]', '2026-01-02', '2026-01-02')").run();

    // visits：u_mem_t 在 p101 有旧 rating（与 post1 同点位同人，应只建一行 place_rating！）
    const visitJson = JSON.stringify({ id: 'v101', placeId: 'p101', date: '2026-01-01', rating: { 出片: 2, 口味: 5 }, status: 'visited' });
    db.prepare('INSERT INTO visits(id, owner_id, place_id, trip_id, revision, deleted_at, data_json, created_at_ms, updated_at_ms) VALUES (?, ?, ?, NULL, 1, NULL, ?, 1000, 2000)').run('v101', 'u_mem_t', 'p101', visitJson);
    // 已软删 visit 带 rating：剥离 rating 但绝不因它建新的评分行
    db.prepare("INSERT INTO visits(id, owner_id, place_id, trip_id, revision, deleted_at, data_json, created_at_ms, updated_at_ms) VALUES ('v_del', 'u_mem_t', 'p109', NULL, 1, 5000, '{\"id\":\"v_del\",\"placeId\":\"p109\",\"rating\":5}', 1000, 5000)").run();

    const manual = { p201: { overall: 4, dims: { 出片: 5, 票价: 9 }, note: '站长私房推荐' } }; // 票价:9 非法过滤，overall:4 合法保留
    const r1 = migrateLegacyRatingsToPlaceRatings({ db, tx, nowMs: 1700000000000, michelinManual: manual });
    assert.equal(r1.ran, true);
    assert.equal(r1.fromPosts, 2, 'p101 与 p102 两条归属明确帖子迁入');
    assert.equal(r1.fromVisits, 0, 'v101 的 p101 已由 post1 占位不重复建；v_del 已删不新建');
    assert.equal(r1.fromManual, 1, 'michelin-manual 种子写入站长 place_ratings');

    // 同一人同一点位一行：p101 只有 1 行，visibility 取先迁的 post1（public），Visit.rating 已剥离
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM place_ratings WHERE owner_id='u_mem_t' AND place_id='p101'").get().c, 1);
    assert.equal(db.prepare("SELECT visibility FROM place_ratings WHERE owner_id='u_mem_t' AND place_id='p101'").get().visibility, 'public');
    const vAfter = JSON.parse(db.prepare("SELECT data_json FROM visits WHERE id='v101'").get().data_json);
    assert.ok(!('rating' in vAfter), 'visits.data_json 不再含 rating');
    assert.equal(db.prepare("SELECT revision FROM visits WHERE id='v101'").get().revision, 2, '剥离 rating 的 visit 版本号 +1 并写流水');
    assert.ok(db.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type='visit' AND entity_id='v101'").get().c >= 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE entity_type='place_rating'").get().c, 3, 'place_rating 播种流水恰好 3 条（p101/p102/站长p201）');

    // 原 posts 评分列清空（除无 point_id 的孤儿帖保留原文不丢数据）
    assert.equal(db.prepare("SELECT rating_json FROM posts WHERE id='post1'").get().rating_json, null);
    assert.equal(db.prepare("SELECT rating_json FROM posts WHERE id='post2'").get().rating_json, null);
    assert.equal(db.prepare("SELECT rating_json FROM posts WHERE id='post3'").get().rating_json, '5', '无归属点位帖保留原值绝不丢历史数据');
    assert.equal(db.prepare("SELECT deleted_at FROM place_ratings WHERE place_id='p109'").get(), undefined, '已软删 visit 的评分不复活');

    // 站长种子不重复、用户后续改分不被种子覆盖
    const adminPr = db.prepare("SELECT * FROM place_ratings WHERE owner_id='u_admin_t' AND place_id='p201'").get();
    assert.equal(adminPr.visibility, 'public');
    const parsedAdmin = JSON.parse(adminPr.data_json);
    assert.deepEqual(parsedAdmin.dims, { 出片: 5 }, '非法维度值 9 已被清洗');
    assert.equal(parsedAdmin.overall, 4);

    // data_migrations 防重跑
    const r2 = migrateLegacyRatingsToPlaceRatings({ db, tx, nowMs: 1700000001000, michelinManual: manual });
    assert.equal(r2.ran, false);
    // 即使删掉迁移标记强制重跑，已存在的行也不覆盖（幂等防复活）
    db.prepare('UPDATE place_ratings SET overall=2, data_json=? WHERE owner_id=? AND place_id=?').run(JSON.stringify({ id: 'p201', placeId: 'p201', overall: 2, dims: { 出片: 2 }, note: '', visibility: 'public' }), 'u_admin_t', 'p201');
    db.prepare('DELETE FROM data_migrations WHERE name=?').run('place_ratings_split_v1');
    migrateLegacyRatingsToPlaceRatings({ db, tx, nowMs: 1700000002000, michelinManual: manual });
    assert.equal(db.prepare("SELECT overall FROM place_ratings WHERE owner_id='u_admin_t' AND place_id='p201'").get().overall, 2, '重跑绝不覆盖用户后来改过的分');
    console.log('✅ 2) 服务端 013 存量迁移剥离、防复活、种子归位与双幂等通过');
  } finally {
    store.close();
  }
}

// ── 3) 服务端真实 HTTP：SyncCore place_rating 同步 + 只读聚合权限矩阵 ──
{
  const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026' } });
  const call = (method, url, { token, body } = {}) => app.inject({
    method, url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { payload: body } : {}),
  });
  try {
    const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'ratera', password: 'RaterPassA!1' } });
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'raterb', password: 'RaterPassB!1' } });
    const tokA = (await call('POST', '/api/v1/auth/login', { body: { username: 'ratera', password: 'RaterPassA!1' } })).json().token;
    const tokB = (await call('POST', '/api/v1/auth/login', { body: { username: 'raterb', password: 'RaterPassB!1' } })).json().token;

    const pushOne = (tok, id, op, baseRevision, data, mid) => call('POST', '/api/v1/sync/v2/push', {
      token: tok,
      body: { clientSchemaVersion: 1, mutations: [{ mutationId: mid, entity: 'place_rating', id, op, baseRevision, ...(data ? { data } : {}) }] },
    });

    // 默认 private、乐观锁冲突与未变快路径
    const r1 = await pushOne(tokA, 'p500', 'upsert', 0, { id: 'p500', placeId: 'p500', overall: 4.5, dims: {}, note: '私房好店', visibility: 'private' }, 'pr-000001');
    assert.equal(r1.json().results[0].status, 'applied');
    assert.equal(r1.json().results[0].revision, 1);
    assert.equal(app.niuma.db.prepare('SELECT visibility FROM place_ratings WHERE id=?').get('p500').visibility, 'private');

    const rSame = await pushOne(tokA, 'p500', 'upsert', 1, { id: 'p500', placeId: 'p500', overall: 4.5, dims: {}, note: '私房好店', visibility: 'private' }, 'pr-000002');
    assert.equal(rSame.json().results[0].unchanged, true);
    assert.equal(rSame.json().results[0].revision, 1);

    const rConflict = await pushOne(tokA, 'p500', 'upsert', 0, { id: 'p500', placeId: 'p500', overall: 2, dims: {} }, 'pr-000003');
    assert.equal(rConflict.json().results[0].status, 'conflict', '旧 baseRevision 乐观锁冲突');

    // B pull 自己的流水拉不到 A 的评分；getEntity 跨账号 404
    const pullB = (await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=100', { token: tokB })).json();
    assert.equal(pullB.changes.filter((c) => c.entity === 'place_rating').length, 0, '同步拉取严格只拉本人评分');
    assert.equal((await call('GET', '/api/v1/sync/v2/entity?entity=place_rating&id=p500', { token: tokB })).statusCode, 404);
    assert.equal((await call('GET', '/api/v1/sync/v2/entity?entity=place_rating&id=p500', { token: tokA })).json().data.note, '私房好店');

    // A 改成 team 可见；再测批量摘要
    await pushOne(tokA, 'p500', 'upsert', 1, { id: 'p500', placeId: 'p500', overall: 4.5, dims: { 出片: 5 }, visibility: 'team' }, 'pr-000004');
    const guestAgg = (await call('GET', '/api/v1/places/p500/ratings')).json();
    assert.equal(guestAgg.publicSummary.count, 0);
    assert.equal(guestAgg.teamSummary, null);
    assert.equal(guestAgg.friends.length, 0, '游客看不到 team 评分明细');
    const bAgg = (await call('GET', '/api/v1/places/p500/ratings', { token: tokB })).json();
    assert.equal(bAgg.teamSummary.count, 1);
    assert.equal(bAgg.teamSummary.overall, 4.5);
    assert.equal(bAgg.friends[0].author, 'ratera', '成员明细可见朋友昵称但无 owner_id');
    assert.ok(!JSON.stringify(bAgg).includes('"owner_id"'));
  } finally {
    await app.close();
  }
  console.log('✅ 3) SyncCore place_rating 乐观锁/快路径/隔离与只读聚合权限矩阵通过');
}

// ── 4) 客户端主库 DB v5 placeRatings：同事务 Outbox、本地旧 Visit.rating 迁移、备份与远端落库 ──
{
  assert.ok(TRIP_DB_VERSION >= 5);
  assert.ok(TRIP_STORES.includes('placeRatings'));

  // 构造含旧 Visit.rating 的 memory 驱动模拟 v4 本地库升级
  const driver = createMemoryDriver({
    visits: [{ id: 'v_old_1', placeId: 'p601', date: '2026-01-01', note: '去过', n: undefined, countIndex: 1, rating: { 出片: 5, 清净: 4 }, status: 'visited', createdAt: 100 }],
  });
  const store = await openTripStore({ driver, now: () => 1700000000000, syncOutbox: true });

  const m1 = await store.migrateVisitRatingsIntoPlaceRatings();
  assert.equal(m1.ran, true);
  assert.equal(m1.migrated, 1);
  const vList = await store.listVisits({ placeId: 'p601' });
  assert.equal(vList.length, 1);
  assert.ok(!('rating' in vList[0]), '本地 visits 已剥离 rating');
  const pr = await store.getPlaceRating('p601');
  assert.ok(pr && pr.dims['出片'] === 5 && pr.visibility === 'private');
  const ob = await store.listOutbox();
  assert.ok(ob.some((i) => i.entity === 'visit' && i.entityId === 'v_old_1' && i.op === 'upsert'), '剥离后的 visit 已同事务入 Outbox');
  assert.ok(ob.some((i) => i.entity === 'place_rating' && i.entityId === 'p601' && i.op === 'upsert'), '迁移出的 place_rating 已同事务入 Outbox');

  const m2 = await store.migrateVisitRatingsIntoPlaceRatings();
  assert.equal(m2.ran, false, '本地迁移 meta 标记幂等');

  // 业务保存：覆盖同一点位更新原行不新建；同事务 Outbox 合并
  const s1 = await store.savePlaceRating({ placeId: 'p601', overall: 4.5, dims: {}, note: '二刷不错', visibility: 'team' });
  assert.equal(s1.ok, true);
  assert.equal((await store.listPlaceRatings()).length, 1);
  assert.equal((await store.listOutbox()).filter((i) => i.entity === 'place_rating' && i.entityId === 'p601').length, 1, '未发出的同实体 Outbox 合并为一条最新快照');

  // 软删评分与恢复墓碑纪律
  await store.deletePlaceRating('p601');
  assert.equal(await store.getPlaceRating('p601'), null);
  assert.equal((await store.listPlaceRatings()).length, 0);
  assert.ok((await store.listOutbox()).some((i) => i.entity === 'place_rating' && i.entityId === 'p601' && i.op === 'delete'), '删除写入 Outbox delete 墓碑防云端复活');

  // 备份导出/导入含 placeRatings
  await store.savePlaceRating({ placeId: 'p602', overall: 5, dims: {}, visibility: 'private' });
  const exp = await store.exportAll();
  assert.ok(Array.isArray(exp.placeRatings) && exp.placeRatings.some((r) => r.placeId === 'p602'));
  assert.ok(exp.visits.every((v) => !('rating' in v)));
  const storeB = await openTripStore({ driver: createMemoryDriver(), now: () => 1700000005000, syncOutbox: true });
  await storeB.importAll(exp, { mode: 'merge' });
  assert.ok(await storeB.getPlaceRating('p602'), '备份导入恢复 placeRatings');

  // 远端落库（pull）不反向入 Outbox；Discard force:true 覆盖本地未推修改
  const beforeObCount = (await storeB.listOutbox()).length;
  await storeB.applyRemoteChanges([{ entity: 'place_rating', id: 'p602', revision: 7, deletedAt: null, data: { id: 'p602', placeId: 'p602', overall: 3.5, dims: {}, note: '服务端版', visibility: 'public' } }]);
  assert.equal((await storeB.listOutbox()).length, beforeObCount, '远端落库绝不反向入 Outbox');
  // 本地未同步改过（模拟本地改了未推），Discard force:true 强制回滚为服务端值
  await storeB.savePlaceRating({ placeId: 'p602', overall: 1.5, dims: {} });
  await storeB.applyRemoteChanges([{ entity: 'place_rating', id: 'p602', revision: 8, deletedAt: null, data: { id: 'p602', placeId: 'p602', overall: 3.5, dims: {}, note: '服务端权威', visibility: 'public' } }], { force: true });
  assert.equal((await storeB.getPlaceRating('p602')).overall, 3.5, 'Discard force:true 恢复服务端权威分');
  assert.equal((await storeB.getPlaceRating('p602')).serverRevision, 8);

  // 本地 v4→v5 索引驱动升级由 C9 真实浏览器 IndexedDB 门覆盖（behavior-contract-test.mjs）
  console.log('✅ 4) 客户端 placeRatings 同事务 Outbox、本地迁移、备份恢复与 Discard 覆盖通过');
}

// ── 5) PlaceCard 视图模型（P2.2 详情卡纯模型） ──
{
  const { filterValidPlatformRatings } = await import('../src/domain/map/place-card-model.js');
  const entry = { ratings: [
    { src: '携程', score: 4.6, count: 30, url: 'https://ctrip.com/x' },
    { src: '站长', overall: 5, dims: { 口味: 5 } }, // 第一方混入必须被平台过滤拦截
    { src: '大众点评', score: 4.9, count: 2 }, // 点评数不足 5 剔除
    { src: '小红书', verdict: '避雷', url: 'javascript:alert(1)' }, // 非 http(s) 链接剥离
  ] };
  const plats = filterValidPlatformRatings(entry);
  assert.equal(plats.length, 2, '平台过滤保留携程与小红书 verdict，剔除 dims 与低样本分');
  assert.equal(plats.find((p) => p.src === '小红书').url, '', '非 http(s) URL 剥离');

  const point = { id: 'p001', name: '测试店', type: '餐厅', city: '莫斯科' };
  // 有我的评分时置顶 mine；没有时游客回退 publicSummary；有 teamSummary 优先 teamSummary
  const vm1 = buildPlaceCardViewModel({ point, platformEntry: entry, localMine: { overall: 3, dims: {}, visibility: 'private' }, ratingData: { teamSummary: { count: 3, overall: 4.8 }, publicSummary: { count: 3, overall: 4.8 }, friends: [{ author: '小明', overall: 5, note: '棒' }] }, loggedIn: true });
  assert.equal(vm1.weighted.source, 'mine');
  assert.equal(vm1.dimsSpec.length, 4);
  const vm2 = buildPlaceCardViewModel({ point, platformEntry: entry, localMine: null, ratingData: null, loggedIn: false });
  assert.equal(vm2.weighted.source, 'platform');
  assert.ok(vm2.platformScore > 0);
  console.log('✅ 5) PlaceCard 视图模型平台过滤与三级权重传导通过');
}

// ── 卡片文字量与结构化开放时段恢复测试（formatOpenCalendarBrief 与 PlaceCard 介绍字段） ──
{
  assert.equal(formatOpenCalendarBrief('unknown'), '', 'unknown 绝不伪装成时段或全天开放');
  assert.equal(formatOpenCalendarBrief({ alwaysOpen: true }), '全天开放');
  const b1 = formatOpenCalendarBrief({ days: 'Tu,We,Th,Fr,Sa,Su', closed: ['Mo'], open: '10:00', close: '20:00' });
  assert.ok(b1.includes('周二至周日') && b1.includes('10:00–20:00'), '闭馆周一的开放日计算正确：' + b1);
  const b2 = formatOpenCalendarBrief({ days: 'Mo-Su', open: '05:30', close: '01:00', crossDay: true });
  assert.ok(b2.includes('05:30–01:00（次日）'), '跨午夜时段标次日：' + b2);
  const vmRich = buildPlaceCardViewModel({ point: { id: 'p_t', name: '测试点', city: '叶卡捷琳堡', type: '建筑', categoryId: 'sight.architecture', highlight: '长介绍正文示例', note: '交通备注示例', estimatedDuration: 45, openCalendar: { days: 'Mo-Su', open: '09:00', close: '18:00' } } });
  assert.equal(vmRich.highlight, '长介绍正文示例');
  assert.equal(vmRich.note, '交通备注示例');
  const richPoint = { id: 'p_t', name: '测试点', city: '叶卡捷琳堡', type: '建筑', categoryId: 'sight.architecture', estimatedDuration: 45, openCalendar: { days: 'Mo-Su', open: '09:00', close: '18:00' } };
  assert.equal(pickFieldsForLayout('detail.meta', richPoint, {}).items.find((x) => x.key === 'estimatedDuration').text, '45 分钟', '档案槽位停留时长渲染正确');
  assert.deepEqual(vmRich.dimsSpec, ['出片', '清净', '可达', '票价'], '建筑分类评分维度为景点维度');
  assert.ok(vmRich.calendarBrief.includes('09:00–18:00') && vmRich.categoryLabel.length > 0, 'PlaceCard 视图模型携带完整介绍与结构化开放信息');
}

console.log('P2.1 评分三分离与 PlaceCard 模型全链路专项测试全部通过（含卡片文字量与开放时段格式化）');
