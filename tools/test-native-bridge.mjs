#!/usr/bin/env node
// 原生壳桥接质量门（Phase 2.5）：浏览器环境零污染 + 原生通知参数/权限/幂等清理 + 文件分享链路 + 版本握手
import assert from 'node:assert/strict';
import {
  isNativeApp, buildReminderNotifications, scheduleTodayReminders, shareTextFile, minutesToHHMM,
} from '../src/shared/native-bridge.js';
import { normalizeServerUrl, evaluateHandshake, CLIENT_NATIVE_API, NATIVE_BRIDGE_API, isLocalBundleOrigin, isLegacyRemoteShell, shouldRedirectHomeToMap } from '../src/shared/native-env.js';
import { apiBase } from '../src/shared/http.js';
import { syncNativeAuthToken, syncServerOriginToNative } from '../src/shared/native-bridge.js';
import { readFileSync } from 'node:fs';

let bad = 0;
const ok = (m) => console.log('✅ ' + m);
const fail = (m) => { console.error('❌ ' + m); bad++; };

// 1) 浏览器环境回退
{
  const calls = [];
  const browserWin = { Capacitor: { isNativePlatform: () => false, nativePromise: (...a) => { calls.push(a); return Promise.resolve({}); } } };
  assert.equal(isNativeApp(browserWin), false);
  assert.equal(isNativeApp({}), false);
  const r = await scheduleTodayReminders([{ title: 'x', timeHHMM: '23:59' }], { dateISO: '2026-12-28', win: browserWin });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'not-native');
  assert.equal(calls.length, 0);
  ok('浏览器环境不误触原生桥（isNativeApp=false 直接回退）');
}

// 2) 通知纯函数：过去时刻过滤、格式校验、确定性 id、UTC ISO
{
  const nowMs = new Date('2026-12-28T10:00:00').getTime(); // 本地 10:00
  const items = [
    { itemId: 'a', title: '早餐', timeHHMM: '09:00' },     // 过去 → 跳过
    { itemId: 'b', title: '克里姆林宫', timeHHMM: '11:30' },
    { itemId: 'c', title: '坏时间', timeHHMM: '25:00' },
    { itemId: 'd', title: '午饭后', timeHHMM: '13:00' },
  ];
  const n1 = buildReminderNotifications(items, { dateISO: '2026-12-28', nowMs });
  const n2 = buildReminderNotifications(items, { dateISO: '2026-12-28', nowMs });
  assert.equal(n1.length, 2);
  assert.deepEqual(n1, n2);
  assert.ok(n1.every((n) => Number.isInteger(n.id) && n.id > 0 && n.id <= 2000000000 && n.schedule.at.endsWith('Z') && n.extra.niumaReminder === true));
  assert.equal(minutesToHHMM(9 * 60 + 5), '09:05');
  assert.deepEqual(buildReminderNotifications(items, { dateISO: 'bad' }), []);
  ok('buildReminderNotifications 过滤过去/非法时间，id 稳定唯一且为合法 int32');
}

// 3) 原生环境 scheduleTodayReminders：权限拒绝、重复点击清旧再排、参数契约
{
  const calls = [];
  let granted = false;
  const fakeWin = {
    Capacitor: {
      isNativePlatform: () => true,
      nativePromise: async (plugin, method, opts) => {
        calls.push({ plugin, method, opts });
        if (plugin === 'LocalNotifications' && method === 'requestPermissions') return { display: granted ? 'granted' : 'denied' };
        if (plugin === 'LocalNotifications' && method === 'getPending') {
          return { notifications: [{ id: 111, extra: { niumaReminder: true } }, { id: 222, extra: {} }] };
        }
        return {};
      },
    },
  };
  const r0 = await scheduleTodayReminders([], { dateISO: '2099-01-01', win: fakeWin });
  assert.equal(r0.ok, false);
  assert.equal(r0.code, 'permission-denied');

  granted = true;
  const items = [{ itemId: 'p1', title: '红场', timeHHMM: '23:30' }];
  const r1 = await scheduleTodayReminders(items, { dateISO: '2099-01-01', win: fakeWin });
  assert.equal(r1.ok, true);
  assert.equal(r1.count, 1);
  const cancelCall = calls.find((c) => c.method === 'cancel');
  assert.ok(cancelCall && cancelCall.opts.notifications.length === 1 && cancelCall.opts.notifications[0].id === 111, '只取消本应用的旧提醒，不动其它通知');
  const sched = calls.find((c) => c.method === 'schedule');
  assert.ok(sched && sched.opts.notifications[0].title === '红场');
  ok('scheduleTodayReminders 权限拒绝拦截、只清理自家旧通知后重排');
}

