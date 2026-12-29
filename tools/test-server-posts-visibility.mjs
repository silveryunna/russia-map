#!/usr/bin/env node
// 帖子可见性矩阵测试（真实 SQL 过滤 + 路由链）：
// 核心红线：private 仅作者本人可读，admin 也不读他人 private 正文；公开实况接口只回 5 个白名单字段。
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { ensureSeedData, WELCOME_POST_ID } from '../server/seed.js';

const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: { adminInitialPassword: 'AdminSecret!2026' },
});

const call = (method, url, { token, body } = {}) => {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  return app.inject({ method, url, headers, ...(body !== undefined ? { payload: body } : {}) });
};

const idsOf = (res) => res.json().posts.map((p) => p.id).filter((id) => id !== WELCOME_POST_ID);

try {
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mk = async (u, p) => {
    const uRes = await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p, display: u + '-昵称' } });
    assert.equal(uRes.statusCode, 201);
    const lRes = await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } });
    return lRes.json().token;
  };
  const tokA = await mk('usera', 'UseraPass!123');
  const tokB = await mk('userb', 'UserbPass!123');

  const post = async (tok, body) => {
    const r = await call('POST', '/api/v1/posts', { token: tok, body });
    assert.equal(r.statusCode, 201, JSON.stringify(r.json()));
    return r.json().post;
  };

  const aPubMoment = await post(tokA, { kind: 'moment', visibility: 'public', body: 'A的公开实况', pointId: 'p001', rating: { 口味: 4.5, 性价比: 4 } });
  const aPrivMoment = await post(tokA, { kind: 'moment', visibility: 'private', body: 'A的私密秘密实况', pointId: 'p001' });
  const aDefMoment = await post(tokA, { kind: 'moment', body: 'A未指定可见性的默认实况', pointId: 'p888' });
  assert.equal(aDefMoment.visibility, 'private', 'P1 默认可见性必须为 private（公开须显式指定）');
  const aTeamMoment = await post(tokA, { kind: 'moment', visibility: 'team', body: 'A的团队专属实况', pointId: 'p001', rating: 5 });
  const bPubNote = await post(tokB, { kind: 'note', visibility: 'public', title: 'B公开笔记标题', body: 'B公开笔记正文' });
  const bTeamNote = await post(tokB, { kind: 'note', visibility: 'team', title: 'B团队笔记', body: 'B团队笔记正文' });
  const bPrivNote = await post(tokB, { kind: 'note', visibility: 'private', title: 'B私密标题', body: 'B的私密笔记正文' });
  const cPrivMoment = await post(adminTok, { kind: 'moment', visibility: 'private', body: '管理员自己的私密实况', pointId: 'p001' });
  const aPubOtherPoint = await post(tokA, { kind: 'moment', visibility: 'public', body: 'A在别点位的公开实况', pointId: 'p999' });

  const expectIds = (res, expected) => {
    assert.equal(res.statusCode, 200);
    assert.deepEqual(new Set(idsOf(res)), new Set(expected), `实际列表不符: ${idsOf(res)}`);
  };

  // 1) GET /posts 角色矩阵（三态：游客只见 public；登录成员见 public+team+自己的 private；admin 无 private 特权）
  expectIds(await call('GET', '/api/v1/posts'), [aPubMoment.id, bPubNote.id, aPubOtherPoint.id]); // 游客不含 team
  expectIds(await call('GET', '/api/v1/posts', { token: tokA }), [aPubMoment.id, aPrivMoment.id, aDefMoment.id, aTeamMoment.id, bPubNote.id, bTeamNote.id, aPubOtherPoint.id]); // A
  expectIds(await call('GET', '/api/v1/posts', { token: tokB }), [aPubMoment.id, aTeamMoment.id, bPubNote.id, bTeamNote.id, bPrivNote.id, aPubOtherPoint.id]); // B
  expectIds(await call('GET', '/api/v1/posts', { token: adminTok }), [aPubMoment.id, aTeamMoment.id, bPubNote.id, bTeamNote.id, cPrivMoment.id, aPubOtherPoint.id]); // admin

  // 1b) 非法四态值拒绝（如 'friends' 不属于契约三态）与 ?visibility=team 过滤
  assert.equal((await call('POST', '/api/v1/posts', { token: tokA, body: { kind: 'moment', visibility: 'friends', body: 'x' } })).statusCode, 400);
  expectIds(await call('GET', '/api/v1/posts?visibility=team', { token: tokB }), [aTeamMoment.id, bTeamNote.id]);
  assert.equal((await call('GET', '/api/v1/posts?visibility=team')).statusCode, 200, '游客可按 visibility=team 参数请求但 SQL 外层仍强制只回 public');

  // 2) 详情可见性：他人 private 一律 404（连 admin 也是 404）；team 游客 404、登录成员 200
  for (const tok of [undefined, tokB, adminTok]) {
    assert.equal((await call('GET', `/api/v1/posts/${aPrivMoment.id}`, { token: tok })).statusCode, 404);
  }
  assert.equal((await call('GET', `/api/v1/posts/${aPrivMoment.id}`, { token: tokA })).statusCode, 200);
  assert.equal((await call('GET', `/api/v1/posts/${aDefMoment.id}`, { token: tokB })).statusCode, 404, '默认私有帖他人读不到');
  assert.equal((await call('GET', `/api/v1/posts/${aTeamMoment.id}`)).statusCode, 404, 'team 帖游客详情 404');
  assert.equal((await call('GET', `/api/v1/posts/${aTeamMoment.id}`, { token: tokB })).statusCode, 200, 'team 帖登录成员可读');
  assert.equal((await call('GET', `/api/v1/posts/${aTeamMoment.id}`, { token: adminTok })).statusCode, 200);
  // ownerId 脱敏：他人的 team 帖不下发 ownerId，本人始终有 ownerId 供编辑/删除判断
  const bViewOfTeam = (await call('GET', `/api/v1/posts/${aTeamMoment.id}`, { token: tokB })).json().post;
  assert.ok(!('ownerId' in bViewOfTeam), '他人 team 帖不暴露 ownerId');
  assert.equal((await call('GET', `/api/v1/posts/${aTeamMoment.id}`, { token: tokA })).json().post.ownerId.length > 0, true);

  // 3) 修改仅限本人
  assert.equal((await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: tokB, body: { body: '篡改' } })).statusCode, 404);
  assert.equal((await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: adminTok, body: { body: 'admin篡改' } })).statusCode, 404);
  const patched = await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: tokA, body: { visibility: 'private', title: '转私密' } });
  assert.equal(patched.statusCode, 200);
  assert.equal(patched.json().post.visibility, 'private');
  // 改为 private 后游客与 B 立刻不可见（team 帖对游客同样不可见）
  expectIds(await call('GET', '/api/v1/posts'), [bPubNote.id, aPubOtherPoint.id]);
  // team 切换验证：public -> team 后游客仍不可见、成员可见
  assert.equal((await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: tokA, body: { visibility: 'team' } })).statusCode, 200);
  assert.equal((await call('GET', `/api/v1/posts/${aPubMoment.id}`)).statusCode, 404);
  assert.equal((await call('GET', `/api/v1/posts/${aPubMoment.id}`, { token: tokB })).statusCode, 200);
  // 校验合并后契约：moment body 不能为空；note 有标题时可清空 body
  assert.equal((await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: tokA, body: { body: '' } })).statusCode, 400);
  assert.equal((await call('PATCH', `/api/v1/posts/${bPubNote.id}`, { token: tokB, body: { body: '' } })).statusCode, 200);

  // 恢复 aPubMoment 为 public 供后续公开接口断言
  assert.equal((await call('PATCH', `/api/v1/posts/${aPubMoment.id}`, { token: tokA, body: { visibility: 'public' } })).statusCode, 200);

  // 4) 参数过滤：mine / kind / pointId / 参数白名单防 SQL 注入
  const mineA = await call('GET', '/api/v1/posts?mine=1', { token: tokA });
  assert.ok(mineA.json().posts.every((p) => p.author === 'usera-昵称' && 'ownerId' in p));
  assert.ok(idsOf(mineA).includes(aPrivMoment.id));
  assert.equal((await call('GET', '/api/v1/posts?mine=1')).statusCode, 401);
  const kindNote = await call('GET', '/api/v1/posts?kind=note');
  assert.deepEqual(idsOf(kindNote), [bPubNote.id]);
  assert.equal((await call('GET', `/api/v1/posts?pointId=${encodeURIComponent("' OR 1=1 --")}`)).json().posts.length, 0);

  // 5) 免登录公开实况接口：只回 public moment、按 pointId 过滤、严格 5 字段白名单
  const pub1 = await call('GET', '/api/v1/public/moments?pointId=p001');
  assert.equal(pub1.statusCode, 200);
  assert.equal(pub1.headers['cache-control'], 'no-store');
  assert.deepEqual(pub1.json().moments.map((m) => m.id), [aPubMoment.id]); // 不含 aPrivMoment、不含 note、不含 p999、不含 admin private
  for (const m of pub1.json().moments) {
    assert.deepEqual(Object.keys(m).sort(), ['author', 'body', 'createdAt', 'id']);
  }
  assert.equal(pub1.json().moments[0].author, 'usera-昵称');
  assert.ok(!('rating' in pub1.json().moments[0]), '公开实况只含文字白名单字段，不再携带评分');
  const allPublicRaw = JSON.stringify((await call('GET', '/api/v1/public/moments')).json());
  assert.ok(!allPublicRaw.includes('秘密') && !allPublicRaw.includes('B的私密笔记正文'));
  assert.ok(!allPublicRaw.includes('ownerId') && !allPublicRaw.includes('visibility'));

  // 6) 删除：他人不可删，本人可删，admin 可删除处置但绝不读取 private 正文
  assert.equal((await call('DELETE', `/api/v1/posts/${bPubNote.id}`, { token: tokA })).statusCode, 404);
  assert.equal((await call('DELETE', `/api/v1/posts/${bPubNote.id}`, { token: tokB })).statusCode, 200);
  assert.equal((await call('DELETE', `/api/v1/posts/${aPrivMoment.id}`, { token: adminTok })).statusCode, 200); // admin 处置删除 private
  assert.equal((await call('GET', `/api/v1/posts/${aPrivMoment.id}`, { token: tokA })).statusCode, 404); // 已真删

  // 7) 删除用户级联清理其 posts 与 sessions
  const tmp = await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'tmpuser', password: 'TmpPass!12345' } });
  const tmpId = tmp.json().user.id;
  const tmpTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'tmpuser', password: 'TmpPass!12345' } })).json().token;
  await post(tmpTok, { kind: 'moment', body: '临时用户帖子' });
  assert.equal((await call('DELETE', `/api/v1/users/${tmpId}`, { token: adminTok })).statusCode, 200);
  assert.equal((await call('GET', '/api/v1/auth/me', { token: tmpTok })).statusCode, 401);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM posts WHERE owner_id = ?').get(tmpId).c, 0);

  // 8) 欢迎种子帖：自动种一次、公开 note、不进 moment 聚合、站长删除后不复活
  const pubListAll = await call('GET', '/api/v1/posts');
  assert(pubListAll.json().posts.some((p) => p.id === WELCOME_POST_ID && p.visibility === 'public'), '欢迎种子帖在公开流对游客可见');
  assert(!(await call('GET', '/api/v1/public/moments')).json().moments.some((m) => m.id === WELCOME_POST_ID), '种子 note 不混入 moment 实况');
  assert.equal((await call('DELETE', `/api/v1/posts/${WELCOME_POST_ID}`, { token: adminTok })).statusCode, 200);
  assert.equal(ensureSeedData(app.niuma.db, app.niuma.tx), false, 'meta 标记已存在不再重复种');
  assert.equal((await call('GET', `/api/v1/posts/${WELCOME_POST_ID}`)).statusCode, 404, '删除种子后重启种子检查不复活');

  // 9) P2.1 评分三分离聚合：place_rating 一人一点位一行防刷票；private 绝不入公开聚合；评分软删后聚合实时减少；Post 不再背 rating
  const pushRating = (token, placeId, data, op = 'upsert', baseRevision = 0, mutationId) => call('POST', '/api/v1/sync/v2/push', {
    token,
    body: { clientSchemaVersion: 1, mutations: [{ mutationId: mutationId || `pr_mut_${Math.random().toString(36).slice(2, 12)}`, entity: 'place_rating', id: placeId, op, baseRevision, ...(op === 'upsert' ? { data: { id: placeId, placeId, visibility: 'private', ...data } } : {}) }] },
  });
  // 旧式带 rating 的 post 创建仍 201，但 rating_json 强制为 NULL，帖子 DTO 不含 rating
  const legacyPostWithR = await post(tokB, { kind: 'moment', visibility: 'public', pointId: 'p_legacy_post', body: '带旧 rating 字段的兼容请求', rating: 5 });
  assert.equal(legacyPostWithR.rating, undefined, '帖子 DTO 不再输出 rating');
  assert.equal(app.niuma.db.prepare('SELECT rating_json FROM posts WHERE id = ?').get(legacyPostWithR.id).rating_json, null);

  const pr1 = await pushRating(tokB, 'p_mich_x', { overall: 4, dims: { 口味: 4, 性价比: 2 }, visibility: 'public' });
  assert.equal(pr1.json().results[0].status, 'applied', JSON.stringify(pr1.json()));
  // B 再发第二条公开文字心得，并修改自己该点位评分（改分为 5）——同一人同一点位永远一行，绝不刷票
  await post(tokB, { kind: 'moment', visibility: 'public', pointId: 'p_mich_x', body: 'B的第二条公开心得' });
  const pr2 = await pushRating(tokB, 'p_mich_x', { overall: 5, dims: { 口味: 4, 性价比: 4 }, visibility: 'public' }, 'upsert', pr1.json().results[0].revision);
  assert.equal(pr2.json().results[0].status, 'applied', JSON.stringify(pr2.json()));
  // A 推一条 private 评分（1 分）到同点位
  await pushRating(tokA, 'p_mich_x', { overall: 1, dims: { 口味: 1 }, visibility: 'private' });
  assert.equal(app.niuma.db.prepare("SELECT COUNT(*) AS c FROM place_ratings WHERE place_id = 'p_mich_x'").get().c, 2, '一人一行共两行（B 一行 public + A 一行 private）');

  const mr1 = await call('GET', '/api/v1/public/moments?pointId=p_mich_x');
  assert.equal(mr1.json().moments.length, 1, '公开心得列表只含该点 1 条公开文字 moment');
  assert.equal(mr1.json().memberRating.count, 1, '公开聚合只计 1 人（防刷票且排除 private）');
  assert.equal(mr1.json().memberRating.overall, 5);
  assert.equal(mr1.json().memberRating.dims['口味'], 4);

  // 单点位聚合接口：游客只见 public；成员 B 见 teamSummary 与 mine；A 见自己 private mine 但聚合不受 A 的 private 污染
  const anonAgg = (await call('GET', '/api/v1/places/p_mich_x/ratings')).json();
  assert.equal(anonAgg.publicSummary.count, 1);
  assert.equal(anonAgg.teamSummary, null, '游客不得返回 teamSummary');
  assert.equal(anonAgg.mine, null);
  assert.ok(anonAgg.friends.every((f) => f.visibility === 'public' && !('owner_id' in f && f.owner_id)), '游客明细不含 team/private 且无 owner_id');
  assert.ok(!JSON.stringify(anonAgg).includes('owner_id'), '聚合响应任何位置不泄露 owner_id 字段名');

  const aAgg = (await call('GET', '/api/v1/places/p_mich_x/ratings', { token: tokA })).json();
  assert.equal(aAgg.mine.visibility, 'private');
  assert.equal(aAgg.mine.overall, 1);
  assert.equal(aAgg.publicSummary.count, 1, 'A 自己的 private 评分也不计入 public 聚合');
  assert.equal(aAgg.teamSummary.count, 1, 'A 的 private 评分不进 teamSummary 聚合');

  // 批量摘要接口
  const batch = (await call('GET', '/api/v1/place-ratings/summary?placeIds=p_mich_x,p_none_0', { token: tokA })).json();
  assert.equal(batch.items.p_mich_x.mine.overall, 1);
  assert.equal(batch.items.p_mich_x.publicSummary.count, 1);
  assert.equal(batch.items.p_none_0.publicSummary.count, 0);

  // 软删评分墓碑后聚合实时减少（无需删除任何帖子！）
  await pushRating(tokB, 'p_mich_x', null, 'delete', pr2.json().results[0].revision, 'pr_del_mich_x_1');
  const mr2 = await call('GET', '/api/v1/public/moments?pointId=p_mich_x');
  assert.equal(mr2.json().memberRating.count, 0, '评分软删后公开聚合实时归零（与帖子是否存在无关）');
  assert.equal(mr2.json().moments.length, 1, '删除评分绝不影响公开心得文字帖');

  console.log('帖子可见性矩阵 / 公开实况白名单 / 种子幂等 / 成员评分聚合 / 级联删除测试通过');
} finally {
  await app.close();
}
