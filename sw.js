// Service Worker - 牛马打工人的旅行笔记
// 策略：页面与同源资源网络优先（离线回退缓存）+ 白名单底图瓦片缓存优先（运行时缓存，上限 TILE_CACHE_MAX 块）
// 新版本激活后通知页面提示刷新；保留上一代缓存，避免旧标签页懒加载旧哈希 chunk 时 404。
//
// 【更新发布流程】VERSION 由 tools/publish.mjs 在构建期自动注入当前 git short sha（tn-v<sha>），
// 不要手改——手改也会在下次 publish 时被覆盖。用户打开页面时 SW 检测到新值即自动刷新缓存。
const VERSION = 'tn-v632ef92';
const SHELL_CACHE = 'tn-shell-' + VERSION;
const RUNTIME_CACHE = 'tn-runtime-' + VERSION;
const PHOTO_CACHE = 'tn-photos';       // 照片跨版本保留（审计 P1-2：更新不再清空离线相册）
const TRIP_TILE_CACHE = 'tn-trip-tiles'; // 行程主动打包的离线瓦片跨版本保留（不受版本切换清理）
const TRIP_TILE_CACHE_MAX = 2400;        // 行程离线瓦片跨版本缓存上限
const TRIP_TILE_PACK_MAX = 1500;         // 单次行程打包硬上限（与 src/domain/offline-tiles.js 一致）
const META_CACHE = 'tn-meta';          // 记录上一版 VERSION，用于保留上一代缓存
const META_KEY = './__sw-active-version__';
const SHELL_RUNTIME_MAX = 400;         // 同源运行时资源上限（壳预缓存不在此列）
const PHOTO_CACHE_MAX = 300;           // 照片缓存条数上限

// 构建期注入：vite 产出的 JS/CSS（带内容哈希）+ 首屏必需的数据 JSON（points/routes/meta 等）。
// 仓库里默认空数组，tools/assemble.mjs 按 site-out 实际清单注入。
// 不预缓存这些 JS/CSS，用户首次访问后一断网就是白屏（只有 HTML 外壳能离线）。
const BUILD_ASSETS = ["./assets/account-IoQvl--P.css","./assets/account-r2EMau7p.js","./assets/ai-ClMVyugv.js","./assets/album-CR7oqEZO.js","./assets/album-MmcbbU6S.css","./assets/app-chrome-CNuw1lvT.js","./assets/app-chrome-D4_4fQ9h.css","./assets/auth-session-CJzJMdg2.js","./assets/calendar-view-DnK4wXhc.js","./assets/callout-CDw7bZvg.js","./assets/category-badge-Dz6dFs0f.js","./assets/cloud-bootstrap-CNEZQINy.js","./assets/coords-BQvKtewE.js","./assets/data-safety-0aHffZhL.js","./assets/degraded-banner-D3Xgi3Lk.js","./assets/detail-presenter-BrPkVy73.js","./assets/detail-presenter-I-RgLX4s.css","./assets/dialog-D3bnhgIW.js","./assets/download-N_G8_O6T.js","./assets/execution-AhjAAex-.js","./assets/facets-DfYjnX6W.js","./assets/http-D05t-0Xj.js","./assets/legacy-import-DiKFRC8X.js","./assets/list-BasvZf4n.css","./assets/list-Bhfq0ZD5.js","./assets/local-date-DMb6oAfl.js","./assets/local-db-Cj95DDxP.js","./assets/main-6DrruBJ6.js","./assets/main-BsDJlhJf.css","./assets/map-B2JSgoRz.css","./assets/map-B3s92_Ji.js","./assets/map-vendor-rxe7kdOb.js","./assets/map-vendor-vh-t_kPv.css","./assets/markdown-C_v-2ily.js","./assets/native-offline-service-Ct91okH6.js","./assets/note-card-B0aS4YTO.css","./assets/note-card-DuygJ9cO.js","./assets/note-fav-store-C6zyrKei.js","./assets/notes-D7EUtdh1.js","./assets/notes-z8K09Pu2.css","./assets/offline-pack-sheet-CTIEa7DJ.js","./assets/open-place-editor-Co-2cZ9E.js","./assets/panel-OdfFNI2d.js","./assets/photo-actions-2d2oHz9O.js","./assets/photo-picker-sheet-Cql5Wcyw.js","./assets/photo-viewer-BLiHp32H.js","./assets/place-detail-opener-BebUePI6.js","./assets/place-directory-3taUgUJX.js","./assets/place-editor-sheet-BQUq7CYk.css","./assets/place-editor-sheet-xAa06dlN.js","./assets/place-schema-DndSJGjU.js","./assets/place-tile-D8rC3Ena.css","./assets/place-tile-Y4FEIpqo.js","./assets/place-validator-C8mbEhGF.js","./assets/plan-BvP1djIA.js","./assets/plan-CYRgRJn8.css","./assets/plan-DaleZnho.css","./assets/projector-DiuXR69K.js","./assets/regions-B1YHvA7W.js","./assets/replay-bar-DM9p0PUj.js","./assets/rolldown-runtime-hePW80VL.js","./assets/runtime-CMT8ZOn1.js","./assets/runtime-qnzk64yi.css","./assets/runtime-sync-DxNlNePF.js","./assets/service-BjSqqmSE.js","./assets/share-B9T0n3LD.js","./assets/share-packs-BqFfBzzt.js","./assets/sharePack-CdJ-8a8S.js","./assets/shortcuts-5j8e2c3E.js","./assets/shortcuts-DVEU0E8e.css","./assets/sync-rules-BrXvsRnK.js","./assets/text-tabs-D0abkGKc.css","./assets/tile-grid-DZ-r0Mza.js","./assets/today-DkxDCY9o.js","./assets/today-DoJ7GOyq.css","./assets/today-pick-DFcPyAy9.js","./assets/toolbox-tQrRDZeW.js","./assets/track-store-BoimEEhM.js","./assets/ui-bundle-sheet-BhNtIvl4.js","./assets/ui-icons-D96r9klk.js","./assets/visit-repository-qgoU9-Po.js","./data/regions.json","./data/site.json","./data/overlays.json","./data/china-boundary.json","./data/china-land-mask.json","./data/china-border-lines.json"];

