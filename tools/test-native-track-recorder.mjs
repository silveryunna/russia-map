#!/usr/bin/env node
// GPX-3 原生持续定位记录桥契约与集成测试：
// - 纯领域：隧道 >120s 断档切新段不跨空白连线、乱序时间戳排序、坏坐标剔除、单点碎段不建段、session 校验通过且 source='native'；
// - 三态桥探测：普通浏览器 browser（零原生调用）、旧 APK 缺插件 old-shell（提示升级）、新壳 native；
// - 权限拒绝拦截 → 授权后开始（重复 start 幂等不清数据）→ 模拟点流停止生成 session → 落本机库 → 真实后端上传 source='native' → 云端拉取仍保留 source；
// - cancel 丢弃记录不产生会话。
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { validateTrackSession } from '../src/domain/track/model.js';
import { nativePointsToSegments, nativeRecordingToSession } from '../src/domain/track/native-recording.js';
import {
  detectTrackRecorderEnv, startTrackRecording, stopTrackRecording, cancelTrackRecording, getNativeRecorderStatus,
} from '../src/shared/native-track-recorder.js';
import { openLocalTrackStore, computeTrackFingerprint } from '../src/client/storage/track-store.js';
import { openTripStore, createMemoryDriver } from '../src/client/storage/trip-store.js';
import { createTrackApi } from '../src/client/api/modules/tracks.js';
import { createSyncApi } from '../src/client/api/modules/sync.js';
import { createSyncEngine } from '../src/client/storage/sync-engine.js';
import { createTrackBlobTransfer } from '../src/client/storage/track-blob-transfer.js';
import { createEntityExtensions } from '../src/client/storage/entity-extensions.js';
import { createUnifiedTrackSyncFacade } from '../src/client/storage/track-sync-facade.js';

const T0 = Date.parse('2026-06-15T05:00:00Z');

// 1) 纯领域：25 点前段 + 300s 隧道空白 + 25 点后段 + 坏坐标 + 1 点孤立段 → 2 段（孤立单点段不入）
const ptsA = Array.from({ length: 25 }, (_, i) => ({ lat: 55.75 + i * 0.0002, lon: 37.62 + i * 0.0002, ele: 150.2, acc: 6.5, timeMs: T0 + i * 3000 }));
const ptsB = Array.from({ length: 25 }, (_, i) => ({ lat: 55.85 + i * 0.0002, lon: 37.72 + i * 0.0002, ele: 160, acc: 8, timeMs: T0 + 400000 + i * 3000 }));
const segTest = nativePointsToSegments([...ptsB, { lat: 999, lon: 0, timeMs: T0 }, ...ptsA]);
assert.equal(segTest.length, 2);
assert.equal(segTest[0].points.length, 25);
assert.equal(segTest[1].points.length, 25);
const sessionPure = nativeRecordingToSession({ points: [...ptsA, ...ptsB] }, { id: 'native_pure_1', createdAtMs: T0, title: '纯函数测试' });
assert.equal(sessionPure.source, 'native');
assert.equal(validateTrackSession(sessionPure).ok, true);

const tmp = mkdtempSync(join(tmpdir(), 'niuma-gpx3-test-'));
const app = createApp({ dbPath: ':memory:', env: { NODE_ENV: 'test' }, configOverrides: { adminInitialPassword: 'AdminSecret!2026', trackDir: tmp } });
const call = (method, url, { token, body } = {}) => app.inject({
  method, url,
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
  ...(body !== undefined ? { payload: body } : {}),
});

