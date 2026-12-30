// 笔记收藏 SyncCore 闭环测试：纯 LWW 合并模型 + 本机旧数组迁移 + 真实 /api/v1/sync/v2/push|pull 双设备同步与权限隔离
import assert from 'node:assert/strict';
import {
  sanitizeNoteFavPayload, mergeNoteFavPayloads, withNoteFavToggle, favPostIds, isFavInDoc,
} from '../src/domain/note/favorites.js';
import { readNoteFavDoc, toggleFavoriteNote, applyRemoteNoteFav, subscribeNoteFav, onLocalNoteFavEdit } from '../src/client/storage/note-fav-store.js';
import { createApp } from '../server/app.js';

// 一、纯模型：LWW 合并、取消墓碑、同毫秒连点递增、未来时钟夹紧、危险 key 拒绝
{
  let d = withNoteFavToggle(undefined, 'n1', 1000);
  assert.equal(isFavInDoc(d, 'n1'), true);
  const d2 = withNoteFavToggle(d, 'n2', 1000);
  assert.deepEqual(favPostIds(d2).sort(), ['n1', 'n2']);
  const remoteOld = { version: 1, items: { n1: { on: false, ts: 900 } }, clock: 900 };
  const merged = mergeNoteFavPayloads(remoteOld, d2, 2000);
  assert.equal(isFavInDoc(merged, 'n1'), true, '本端 ts 更新的收藏不被旧快照覆盖');
  const cancel = withNoteFavToggle(merged, 'n1', 3000);
  const again = mergeNoteFavPayloads({ version: 1, items: { n1: { on: true, ts: 2500 } }, clock: 2500 }, cancel, 4000);
  assert.equal(isFavInDoc(again, 'n1'), false, '取消收藏的墓碑不被中间时间戳的旧 on=true 复活');
  const bad = sanitizeNoteFavPayload({ items: { '<script>': { on: true, ts: 1 }, ok1: { on: true, ts: 999999999999999 } }, clock: 999999999999999 }, 5000);
  assert.equal(bad.ok, true);
  assert.equal(bad.value.items['<script>'], undefined, '含非法字符的 postId 被清洗剔除');
  assert.ok(bad.value.items.ok1.ts <= 5000 + 60_000, '异常未来时钟被夹紧防永久锁死');
}

// 二、localStorage 门面：旧 string[] 自动迁移、UI 订阅与本地编辑订阅分离（远端回写不触发本地编辑回调）
{
  const mem = new Map([['note.favs.v1', JSON.stringify(['old1', 'old2'])]]);
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) };
  assert.equal(isFavInDoc(readNoteFavDoc(storage, 10000), 'old1'), true, '旧数组收藏无损迁移为 LWW 文档');
  let uiCalls = 0, editCalls = 0;
  const u1 = subscribeNoteFav(() => { uiCalls++; });
  const e1 = onLocalNoteFavEdit(() => { editCalls++; });
  const prevLs = globalThis.localStorage;
  globalThis.localStorage = storage;
  try {
    toggleFavoriteNote('brand-new', storage, 20000);
    assert.equal(uiCalls, 1, '本地切换通知 UI 订阅');
    assert.equal(editCalls, 1, '本地切换通知本地编辑回调（供同步对账）');
    applyRemoteNoteFav({ version: 1, items: { remote1: { on: true, ts: 21000 } }, clock: 21000 }, storage, 22000);
    assert.equal(uiCalls, 2, '远端同步回写通知 UI 刷新书签');
    assert.equal(editCalls, 1, '远端同步回写绝不触发本地编辑入队回调（防回声自激）');
    assert.equal(isFavInDoc(readNoteFavDoc(storage, 22000), 'remote1'), true);
  } finally {
    u1(); e1();
    if (prevLs === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevLs;
  }
}

// 三、真实服务端 SyncCore v2 路由：设备 A 推收藏 → 设备 B 拉取并合并 → 跨用户不可见
{
  const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026' } });
  const call = (method, url, { token, body } = {}) => app.inject({
    method, url,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { payload: JSON.stringify(body) } : {}),
  });
  await app.ready();
  try {
    const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
    const mk = async (u, p) => {
      await call('POST', '/api/v1/users', { token: adminTok, body: { username: u, password: p } });
      return (await call('POST', '/api/v1/auth/login', { body: { username: u, password: p } })).json().token;
    };
    const tokA = await mk('favusera', 'FavUseraPass!1');
    const tokB = await mk('favuserb', 'FavUserbPass!1');

    // 设备 A 推送收藏 n1 + pn001
    const docA = withNoteFavToggle(withNoteFavToggle(undefined, 'n1', 10000), 'pn001', 10100);
    const r1 = await call('POST', '/api/v1/sync/v2/push', {
      token: tokA,
      body: { clientSchemaVersion: 1, mutations: [{ mutationId: 'fav-mut-000001', entity: 'note_fav', id: 'self', op: 'upsert', baseRevision: 0, data: docA }] },
    });
    assert.equal(r1.statusCode, 200, 'note_fav push HTTP 200: ' + r1.body);
    const j1 = r1.json();
    assert.equal(j1.results[0].status, 'applied', 'note_fav 已注册且 applied: ' + JSON.stringify(j1.results));
    assert.ok(j1.results[0].serverData && j1.results[0].serverData.items.n1, 'mergeData 型响应携带服务端合并快照 serverData');

    // 设备 B 增量 pull（cursor=0）拉到同一收藏
    const pB = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=50', { token: tokA });
    assert.equal(pB.statusCode, 200);
    const ch = pB.json().changes.find((c) => c.entity === 'note_fav');
    assert.ok(ch && ch.data.items.n1 && ch.data.items.pn001, '同账号另一台设备 pull 能收到收藏变更');

    // 设备 B 在本地又收藏 n2、取消 n1（ts 更新），推送合并后 A 再拉得到最新合集
    const bLocal = mergeNoteFavPayloads(ch.data, { version: 1, items: { n2: { on: true, ts: 20000 } }, clock: 20000 }, 21000);
    const bCancel = withNoteFavToggle(bLocal, 'n1', 22000);
    const r2 = await call('POST', '/api/v1/sync/v2/push', {
      token: tokA,
      body: { clientSchemaVersion: 1, mutations: [{ mutationId: 'fav-mut-000002', entity: 'note_fav', id: 'self', op: 'upsert', baseRevision: 0, data: bCancel }] },
    });
    assert.equal(r2.json().results[0].status, 'applied');
    const pA2 = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=50', { token: tokA });
    const ch2 = pA2.json().changes.filter((c) => c.entity === 'note_fav').pop();
    assert.equal(ch2.data.items.n1.on, false, '设备 B 取消收藏合并后服务端为取消态');
    assert.equal(ch2.data.items.n2.on, true);
    assert.equal(ch2.data.items.pn001.on, true, '设备 A 原有收藏不被设备 B 全量覆盖丢失（fieldMerge 按项合并）');

    // 跨用户隔离：tokB 拉不到 tokA 的收藏行
    const pOther = await call('GET', '/api/v1/sync/v2/pull?cursor=0&limit=50', { token: tokB });
    assert.equal(pOther.json().changes.filter((c) => c.entity === 'note_fav').length, 0, '他人同步流不含本账号收藏');
  } finally {
    await app.close();
  }
}

console.log('PASS note favorites LWW model + local store + real SyncCore v2 multi-device sync & isolation');