// 应用外壳（HTML 入口 + 清单 + 图标 + 关键数据）
const SHELL_ASSETS = [
  './',
  './index.html',
  './map.html',
  './list.html',
  './notes.html',
  './album.html',
  './plan.html',
  './today.html',
  './account.html',
  './s.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './favicon.png',
  // 审计 P1-2：安装后直接断网也要能看到点位/城市/动线，而不是空页
  './data/points.json',
  './data/meta.json',
  './data/routes.json',
  './data/transit-matrix.json',
  './data/ratings.json',
  './data/facts/manifest.json',
];

// 瓦片缓存白名单：WGS84 的 OSM 系与 Esri（世界底图）+ 同源 /tdt/ 天地图反代（中国底图）。
// - 天地图是同源请求，hostname 是本站，须按路径前缀匹配（isTileUrl 内处理）
// - 高德(autonavi)/腾讯(gtimg) 是 GCJ-02 瓦片且为跨域 opaque 响应：按服务条款不落盘，
//   且它们在境内本就要求在线，离线时用天地图缓存代替
// - 政策变更（2026-11-02 站长裁决）：天地图纳入运行时缓存——中国区域离线可用
//   （本项目用户核心场景：国外漫游/飞行中打开中国记忆；天地图为官方公共服务，
//   个人非商业用途缓存浏览过的瓦片属合理使用范畴）
const TILE_HOSTS = [
  'tile.openstreetmap.org',
  'tile.openstreetmap.de',
  'server.arcgisonline.com',
];
const TILE_PATH_PREFIXES = ['/tdt/']; // 同源天地图反代
const TILE_CACHE_MAX = 6000; // 天地图双层 + OSM/Esri 混用，较纯 OSM 时期上调

function isTileUrl(url) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (TILE_HOSTS.includes(u.hostname)) return true;
  if (u.origin === self.location.origin) {
    return TILE_PATH_PREFIXES.some((p) => u.pathname.startsWith(p));
  }
  return false;
}

