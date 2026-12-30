#!/usr/bin/env node
// Service Worker 策略质量门（CI 强制）：缓存范围必须与实际底图/页面一致
// 历史 bug：SW 只认 tile.openstreetmap.org，而站内实际用 tile.openstreetmap.de + Esri，
// 结果"离线可看地图"名不副实；同时 plan/friend 等页面不在外壳里，离线打开是空白。
// 用法: node tools/sw-policy-test.mjs
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

let bad = 0;
const fail = (m) => { console.error('❌ ' + m); bad++; };
const ok = (m) => console.log('✅ ' + m);

const SRC = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const sandbox = {
  self: {
    addEventListener() {},
    skipWaiting() {},
    clients: { matchAll: async () => [], claim: async () => {} },
    location: { origin: 'https://julyyunna.art' },
  },
  caches: { open: async () => ({ add: async () => {}, put: async () => {}, keys: async () => [], delete: async () => {} }), match: async () => null, keys: async () => [] },
  fetch: async () => new Response(''),
  Request: class { constructor(u) { this.url = u; } },
  Response: class { constructor(b, i = {}) { this.body = b; this.status = i.status || 200; this.ok = (i.status || 200) < 400; } static error() { return new Response('', { status: 0 }); } },
  URL,
  console,
};
runInNewContext(SRC, sandbox);
const policy = sandbox.self.__SW_POLICY__;
if (!policy) { console.error('❌ sw.js 未导出 __SW_POLICY__'); process.exit(1); }

// 1) 外壳必须覆盖 src/ 下所有页面（缺页 = 离线打开空白）
{
  const pages = readdirSync(new URL('../src/', import.meta.url)).filter(f => f.endsWith('.html'));
  const shell = new Set(policy.SHELL_ASSETS);
  const missing = pages.filter(p => !shell.has('./' + p));
  if (!missing.length) ok(`外壳覆盖全部 ${pages.length} 个页面（${pages.join(', ')}）`);
  else fail(`外壳缺少页面：${missing.join('、')}（离线打开会空白）`);
  const stray = policy.SHELL_ASSETS.filter(a => a.endsWith('.html') && !pages.includes(a.slice(2)));
  if (!stray.length) ok('外壳无失效页面条目');
  else fail(`外壳引用了不存在的页面：${stray.join('、')}`);
}

// 2) 瓦片白名单 = 实际在用的世界底图 + 同源天地图反代；GCJ-02 图商（高德/腾讯）必须排除
//    政策（2026-11-02 站长裁决）：天地图纳入运行时缓存（中国区域离线可用）；
//    同源前缀匹配必须精确——/api/ 等其它本站路径不得混入
{
  const tiles = [
    ['https://tile.openstreetmap.org/5/19/10.png', true, 'OSM 官方'],
    ['https://tile.openstreetmap.de/5/19/10.png', true, 'OSM DE（世界底图实际在用）'],
    ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/5/10/19', true, 'Esri（OSM 失败备用）'],
    ['https://webrd01.is.autonavi.com/appmaptile?x=1&y=2&z=3', false, '高德（GCJ-02）'],
    ['https://rt0.map.gtimg.com/realtimerender?z=3&x=1&y=2', false, '腾讯（GCJ-02/实时）'],
    ['https://julyyunna.art/tdt/DataServer?T=vec_w&x=1&y=2&l=3', true, '天地图（同源 /tdt/，2026-11-02 起纳入缓存）'],
    ['https://julyyunna.art/api/submit', false, '本站 /api/ 不得被瓦片分支拦走'],
    ['https://julyyunna.art/assets/map.js', false, '本站静态资源仍走同源分支'],
    ['https://evil.com/tdt/x.png', false, '他站 /tdt/ 路径不得匹配（origin 必须同源）'],
  ];
  for (const [url, want, label] of tiles) {
    const got = policy.isTileUrl(url);
    if (got === want) ok(`${label} → ${got ? '缓存' : '不缓存'}（符合预期）`);
    else fail(`${label} 判定为 ${got ? '缓存' : '不缓存'}，期望 ${want ? '缓存' : '不缓存'}`);
  }
}