// 4) 原生文件导出：写 Cache（utf8）→ getUri → Share.files（不塞 text 防微信当文本分享）
{
  const seq = [];
  const fakeWin = {
    Capacitor: {
      isNativePlatform: () => true,
      nativePromise: async (plugin, method, opts) => {
        seq.push({ plugin, method, opts });
        if (method === 'writeFile') return { uri: 'file:///cache/' + opts.path };
        if (method === 'getUri') return { uri: 'file:///cache/' + opts.path };
        if (method === 'share') return { activityType: 'com.tencent.mm' };
        throw new Error('unexpected ' + method);
      },
    },
  };
  const r = await shareTextFile('trip-2026.gpx', '<?xml version="1.0"?><gpx/>', fakeWin);
  assert.equal(r.ok, true);
  assert.deepEqual(seq.map((s) => s.method), ['writeFile', 'getUri', 'share']);
  assert.equal(seq[0].opts.directory, 'CACHE');
  assert.equal(seq[0].opts.encoding, 'utf8');
  assert.deepEqual(seq[2].opts.files, ['file:///cache/trip-2026.gpx']);
  assert.equal(seq[2].opts.text, undefined);
  ok('shareTextFile 走 writeFile→getUri→Share.files（FileProvider 分享文件而非文本链接）');
}

