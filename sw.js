// Service Worker - 牛马打工人的旅行笔记
// 策略：页面与同源资源网络优先（离线回退缓存）。W1-Pro 起 SW 彻底退出瓦片缓存与离线包下载（统一由 OfflineTileLayer + TileStore 负责）。
// 新版本激活后通知页面提示刷新；保留上一代缓存，避免旧标签页懒加载旧哈希 chunk 时 404。
//
// 【更新发布流程】VERSION 由 tools/publish.mjs 在构建期自动注入当前 git short sha（tn-v<sha>），
// 不要手改——手改也会在下次 publish 时被覆盖。用户打开页面时 SW 检测到新值即自动刷新缓存。
const VERSION = 'tn-v7c4ab07';
const SHELL_CACHE = 'tn-shell-' + VERSION;
const PHOTO_CACHE = 'tn-photos';       // 照片跨版本保留（审计 P1-2：更新不再清空离线相册）
const META_CACHE = 'tn-meta';          // 记录上一版 VERSION，用于保留上一代缓存
const META_KEY = './__sw-active-version__';
const SHELL_RUNTIME_MAX = 400;         // 同源运行时资源上限（壳预缓存不在此列）
const PHOTO_CACHE_MAX = 300;           // 照片缓存条数上限

// 构建期注入：vite 产出的 JS/CSS（带内容哈希）+ 首屏必需的数据 JSON（points/routes/meta 等）。
// 仓库里默认空数组，tools/assemble.mjs 按 site-out 实际清单注入。
// 不预缓存这些 JS/CSS，用户首次访问后一断网就是白屏（只有 HTML 外壳能离线）。
const BUILD_ASSETS = ["./assets/account-C7BGiyzD.js","./assets/account-IoQvl--P.css","./assets/ai-CcmBQXqX.js","./assets/album-CZC_yJ_Y.css","./assets/album-DKBXy_o1.js","./assets/app-chrome-C0_Zea5c.css","./assets/app-chrome-Cqdlsg88.js","./assets/auth-session-CJzJMdg2.js","./assets/basemap-catalog-BgNjKOfO.js","./assets/calendar-view-BJRoCpVx.js","./assets/callout-CDw7bZvg.js","./assets/category-badge-BO-i95JF.js","./assets/cloud-bootstrap--BG4BYHz.js","./assets/coords-BQvKtewE.js","./assets/data-safety-e20rfKAn.js","./assets/degraded-banner-CojWKRLr.js","./assets/detail-presenter-D2E4M2Li.js","./assets/detail-presenter-I-RgLX4s.css","./assets/dialog-Bt5D9y19.js","./assets/download-N_G8_O6T.js","./assets/execution-BMwvf1v-.js","./assets/facets-CIutFg6y.js","./assets/http-DTsrTd-B.js","./assets/legacy-import-BM76r7SY.js","./assets/list-BasvZf4n.css","./assets/list-DceKhNGo.js","./assets/local-date-DMb6oAfl.js","./assets/local-db-DITV5ZAL.js","./assets/main--UhjF1wz.js","./assets/main-BsDJlhJf.css","./assets/map-D_79FD9t.css","./assets/map-v1PkIscR.js","./assets/map-vendor-rxe7kdOb.js","./assets/map-vendor-vh-t_kPv.css","./assets/markdown-C_v-2ily.js","./assets/native-offline-service-C-qSnS40.js","./assets/note-card-B0aS4YTO.css","./assets/note-card-ld2WJz70.js","./assets/note-fav-store-B-eAUkmi.js","./assets/notes-CBBahB4E.js","./assets/notes-z8K09Pu2.css","./assets/offline-pack-sheet-I65tAjep.js","./assets/open-place-editor-BCNFi5Kl.js","./assets/panel-DL9b8qcD.js","./assets/photo-picker-sheet-QVVNv8xs.js","./assets/photo-viewer-UtW1xgfO.js","./assets/place-detail-opener-B-AoeNyd.js","./assets/place-directory-Bcq1qneP.js","./assets/place-editor-sheet-BQUq7CYk.css","./assets/place-editor-sheet-DQk0P5b_.js","./assets/place-schema-DDjN-RYf.js","./assets/place-tile-CKhCOSUp.js","./assets/place-tile-D8rC3Ena.css","./assets/place-validator-DFjr3E5s.js","./assets/plan--uSp9ET3.js","./assets/plan-CYRgRJn8.css","./assets/plan-DaleZnho.css","./assets/projector-DiuXR69K.js","./assets/regions-B1YHvA7W.js","./assets/replay-bar-BzyHYWCI.js","./assets/rolldown-runtime-hePW80VL.js","./assets/runtime-qnzk64yi.css","./assets/runtime-sync-DbZ5gmFG.js","./assets/runtime-vDgAcs9I.js","./assets/service-CoVg15D8.js","./assets/share-B9T0n3LD.js","./assets/share-packs-CrqdT9jd.js","./assets/sharePack-DMemi7p3.js","./assets/shortcuts-DVEU0E8e.css","./assets/shortcuts-w9vbJ4bO.js","./assets/sync-rules-DnWO8O44.js","./assets/text-tabs-D0abkGKc.css","./assets/tile-grid-BsD3xyf1.js","./assets/tile-store-BqX5Wwhc.js","./assets/today-BcZOi3Zf.js","./assets/today-DoJ7GOyq.css","./assets/today-pick-DFcPyAy9.js","./assets/toolbox-DwnAOu3T.js","./assets/track-store-DUMgaaTp.js","./assets/ui-bundle-sheet-BLiUZBoV.js","./assets/ui-icons-D96r9klk.js","./assets/upload-manager-BZkHAVqg.js","./assets/visit-repository-C13m8658.js","./data/regions.json","./data/site.json","./data/overlays.json","./data/china-boundary.json","./data/china-land-mask.json","./data/china-border-lines.json"];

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

// 瓦片不再由 SW 拦截或缓存：在线/离线瓦片统一走 OfflineTileLayer 与 TileStore（IndexedDB / 原生 SQLite）。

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
  try { await caches.delete('tn-trip-tiles'); } catch (e) {} // W1-Pro：一次性清理历史跨版本瓦片缓存桶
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
  const keep = new Set([SHELL_CACHE, PHOTO_CACHE, META_CACHE]);
  if (prev) {
    keep.add('tn-shell-' + prev);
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
  VERSION, SHELL_CACHE, PHOTO_CACHE, META_CACHE,
  SHELL_ASSETS, BUILD_ASSETS, SHELL_RUNTIME_MAX, PHOTO_CACHE_MAX,
  navCacheKeyForUrl,
};