// 3) 域名匹配必须精确，不能被路径/子域伪装绕过
{
  const spoof = [
    'https://evil.com/?u=tile.openstreetmap.org',
    'https://tile.openstreetmap.org.evil.com/5/1/1.png',
    'https://notserver.arcgisonline.com/5/1/1.png',
  ];
  const leaked = spoof.filter(u => policy.isTileUrl(u));
  if (!leaked.length) ok('伪装域名（路径参数/前缀子域）不会被误判为瓦片');
  else fail(`伪装域名被缓存：${leaked.join('、')}`);
}

// 4) 上限与版本号
{
  if (policy.TILE_CACHE_MAX > 0 && policy.TILE_CACHE_MAX <= 20000) ok(`瓦片缓存上限 ${policy.TILE_CACHE_MAX} 块`);
  else fail(`瓦片缓存上限异常：${policy.TILE_CACHE_MAX}`);
  if (/^tn-v[0-9a-z]{7,}$/.test(policy.VERSION)) ok(`VERSION=${policy.VERSION}（tn-v<sha>，由 publish 注入）`);
  else fail(`VERSION 格式异常：${policy.VERSION}（应为 tn-v<sha>，由 assemble 构建期注入）`);
  if (policy.SHELL_RUNTIME_MAX >= 100 && policy.SHELL_RUNTIME_MAX <= 2000) ok(`同源运行时资源上限 ${policy.SHELL_RUNTIME_MAX} 条`);
  else fail(`同源运行时资源上限异常：${policy.SHELL_RUNTIME_MAX}`);
  if (policy.PHOTO_CACHE_MAX >= 50 && policy.PHOTO_CACHE_MAX <= 1000) ok(`照片缓存上限 ${policy.PHOTO_CACHE_MAX} 条`);
  else fail(`照片缓存上限异常：${policy.PHOTO_CACHE_MAX}`);
}

// 5) API 响应永不落缓存（共享设备登出后可脱机读鉴权数据）
{
  if (/isApi/.test(SRC) && /!isApi/.test(SRC)) ok('API 分支显式排除缓存');
  else fail('sw.js 未显式排除 /api/ 缓存');
}

// 6) 仓库内不允许出现天地图 Key 明文
{
  if (/tk=[0-9a-f]{16,}/i.test(SRC)) fail('sw.js 疑似硬编码天地图 Key');
  else ok('sw.js 无 Key 明文');
}