// 5) 壳页握手与地址校验
{
  assert.equal(normalizeServerUrl('https://julyyunna.art/').url, 'https://julyyunna.art');
  assert.equal(normalizeServerUrl('http://julyyunna.art').ok, false);
  assert.equal(normalizeServerUrl('https://user:pw@evil.com').ok, false);
  const good = evaluateHandshake({ ok: true, app: 'niuma-travel', nativeApi: 1, minNativeApi: 1, version: 'abc123' });
  assert.equal(good.ok, true);
  assert.equal(evaluateHandshake({ ok: true, app: 'other', nativeApi: 1, minNativeApi: 1 }).ok, false);
  assert.equal(evaluateHandshake({ ok: true, app: 'niuma-travel', nativeApi: 5, minNativeApi: 3 }, { clientNativeApi: CLIENT_NATIVE_API }).ok, false);
  ok('壳服务器地址规范与 nativeApi/minNativeApi 握手区间校验通过（纯函数已迁入 src/shared/native-env.js）');

  // 本地包 origin 与旧远程壳严格区分（防旧远程壳 v1.0.4 误用本地媒体虚拟域/本地拦截）
  const localWin = { location: { origin: 'https://localhost', pathname: '/index.html', search: '' }, sessionStorage: (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) }; })() };
  localWin.Capacitor = { isNativePlatform: () => true };
  assert.equal(isLocalBundleOrigin(localWin), true);
  const prevWin = globalThis.window;
  try {
    globalThis.window = localWin;
    assert.equal(apiBase(), 'https://julyyunna.art', '本地包 apiBase 返回服务器绝对源');
    localWin.location.origin = 'https://julyyunna.art';
    assert.equal(apiBase(), '', '旧远程壳 apiBase 保持同源相对路径');
    localWin.location.origin = 'https://localhost';
  } finally {
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
  }
  assert.equal(isLegacyRemoteShell(localWin), false);
  assert.equal(shouldRedirectHomeToMap(localWin), false, '新本地包原生 appStartPath 直进地图，JS 不跳转 index（手动进首页不被弹回地图）');
  assert.equal(shouldRedirectHomeToMap(localWin), false, '本地包多次进入首页均不强制跳地图');
  assert.equal(localWin.sessionStorage.getItem('niuma-boot-map-redirected'), null, '本地包不应写入跳转标记');

  const legacyRemoteWin = { location: { origin: 'https://julyyunna.art', pathname: '/index.html', search: '' }, sessionStorage: { _v: '', getItem() { return this._v; }, setItem(k, v) { this._v = v; } } };
  legacyRemoteWin.Capacitor = { isNativePlatform: () => true };
  assert.equal(isLocalBundleOrigin(legacyRemoteWin), false, '旧远程壳在公网源下不判为本地包');
  assert.equal(isLegacyRemoteShell(legacyRemoteWin), true);
  assert.equal(shouldRedirectHomeToMap(legacyRemoteWin), true, '旧远程壳开屏默认进地图（公网源不触本地拦截）');
  assert.equal(shouldRedirectHomeToMap(legacyRemoteWin), false, '旧远程壳 session 内再次进首页不重复强制跳');
  assert.equal(isLocalBundleOrigin({ Capacitor: { isNativePlatform: () => false } }), false);

  // syncNativeAuthToken 把 localStorage token 传给原生 setAuthSession
  let sentAuth = null;
  const store = new Map([['niuma-token-v1', 'tok-abc'], ['niuma-user-v1', JSON.stringify({ id: 'u-1' })]]);
  const winWithBridge = {
    Capacitor: { isNativePlatform: () => true, Plugins: { NativeShell: { setAuthSession: (o) => { sentAuth = o; return Promise.resolve({}); } } } },
    localStorage: { getItem: (k) => store.get(k) || null },
  };
  assert.equal(syncNativeAuthToken(winWithBridge), true);
  assert.deepEqual(sentAuth, { token: 'tok-abc', userId: 'u-1' });
  ok('本地包/旧远程壳/网页三形态 origin 判定、开屏一次性跳地图与原生 token 同步测试通过');
}

if (bad) { console.error(`\n${bad} 项原生桥测试失败`); process.exit(1); }
console.log('\n原生壳桥接质量门通过');

// 接口级别契约与服务器源同步质量门（v2.0.2）
{
  const javaSrc = readFileSync(new URL('../android/app/src/main/java/art/julyyunna/niuma/UiBundleManager.java', import.meta.url), 'utf8');
  const m = javaSrc.match(/RUNTIME_NATIVE_API\s*=\s*(\d+)/);
  assert.ok(m && Number(m[1]) === NATIVE_BRIDGE_API, `原生桥级别：Java RUNTIME_NATIVE_API (${m && m[1]}) 必须与 NATIVE_BRIDGE_API (${NATIVE_BRIDGE_API}) 一致`);
  const healthSrc = readFileSync(new URL('../server/modules/health.js', import.meta.url), 'utf8');
  const hm = healthSrc.match(/nativeApi:\s*(\d+)/);
  assert.ok(hm && Number(hm[1]) === CLIENT_NATIVE_API, `HTTP 握手协议：后端 health.js nativeApi (${hm && hm[1]}) 必须与 CLIENT_NATIVE_API (${CLIENT_NATIVE_API}) 一致`);

  // 模拟原生桥：验证 localStorage 自定义源被同步到原生 setServerUrl，且幂等不重复调用
  const store = { 'niuma-api-origin': 'https://mirror.example.com' };
  const calls = [];
  const fakeWin = {
    localStorage: { getItem: (k) => store[k] || '', setItem: (k, v) => { store[k] = v; } },
    Capacitor: { isNativePlatform: () => true, Plugins: {}, nativePromise: async (plugin, method, opts) => { calls.push({ plugin, method, opts }); return { ok: true }; } },
  };
  assert.equal(await syncServerOriginToNative(fakeWin), true);
  assert.equal(await syncServerOriginToNative(fakeWin), true);
  assert.equal(calls.filter((c) => c.method === 'setServerUrl').length, 1, '相同源重复同步幂等只调一次原生 setServerUrl');
  assert.equal(calls[0].opts.url, 'https://mirror.example.com');
  ok('双版本轴分别对账（HTTP CLIENT_NATIVE_API↔后端 health、原生桥 NATIVE_BRIDGE_API↔Java RUNTIME_NATIVE_API）+ localStorage 服务器源幂等同步到原生 Preferences');
}