// 导航 URL → 预缓存 HTML 壳 key（纯函数）：/s/<token> 归一到 s.html，带 query 的页面归一到对应 <name>.html；非本站或未知路径返回 null
function navCacheKeyForUrl(url) {
  try {
    const u = new URL(url, self.location.origin);
    if (u.origin !== self.location.origin) return null;
    const p = u.pathname.replace(/\/+$/, '') || '/';
    if (p === '/' || p === '/index.html') return './index.html';
    if (p === '/s' || p.startsWith('/s/')) return './s.html';
    const rel = './' + p.replace(/^\/+/, '');
    return rel.endsWith('.html') && SHELL_ASSETS.includes(rel) ? rel : null;
  } catch { return null; }
}

async function postToClients(msg) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true });
  for (const c of clients) c.postMessage(msg);
}

// 安装：缓存应用外壳 + 关键数据 + 本次构建的 JS/CSS（含事实账本，清单来自 manifest）
// cache:'reload' 绕过 HTTP 缓存，保证拿到的是当前部署的最新文件
// 原子安装：任一资源失败（404/网络）即 throw，安装失败→不激活，旧版本缓存原样保留；
// 宁可继续用旧版本，也不留下一套缺 JS 的"假离线"缓存。
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // 按请求字符串去重：Cache.addAll 遇重复 URL 会抛 InvalidStateError 导致整个 install 失败（SW redundant）！
    const payload = [...new Set([...SHELL_ASSETS, ...BUILD_ASSETS])];
    try {
      await cache.addAll(payload.map(u => new Request(u, { cache: 'reload' })));
      // 事实账本逐文件预缓存（清单驱动，浏览器不能列目录；缺账本不影响外壳安装）
      const res = await cache.match('./data/facts/manifest.json');
      const manifest = res ? await res.json() : null;
      const files = Array.isArray(manifest && manifest.files) ? manifest.files : [];
      await Promise.allSettled(files.map(f => cache.add(new Request(`./data/facts/${f}`, { cache: 'reload' }))));
    } catch (e) {
      await caches.delete(SHELL_CACHE); // 清掉半成品，避免下次安装读到残缺缓存
      throw e;
    }
  })());
  self.skipWaiting();
});

// 保留当前版 + 上一版缓存（审计 P1-1：旧标签页懒加载旧哈希 chunk 时还能命中）；
// 照片缓存跨版本保留；上一版版本号写进 tn-meta，下次激活才知道该留哪一代。
async function pruneOldCaches() {
  const keys = await caches.keys();
  const meta = await caches.open(META_CACHE);
  let prev = '';
  try {
    const res = await meta.match(META_KEY);
    if (res) prev = (await res.text()).trim();
  } catch { /* 元数据损坏按无上一版处理 */ }
  if (!prev) {
    // 首次升级到「保留上一版」逻辑时没有 meta：若只剩一个旧壳缓存，它就是上一版
    const oldShells = keys.filter(k => k.startsWith('tn-shell-') && k !== SHELL_CACHE);
    if (oldShells.length === 1) prev = oldShells[0].slice('tn-shell-'.length);
  }
  const keep = new Set([SHELL_CACHE, RUNTIME_CACHE, PHOTO_CACHE, META_CACHE, TRIP_TILE_CACHE]);
  if (prev) {
    keep.add('tn-shell-' + prev);
    keep.add('tn-runtime-' + prev);
  }
  await Promise.all(keys
    .filter(k => k.startsWith('tn-') && !keep.has(k))
    .map(k => caches.delete(k)));
  try { await meta.put(META_KEY, new Response(VERSION)); } catch { /* 配额不足不影响激活 */ }
}

// 缓存写入统一收口：配额失败时通知页面（不要让离线能力静默消失）
let shellPuts = 0;
async function cachePut(cache, req, res) {
  try {
    await cache.put(req, res);
    return true;
  } catch (err) {
    const text = String((err && err.name) || '') + ' ' + String((err && err.message) || '');
    if (/quota|exceed|storage/i.test(text)) await postToClients({ type: 'sw-quota' });
    return false;
  }
}

// 激活：保留上一代缓存，清理更老的版本，并通知页面当前版本号
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await pruneOldCaches();
    await self.clients.claim();
    await postToClients({ type: 'sw-activated', version: VERSION });
  })());
});

