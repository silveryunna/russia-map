#!/usr/bin/env node
// 轨迹只读脱敏分享快照测试（真实 Fastify 路由 + 006/007 迁移 + 纯领域 buildShareDraft）：
// 覆盖：成员创建闸（游客 401、非本人/未上云来源 404）、客户端走私 waypoints/隐私区坐标/扩展字段全剥离、
// 公开只读响应绝不出现 owner/用户名/原 sessionId/航点/隐私区内部点、原始私有轨迹事后删除不影响独立快照、
// 跨账号撤销 404 且链接仍活、本人撤销立即 404（no-store）、参数越界 400、删号级联清快照行。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { createTrackSession } from '../src/domain/track/model.js';
import { buildShareDraft } from '../src/domain/track/share-payload.js';
import { TRACK_SHARE_LIMITS } from '../server/share/share-clean.js';

const tmp = mkdtempSync(join(tmpdir(), 'niuma-trackshares-'));
const app = createApp({
  dbPath: ':memory:',
  env: { NODE_ENV: 'test' },
  configOverrides: { adminInitialPassword: 'AdminSecret!2026', trackDir: tmp },
});
let trkMutSeq = 0;
const call = async (method, rawUrl, { token, body: rawBody } = {}) => {
  // 旧轨迹元数据写壳 PUT/DELETE /me/tracks/:id 已下线，造来源数据统一改走 /sync/v2/push（track_meta）
  const tm = rawUrl.match(/^\/api\/v1\/me\/tracks\/([^/]+)$/);
  if (tm && (method === 'PUT' || method === 'DELETE')) {
    const id = tm[1];
    const isUp = method === 'PUT';
    const r = await app.inject({
      method: 'POST', url: '/api/v1/sync/v2/push',
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
      payload: { clientSchemaVersion: 1, mutations: [{ mutationId: `mk-src-trk-${++trkMutSeq}`, entity: 'track_meta', id, op: isUp ? 'upsert' : 'delete', baseRevision: isUp ? 0 : 1, ...(isUp ? { data: { ...(rawBody || {}), id } } : {}) }] },
    });
    if (r.statusCode !== 200) return { statusCode: r.statusCode, json: () => r.json() };
    const res = r.json().results[0];
    const st = res.status === 'applied' ? (isUp && res.revision === 1 ? 201 : 200) : 409;
    return { statusCode: st, json: () => ({ track: { id, revision: res.revision } }) };
  }
  const url = rawUrl.replaceAll('/api/v1/me/track-shares', '/api/v1/me/share-packs').replaceAll('/api/v1/public/track-shares/', '/api/v1/public/share-packs/');
  const body = (method === 'POST' && url === '/api/v1/me/share-packs') ? { kind: 'track', ...(rawBody || {}) } : rawBody;
  return app.inject({
  method, url,
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
  ...(body !== undefined ? { payload: body } : {}),
  });
};