// 1A / 4A 原生防回归契约（Node 静态层与 JVM NativePureLogicTest 互补）
{
  const capCfg = JSON.parse(readFileSync(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
  assert.equal(capCfg.server && capCfg.server.appStartPath, '/map.html', 'capacitor.config.json 必须配置 server.appStartPath="/map.html"（带前导斜杠）');
  const stripJava = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const mainAct = stripJava(readFileSync(new URL('../android/app/src/main/java/art/julyyunna/niuma/MainActivity.java', import.meta.url), 'utf8'));
  assert.ok(!mainAct.includes('.reload()'), 'MainActivity 冷启动不得再调 bridge.reload() 二次加载');

  const ub = stripJava(readFileSync(new URL('../android/app/src/main/java/art/julyyunna/niuma/UiBundleManager.java', import.meta.url), 'utf8'));
  assert.ok(!ub.includes('bridge.setServerBasePath(') && !ub.includes('bridge.setServerAssetPath('), 'UiBundleManager 不得再调内部自带 loadUrl(appUrl) 的 setServerBasePath/setServerAssetPath');
  assert.ok(ub.includes('getLocalServer().hostFiles(') && ub.includes('getLocalServer().hostAssets('), 'UiBundleManager 直接操作 localServer hostFiles/hostAssets 并单次 loadUrl 保持当前页');
  assert.ok(ub.includes('resolveTargetAfterSwitch(currentUrl)'), 'UiBundleManager 原地切换保持当前页 URL');

  const wv = stripJava(readFileSync(new URL('../android/app/src/main/java/art/julyyunna/niuma/NiumaWebViewClient.java', import.meta.url), 'utf8'));
  assert.ok(wv.includes('tiles.niuma.local') && wv.includes('readCachedTile(') && wv.includes('404, "Not Found"'), 'W1-Pro NiumaWebViewClient 瓦片只走 tiles.niuma.local 本地 SQLite 流式供图（miss 返 404）');
  assert.ok(!wv.includes('resolveForWebView') && !wv.includes('TRANSPARENT_PNG'), 'W1-Pro 禁止原生拦截器代理在线瓦片网络或返回 200 1×1 假透明像素');
  assert.ok(wv.includes('Log.w('), '原生拦截异常必须打 Log.w 日志不得静默吞掉');

  const otm = stripJava(readFileSync(new URL('../android/app/src/main/java/art/julyyunna/niuma/OfflineTileManager.java', import.meta.url), 'utf8'));
  assert.ok(otm.includes('CACHE_FORMAT_VERSION = 4'), 'OfflineTileManager 缓存迁移版本必须为 4（B2 清空旧错位高德/腾讯离线瓦片）');
  assert.ok(otm.includes('clearLayerTileCache(') && !otm.includes('browseFetchPermits') && !otm.includes('resolveForWebView'), 'W1-Pro 已退役原生在线瓦片同步拉流并发闸与代理');
  assert.ok(otm.includes('OfflineTilePolicy.ambientBudgetBytes(') && otm.includes('del_evict'), 'MapLibre 容量预算与 C1 独占瓦片 SQL 差集删除必须接入');
  const putStart = otm.indexOf('private boolean putTile(');
  const putEnd = putStart >= 0 ? otm.indexOf('\n    }', putStart) : -1;
  assert.ok(putStart >= 0 && putEnd > putStart && otm.slice(putStart, putEnd).includes('TileImageValidator.isValidTileBytes'), 'putTile 必须接入魔数写入闸');
  const qtStart = otm.indexOf('private byte[] queryTile(');
  const qtEnd = qtStart >= 0 ? otm.indexOf('\n    }', qtStart) : -1;
  assert.ok(qtStart >= 0 && qtEnd > qtStart && otm.slice(qtStart, qtEnd).includes('TileImageValidator.isValidTileBytes'), 'queryTile 必须接入命中校验与坏行清除');

  assert.equal(capCfg.android && capCfg.android.resolveServiceWorkerRequests, false, 'resolveServiceWorkerRequests 必须配置在正确的 android 层级且为 false（旧版误写 server 下从未生效）');
  assert.ok(capCfg.server.resolveServiceWorkerRequests === undefined, 'server 下不得残留无效的 resolveServiceWorkerRequests');

  const nsp = readFileSync(new URL('../android/app/src/main/java/art/julyyunna/niuma/NativeShellPlugin.java', import.meta.url), 'utf8');
  assert.ok(nsp.includes('public void clearLayerTileCache(PluginCall call)'), 'NativeShellPlugin 必须暴露 clearLayerTileCache 原生桥方法');
  assert.ok(nsp.includes('public void hasTiles(PluginCall call)') && nsp.includes('public void putCachedTile(PluginCall call)'), 'NativeShellPlugin 必须暴露 hasTiles / putCachedTile 瓦片存储桥方法');
  ok('W1-Pro 原生契约（本地瓦片流式供图、零在线瓦片代理/假图、v4 B2 迁移、正确 SW 配置层级与存储薄桥）静态断言通过');
}


// 相册大一统原生批次上传桥契约机检（v2.0.7 build 13 / nativeApi=4）
{
  const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const pluginJava = strip(readFileSync(new URL('../android/app/src/main/java/art/julyyunna/niuma/NativeShellPlugin.java', import.meta.url), 'utf8'));
  const mgrJava = strip(readFileSync(new URL('../android/app/src/main/java/art/julyyunna/niuma/NativeUploadManager.java', import.meta.url), 'utf8'));
  assert.ok(pluginJava.includes('pickPhotoBatchUpload') && pluginJava.includes('onPhotoBatchPicked'), '原生桥必须提供新批次专属 pickPhotoBatchUpload 方法供特性探测');
  assert.ok(pluginJava.includes('"onPhotoBatchPicked"'), '选图结果统一走 onPhotoBatchPicked 回调');
  assert.ok(mgrJava.includes('enqueueUrisBatchSync') && mgrJava.includes('JSONArray'), '原生入队必须同步生成骨架并返回 JSONArray 成员清单');
  assert.ok(mgrJava.includes('put("status", "done")') && mgrJava.includes('"serverPhotoId"'), '上传完成必须落盘 done 凭据与 serverPhotoId');
  assert.ok(!mgrJava.includes('enqueueFromUrisAsync'), '旧异步无批次号入队方法已统一收编删除');
  assert.ok(!mgrJava.includes('"done".equals(st) && false'), '防呆占位');

  const nativeEnvSrc = readFileSync(new URL('../src/shared/native-env.js', import.meta.url), 'utf8');
  assert.ok(nativeEnvSrc.includes('UI_BUNDLE_MIN_NATIVE_API = 3'), '界面包最低原生级别常量保持 3 兼容 build 12');
  const pubUiSrc = readFileSync(new URL('./publish-ui-bundle.mjs', import.meta.url), 'utf8');
  assert.ok(pubUiSrc.includes('minNativeApi: UI_BUNDLE_MIN_NATIVE_API'), '手动界面更新包发布必须显式使用 UI_BUNDLE_MIN_NATIVE_API 以兼容 build 12');
  ok('大一统相册原生批次桥静态机检通过（pickPhotoBatchUpload 专属探测、同步骨架返回成员、done 凭据保留、界面包 minNativeApi=3 兼容）');
}