// 请求拦截
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = req.url;

  // 安卓安装包与下载页元数据直走浏览器原生网络下载：不经 SW 拦截或写入缓存（避免 APK 占满壳缓存）
  try { if (new URL(url).pathname.startsWith('/app/')) return; } catch (e) {}

  // 页面导航：网络优先，离线回退按 pathname 归一匹配对应预缓存 HTML 壳（含 ?query 深链与 /s/<token>），最后回退首页
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      const ck = navCacheKeyForUrl(url);
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        if (res.ok && ck) {
          const cache = await caches.open(SHELL_CACHE);
          const absKey = new URL(ck, self.location.origin).href;
          await cachePut(cache, absKey, res.clone()); // 只按无 query 的壳 key 写缓存，防随机 query/token 膨胀污染
        }
        return res;
      } catch (e) {
        const targetAbs = new URL(ck || './index.html', self.location.origin).href;
        const shellCache = await caches.open(SHELL_CACHE);
        return (await shellCache.match(targetAbs)) ||
          (await caches.match(targetAbs)) ||
          (await caches.match('./index.html')) ||
          (await caches.match('./')) ||
          new Response('<h1>离线且无缓存</h1>', { headers: { 'Content-Type': 'text/html' } });
      }
    })());
    return;
  }

  // 白名单瓦片（OSM 系 / Esri / 同源天地图）：缓存优先，浏览过的区域离线可用（运行时缓存，上限 TILE_CACHE_MAX）
  // ⚠️ 必须在同源分支之前判断：/tdt/ 是天地图同源反代，否则会被同源分支网络优先拦走、永远不进运行时缓存
  if (isTileUrl(url)) {
    event.respondWith((async () => {
      // 显式先查行程打包缓存（跨版本保留），再查运行时瓦片缓存；caches.match 的 cacheName 选项并非全浏览器支持
      const hit = (await (await caches.open(TRIP_TILE_CACHE)).match(url)) ||
        (await (await caches.open(RUNTIME_CACHE)).match(url));
      if (hit) return hit;
      try {
        const res = await fetch(url, { mode: 'no-cors' });
        if (res && (res.ok || res.type === 'opaque')) {
          const cache = await caches.open(RUNTIME_CACHE);
          if (await cachePut(cache, url, res.clone())) await trimCache(RUNTIME_CACHE, TILE_CACHE_MAX);
        }
        return res;
      } catch (e) {
        return new Response('', { status: 504, statusText: 'offline' });
      }
    })());
    return;
  }

  // 同源资源：网络优先（强制回源校验，避免数据 JSON 被浏览器旧缓存顶住），离线回退缓存
  // API 响应（含鉴权数据/投稿照片）永不落缓存，防共享设备上登出后仍可脱机读取
  // 照片单独放 PHOTO_CACHE（跨版本保留 + 条数上限）；其余同源资源进 SHELL_CACHE（限 400 条）
  if (new URL(url).origin === self.location.origin) {
    const pathname = new URL(url).pathname;
    const isApi = pathname.startsWith('/api/');
    const isPhoto = pathname.startsWith('/photos/');
    event.respondWith((async () => {
      try {
        const res = await fetch(req, { cache: 'no-cache' });
        if (res.ok && !isApi) {
          const cache = await caches.open(isPhoto ? PHOTO_CACHE : SHELL_CACHE);
          await cachePut(cache, req, res.clone());
          if (isPhoto) await trimCache(PHOTO_CACHE, PHOTO_CACHE_MAX);
          else if (++shellPuts % 20 === 0) await trimShellCache(SHELL_RUNTIME_MAX);
        }
        return res;
      } catch (e) {
        if (isApi) return Response.error();
        return (await caches.match(req)) ||
          (await caches.match(req, { ignoreSearch: true })) ||
          Response.error();
      }
    })());
    return;
  }
});


