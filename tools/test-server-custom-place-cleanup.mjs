#!/usr/bin/env node
// 服务端 custom_place 软删同事务原子清理专项测试（进 npm test，由主代理统一注册 manifest）：
// - 真实 POST /api/v1/photos（multipart 挂 placeId=cp_aud1）+ SyncCore push 建点/评分 → push delete custom_place；
// - 断言未调用任何前端补刀接口的情况下：place_photos 关联行清零、photos 照片资产行全部保留未软删、
//   place_ratings 走标准软删墓碑（deleted_at 非空 + revision 递增 + sync_ops 'delete' 流水）；
// - GET /api/v1/photos?scope=place 返回空；另一台设备 pull 能拉到 custom_place 与 place_rating 双删除（多端闭环）；
// - 幂等：同 mutationId 回放与不同 mutationId 重推均不报错、照片数不变；跨用户同 place_id 数据物理隔离不受影响；
// - 静态断言 place-editor-sheet.js 删点块不再含 unlink-place；readTextCapped 流式限量读取（含 cancel 与回退分支）。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server/app.js';
import { SYNC_SCHEMA_VERSION } from '../server/contracts/sync-v2.js';
import { buildCustomPlaceRecord, customPlaceSyncData } from '../src/domain/place/place-custom.js';
import { placeRatingSyncData } from '../src/domain/place-rating.js';
import { readTextCapped } from '../server/modules/place-lookup.js';

const rootTmp = mkdtempSync(join(tmpdir(), 'niuma-cp-cleanup-test-'));
const createdApps = [];

function make() {
  const mediaDir = join(rootTmp, 'm' + createdApps.length);
  const app = createApp({
    dbPath: ':memory:',
    configOverrides: { adminInitialPassword: 'AdminPass12345', mediaDir },
  });
  createdApps.push(app);
  return { app, mediaDir };
}

async function setupUsers(app) {
  const adminLogin = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'admin', password: 'AdminPass12345' } });
  assert.equal(adminLogin.statusCode, 200);
  const hA = { authorization: `Bearer ${adminLogin.json().token}` };
  for (const [u, p] of [['alice', 'AlicePass12345'], ['bob', 'BobPass12345']]) {
    const r = await app.inject({ method: 'POST', url: '/api/v1/users', headers: hA, payload: { username: u, password: p, role: 'member' } });
    assert.equal(r.statusCode, 201, JSON.stringify(r.json()));
  }
  const login = async (u, p) => {
    const r = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: u, password: p } });
    assert.equal(r.statusCode, 200);
    return r.json().token;
  };
  return { alice: await login('alice', 'AlicePass12345'), bob: await login('bob', 'BobPass12345') };
}

function makeJpeg(tag = 'a') {
  const sof = Buffer.alloc(19);
  sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(17, 2);
  sof[4] = 0x08; sof.writeUInt16BE(1440, 5); sof.writeUInt16BE(2560, 7);
  sof[9] = 3; sof[10] = 1; sof[11] = 0x11; sof[12] = 0; sof[13] = 2; sof[14] = 0x11; sof[15] = 1; sof[16] = 3; sof[17] = 0x11; sof[18] = 1;
  const payload = Buffer.from(`tag-${tag}`.repeat(20));
  const com = Buffer.alloc(4); com[0] = 0xff; com[1] = 0xfe; com.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, com, payload, Buffer.from([0xff, 0xd9])]);
}

function multipart(fields, files) {
  const boundary = '----niumaCpCleanup' + Math.random().toString(36).slice(2);
  const parts = [];
  for (const [k, v] of Object.entries(fields || {})) {
    if (v === undefined || v === null) continue;
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${String(v)}\r\n`));
  }
  for (const [k, f] of Object.entries(files || {})) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"; filename="${f.filename || k + '.jpg'}"\r\nContent-Type: image/jpeg\r\n\r\n`));
    parts.push(f.buf);
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function upload(app, token, { tag, clientId, placeId }) {
  const fields = { clientId };
  if (placeId) fields.placeId = placeId;
  const mp = multipart(fields, { view: { buf: makeJpeg(tag) } });
  const r = await app.inject({ method: 'POST', url: '/api/v1/photos', headers: { authorization: `Bearer ${token}`, 'content-type': mp.contentType }, body: mp.body });
  assert.equal(r.statusCode, 201, r.body);
  return r.json().photo;
}