try {
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  const mkUser = async (u, p) => {
    await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p } });
    return (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json().token;
  };
  const tokA = await mkUser('shareusera', 'SharePassA!123');
  const tokB = await mkUser('shareuserb', 'SharePassB!123');
  const userAId = app.niuma.db.prepare('SELECT id FROM users WHERE username = ?').get('shareusera').id;

  assert.ok(app.niuma.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='share_packs'").get(), 'P1.3 起统一快照表 share_packs 已建');

  // 1) 未登录一律 401；随机不存在 token 公开读 404
  assert.equal((await call('POST', '/api/v1/me/track-shares', { body: {} })).statusCode, 401);
  assert.equal((await call('GET', '/api/v1/me/track-shares')).statusCode, 401);
  assert.equal((await call('DELETE', '/api/v1/me/track-shares/abcdefghjkmnpqrstuvwxyz234567')).statusCode, 401);
  assert.equal((await call('GET', '/api/v1/public/track-shares/not-exist-token-123456789')).statusCode, 404);

  // 2) 构造带隐私区与“家”航点的原始会话（本地领域对象，含敏感航点与住址周边点）
  const homeLat = 55.700001, homeLon = 37.500001; // 隐私区中心
  const pts = [];
  for (let i = 0; i < 60; i++) {
    // i=0..9 落在隐私区圆心附近，会被剔除；i=10..59 远离圆心保留
    const near = i < 10;
    pts.push({
      lat: near ? homeLat + i * 0.00001 : homeLat + 0.05 + i * 0.0002,
      lon: near ? homeLon + i * 0.00001 : homeLon + 0.05 + i * 0.0002,
      ele: 180.5, timeMs: Date.parse('2026-05-22T06:00:00Z') + i * 5000,
    });
  }
  const session = createTrackSession({
    id: 'share_src_s1', title: '保密住址周边晨跑', activity: 'run', source: 'gpx', timeZone: 'Europe/Moscow',
    segments: [{ kind: 'track', sourceKind: 'observed', points: pts }],
    waypoints: [{ lat: homeLat, lon: homeLon, name: '我家楼下秘密航点标记' }, { lat: 55.76, lon: 37.61, name: '红场正常航点也不应进快照' }],
    createdAtMs: Date.parse('2026-05-22T05:59:00Z'),
  });
  // 先同步元数据到私有轨迹库（不要求块齐全才能建快照元数据，但接口要求来源会话在云端存在）
  const metaUp = await call('PUT', '/api/v1/me/tracks/share_src_s1', {
    token: tokA,
    body: { title: session.title, activity: 'run', source: 'gpx', timeZone: 'Europe/Moscow', startMs: session.startMs, endMs: session.endMs, distanceM: session.summary.distanceM },
  });
  assert.equal(metaUp.statusCode, 201);

  const draft = buildShareDraft(session, [{ id: 'pz_home', name: '家', lat: homeLat, lon: homeLon, radiusM: 300 }]);
  assert.equal(draft.shareable, true);
  assert.ok(draft.removedByPrivacyCount >= 10, '隐私区裁剪应剔除圆内点');
  const draftStr = JSON.stringify(draft);
  assert.ok(!draftStr.includes('我家楼下秘密航点标记') && !draftStr.includes('红场正常航点也不应进快照'), '草稿不含任何航点名称');

  // 3) 非法来源：B 拿 A 的 sourceSessionId 建分享 → 404；客户端走私扩展字段 → 服务端全部剥离
  assert.equal((await call('POST', '/api/v1/me/track-shares', { token: tokB, body: { sourceSessionId: 'share_src_s1', segments: draft.segments } })).statusCode, 404);
  assert.equal((await call('POST', '/api/v1/me/track-shares', { token: tokA, body: { sourceSessionId: 'no_such_cloud_session', segments: draft.segments } })).statusCode, 404);

  const smuggledSegments = draft.segments.map((s) => ({
    ...s, customSecret: 'customSecretField', waypoints: [{ lat: homeLat, lon: homeLon }],
    points: s.points.map((p) => ({ ...p, acc: 99, flags: 255, secretLabel: 'secretLabel' })),
  }));
  const created = await call('POST', '/api/v1/me/track-shares', {
    token: tokA,
    body: {
      sourceSessionId: 'share_src_s1', title: session.title, activity: 'run', timeZone: 'Europe/Moscow',
      segments: smuggledSegments, waypoints: session.waypoints, ownerId: 'spoofed', privacyZones: [{ lat: homeLat, lon: homeLon, radiusM: 300 }],
    },
  });
  assert.equal(created.statusCode, 201);
  const token = created.json().share.token;
  assert.match(token, /^[A-Za-z0-9_-]{20,32}$/);
  const storedPayload = app.niuma.db.prepare('SELECT payload_json FROM share_packs WHERE token = ?').get(token).payload_json;
  assert.ok(!storedPayload.includes('customSecretField') && !storedPayload.includes('secretLabel') && !storedPayload.includes('waypoints') && !storedPayload.includes('acc') && !storedPayload.includes('flags'), '落盘 payload_json 只剩白名单字段');
  const storedPointKeys = Object.keys(JSON.parse(storedPayload).segments[0].points[0]).sort();
  assert.deepEqual(storedPointKeys, ['ele', 'lat', 'lon', 'timeMs']);

  // 4) 公开只读（无 token）：200 + no-store，响应 JSON 不含 owner/用户名/源会话 id/航点/隐私区内部点
  const pub = await call('GET', `/api/v1/public/track-shares/${token}`);
  assert.equal(pub.statusCode, 200);
  assert.equal(pub.headers['cache-control'], 'no-store');
  const pubText = pub.body;
  assert.ok(!pubText.includes(userAId) && !pubText.includes('shareusera') && !pubText.includes('share_src_s1') && !pubText.includes('owner_id') && !pubText.includes('sourceSessionId'), '公开 DTO 不泄露所有者与原始会话线索');
  assert.ok(!pubText.includes('秘密航点') && !pubText.includes('红场正常航点'), '公开 DTO 不含航点');
  const pubBody = pub.json().share.data;
  assert.equal(pubBody.pointCount, draft.clippedPointCount);
  assert.equal(pubBody.segmentCount, draft.segments.length);
  assert.ok(pubBody.segments.every((s) => s.points.every((p) => Math.hypot((p.lat - homeLat) * 111320, (p.lon - homeLon) * 71300) > 200)), '公开点全部在隐私区之外');

  // 5) 原始私有轨迹随后被软删：已发独立快照仍可访问（解耦快照语义），但私有块接口对游客仍 401
  assert.equal((await call('DELETE', '/api/v1/me/tracks/share_src_s1', { token: tokA })).statusCode, 200);
  assert.equal((await call('GET', `/api/v1/public/track-shares/${token}`)).statusCode, 200, '原始轨迹软删不连带撤下独立只读快照');
  assert.equal((await call('GET', '/api/v1/me/tracks/share_src_s1/chunks')).statusCode, 401);

  // 6) 参数与越界闸：单点段、超点数、非法纬度、非法时区 → 400
  assert.equal((await call('POST', '/api/v1/me/track-shares', { token: tokA, body: { sourceSessionId: 'share_src_s1', segments: draft.segments } })).statusCode, 404, '已软删来源会话不可再新建分享');
  assert.equal((await call('PUT', '/api/v1/me/tracks/share_src_s6', { token: tokA, body: { title: '参数校验源', timeZone: 'UTC' } })).statusCode, 201);
  const baseBody = { sourceSessionId: 'share_src_s6', segments: draft.segments };
  assert.equal((await call('POST', '/api/v1/me/track-shares', { token: tokA, body: { ...baseBody, segments: [{ points: [{ lat: 55, lon: 37 }] }] } })).statusCode, 400);
  const bigPts = Array.from({ length: TRACK_SHARE_LIMITS.maxPointsPerSegment + 1 }, (_, i) => ({ lat: 55 + i * 1e-6, lon: 37, timeMs: null }));
  assert.equal((await call('POST', '/api/v1/me/track-shares', { token: tokA, body: { ...baseBody, segments: [{ points: bigPts }] } })).statusCode, 400);
  assert.equal((await call('POST', '/api/v1/me/track-shares', { token: tokA, body: { ...baseBody, segments: [{ points: [{ lat: 99, lon: 37 }, { lat: 99, lon: 38 }] }] } })).statusCode, 400);
  assert.equal((await call('POST', '/api/v1/me/track-shares', { token: tokA, body: { ...baseBody, timeZone: 'Mars/Phobos' } })).statusCode, 400);

  // 7) 跨账号撤不掉；本人撤销立即 404 且重复撤销 404
  assert.equal((await call('DELETE', `/api/v1/me/track-shares/${token}`, { token: tokB })).statusCode, 404);
  assert.equal((await call('GET', `/api/v1/public/track-shares/${token}`)).statusCode, 200, 'B 越权撤销失败链接仍有效');
  assert.equal((await call('GET', '/api/v1/me/track-shares', { token: tokA })).json().shares.length, 1);
  assert.equal((await call('DELETE', `/api/v1/me/track-shares/${token}`, { token: tokA })).statusCode, 200);
  assert.equal((await call('GET', `/api/v1/public/track-shares/${token}`)).statusCode, 404, '撤销后公开链接立刻 404');
  assert.equal((await call('DELETE', `/api/v1/me/track-shares/${token}`, { token: tokA })).statusCode, 404);

  // 7b) 旧兼容接口已全部下线返回 404（防回潮负向门）
  for (const [m, u] of [['POST', '/api/v1/me/track-shares'], ['GET', '/api/v1/me/track-shares'], ['DELETE', `/api/v1/me/track-shares/${token}`], ['GET', `/api/v1/public/track-shares/${token}`]]) {
    assert.equal((await app.inject({ method: m, url: u, headers: { authorization: `Bearer ${tokA}` }, ...(m === 'POST' ? { payload: {} } : {}) })).statusCode, 404, `旧接口必须 404：${m} ${u}`);
  }

  // 8) 删号级联清理该成员的快照行（公开链接同步失效）
  const uC = await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'shareuserc', password: 'SharePassC!123' } });
  const uidC = app.niuma.db.prepare('SELECT id FROM users WHERE username = ?').get('shareuserc').id;
  const tokC = (await call('POST', '/api/v1/auth/login', { body: { username: 'shareuserc', password: 'SharePassC!123' } })).json().token;
  await call('PUT', '/api/v1/me/tracks/share_src_c1', { token: tokC, body: { title: 'C', timeZone: 'UTC' } });
  const cShare = await call('POST', '/api/v1/me/track-shares', { token: tokC, body: { sourceSessionId: 'share_src_c1', segments: draft.segments } });
  assert.equal(cShare.statusCode, 201);
  const cToken = cShare.json().share.token;
  assert.equal((await call('DELETE', `/api/v1/users/${uidC}`, { token: adminTok })).statusCode, 200);
  assert.equal(app.niuma.db.prepare('SELECT COUNT(*) AS c FROM share_packs WHERE token = ?').get(cToken).c, 0, '删号级联清掉快照表记录');
  assert.equal((await call('GET', `/api/v1/public/track-shares/${cToken}`)).statusCode, 404);

  console.log('轨迹 SharePack 单轨分享测试全部通过（原隐私白名单/越界/解耦断言已平移新接口，旧路由 404 负向门生效）');
} finally {
  await app.close();
  rmSync(tmp, { recursive: true, force: true });
}