// 行程离线瓦片主动预下载（仅响应 'trip-tile-precache'，其它消息一律忽略）：
// - 双端白名单校验：拒绝 tile.openstreetmap.org（OSM 官方禁批量预下载）与一切外站 /tdt/ 伪装，仅放行
//   https://tile.openstreetmap.de 与同源 /tdt/；
// - 已在 TRIP_TILE_CACHE 的条目直接复用不重复下载（断点续传 / 增量打包只补缺口）；
// - 并发 4 下载，每 10 块经 MessagePort（或 event.source）回传进度，结束发 finished:true。
function isAllowedTripTileUrl(u) {
  let parsed;
  try { parsed = new URL(u, self.location.href); } catch { return null; }
  if (parsed.hostname === 'tile.openstreetmap.de' && parsed.protocol === 'https:') return parsed.href;
  if (parsed.origin === self.location.origin && parsed.pathname.startsWith('/tdt/')) return parsed.href;
  return null;
}

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'trip-tile-precache') return;
  const requestId = String(data.requestId || '');
  const rawUrls = Array.isArray(data.urls) ? data.urls.slice(0, TRIP_TILE_PACK_MAX) : [];
  const urls = [];
  const seen = new Set();
  for (const u of rawUrls) {
    const abs = isAllowedTripTileUrl(u);
    if (abs && !seen.has(abs)) { seen.add(abs); urls.push(abs); }
  }
  const total = urls.length;
  const reply = (msg) => {
    try {
      const target = (event.ports && event.ports[0]) || event.source;
      if (target && typeof target.postMessage === 'function') target.postMessage(msg);
    } catch (e) {}
  };
  event.waitUntil((async () => {
    const cache = await caches.open(TRIP_TILE_CACHE);
    let idx = 0, done = 0, cached = 0, failed = 0;
    const worker = async () => {
      while (idx < total) {
        const u = urls[idx++];
        try {
          const hit = await cache.match(u);
          if (hit) {
            cached++;
          } else {
            const isCross = new URL(u).origin !== self.location.origin;
            const res = await fetch(u, isCross ? { mode: 'no-cors' } : {});
            if (res && (res.ok || res.type === 'opaque')) {
              const ok = await cachePut(cache, u, res.clone());
              if (!ok) failed++;
            } else {
              failed++;
            }
          }
        } catch (e) {
          failed++;
        }
        done++;
        if (done % 10 === 0 || done === total) {
          reply({ type: 'trip-tile-progress', requestId, done, total, cached, failed });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, total) || 1 }, () => worker()));
    await trimCache(TRIP_TILE_CACHE, TRIP_TILE_CACHE_MAX);
    reply({ type: 'trip-tile-progress', requestId, done, total, cached, failed, finished: true });
  })());
});

// 运行时缓存上限：超出时删除最早一半
async function trimCache(name, max) {
  try {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    if (keys.length > max) {
      for (const k of keys.slice(0, keys.length - max + Math.floor(max / 2))) {
        await cache.delete(k);
      }
    }
  } catch (e) {}
}

// 壳缓存上限：只裁掉运行时资源，绝不删预缓存入口（HTML/数据 JSON/图标）
// —— trimCache 按插入顺序删，预缓存恰好排在最前，直接复用它会把离线首页删掉
function isPrecached(url) {
  try {
    const path = new URL(url, 'https://x/').pathname;
    if (path === '/') return true;
    return SHELL_ASSETS.includes('./' + path.replace(/^\/+/, ''));
  } catch { return false; }
}
async function trimShellCache(max) {
  try {
    const cache = await caches.open(SHELL_CACHE);
    const keys = await cache.keys();
    const excess = keys.length - max;
    if (excess <= 0) return;
    const removable = keys.filter(k => !isPrecached(k.url || k));
    for (const k of removable.slice(0, excess + Math.floor(max / 8))) {
      await cache.delete(k);
    }
  } catch (e) {}
}

// SW 是 classic script（不能 import），把策略挂到 self 上供 tools/sw-policy-test.mjs 在 VM 中校验
self.__SW_POLICY__ = {
  VERSION, SHELL_CACHE, RUNTIME_CACHE, PHOTO_CACHE, META_CACHE,
  SHELL_ASSETS, BUILD_ASSETS, SHELL_RUNTIME_MAX, PHOTO_CACHE_MAX,
  TILE_HOSTS, TILE_CACHE_MAX, isTileUrl, navCacheKeyForUrl,
  TRIP_TILE_CACHE, TRIP_TILE_CACHE_MAX, TRIP_TILE_PACK_MAX,
};