const authH = (t) => ({ authorization: `Bearer ${t}` });

try {
  // ===== 1) readTextCapped 流式限量读取单测（不依赖 app） =====
  {
    const marker = 'lat=55.7558&lon=37.6173';
    const big = marker + 'x'.repeat(1024 * 1024); // 1MB 超大页面
    let sent = 0;
    let cancels = 0;
    const body = new ReadableStream({
      pull(controller) {
        if (sent >= big.length) { controller.close(); return; }
        const chunk = big.slice(sent, sent + 64 * 1024);
        sent += chunk.length;
        controller.enqueue(new TextEncoder().encode(chunk));
      },
      cancel() { cancels += 1; },
    });
    const html = await readTextCapped({ body }, 250_000);
    assert.ok(html.length <= 250_000, `流式读取限量 ≤250000，实得 ${html.length}`);
    assert.ok(html.includes(marker), '返回文本包含前部埋入的坐标');
    assert.ok(cancels >= 1, '超限后 reader.cancel 被调用（流没被整段读完）');
    assert.ok(sent < big.length, '未把整个 1MB 流读完');

    const html2 = await readTextCapped({ text: async () => big }, 250_000);
    assert.equal(html2.length, 250_000, '无 getReader 回退分支整读截断');
    assert.ok(html2.startsWith(marker), '回退分支保留前部坐标文本');
    console.log('✅ 1) readTextCapped 流式限量读取（cancel 生效 + 回退分支）通过');
  }

  // ===== 2) custom_place 软删同事务原子清理全链路 =====
  {
    const { app } = make();
    const db = app.niuma.db;
    {
      const tokens = await setupUsers(app);
      const uidOf = (u) => db.prepare('SELECT id FROM users WHERE username = ?').get(u).id;
      const uidA = uidOf('alice');
      const uidB = uidOf('bob');
      const call = (method, url, token, body) => app.inject({
        method, url,
        headers: { ...(token ? authH(token) : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        ...(body !== undefined ? { payload: body } : {}),
      });
      const push = (tok, mutations) => call('POST', '/api/v1/sync/v2/push', tok, { clientSchemaVersion: SYNC_SCHEMA_VERSION, mutations });

      const cpRec = buildCustomPlaceRecord({
        id: 'cp_aud1', name: '审计测试私藏点', city: '伊宁', lat: 43.91, lon: 81.31, type: '观景',
        categoryId: 'sight.viewpoint', estimatedDuration: 45, durationBasis: 'estimate', highlight: '审计',
      }, { now: 1000 });
      const ratingData = placeRatingSyncData({ id: 'cp_aud1', placeId: 'cp_aud1', overall: 4, dims: { 出片: 5 }, visibility: 'private' });

      // 1) 上传 2 张挂 cp_aud1 的照片 + 1 张不挂点对照照（均带合法 clientId）
      const ph1 = await upload(app, tokens.alice, { tag: 'aud1', clientId: 'claud1photo00001', placeId: 'cp_aud1' });
      const ph2 = await upload(app, tokens.alice, { tag: 'aud2', clientId: 'claud1photo00002', placeId: 'cp_aud1' });
      const phCtrl = await upload(app, tokens.alice, { tag: 'ctrl', clientId: 'clctrlphoto0001' });
      const linksBefore = db.prepare("SELECT COUNT(*) AS c FROM place_photos WHERE owner_id = ? AND place_id = 'cp_aud1'").get(uidA).c;
      assert.equal(linksBefore, 2, 'DB 确认 place_photos 已有 2 条 cp_aud1 关联');

      // 跨用户隔离铺垫：bob 同 place_id 上传 1 张照片并建点/评分（owner 隔离的独立行）
      const phB = await upload(app, tokens.bob, { tag: 'bobb', clientId: 'clbobphoto000001', placeId: 'cp_aud1' });
      const bobSetup = await push(tokens.bob, [
        { mutationId: randomUUID(), entity: 'custom_place', id: 'cp_aud1', op: 'upsert', baseRevision: 0, data: customPlaceSyncData(cpRec) },
        { mutationId: randomUUID(), entity: 'place_rating', id: 'cp_aud1', op: 'upsert', baseRevision: 0, data: ratingData },
      ]);
      assert.equal(bobSetup.json().results.every((r) => r.status === 'applied'), true, 'bob 同 id 独立建点/评分 applied');

      // 2) alice push 建 custom_place 与 place_rating
      const rCreate = await push(tokens.alice, [
        { mutationId: randomUUID(), entity: 'custom_place', id: 'cp_aud1', op: 'upsert', baseRevision: 0, data: customPlaceSyncData(cpRec) },
        { mutationId: randomUUID(), entity: 'place_rating', id: 'cp_aud1', op: 'upsert', baseRevision: 0, data: ratingData },
      ]);
      const [cpCreate, prCreate] = rCreate.json().results;
      assert.equal(cpCreate.status, 'applied', 'custom_place 建点 applied：' + JSON.stringify(cpCreate));
      assert.equal(prCreate.status, 'applied', 'place_rating 建评分 applied：' + JSON.stringify(prCreate));
      const cursorBeforeDel = rCreate.json().cursor;

      // 3) push delete custom_place（baseRevision = 建点返回的 revision）
      const delMutId = randomUUID();
      const rDel = await push(tokens.alice, [{ mutationId: delMutId, entity: 'custom_place', id: 'cp_aud1', op: 'delete', baseRevision: cpCreate.revision, data: null }]);
      const delRes = rDel.json().results[0];
      assert.equal(delRes.status, 'applied', 'custom_place 软删 applied：' + JSON.stringify(delRes));
      assert.equal(delRes.revision, cpCreate.revision + 1);

      // 4) 核心断言：本请求内未调用任何前端补刀接口，清理已同事务完成
      assert.equal(db.prepare("SELECT COUNT(*) AS c FROM place_photos WHERE owner_id = ? AND place_id = 'cp_aud1'").get(uidA).c, 0, 'alice 的 place_photos cp_aud1 关联清零');
      for (const pid of [ph1.id, ph2.id]) {
        const row = db.prepare('SELECT deleted_at FROM photos WHERE owner_id = ? AND id = ?').get(uidA, pid);
        assert.ok(row, `照片 ${pid} 资产行仍存在`);
        assert.equal(row.deleted_at, null, `照片 ${pid} 未软删（绝不删照片资产）`);
      }
      const ctrlRow = db.prepare('SELECT deleted_at FROM photos WHERE owner_id = ? AND id = ?').get(uidA, phCtrl.id);
      assert.equal(ctrlRow.deleted_at, null, '对照照片不受影响');
      const ratingRow = db.prepare("SELECT deleted_at, revision FROM place_ratings WHERE owner_id = ? AND id = 'cp_aud1'").get(uidA);
      assert.ok(ratingRow && ratingRow.deleted_at !== null && ratingRow.deleted_at !== undefined, '评分 deleted_at 非空（标准软删墓碑）');
      assert.equal(ratingRow.revision, prCreate.revision + 1, '评分 revision 递增（软删 +1）');
      const delOpCount = db.prepare("SELECT COUNT(*) AS c FROM sync_ops WHERE user_id = ? AND entity_type = 'place_rating' AND entity_id = 'cp_aud1' AND op = 'delete'").get(uidA).c;
      assert.ok(delOpCount >= 1, 'sync_ops 存在 place_rating 的 delete 流水（其它设备可 pull 到删除）');
      const cpRow = db.prepare("SELECT deleted_at FROM custom_places WHERE owner_id = ? AND id = 'cp_aud1'").get(uidA);
      assert.ok(cpRow && cpRow.deleted_at !== null && cpRow.deleted_at !== undefined, 'custom_place 墓碑存在');

      // 5) 点位照片列表为空（scope=place）
      const listRes = await call('GET', '/api/v1/photos?scope=place&placeId=cp_aud1&limit=120', tokens.alice);
      assert.equal(listRes.statusCode, 200);
      assert.deepEqual(listRes.json().photos, [], '删点后 scope=place 列表为空数组');

      // 6) 另一台设备 pull 能拉到 custom_place 与 place_rating 的双删除（多端同步闭环）
      const pullRes = await call('GET', `/api/v1/sync/v2/pull?cursor=${cursorBeforeDel}&limit=100`, tokens.alice);
      assert.equal(pullRes.statusCode, 200);
      const changes = pullRes.json().changes;
      const cpDel = changes.find((c) => c.entity === 'custom_place' && c.id === 'cp_aud1');
      const prDel = changes.find((c) => c.entity === 'place_rating' && c.id === 'cp_aud1');
      assert.ok(cpDel && cpDel.op === 'delete', 'pull 拉到 custom_place 删除变更');
      assert.ok(prDel && prDel.op === 'delete', 'pull 拉到 place_rating 删除变更（钩子级联墓碑经同一流水下发）');

      // 7) 幂等：同 mutationId 回放 + 不同 mutationId 重推（已删路径）均不报错、照片数不变
      const replay = await push(tokens.alice, [{ mutationId: delMutId, entity: 'custom_place', id: 'cp_aud1', op: 'delete', baseRevision: cpCreate.revision, data: null }]);
      assert.equal(replay.json().results[0].status, 'applied', '同 mutationId 回放 applied');
      assert.equal(replay.json().results[0].revision, delRes.revision, '回放不重复 bump revision');
      const reDel = await push(tokens.alice, [{ mutationId: randomUUID(), entity: 'custom_place', id: 'cp_aud1', op: 'delete', baseRevision: delRes.revision, data: null }]);
      assert.equal(reDel.json().results[0].status, 'applied', '不同 mutationId 重推已删点 applied');
      assert.equal(reDel.json().results[0].revision, delRes.revision, '已删路径 revision 不变');
      assert.equal(db.prepare('SELECT COUNT(*) AS c FROM photos WHERE owner_id = ? AND deleted_at IS NULL').get(uidA).c, 3, 'alice 未删照片数恒为 3');
      assert.equal(db.prepare("SELECT COUNT(*) AS c FROM place_photos WHERE owner_id = ? AND place_id = 'cp_aud1'").get(uidA).c, 0, 'alice place_photos 仍清零（重推不复活关联）');

      // 跨用户隔离：bob 的同 place_id 照片关联、点位、评分全部不受影响
      assert.equal(db.prepare("SELECT COUNT(*) AS c FROM place_photos WHERE owner_id = ? AND place_id = 'cp_aud1'").get(uidB).c, 1, 'bob 的照片关联保留');
      const bobCp = db.prepare("SELECT deleted_at FROM custom_places WHERE owner_id = ? AND id = 'cp_aud1'").get(uidB);
      assert.ok(bobCp && bobCp.deleted_at === null, 'bob 的 custom_place 未被删');
      const bobPr = db.prepare("SELECT deleted_at FROM place_ratings WHERE owner_id = ? AND id = 'cp_aud1'").get(uidB);
      assert.ok(bobPr && bobPr.deleted_at === null, 'bob 的评分未被误删');
      const bobPhoto = db.prepare('SELECT deleted_at FROM photos WHERE owner_id = ? AND id = ?').get(uidB, phB.id);
      assert.equal(bobPhoto.deleted_at, null, 'bob 的照片资产保留');

      console.log('✅ 2) custom_place 软删同事务原子清理（解挂/评分墓碑/列表空/pull 双删除/幂等/跨用户隔离）全部通过');
    }
  }  // ===== 3) 静态断言：前端删点块不再包含 unlink-place 事后补刀 =====
  {
    const src = readFileSync(new URL('../src/client/place/place-editor-sheet.js', import.meta.url), 'utf8');
    assert.ok(!src.includes('unlink-place'), 'place-editor-sheet.js 不再包含 unlink-place 事后补刀');
    assert.ok(!src.includes('scope=place'), 'place-editor-sheet.js 不再包含删点后查询照片列表的补刀请求');
    console.log('✅ 3) 前端删点块静态断言（无 unlink-place 补刀）通过');
  }

  console.log('✅ test-server-custom-place-cleanup 全部通过');
} finally {
  for (const a of createdApps) { try { await a.close(); } catch { /* ignore */ } }
  rmSync(rootTmp, { recursive: true, force: true });
}