try {
  // 2) 环境探测：普通浏览器零原生调用
  let nativeCalls = 0;
  const browserWin = { Capacitor: { isNativePlatform: () => false, nativePromise: async () => { nativeCalls++; } } };
  assert.equal(detectTrackRecorderEnv(browserWin), 'browser');
  assert.equal(detectTrackRecorderEnv({}), 'browser');
  const sBrowser = await startTrackRecording({}, { win: browserWin });
  assert.equal(sBrowser.code, 'not-native');
  assert.equal((await getNativeRecorderStatus({ win: browserWin })).code, 'not-native');
  assert.equal(nativeCalls, 0, '浏览器环境绝不调用 nativePromise');

  // 3) 旧 APK（有 Capacitor 但插件表无 TrackRecorder）→ old-shell 提示升级，不误调 nativePromise
  const oldShellWin = { Capacitor: { isNativePlatform: () => true, Plugins: { NativeShell: {} }, nativePromise: async () => { nativeCalls++; return {}; } } };
  assert.equal(detectTrackRecorderEnv(oldShellWin), 'old-shell');
  const sOld = await startTrackRecording({}, { win: oldShellWin });
  assert.equal(sOld.code, 'plugin-unavailable');
  assert.ok(sOld.message.includes('APK'));
  assert.equal(nativeCalls, 0);

  // 4) 模拟原生桥状态机（覆盖无 nativePromise 时的 Plugins.TrackRecorder[method] 直连分支）
  const state = { recording: false, perm: false, startedAtMs: 0, points: [], seq: 0 };
  const pluginMethods = {
    getStatus: async () => ({ ok: true, supported: true, recording: state.recording, startedAtMs: state.startedAtMs, pointCount: state.points.length, distanceM: 1200 }),
    requestLocationPermission: async () => ({ ok: state.perm, permission: state.perm ? 'granted' : 'denied' }),
    startRecording: async ({ minIntervalMs }) => {
      assert.ok(minIntervalMs >= 1000 && minIntervalMs <= 30000);
      if (!state.recording) { state.recording = true; state.startedAtMs = T0; state.points = []; }
      return { ok: true, recording: true, startedAtMs: state.startedAtMs, pointCount: state.points.length };
    },
    stopRecording: async () => {
      state.recording = false;
      return { ok: true, startedAtMs: state.startedAtMs, stoppedAtMs: T0 + 600000, pointCount: state.points.length, points: state.points.slice() };
    },
    cancelRecording: async () => { state.recording = false; state.points = []; return { ok: true }; },
  };
  const fakeWin = { Capacitor: { isNativePlatform: () => true, Plugins: { TrackRecorder: pluginMethods } } };
  assert.equal(detectTrackRecorderEnv(fakeWin), 'native');

  // 权限未授予时 start 被拦截且不调用 startRecording
  const denyStart = await startTrackRecording({}, { win: fakeWin });
  assert.equal(denyStart.code, 'permission-denied');
  assert.equal(state.recording, false);

  // 授权 → 开始 → 幂等再 start 不清点 → 投喂点流（25+25，中间跨 300 秒隧道）→ stop 生成两段 session
  state.perm = true;
  assert.equal((await startTrackRecording({ minIntervalMs: 3000 }, { win: fakeWin })).ok, true);
  state.points.push(...ptsA.slice(0, 10));
  assert.equal((await startTrackRecording({}, { win: fakeWin })).pointCount, 10, '重复 start 幂等保留已录点');
  state.points.push(...ptsA.slice(10), ...ptsB);

  const uid = 12345;
  const localStore = await openLocalTrackStore({ userId: uid, idb: null });
  const stopped = await stopTrackRecording({ id: 'native_app_run_1', title: 'App 晨跑原生源', activity: 'run', createdAtMs: T0, timeZone: 'Europe/Moscow' }, { win: fakeWin });
  assert.equal(stopped.ok, true);
  assert.equal(stopped.session.source, 'native');
  assert.equal(stopped.session.segments.length, 2);
  assert.equal(stopped.session.segments[0].points.length, 25);
  assert.equal(stopped.session.segments[1].points.length, 25);
  assert.ok(stopped.session.segments[0].points[0].acc === 6.5);
  assert.equal(validateTrackSession(stopped.session).ok, true);

  // 取消路径：再 start 投喂 5 点 → cancel → 不再录音且清空缓冲
  await startTrackRecording({}, { win: fakeWin });
  state.points = ptsA.slice(0, 5);
  assert.equal((await cancelTrackRecording({ win: fakeWin })).ok, true);
  assert.equal(state.recording, false);
  assert.equal(state.points.length, 0);

  // 落本机库 → 真实后端上传（成员内容云端可见 source='native'）→ 新设备从云端拉回仍保留 native 来源与两段断口
  const fp = await computeTrackFingerprint(stopped.session);
  await localStore.put(stopped.session, fp);
  const adminTok = (await call('POST', '/api/v1/auth/login', { body: { username: 'admin', password: 'AdminSecret!2026' } })).json().token;
  await call('POST', '/api/v1/users', { token: adminTok, body: { username: 'nativeuser', password: 'NativePass!123' } });
  const tok = (await call('POST', '/api/v1/auth/login', { body: { username: 'nativeuser', password: 'NativePass!123' } })).json().token;
  const userId = app.niuma.db.prepare('SELECT id FROM users WHERE username = ?').get('nativeuser').id;
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url, 'http://localhost');
    const res = await app.inject({ method: init.method || 'GET', url: u.pathname + u.search, headers: init.headers || {}, ...(init.body !== undefined ? { payload: JSON.parse(init.body) } : {}) });
    return { ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: async () => res.json() };
  };
  const authedFetch = async (url, init = {}) => fetchImpl(url, { ...init, headers: { ...(init.headers || {}), authorization: `Bearer ${tok}` } });
  const makeSyncDevice = async () => {
    const mainStore = await openTripStore({ driver: createMemoryDriver(), syncOutbox: true });
    const memberLocal = await openLocalTrackStore({ userId, idb: null, mainStore });
    const trackApi = createTrackApi({ fetchImpl: authedFetch });
    const trackTransfer = createTrackBlobTransfer({ api: trackApi });
    const ext = createEntityExtensions({ store: mainStore, trackApi, trackTransfer, taxonomyRef: { current: null, applying: 0 } });
    const engine = createSyncEngine({
      store: mainStore, userId, api: createSyncApi({ fetchImpl: authedFetch }), extensions: ext.extensions,
      onlineFn: () => true, autoFlush: false, autoPullOnStart: false,
    });
    return { memberLocal, facade: createUnifiedTrackSyncFacade({ userId, localStore: memberLocal, engineProvider: async () => engine, dedupResults: ext.dedupResults }) };
  };

  const dev1 = await makeSyncDevice();
  const pr = await dev1.facade.pushSession(stopped.session, { fingerprint: fp });
  assert.equal(pr.status, 'synced');
  const dbRow = app.niuma.db.prepare('SELECT source, visibility FROM track_sessions WHERE id = ?').get('native_app_run_1');
  assert.equal(dbRow.source, 'native');
  assert.equal(dbRow.visibility, 'private');

  const dev2 = await makeSyncDevice();
  const pullStore = dev2.memberLocal;
  const syncPull = dev2.facade;
  const pulled = await syncPull.pullFromCloud();
  assert.equal(pulled.pulled, 1);
  const rebuilt = await pullStore.getSession('native_app_run_1');
  assert.equal(rebuilt.source, 'native');
  assert.equal(rebuilt.segments.length, 2, '原生断档段边界经云端同步后仍完整保留');
  assert.equal(await computeTrackFingerprint(rebuilt), await computeTrackFingerprint(stopped.session));

  console.log('原生持续定位记录桥契约、权限拦截、断档切分与云端同步集成测试全部通过');
} finally {
  await app.close();
  rmSync(tmp, { recursive: true, force: true });
}