// 6b) /app/ 安装包直走原生下载不经 SW
if (/pathname\.startsWith\('\/app\/\'\)/.test(SRC) || SRC.includes("startsWith('/app/')")) ok('SW 显式绕过 /app/ 安装包路径（不拦截下载、不缓存大 APK）');
else fail('sw.js 未绕过 /app/：下载 APK 可能被拦截或写入缓存');

// 7) 离线数据：外壳必须预缓存点位/城市/动线/交通矩阵/评分/事实账本清单/笔记索引（P1-2）
{
  const dataFiles = [
    './data/points.json', './data/meta.json', './data/routes.json',
    './data/transit-matrix.json', './data/ratings.json',
    './data/facts/manifest.json',
  ];
  const missing = dataFiles.filter(f => !policy.SHELL_ASSETS.includes(f));
  if (!missing.length) ok(`外壳预缓存 ${dataFiles.length} 个关键数据文件`);
  else fail(`外壳缺少离线数据：${missing.join('、')}（断网首开会是空页）`);
  const retired = ['./content/notes/index.json', './data/field.json', './friend.html', './admin.html'].filter((x) => policy.SHELL_ASSETS.includes(x));
  if (!retired.length) ok('外壳已剔除退役静态轨与已删页面');
  else fail('外壳仍预缓存退役文件（会导致 cache.addAll 原子失败）：' + retired.join(', '));
  if (SRC.includes('data/facts/${f}')) ok('事实账本按 manifest 逐文件预缓存（浏览器不能列目录）');
  else fail('sw.js 未按 data/facts/manifest.json 预缓存事实账本');
  const stray = policy.SHELL_ASSETS.filter(a => a.startsWith('./data/') && !/\.(json|geojson)$/.test(a));
  if (!stray.length) ok('预缓存数据条目均为 JSON');
  else fail(`外壳引用了非数据文件：${stray.join('、')}`);
}

// 7b) 首访离线：构建产物 JS/CSS 与首屏数据必须随安装预缓存，核心载荷原子安装（本地线 BUILD_ASSETS）
{
  if (!/await cache\.addAll\(/.test(SRC)) fail('安装未用 cache.addAll：核心载荷可能出现半套缓存');
  else ok('核心载荷（外壳 + BUILD_ASSETS）用 cache.addAll 原子安装');
  if (/\[\.\.\.SHELL_ASSETS, \.\.\.BUILD_ASSETS\]/.test(SRC)) ok('安装合并"外壳 + 构建产物 JS/CSS"');
  else fail('安装未合并 BUILD_ASSETS：JS/CSS 仍要等运行时缓存，首访断网白屏');
  if (/Promise\.allSettled\(SHELL_ASSETS/.test(SRC)) fail('核心外壳仍用 allSettled：缺资源也"安装成功"');
  else ok('核心外壳未用 allSettled（facts 账本逐文件容错除外）');
  const list = policy.BUILD_ASSETS;
  if (!Array.isArray(list)) fail('__SW_POLICY__ 未导出 BUILD_ASSETS');
  else {
    const bad = list.filter(a => !/^\.\/(assets\/[A-Za-z0-9._-]+\.(js|css)|data\/[a-z-]+\.json)$/.test(a) || a.includes('tdt-key'));
    if (!bad.length) ok(`BUILD_ASSETS 清单合法（当前 ${list.length} 项；发布产物由 assemble 注入）`);
    else fail(`BUILD_ASSETS 含非法条目：${bad.join('、')}`);
    const ASM = readFileSync(new URL('./assemble.mjs', import.meta.url), 'utf8');
    if (/DATA_ASSETS[\s\S]*'data\/points\.json'/.test(ASM) && /\[\.\.\.buildAssets, \.\.\.dataAssets\]/.test(ASM)) ok('assemble 会把首屏数据 JSON 注入预缓存（含 points.json）');
    else fail('assemble 未把 points.json 注入预缓存：断网开地图/清单会整页失败');
  }
}

// 8) 更新保留上一代缓存 + 照片缓存跨版本（P1-1/P1-2）
{
  if (policy.PHOTO_CACHE && !policy.PHOTO_CACHE.includes(policy.VERSION)) ok(`照片缓存跨版本保留：${policy.PHOTO_CACHE}`);
  else fail('照片缓存仍带版本号（每次更新都会清空离线相册）');
  if (/META_CACHE/.test(SRC) && /keep\.add\('tn-shell-' \+ prev\)/.test(SRC)) ok('激活时保留上一版 shell 缓存');
  else fail('sw.js 未保留上一版缓存（旧标签页懒加载旧哈希 chunk 会 404）');
  if (/keep\.add\('tn-runtime-' \+ prev\)/.test(SRC)) ok('激活时保留上一版运行时缓存');
  else fail('sw.js 未保留上一版运行时缓存');
  if (/keep\s*=\s*new Set\(\[[^\]]*PHOTO_CACHE/.test(SRC)) ok('照片缓存不会被版本清理误删');
  else fail('版本清理未把 PHOTO_CACHE 列入保留集合');
  if (/skipWaiting/.test(SRC) && /sw-activated/.test(SRC)) ok('skipWaiting 与页面「有新版本」提示配套');
  else fail('缺少 skipWaiting 或激活通知');
}

// 9) 缓存写入必须 await + 配额失败通知页面（P1-2）
{
  if (!/void cache\.put/.test(SRC)) ok('缓存写入不再 fire-and-forget');
  else fail('仍有 void cache.put(...)（SW 被终止时可能丢缓存写入）');
  if (/type: 'sw-quota'/.test(SRC)) ok('缓存配额失败时通知页面');
  else fail('缓存配额失败被静默吞掉');
  if (/async function cachePut/.test(SRC) && /await cache\.put/.test(SRC)) ok('写入统一走 cachePut()');
  else fail('sw.js 未收口缓存写入');
  if (/async function trimShellCache/.test(SRC) && /isPrecached/.test(SRC)) ok('壳缓存裁剪保护预缓存入口');
  else fail('壳缓存裁剪可能删掉预缓存 HTML/数据（离线首页会消失）');
}

// 10) 每个页面入口都注册 SW（P1-7：today/plan/friend/account/admin 曾经完全离线不可用）
{
  const htmls = readdirSync(new URL('../src/', import.meta.url)).filter(f => f.endsWith('.html'));
  const notRegistered = [];
  for (const h of htmls) {
    const html = readFileSync(new URL('../src/' + h, import.meta.url), 'utf8');
    const m = html.match(/<script[^>]+type="module"[^>]+src="\.\/([^"]+)"/);
    if (!m) { notRegistered.push(`${h}（无 module 入口）`); continue; }
    const entry = readFileSync(new URL('../src/' + m[1], import.meta.url), 'utf8');
    if (!/registerSW\s*\(\s*\)/.test(entry)) notRegistered.push(`${h} → ${m[1]}`);
  }
  if (!notRegistered.length) ok(`全部 ${htmls.length} 个页面都注册 SW`);
  else fail(`未注册 SW 的页面：${notRegistered.join('、')}`);
}

// 11) SW 注册器必须提示更新、且不自动 reload（编辑中的行程不能被打断）
{
  const reg = readFileSync(new URL('../src/shared/sw-register.js', import.meta.url), 'utf8');
  if (/sw-update/.test(reg) && /showTopBanner/.test(reg)) ok('SW 更新走统一顶部横幅');
  else fail('sw-register.js 未显示更新提示');
  if (/hadController/.test(reg)) ok('首次安装不误报「有新版本」');
  else fail('首次安装会误报更新');
  if (/sw-quota/.test(reg)) ok('SW 配额失败在页面可见');
  else fail('SW 配额失败没有页面提示');
}

// 12) 行程离线瓦片打包：跨版本保留 + message 白名单拦截 + 断点续传 + 进度回报
{
  if (!policy.TRIP_TILE_CACHE || policy.TRIP_TILE_CACHE.includes(policy.VERSION)) {
    fail('TRIP_TILE_CACHE 未定义或带版本号（会在每次发布后被清掉）');
  } else ok(`行程离线瓦片缓存跨版本保留：${policy.TRIP_TILE_CACHE}`);
  if (/keep\s*=\s*new Set\(\[[^\]]*TRIP_TILE_CACHE/.test(SRC)) ok('TRIP_TILE_CACHE 已列入激活保留集合');
  else fail('TRIP_TILE_CACHE 未列入 keep：SW 升级时会被 pruneOldCaches 删除');
  if (!SRC.includes("'trip-tile-precache'")) fail('sw.js 未实现 trip-tile-precache 消息处理');

  const listeners = {};
  const stores = new Map();
  const fetchCalls = [];
  const mkCache = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const map = stores.get(name);
    const norm = (req) => (typeof req === 'string' ? new URL(req, 'https://julyyunna.art/').href : (req && req.url));
    return {
      add: async () => {},
      addAll: async () => {},
      put: async (req, res) => { map.set(norm(req), { res, url: norm(req) }); },
      match: async (req) => { const e = map.get(norm(req)); return e ? e.res : undefined; },
      keys: async () => [...map.values()].map((e) => ({ url: e.url })),
      delete: async (req) => { const k = norm(req && req.url ? req.url : req); return map.delete(k); },
    };
  };
  const mkRes = (body = '', status = 200) => ({
    body, status, ok: status >= 200 && status < 300, type: 'basic',
    clone() { return this; }, text: async () => String(body),
  });
  const sandbox2 = {
    self: {
      location: { origin: 'https://julyyunna.art', href: 'https://julyyunna.art/sw.js' },
      addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
      skipWaiting() {},
      clients: { matchAll: async () => [], claim: async () => {} },
    },
    caches: {
      open: async (name) => mkCache(name),
      keys: async () => [...stores.keys()],
      delete: async (name) => stores.delete(name),
      match: async (req) => { for (const c of stores.values()) { const hit = await c.get(typeof req === 'string' ? new URL(req, 'https://julyyunna.art/').href : req.url); if (hit) return hit; } return undefined; },
    },
    fetch: async (u) => {
      fetchCalls.push(String(u));
      if (String(u).includes('tile.openstreetmap.org/')) return mkRes('', 403);
      return mkRes('tile', 200);
    },
    Request: class { constructor(u) { this.url = u; } },
    Response: function (b, i = {}) { return mkRes(b, (i && i.status) || 200); },
    URL, Promise, Array, Math, Number, String, JSON,
    console,
  };
  // Response.error / static 兼容
  const ResponseShim = class {
    constructor(b = '', i = {}) { this.body = b; this.status = (i && i.status) || 200; this.ok = this.status >= 200 && this.status < 300; this.type = 'basic'; }
    clone() { return this; }
    async text() { return String(this.body); }
    static error() { return new ResponseShim('', 0); }
  };
  sandbox2.Response = ResponseShim;
  runInNewContext(SRC, sandbox2);

  // 激活不删 TRIP_TILE_CACHE，删旧版本 tn-shell
  stores.set('tn-trip-tiles', new Map());
  stores.set('tn-shell-tn-voldold123', new Map());
  stores.set('tn-shell-tn-voldold124', new Map());
  let activatePromise = null;
  for (const fn of listeners.activate || []) fn({ waitUntil: (p) => { activatePromise = p; } });
  if (activatePromise) await activatePromise;
  if (stores.has('tn-trip-tiles') && !stores.has('tn-shell-tn-voldold123')) ok('真实执行 activate：tn-trip-tiles 保留、过期 tn-shell 被清理');
  else fail(`activate 清理行为异常：剩余缓存 ${[...stores.keys()].join(', ')}`);

  // message：OSM 官方与外站伪装必须零下载，合法 osm-de 与同源 /tdt/ 写入缓存并回报进度
  const runMsg = async (data) => {
    const messages = [];
    let p = null;
    const port = { postMessage: (m) => messages.push(m) };
    for (const fn of listeners.message || []) fn({
      data, ports: [port], source: port, waitUntil: (promise) => { p = promise; },
    });
    if (p) await p;
    return messages;
  };
  const urls = [
    'https://tile.openstreetmap.org/12/10/20.png',
    'https://tile.openstreetmap.de/12/10/20.png',
    '/tdt/DataServer?T=vec_w&x=10&y=20&l=12',
    'https://evil.com/tdt/DataServer?x=10',
    'https://tile.openstreetmap.de.evil.com/12/10/20.png',
  ];
  const m1 = await runMsg({ type: 'trip-tile-precache', requestId: 'r1', urls });
  const fin = m1[m1.length - 1];
  const forbiddenFetched = fetchCalls.filter((u) => u.includes('tile.openstreetmap.org') || u.includes('evil.com'));
  const tripEntries = stores.get('tn-trip-tiles') ? stores.get('tn-trip-tiles').size : 0;
  if (!forbiddenFetched.length && tripEntries === 2) ok('预下载严格拒绝 OSM 官方与伪装域名（0 次请求），合法 2 块已写入 tn-trip-tiles');
  else fail(`白名单拦截异常：fetch=${fetchCalls.join(',')} tripEntries=${tripEntries}`);
  if (fin && fin.finished === true && fin.done === 2 && fin.total === 2) ok(`收到 finished 进度回报（done=${fin.done}/${fin.total}）`);
  else fail('未收到正确 finished 进度回报：' + JSON.stringify(fin));

  // 再打包一次：全部命中已有缓存，零新增网络下载（续传/增量只补缺口）
  fetchCalls.length = 0;
  const m2 = await runMsg({ type: 'trip-tile-precache', requestId: 'r2', urls });
  const fin2 = m2[m2.length - 1];
  if (fetchCalls.length === 0 && fin2 && fin2.done === 2 && fin2.finished === true) ok('重复打包零重复下载（命中缓存直接计数）');
  else fail(`续传去重失效：新增 fetch ${fetchCalls.length} 次`);

  // 其它消息类型完全忽略
  const before = fetchCalls.length;
  await runMsg({ type: 'other-message', urls });
  if (fetchCalls.length === before) ok('非 trip-tile-precache 消息被忽略');
  else fail('SW 处理了非预期 message 类型');
}

// 13) 离线导航回退按 pathname 归一壳 key（?pid / ?view 深链与未访问过的 /s/<token> 离线命中对应壳而非首页；在线写缓存不带 query）
{
  if (typeof policy.navCacheKeyForUrl !== 'function') {
    fail('sw.js 未导出 navCacheKeyForUrl 纯函数');
  } else {
    ok('navCacheKeyForUrl 映射：' + JSON.stringify([
      policy.navCacheKeyForUrl('https://julyyunna.art/map.html?pid=p999'),
      policy.navCacheKeyForUrl('https://julyyunna.art/s/Tok123456789012345678'),
      policy.navCacheKeyForUrl('https://julyyunna.art/account.html?view=settings'),
      policy.navCacheKeyForUrl('https://julyyunna.art/unknown-path'),
    ]));
    if (policy.navCacheKeyForUrl('https://julyyunna.art/map.html?pid=p999') !== './map.html'
      || policy.navCacheKeyForUrl('https://julyyunna.art/s/Tok123456789012345678') !== './s.html'
      || policy.navCacheKeyForUrl('https://julyyunna.art/account.html?view=settings') !== './account.html'
      || policy.navCacheKeyForUrl('https://julyyunna.art/unknown-path') !== null
      || policy.navCacheKeyForUrl('https://evil.com/map.html') !== null) {
      fail('navCacheKeyForUrl 映射结果不正确');
    } else ok('navCacheKeyForUrl 纯函数映射全部正确（query 忽略、/s/ 前缀归 s.html、未知路径 null、外站 null）');

    const listeners = {};
    const stores = new Map();
    const norm = (req) => (typeof req === 'string' ? new URL(req, 'https://julyyunna.art/').href : (req && req.url));
    class Resp {
      constructor(b = '', i = {}) { this.body = b; this.status = (i && i.status) || 200; this.ok = this.status >= 200 && this.status < 300; }
      clone() { return this; }
      async text() { return String(this.body); }
      static error() { return new Resp('', { status: 0 }); }
    }
    const mkCache = (name) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const map = stores.get(name);
      return {
        put: async (req, res) => { map.set(norm(req), res); },
        match: async (req) => map.get(norm(req)),
        keys: async () => [...map.keys()].map((url) => ({ url })),
        delete: async (req) => map.delete(norm(req)),
        add: async () => {}, addAll: async () => {},
      };
    };
    const sandbox3 = {
      self: {
        location: { origin: 'https://julyyunna.art', href: 'https://julyyunna.art/sw.js' },
        addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
        skipWaiting() {}, clients: { matchAll: async () => [], claim: async () => {} },
      },
      caches: {
        open: async (name) => mkCache(name),
        keys: async () => [...stores.keys()],
        delete: async (name) => stores.delete(name),
        match: async (req) => { for (const m of stores.values()) { const hit = m.get(norm(req)); if (hit) return hit; } return undefined; },
      },
      fetch: async () => { throw new Error('offline'); },
      Request: class { constructor(u) { this.url = u; } },
      Response: Resp, URL, console, Promise, Array, Math, Number, String, JSON,
    };
    runInNewContext(SRC, sandbox3);
    const sc = await sandbox3.caches.open(policy.SHELL_CACHE);
    await sc.put('./index.html', new Resp('INDEX_HTML'));
    await sc.put('./map.html', new Resp('MAP_HTML'));
    await sc.put('./account.html', new Resp('ACCOUNT_HTML'));
    await sc.put('./s.html', new Resp('SHARE_HTML'));

    const runNav = async (targetUrl, onlineBody = null) => {
      sandbox3.fetch = onlineBody !== null ? (async () => new Resp(onlineBody)) : (async () => { throw new Error('offline'); });
      let responded = null;
      const ev = {
        request: { url: targetUrl, mode: 'navigate' },
        respondWith: (p) => { responded = Promise.resolve(p); },
      };
      for (const fn of (listeners.fetch || [])) fn(ev);
      return responded ? await responded : null;
    };

    const rMap = await runNav('https://julyyunna.art/map.html?pid=p_never_online');
    const rAcc = await runNav('https://julyyunna.art/account.html?view=settings');
    const rShare = await runNav('https://julyyunna.art/s/NeverOpenedToken999999');
    const rUnknown = await runNav('https://julyyunna.art/some/unknown/deep?x=1');
    if (rMap && rMap.body === 'MAP_HTML' && rAcc && rAcc.body === 'ACCOUNT_HTML' && rShare && rShare.body === 'SHARE_HTML' && rUnknown && rUnknown.body === 'INDEX_HTML') {
      ok('离线未访问过的带 query 深链与 /s/<token> 分别命中 map/account/s.html 壳，未知路径回退首页（沙箱实测）');
    } else {
      fail(`离线导航回退错误：map=${rMap && rMap.body} acc=${rAcc && rAcc.body} share=${rShare && rShare.body} unknown=${rUnknown && rUnknown.body}`);
    }

    await runNav('https://julyyunna.art/map.html?pid=p_online_123', 'MAP_HTML_ONLINE_NEW');
    const shellKeys = [...stores.get(policy.SHELL_CACHE).keys()];
    if (shellKeys.includes('https://julyyunna.art/map.html') && !shellKeys.some((k) => k.includes('?pid='))) {
      ok('在线带 query 导航只按无 query 壳 key 写 SHELL_CACHE，不产生 ?query 膨胀条目');
    } else {
      fail('在线导航缓存 key 仍带 query：' + JSON.stringify(shellKeys));
    }
  }
}

// 14) 防 Cache.addAll 重复请求导致 SW install InvalidStateError 线上失效（真实线上曾因此 redundant）
{
  if (!/const payload\s*=\s*\[\.\.\.new Set\(\[\.\.\.SHELL_ASSETS, \.\.\.BUILD_ASSETS\]\)\]/.test(SRC)) {
    fail('sw.js install payload 未经 new Set 去重（SHELL_ASSETS 与 BUILD_ASSETS 重叠会导致 addAll 拒绝、SW 永远装不上）');
  } else ok('sw.js install payload 使用 new Set 去重，杜绝 Cache.addAll duplicate InvalidStateError');
  const asm = readFileSync(new URL('./assemble.mjs', import.meta.url), 'utf8');
  if (!asm.includes('!shellSet.has(u)')) fail('assemble.mjs 未在构建期过滤与 SHELL_ASSETS 重叠的数据 JSON');
  else ok('assemble.mjs 构建期已从 BUILD_ASSETS 剔除与 SHELL_ASSETS 重叠项');
}

if (bad) { console.error(`\n${bad} 项 SW 策略测试失败`); process.exit(1); }
console.log('\nService Worker 策略质量门通过');
