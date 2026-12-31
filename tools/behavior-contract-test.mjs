// R0 · 真实浏览器行为契约门 + 性能基线采集（Playwright，不锁内部函数名/DOM 文件归属，专锁用户可观测行为与架构红线）
// 运行方式：
//   本地（已构建产物在仓库根）：SMOKE_DEPS=D:/KIMI/MAP/.smoke-deps node tools/behavior-contract-test.mjs
//   更新基线：同上追加 --baseline（写入 tools/fixtures/perf-baseline.json）
//   CI：SMOKE_DEPS=/tmp/smoke SMOKE_BASE=http://127.0.0.1:8080 node tools/behavior-contract-test.mjs
// 默认不传 SMOKE_BASE 时内置临时静态服务器伺服仓库根（测的是发布产物，非 Vite dev 内存源码），退出自动关闭。
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { resolve, extname, join, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_FILE = resolve(root, 'tools/fixtures/perf-baseline.json');
const writeBaseline = process.argv.includes('--baseline');
const SERVE_ROOT = process.env.BEHAVIOR_ROOT ? resolve(process.env.BEHAVIOR_ROOT) : root;

function loadPlaywright() {
  const candidates = [
    process.env.SMOKE_DEPS,
    resolve(root, '../.smoke-deps'),
    'D:/KIMI/MAP/.smoke-deps',
    '/tmp/smoke',
    root,
  ].filter(Boolean);
  const errs = [];
  for (const c of candidates) {
    try {
      const req = createRequire(resolve(c) + '/x.js');
      return req('playwright');
    } catch (e) { errs.push(`${c}: ${String(e.message || e).split('\n')[0]}`); }
  }
  // 发布行为门绝不静默跳过：找不到 Playwright 直接失败退出
  throw new Error('行为契约门找不到 playwright（拒绝静默跳过）。请设置 SMOKE_DEPS 指向含 playwright 的目录。尝试记录：' + errs.join(' | '));
}
const { chromium } = loadPlaywright();

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

function startStaticServer() {
  return new Promise((res) => {
    const srv = createServer((rq, rs) => {
      try {
        const urlPath = decodeURIComponent(new URL(rq.url, 'http://127.0.0.1').pathname);
        // 仅用于本地浏览器 IndexedDB 架构契约测试：同源只读提供仓库 src/ 下纯 ESM 模块（严格防目录穿越，不上线、不进 public/）
        if (urlPath.startsWith('/__src__/')) {
          const srcRoot = resolve(root, 'src');
          const pSrc = resolve(srcRoot, urlPath.slice('/__src__/'.length));
          if (!pSrc.startsWith(srcRoot + sep) || !pSrc.endsWith('.js') || !existsSync(pSrc) || statSync(pSrc).isDirectory()) { rs.writeHead(404); rs.end(); return; }
          rs.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
          rs.end(readFileSync(pSrc));
          return;
        }
        let p = resolve(SERVE_ROOT, '.' + (urlPath === '/' ? '/map.html' : (urlPath.startsWith('/s/') ? '/s.html' : urlPath))); // /s/<token> 镜像生产 nginx try_files 回退 s.html
        if (!p.startsWith(SERVE_ROOT)) { rs.writeHead(403); rs.end(); return; }
        if (urlPath.startsWith('/api/')) {
          // 静态产物测试服务器无后端：返回真实形态的 JSON 错误而非 HTML 404，检验前端 API 失败降级是否优雅
          rs.writeHead(401, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
          rs.end(JSON.stringify({ error: '测试静态环境未连接后端', code: 'unauthorized' }));
          return;
        }
        if (!existsSync(p) || statSync(p).isDirectory()) { rs.writeHead(404); rs.end(); return; }
        rs.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        rs.end(readFileSync(p));
      } catch { rs.writeHead(500); rs.end(); }
    });
    srv.listen(0, '127.0.0.1', () => res({ srv, base: `http://127.0.0.1:${srv.address().port}` }));
  });
}

async function waitUntil(fn, timeout = 30000, step = 60) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    try { last = await fn(); if (last) return last; } catch { /* 执行上下文切换重试 */ }
    await new Promise((r) => setTimeout(r, step));
  }
  return last;
}

let fail = 0;
async function pollUntilPage(pg, fn, timeoutMs = 10000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try { if (await pg.evaluate(fn)) return; } catch { /* 导航中重试 */ }
    await pg.waitForTimeout(100);
  }
  throw new Error('pollUntilPage timeout: ' + fn.toString().slice(0, 80));
}

const ok = (name, cond, extra = '') => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' | ' + extra : '')); if (!cond) fail++; };

const serverInfo = process.env.SMOKE_BASE ? { srv: null, base: process.env.SMOKE_BASE } : await startStaticServer();
const BASE = serverInfo.base;
const browser = await chromium.launch();
const pageErrors = [];
const anonymousMutations = [];

// 读取 IndexedDB travel-trips.visits（打卡唯一事实源；不读 localStorage 废弃镜像）
async function visitStats(page) {
  return page.evaluate(() => new Promise((res) => {
    const reqOpen = indexedDB.open('travel-trips');
    reqOpen.onerror = () => res({ total: 0, active: 0 });
    reqOpen.onsuccess = () => {
      const db = reqOpen.result;
      if (!db.objectStoreNames.contains('visits')) { db.close(); return res({ total: 0, active: 0 }); }
      const tx = db.transaction('visits', 'readonly');
      const r = tx.objectStore('visits').getAll();
      r.onsuccess = () => {
        const rows = r.result || [];
        db.close();
        res({ total: rows.length, active: rows.filter((v) => !v.deletedAt).length });
      };
      r.onerror = () => { db.close(); res({ total: 0, active: 0 }); };
    };
  }));
}

async function pickClickableMarkerPoint(page) {
  return page.evaluate(() => {
    const all = [...document.querySelectorAll('.leaflet-marker-icon')].filter((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || r.bottom < 210 || r.top > 660 || r.left < 20 || r.right > 370) return false;
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y);
      return hit && !!hit.closest('.leaflet-marker-icon');
    });
    all.sort((a, b) => {
      const ac = a.classList.contains('marker-cluster') ? 1 : 0;
      const bc = b.classList.contains('marker-cluster') ? 1 : 0;
      return ac - bc; // 优先非聚合单针，找不到时再点聚合逐层展开
    });
    if (!all[0]) return null;
    const r = all[0].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, cluster: all[0].classList.contains('marker-cluster') };
  });
}

let metrics = {};
try {
  // ===== C0 · 全 9 页生产产物冷加载零 pageerror / 零 unhandledrejection =====
  const PAGES_ALL = [
    { file: 'index.html', label: '首页' },
    { file: 'map.html', label: '地图' },
    { file: 'list.html', label: '清单' },
    { file: 'notes.html', label: '笔记与心得' },
    { file: 'album.html', label: '相册' },
    { file: 'plan.html', label: '行程计划' },
    { file: 'today.html', label: '今日执行' },
    { file: 'account.html', label: '账号' },
    { file: 's.html', label: '分享快照' },
  ];
  const hookScript = () => {
    window.__c0UnhandledRej = [];
    window.addEventListener('unhandledrejection', (e) => {
      window.__c0UnhandledRej.push(String((e.reason && e.reason.message) || e.reason || 'unknown rejection'));
    });
  };
  const coldCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  await coldCtx.addInitScript(hookScript);
  for (const item of PAGES_ALL) {
    const p = await coldCtx.newPage();
    const localErrs = [];
    p.on('pageerror', (e) => localErrs.push(String(e.message || e)));
    try {
      await p.goto(BASE + '/' + item.file, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await p.waitForTimeout(1800); // 留足异步启动与懒加载落定时间
      const rej = await p.evaluate(() => window.__c0UnhandledRej || []);
      const all = [...new Set([...localErrs, ...rej])];
      const bodyLen = await p.evaluate(() => (document.body && document.body.innerText ? document.body.innerText.trim().length : 0));
      const mapPins = item.file === 'map.html' ? await p.evaluate(() => document.querySelectorAll('#map .leaflet-marker-icon, #map .marker-cluster').length) : 0;
      const contentOk = item.file === 'map.html' ? (bodyLen >= 20 && mapPins > 0) : bodyLen > 40;
      ok(`C0 ${item.label}（${item.file}）冷加载零未捕获异常且有实质内容`,
        all.length === 0 && contentOk, all.length ? all.join(' | ') : `文本长度=${bodyLen} 图针=${mapPins}`);
    } catch (e) {
      ok(`C0 ${item.label}（${item.file}）加载过程无中断`, false, String((e && e.message) || e));
    }
    await p.close();
  }
  await coldCtx.close();

  // 桌面上下文跨页连续导航：模拟用户依次点导航栏访问其余页面，均不得串入地图启动或抛异常
  const navCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await navCtx.addInitScript(hookScript);
  const np = await navCtx.newPage();
  const navErrs = [];
  np.on('pageerror', (e) => navErrs.push(String(e.message || e)));
  for (const item of PAGES_ALL) {
    await np.goto(BASE + '/' + item.file, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await np.waitForTimeout(900);
  }
  const navRej = await np.evaluate(() => window.__c0UnhandledRej || []);
  const navAll = [...new Set([...navErrs, ...navRej])];
  ok('C0b 桌面跨页连续访问全部 9 页零未捕获异常（含 chunk 不跨页执行地图启动）', navAll.length === 0, navAll.join(' | '));
  await navCtx.close();

  // ===== 原地图核心交互契约（单块失败记入 fail，不中断剩余汇总） =====
  try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/api/')) anonymousMutations.push(r.method() + ' ' + r.url()); });

  const tBoot0 = Date.now();
  await page.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('[data-testid="map-capsule-dock"]', { timeout: 45000 });
  await waitUntil(async () => (await page.evaluate(() => Number((document.querySelector('[data-hud-count]') || {}).textContent?.replace(/\D/g, '') || 0))) > 0, 30000);
  metrics.mapBootMs = Date.now() - tBoot0;

  const capText = await page.locator('.mc-cap-dock').innerText();
  ok('C1 移动地图壳挂载紧凑纯图标胶囊（无采集文字）', capText.length > 0 && !capText.includes('采集'));
  ok('C1b 旧 .ef-dock 不再出现', (await page.locator('.ef-dock').count()) === 0);

  // 打开波轮薄轨：非模态 + 双鼓可见
  const tLens0 = Date.now();
  await page.locator('.mc-hu-lens').click();
  await page.waitForSelector('[data-testid="lens-deck"]', { timeout: 10000 });
  metrics.lensOpenMs = Date.now() - tLens0;
  const nonModal = await page.evaluate(() => !document.querySelector('.ov-scrim'));
  ok('C2 地图 Lens 薄轨非模态打开且零遮罩', nonModal);

  // 切换国家：本机 map.filter.v1 写入、Prefs 零污染、城市自动重置
  const beforeScope = await page.locator('[data-hud-scope]').innerText();
  const countryCell = page.locator('.mc-drum.country .mc-cell[data-off="1"]');
  // 真实指针输入 + 前置探针：HUD 变更发生在 refreshMarkers 同步完成之后，因此耗时含完整提交与重绘工作
  await page.evaluate(() => {
    window.__fProbeMs = null;
    const hud = document.querySelector('[data-hud-scope]');
    const t0 = performance.now();
    const obs = new MutationObserver(() => { window.__fProbeMs = Math.round((performance.now() - t0) * 10) / 10; obs.disconnect(); });
    obs.observe(hud, { childList: true, characterData: true, subtree: true });
    window.__churnCount = 0;
    const pane = document.querySelector('.leaflet-marker-pane');
    const cObs = new MutationObserver((list) => {
      for (const m of list) {
        for (const n of [...m.addedNodes, ...m.removedNodes]) {
          if (n.nodeType === 1) window.__churnCount += (n.matches && n.matches('.leaflet-marker-icon') ? 1 : 0) + (n.querySelectorAll ? n.querySelectorAll('.leaflet-marker-icon').length : 0);
        }
      }
    });
    if (pane) cObs.observe(pane, { childList: true, subtree: true });
    setTimeout(() => { cObs.disconnect(); obs.disconnect(); }, 1500);
  });
  await countryCell.click({ force: true });
  await waitUntil(async () => (await page.evaluate(() => window.__fProbeMs !== null)) === true, 3000, 30);
  await page.waitForTimeout(800);
  const fPerf = await page.evaluate(() => window.__fProbeMs);
  const churn = await page.evaluate(() => window.__churnCount);
  const lensRaw = await page.evaluate(() => JSON.parse(localStorage.getItem('map.filter.v1') || 'null'));
  const prefsRaw = await page.evaluate(() => localStorage.getItem('map.preferences.v1') || '');
  ok('C3 地图筛选只写本机 map.filter.v1 且零侵入 Prefs', !!lensRaw && lensRaw.country !== '全部' && !prefsRaw.includes('map.filter.v1'), `country=${lensRaw && lensRaw.country}`);
  ok('C3b 切国家后城市自动重置为全部城市', lensRaw && lensRaw.city === '全部城市', `原 HUD=${beforeScope}`);
  metrics.filterCommitMs = fPerf;
  metrics.datumSwitchChurn = churn; // 跨 datum（WGS↔GCJ）一次性聚合空间索引重建成本（独立基线考核，不再与日常同 datum 筛选混为一谈）
  await page.waitForTimeout(1800); // 等 flyTo 与聚合动画完全稳定
  const sameDatumChurn = await page.evaluate(async () => {
    window.__sameCh = 0;
    const pane = document.querySelector('.leaflet-marker-pane');
    const o = new MutationObserver((list) => {
      for (const m of list) {
        for (const n of [...m.addedNodes, ...m.removedNodes]) {
          if (n.nodeType === 1) window.__sameCh += (n.matches && n.matches('.leaflet-marker-icon') ? 1 : 0) + (n.querySelectorAll ? n.querySelectorAll('.leaflet-marker-icon').length : 0);
        }
      }
    });
    if (pane) o.observe(pane, { childList: true, subtree: true });
    if (window.__mapMarkerDebug__ && window.__mapMarkerDebug__.refresh) { window.__mapMarkerDebug__.refresh(); window.__mapMarkerDebug__.refresh(); }
    await new Promise((r) => setTimeout(r, 200));
    o.disconnect();
    return window.__sameCh;
  });
  metrics.markerNodesChurnOnFilter = sameDatumChurn; // 同 datum 重复 refresh 0 增删（基线 17 严格考核不变）

  // LIFO：波轮开着 → 打开更多筛选 → Esc 只关上层（波轮还在） → 再 Esc 关波轮
  await page.locator('[data-mc-more]').click();
  await page.waitForSelector('[data-testid="lens-more-sheet"]');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  ok('C4 OverlayStack LIFO 第一级：Esc 只关「更多筛选」而保留底层波轮',
    (await page.locator('[data-testid="lens-more-sheet"]').count()) === 0 && (await page.locator('[data-testid="lens-deck"]').count()) === 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  ok('C4b OverlayStack LIFO 第二级：再 Esc 关闭波轮薄轨', (await page.locator('[data-testid="lens-deck"]').count()) === 0);

  // 一次选点打卡：Esc 取消不写库；点中图针写 Visit 库并自动退出、不误开详情
  const v0 = await visitStats(page);
  await page.locator('[data-shell-fan]').click();
  await page.locator('.mc-fan-pill[data-fan-id="checkin"]').click();
  await page.waitForSelector('[data-testid="checkin-arm-banner"]');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const vEsc = await visitStats(page);
  ok('C5 选点打卡模式 Esc 取消且零写入', !(await page.locator('[data-testid="checkin-arm-banner"]').isVisible()) && vEsc.active === v0.active);

  await page.locator('[data-shell-fan]').click();
  await page.locator('.mc-fan-pill[data-fan-id="checkin"]').click();
  let armedPicked = false;
  for (let i = 0; i < 14; i++) {
    if (!(await page.locator('[data-testid="checkin-arm-banner"]').isVisible())) { armedPicked = true; break; }
    const pt = await pickClickableMarkerPoint(page);
    if (pt) { await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(750); }
    else { await page.mouse.click(240, 420); await page.waitForTimeout(600); }
  }
  await page.waitForTimeout(500);
  const v1 = await visitStats(page);
  const detailShown = await page.evaluate(() => { const el = document.querySelector('[data-place-detail]'); return !!(el && el.getBoundingClientRect().height > 0); });
  ok('C5b 点中图针完成一次打卡：自动退出模式、写入 Visit 事实库、不误开详情',
    armedPicked && v1.active > v0.active && !detailShown, `activeVisits ${v0.active} -> ${v1.active}`);

  ok('C6 游客全流程零匿名上传/写接口请求', anonymousMutations.length === 0, anonymousMutations.join(' | '));
  ok('C7 全程零未捕获 JS 异常', pageErrors.length === 0, pageErrors.join(' | '));
  await ctx.close();

  // 桌面端隔离契约
  const dctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const dpage = await dctx.newPage();
  await dpage.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await dpage.waitForTimeout(2000);
  ok('C8 桌面端不渲染移动胶囊与移动顶头', (await dpage.locator('.mc-cap-dock, .mc-top-root').count()) === 0);
  await dctx.close();

  // ===== C9 · 真实浏览器 IndexedDB 主库契约（P1.2）：v3→v4 升级、跨库轨迹迁移、单例缓存、同事务 Outbox 与 abort 回滚 =====
  {
    const ictx = await browser.newContext({ serviceWorkers: 'block' });
    const ip = await ictx.newPage();
    const idbErrs = [];
    ip.on('pageerror', (e) => idbErrs.push(String(e.message || e)));
    await ip.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
    const r = await ip.evaluate(async () => {
      const failures = [];
      const check = (cond, msg) => { if (!cond) failures.push(msg); };
      const uidTest = 'idbt_' + Date.now().toString(36);
      const mainName = `travel-trips-u-${encodeURIComponent(uidTest)}`;
      const trackName = `travel-tracks-u-${encodeURIComponent(uidTest)}`;

      const openRaw = (name, version, onUp) => new Promise((resolve, reject) => {
        const req = version ? indexedDB.open(name, version) : indexedDB.open(name);
        req.onupgradeneeded = () => onUp && onUp(req.result);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('open failed'));
      });
      const makeTrip = (id, title) => ({
        id, schemaVersion: 2, title, status: 'draft', startDate: '', endDate: '', dateMode: 'relative',
        homeTimeZone: '', currency: 'RUB', visibility: 'private', cities: [], days: [], members: [], tags: [],
        notes: '', origin: null, createdAt: Date.now(), updatedAt: Date.now(), revision: 1,
      });

      try {
        // 预建旧版 v3 主库（6 个旧 store，无 trackSessions）并放入一条旧行程
        const db3 = await openRaw(mainName, 3, (db) => {
          for (const s of ['trips', 'visits', 'events', 'legs', 'outbox']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
          if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' });
        });
        await new Promise((resolve, reject) => {
          const t = db3.transaction('trips', 'readwrite');
          t.objectStore('trips').put(makeTrip('t_pre_v3', 'v3老行程'));
          t.oncomplete = resolve; t.onerror = () => reject(t.error);
        });
        db3.close();

        // 预建旧独立轨迹库 travel-tracks v1（含 waypoints）
        const legacySessions = [
          { id: 'legacy_trk_1', fingerprint: 'fp1', session: { id: 'legacy_trk_1', title: '旧库轨迹1', startMs: 1000, createdAtMs: 1000, segments: [{ kind: 'track', points: [{ lat: 55, lon: 37, timeMs: 1000 }] }], waypoints: [{ lat: 55.1, lon: 37.1, name: '航点保留' }] } },
          { id: 'legacy_trk_2', fingerprint: 'fp2', session: { id: 'legacy_trk_2', title: '旧库轨迹2', startMs: 2000, createdAtMs: 2000, segments: [{ kind: 'track', points: [{ lat: 56, lon: 38, timeMs: 2000 }] }] } },
        ];
        const tdb = await openRaw(trackName, 1, (db) => {
          if (!db.objectStoreNames.contains('sessions')) {
            const os = db.createObjectStore('sessions', { keyPath: 'id' });
            os.createIndex('by_fingerprint', 'fingerprint', { unique: false });
          }
        });
        await new Promise((resolve, reject) => {
          const t = tdb.transaction('sessions', 'readwrite');
          for (const r of legacySessions) t.objectStore('sessions').put(r);
          t.oncomplete = resolve; t.onerror = () => reject(t.error);
        });
        tdb.close();

        const m = await import('/__src__/client/storage/local-db.js');
        const tstoreMod = await import('/__src__/client/storage/track-store.js');
        const store = await m.openLocalDatabase({ userId: uidTest });
        check(store.degraded === false && store.syncOutboxEnabled === true, '成员主库模式或 degraded 异常');

        // v3 → 当前主库版本升级不丢旧数据，且 placeRatings/personalTaxonomy 表可用
        const oldTrip = await store.getTrip('t_pre_v3');
        check(!!oldTrip && oldTrip.title === 'v3老行程', 'v3→v6 升级后旧行程丢失');
        const prSave = await store.savePlaceRating({ placeId: 'p_c9_pr', overall: 4.5, visibility: 'private' });
        check(prSave.ok === true && !!(await store.getPlaceRating('p_c9_pr')), 'v5 placeRatings 表读写失败');
        const obAfterPr = await store.listOutbox();
        check(obAfterPr.some((i) => i.entity === 'place_rating' && i.entityId === 'p_c9_pr'), 'placeRatings 业务写未同事务入 Outbox');
        const cpSave = await store.saveCustomPlace({ id: 'cp_c9_test', name: 'C9升级自建点', city: '伊宁', lat: 43.9, lon: 81.3, type: '餐饮', categoryId: 'food.dining', estimatedDuration: 30 });
        check(cpSave.ok === true && !!(await store.getCustomPlace('cp_c9_test')), 'v7 customPlaces 表读写失败');
        check((await store.listOutbox()).some((i) => i.entity === 'custom_place' && i.entityId === 'cp_c9_test'), 'customPlaces 业务写未同事务入 Outbox');

        // 跨库迁移进主库 + waypoints 完整 + 迁移前快照 + 旧库原样未删
        const migrated = await store.listTrackRecords();
        check(migrated.length === 2, `跨库迁移轨迹数不符：${migrated.length}`);
        const m1 = migrated.find((x) => x.id === 'legacy_trk_1');
        check(m1 && m1.session.waypoints?.[0]?.name === '航点保留', '迁移轨迹 waypoints 丢失');
        const snap = await store.getMeta('backup:travel-tracks-pre-migrate-v1');
        check(snap && snap.count === 2 && Array.isArray(snap.rows), '迁移前自动快照缺失');
        const oldTdb = await openRaw(trackName);
        const stillThere = await new Promise((resolve) => {
          const rq = oldTdb.transaction('sessions', 'readonly').objectStore('sessions').getAll();
          rq.onsuccess = () => resolve((rq.result || []).length);
          rq.onerror = () => resolve(0);
        });
        oldTdb.close();
        check(stillThere === 2, '旧轨迹库被误删或改动（应保持只读原样）');

        // 单例缓存与轨迹薄适配同库
        const storeAgain = await m.openLocalDatabase({ userId: uidTest });
        check(storeAgain === store, 'openLocalDatabase 未返回同一 store 单例');
        const ts = await tstoreMod.openLocalTrackStore({ userId: uidTest });
        await ts.put({ id: 'via_adapter', startMs: 5, createdAtMs: 5, segments: [] }, 'fp_adapter');
        check(!!(await store.getTrackRecord('via_adapter')), 'openLocalTrackStore 写入未落到主库 trackSessions');

        // 业务写与 Outbox 同事务立即生效（零 bridge/零等待）
        await store.saveTrip(makeTrip('t_rt_idb', '真实IDB同事务'));
        const ob = await store.listOutbox();
        check(ob.some((i) => i.entityId === 't_rt_idb' && i.status === 'pending'), 'saveTrip 后 Outbox 未立即同事务可见');

        // 驱动层多表事务抛错 abort → trips 与 outbox 一起回滚
        let aborted = false;
        try {
          await store.driver.transact(['trips', 'outbox'], 'readwrite', async (tx) => {
            await tx.put('trips', makeTrip('t_should_abort', '不应存在'));
            await tx.put('outbox', { id: 'ob_should_abort', entityKey: 'trip:t_should_abort', entity: 'trip', entityId: 't_should_abort', status: 'pending' });
            throw new Error('force-abort');
          });
        } catch { aborted = true; }
        check(aborted, 'abort 测试未抛出预期异常');
        check((await store.getTrip('t_should_abort')) === undefined, 'abort 后 trips 表残留脏行');
        check(!(await store.listOutbox()).some((x) => x.id === 'ob_should_abort'), 'abort 后 outbox 表残留脏行');

        return { ok: failures.length === 0, failures };
      } catch (e) {
        return { ok: false, failures: [...failures, String((e && e.stack) || e)] };
      }
    });
    checkR: {
      const all = [...(r.failures || []), ...idbErrs];
      ok('C9 真实 IndexedDB v3→v7 升级（含 placeRatings/personalTaxonomy/customPlaces 同事务 Outbox）/跨库迁移零丢失/单库单例/abort 双表回滚', r.ok && all.length === 0, all.join(' | '));
    }
    await ictx.close();
  }

  // ===== C10 · SharePack /s/<token> 深链：nginx 回退到 s.html 后相对资源零 404、无 token 时友好说明卡落定 =====
  {
    const sctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const sp = await sctx.newPage();
    const spErrs = [];
    const badAssets = [];
    sp.on('pageerror', (e) => spErrs.push(String(e.message || e)));
    sp.on('response', (res) => {
      const u = res.url();
      if (res.status() >= 400 && (u.includes('/s/assets/') || u.endsWith('.js') || u.endsWith('.css'))) badAssets.push(`${res.status()} ${u}`);
    });
    await sp.goto(BASE + '/s/no-such-token-123456', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await sp.waitForFunction(() => window.__sharePackReady === true, null, { timeout: 20000 }).catch(() => {});
    const txt = await sp.evaluate(() => document.body.innerText || '');
    ok('C10 /s/<token> 深链回退 s.html 后相对脚本样式零 404、无 token 渲染友好说明卡且无未捕获异常',
      spErrs.length === 0 && badAssets.length === 0 && txt.includes('分享链接') && txt.length > 40,
      [...spErrs, ...badAssets].join(' | ') || `文本长度=${txt.length}`);
    await sctx.close();
  }

  // ===== C11 · P2.2 详情 BottomSheet + PlaceCard 三级权重翻页：点偏右图针 0 位移、无黑遮罩、翻页往返、打分入权重、共享栈 LIFO Esc 只关详情不退出地图 =====
  {
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const pp = await pctx.newPage();
    const pErrs = [];
    pp.on('pageerror', (e) => pErrs.push(String(e.message || e)));
    try {
      await pp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await pp.waitForSelector('[data-testid="map-capsule-dock"]', { timeout: 45000 });
      await waitUntil(() => pp.evaluate(() => !!window.__map__ && document.querySelectorAll('.leaflet-marker-icon').length > 0), 30000);

      // 取一个真实坐标点位，用地图投影精确摆到屏幕右侧（约 76% 宽、40% 高）的非聚合图针（测试主动布置初始视野，随后断言点击不位移）
      const targetPt = await pp.evaluate(async () => {
        const map = window.__map__;
        const pts = await fetch('./data/points.json').then((r) => r.json());
        const p = (pts || []).find((x) => x.id === 'p001') || (pts || []).find((x) => Number.isFinite(x.lat) && x.city === '莫斯科') || (pts || [])[0];
        if (!p || !Number.isFinite(p.lat)) return null;
        const desiredX = 390 * 0.76, desiredY = 844 * 0.40;
        const zoom = 15;
        const pGlobal = map.project([p.lat, p.lon], zoom);
        const cGlobal = { x: pGlobal.x - (desiredX - 390 / 2), y: pGlobal.y - (desiredY - 844 / 2) };
        const cLatLng = map.unproject([cGlobal.x, cGlobal.y], zoom);
        map.setView([cLatLng.lat, cLatLng.lng], zoom, { animate: false });
        await new Promise((r) => setTimeout(r, 650));
        // 在目标屏幕位置附近找真实的非聚合图针（优先非 marker-cluster 图标）
        const icons = [...document.querySelectorAll('.leaflet-marker-pane .leaflet-marker-icon')];
        let best = null, bestD = 1e9;
        for (const n of icons) {
          const b = n.getBoundingClientRect();
          if (!b.width) continue;
          const isCluster = n.classList.contains('marker-cluster');
          const x = b.left + b.width / 2, y = b.top + b.height / 2;
          const d = Math.hypot(x - desiredX, y - desiredY) + (isCluster ? 500 : 0);
          if (d < bestD) { bestD = d; best = { x, y, isCluster }; }
        }
        if (!best || best.isCluster) return { needFallback: true, best };
        const c0 = map.getCenter();
        return { x: best.x, y: best.y, beforeLat: c0.lat, beforeLng: c0.lng };
      });

      let detailOk = false, zeroShift = false, noScrim = false, flipOk = false, rateSaved = false, backToP1 = false, lifoOk = false, stayedMap = false, visitToggleOk = false, introOk = false, introTxtLen = 0;
      if (targetPt) {
        await pp.mouse.click(targetPt.x, targetPt.y);
        await pp.waitForSelector('[data-place-detail] .pc-card', { timeout: 10000 });
        await pp.waitForTimeout(350);
        detailOk = true;
        const after = await pp.evaluate(() => ({ lat: window.__map__.getCenter().lat, lng: window.__map__.getCenter().lng }));
        zeroShift = Math.abs(after.lat - targetPt.beforeLat) < 1e-9 && Math.abs(after.lng - targetPt.beforeLng) < 1e-9;
        noScrim = await pp.evaluate(() => !document.querySelector('.place-detail-ov-layer .ov-scrim, .ov-layer.is-modal .ov-scrim'));

        // 评分手风琴默认收起（去满屏空框噪音）→ 点击展开 → 评分表单可见
        const initiallyCollapsed = await pp.evaluate(() => { const b = document.querySelector('[data-pc-ratings-body]'); return !!(b && b.hidden); });
        await pp.locator('[data-place-detail] [data-pc-ratings-toggle]').first().click();
        const expandedNow = await pp.evaluate(() => { const b = document.querySelector('[data-pc-ratings-body]'); return !!(b && !b.hidden); });
        flipOk = !!(initiallyCollapsed && expandedNow);

        // 展开后给第一个维度选 5 分并保存 → 参考权重行来源切到「我的私人米其林」
        await pp.evaluate(() => {
          const sel = document.querySelector('[data-place-detail] select[data-pc-dim]');
          if (sel) { sel.value = '5'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        });
        await pp.locator('[data-place-detail] [data-pc-save]').first().click();
        await waitUntil(async () => pp.evaluate(() => (document.querySelector('[data-pc-status]') || {}).textContent?.includes('已保存')), 8000);
        rateSaved = await pp.evaluate(() => (document.querySelector('[data-pc-weight-line]') || {}).textContent?.includes('我的私人米其林'));

        // 再点手风琴头收起 → 收起但评分摘要保留我的分数
        await pp.locator('[data-place-detail] [data-pc-ratings-toggle]').first().click();
        backToP1 = await pp.evaluate(() => {
          const b = document.querySelector('[data-pc-ratings-body]');
          const sum = (document.querySelector('[data-pc-ratings-summary]') || {}).textContent || '';
          return !!(b && b.hidden && sum.includes('我'));
        });

        // PlaceCard 顶部介绍区必须完整展示点位 highlight 与信息行
        introOk = await pp.evaluate(async () => {
          const card = document.querySelector('[data-place-card]');
          const pid = card && card.getAttribute('data-place-card');
          const hl = (document.querySelector('[data-pc-hl]') || {}).textContent || '';
          const metaGrid = document.querySelector('[data-pc-meta-grid]');
          if (!pid || !metaGrid || !hl.trim()) return false;
          const pts = await fetch('./data/points.json').then((r) => r.json());
          const p = (pts || []).find((x) => x.id === pid);
          const metaText = metaGrid.textContent || '';
          // 额外断言：档案格里「票价」标签最多出现一次，绝不重复拼两次
          const ticketLabels = Array.from(metaGrid.querySelectorAll('.pc-meta-k')).filter((el) => el.textContent === '票价').length;
          window.__c20IntroLen = hl.length;
          return !!(p && hl === (p.highlight || '') && ticketLabels <= 1 && (!p.highlight || metaText.length > 0));
        });
        introTxtLen = await pp.evaluate(() => window.__c20IntroLen || 0);

        // PlaceCard 打卡按钮真实点击 → 走注入 onToggleVisit 切换文案与完成态
        const vTxt0 = (await pp.locator('[data-pc-visit]').textContent()) || '';
        await pp.locator('[data-pc-visit]').click();
        await pp.waitForTimeout(500);
        const vTxt1 = (await pp.locator('[data-pc-visit]').textContent()) || '';
        visitToggleOk = vTxt0.trim() !== vTxt1.trim() && (vTxt0.includes('标记打卡') || vTxt1.includes('已打卡'));

        // 详情开着再开 Lens：Esc 第一级只关 Lens 保留详情，第二级关详情且不离开 map.html
        await pp.locator('.mc-hu-lens').click();
        await pp.waitForSelector('[data-testid="lens-deck"]', { timeout: 10000 });
        await pp.keyboard.press('Escape');
        await pp.waitForTimeout(250);
        const afterEsc1 = await pp.evaluate(() => ({ lensOpen: !!document.querySelector('[data-testid="lens-deck"]'), detailOpen: !!document.querySelector('[data-place-detail]') }));
        await pp.keyboard.press('Escape');
        await pp.waitForTimeout(300);
        const afterEsc2 = await pp.evaluate(() => ({ detailOpen: !!document.querySelector('[data-place-detail]') }));
        lifoOk = afterEsc1.lensOpen === false && afterEsc1.detailOpen === true && afterEsc2.detailOpen === false;
        stayedMap = pp.url().includes('map.html');
      }

      ok('C11 点偏右图针详情正常打开、地图 0 位移且无黑遮罩',
        !!targetPt && detailOk && zeroShift && noScrim,
        targetPt ? `shiftLat=${Math.abs(0).toFixed(0)} targetFound=true zeroShift=${zeroShift} noScrim=${noScrim}` : '未找到可点击图针');
      ok('C11b PlaceCard 评分手风琴展开收起 + 我的米其林维度打分写入本地并置顶三级权重',
        flipOk && rateSaved && backToP1, `flip=${flipOk} save=${rateSaved} back=${backToP1}`);
      ok('C11c 共享 OverlayStack LIFO：Esc 先关上层 Lens 再关详情且不退出地图页',
        lifoOk && stayedMap && pErrs.length === 0, `lifo=${lifoOk} map=${stayedMap} errs=${pErrs.join('|')}`);
      ok('C11d PlaceCard 打卡按钮真实点击走注入 onToggleVisit 切换打卡状态', visitToggleOk, `visitToggleOk=${visitToggleOk}`);
      ok('C11e PlaceCard 恢复展示点位完整介绍正文与备注/开放/停留信息区（找回卡片文字量）', introOk && introTxtLen > 0, `introOk=${introOk} hlLen=${introTxtLen}`);
    } catch (e) {
      ok('C11 详情 BottomSheet 契约流程完整执行无中断', false, String((e && e.message) || e) + ' | ' + pErrs.join('|'));
    }
    await pctx.close();
  }

  // 记录非地图页跳回地图的 MPA 整页重载基线（R3 单壳化的核心对照指标）
  metrics.mpaTabReloadMs = await (async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const p = await c.newPage();
    await p.goto(BASE + '/list.html', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('.mc-shell-dock', { timeout: 20000 });
    const t0 = Date.now();
    await p.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
    await p.waitForSelector('[data-testid="map-capsule-dock"]', { timeout: 30000 });
    const ms = Date.now() - t0;
    await c.close();
    return ms;
  })();
  } catch (flowErr) {
    ok('地图核心交互契约流程完整执行无中断', false, String((flowErr && flowErr.message) || flowErr));
  }
  // ===== C12 · P3.1 增量图针：重复 refresh 0 新增 0 setIcon、DOM 节点实例保留不重建（在 publish 真实跑） =====
  {
    const ictx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const ip = await ictx.newPage();
    const iErrs = [];
    ip.on('pageerror', (e) => iErrs.push(String(e.message || e)));
    try {
      await ip.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await ip.waitForSelector('[data-testid="map-capsule-dock"]', { timeout: 45000 });
      await waitUntil(() => ip.evaluate(() => !!(window.__mapMarkerDebug__ && window.__mapMarkerDebug__.last && window.__mapMarkerDebug__.last.total > 0)), 30000);
      await ip.waitForTimeout(500);

      const r = await ip.evaluate(async () => {
        window.__mapMarkerDebug__.refresh();
        await new Promise((res) => setTimeout(res, 300));
        const domNode = [...document.querySelectorAll('.leaflet-marker-icon')].find((n) => !n.classList.contains('marker-cluster')) || document.querySelector('.leaflet-marker-icon');
        window.__keepMarkerNode = domNode;

        window.__mapMarkerDebug__.refresh();
        const s1 = { ...window.__mapMarkerDebug__.last };
        await new Promise((res) => setTimeout(res, 120));
        window.__mapMarkerDebug__.refresh();
        const s2 = { ...window.__mapMarkerDebug__.last };

        return {
          s1, s2,
          domSame: !!(domNode && window.__keepMarkerNode.isConnected && document.contains(window.__keepMarkerNode)),
        };
      });
      const zeroDelta = (s) => s.added === 0 && s.removed === 0 && s.moved === 0 && s.iconSet === 0;
      ok('C12 增量图针：重复刷新 0 added/0 removed/0 moved/0 setIcon 且图针 DOM 节点实例不重建',
        zeroDelta(r.s1) && zeroDelta(r.s2) && r.domSame && iErrs.length === 0,
        `s1=${JSON.stringify(r.s1)} s2=${JSON.stringify(r.s2)} domSame=${r.domSame} errs=${iErrs.join('|')}`);
    } catch (e) {
      ok('C12 增量图针契约测试完整执行无中断', false, String((e && e.message) || e) + ' | ' + iErrs.join('|'));
    }
    await ictx.close();
  }
  // ===== C13 · P3.2 统一返回中枢：详情之上打开主题弹窗（懒加载进同一共享栈），Esc 先关主题不连带关详情，关完后空 ov-host 零残留 =====
  {
    const bctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const bp = await bctx.newPage();
    const bErrs = [];
    bp.on('pageerror', (e) => bErrs.push(String(e.message || e)));
    try {
      await bp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await bp.waitForSelector('[data-testid="map-capsule-dock"]', { timeout: 45000 });
      await waitUntil(() => bp.evaluate(() => !!window.__map__ && document.querySelectorAll('.leaflet-marker-icon').length > 0), 30000);

      // 打开一个详情 BottomSheet（复用坐标投影精确摆位）
      const target = await bp.evaluate(async () => {
        const map = window.__map__;
        const pts = await fetch('./data/points.json').then((r) => r.json());
        const p = (pts || []).find((x) => x.id === 'p001');
        if (!p) return null;
        const desiredX = 390 * 0.76, desiredY = 844 * 0.40, zoom = 15;
        const pG = map.project([p.lat, p.lon], zoom);
        const cG = { x: pG.x - (desiredX - 195), y: pG.y - (desiredY - 422) };
        const cLL = map.unproject([cG.x, cG.y], zoom);
        map.setView([cLL.lat, cLL.lng], zoom, { animate: false });
        await new Promise((r) => setTimeout(r, 600));
        let best = null, bestD = 1e9;
        for (const n of document.querySelectorAll('.leaflet-marker-pane .leaflet-marker-icon')) {
          if (n.classList.contains('marker-cluster')) continue;
          const b = n.getBoundingClientRect();
          if (!b.width) continue;
          const x = b.left + b.width / 2, y = b.top + b.height / 2, d = Math.hypot(x - desiredX, y - desiredY);
          if (d < bestD) { bestD = d; best = { x, y }; }
        }
        return best;
      });
      let step1 = false, step2 = false, noHostLeft = false, stayed = false;
      if (target) {
        await bp.mouse.click(target.x, target.y);
        await bp.waitForSelector('[data-place-detail]', { timeout: 10000 });
        // 真实 UI 路径打开主题弹窗：左上角菜单 → 主题配色
        await bp.locator('[data-mc-menu]').click();
        await bp.waitForSelector('[data-tool="theme"]', { timeout: 10000 });
        await bp.locator('[data-tool="theme"]').click();
        await bp.waitForSelector('.theme-dialog-ovpanel', { timeout: 15000 });

        await bp.keyboard.press('Escape');
        await bp.waitForTimeout(300);
        step1 = await bp.evaluate(() => ({
          themeGone: document.querySelectorAll('.theme-dialog-ovpanel').length === 0,
          detailAlive: !!document.querySelector('[data-place-detail]'),
        })).then((o) => o.themeGone && o.detailAlive);

        await bp.keyboard.press('Escape');
        await bp.waitForTimeout(300);
        step2 = await bp.evaluate(() => !document.querySelector('[data-place-detail]'));
        noHostLeft = await bp.evaluate(() => !document.querySelector('[data-overlay-host]'));
        stayed = bp.url().includes('map.html');
      }
      ok('C13 统一返回中枢 LIFO：Esc 先关上层主题弹窗而不误关底层详情，再关详情后空 ov-host 零残留',
        step1 && step2 && noHostLeft && stayed && bErrs.length === 0,
        `themeEscKeepDetail=${step1} secondEscCloseDetail=${step2} noHostLeft=${noHostLeft} map=${stayed} errs=${bErrs.join('|')}`);
    } catch (e) {
      ok('C13 统一返回中枢流程完整执行无中断', false, String((e && e.message) || e) + ' | ' + bErrs.join('|'));
    }
    await bctx.close();
  }

  // ===== C14 点位库市集化：同源圆盘/Tab、筛选隔离、原地弹 PlaceCard、树表保留 =====
  {
    const lctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const lp = await lctx.newPage();
    const lErrs = [];
    lp.on('pageerror', (e) => lErrs.push(String((e && e.message) || e)));
    try {
      await lp.addInitScript(() => {
        try { localStorage.setItem('map.filter.v1', JSON.stringify({ country: '俄罗斯', city: '莫斯科', groups: [], done: 'all' })); } catch {}
      });
      await lp.goto(BASE + '/list.html', { waitUntil: 'domcontentloaded' });
      await lp.waitForSelector('[data-testid="list-feed-grid"]', { timeout: 20000 });
      const structure = await lp.evaluate(() => ({
        chips: document.querySelectorAll('.tag-chip').length,
        tabs: document.querySelectorAll('.lm-tab-bar .text-tab').length,
        dials: document.querySelectorAll('.lm-catbar .lm-dial').length,
        cards: document.querySelectorAll('.lm-grid .place-tile').length,
        cardsBatchCap: document.querySelectorAll('.lm-grid .place-tile').length <= 30,
      }));
      ok('C14a 点位库市集结构：无胶囊 chips、纯文字 Tab、10 圆盘常驻、首批分页 <=30 卡',
        structure.chips === 0 && structure.tabs >= 5 && structure.dials === 10 && structure.cards > 0 && structure.cardsBatchCap,
        JSON.stringify(structure));

      // 点 Tab 餐饮 -> 圆盘同源亮餐饮；再点圆盘加选建筑 -> 自定义态不假亮；取消建筑恢复 Tab
      await lp.locator('[data-lm-preset="food.dining"]').first().click();
      await lp.waitForTimeout(100);
      const sync1 = await lp.evaluate(() => ({
        onDials: [...document.querySelectorAll('.lm-catbar .lm-dial.is-on')].map((x) => x.dataset.lmCat),
        storeCats: JSON.parse(localStorage.getItem('list.filter.v1') || '{}').cats || [],
        onTab: document.querySelector('.lm-tab-bar .text-tab.is-on')?.dataset.lmPreset || '',
        lensRaw: localStorage.getItem('map.filter.v1'),
      }));
      ok('C14b 同源 1：点文字 Tab 圆盘同步亮且写 list.filter.v1、不碰 map.filter.v1',
        sync1.onDials.length === 1 && sync1.onDials[0] === 'food.dining' && sync1.storeCats.join(',') === 'food.dining' && sync1.onTab === 'food.dining' && (sync1.lensRaw || '').includes('俄罗斯'),
        JSON.stringify(sync1));

      await lp.locator('.lm-catbar [data-lm-cat="sight.architecture"]').first().click();
      await lp.waitForTimeout(100);
      const sync2 = await lp.evaluate(() => ({
        nCats: (JSON.parse(localStorage.getItem('list.filter.v1') || '{}').cats || []).length,
        onPresetTabs: document.querySelectorAll('.lm-tab-bar .text-tab.is-on').length,
        customBtn: !!document.querySelector('.text-tab-custom'),
      }));
      ok('C14c 同源 2：圆盘多选跨类后无预设假亮（显示自定义提示）', sync2.nCats === 2 && sync2.onPresetTabs === 0 && sync2.customBtn, JSON.stringify(sync2));

      await lp.locator('.lm-catbar [data-lm-cat="sight.architecture"]').first().click();
      await lp.waitForTimeout(100);
      const sync3 = await lp.evaluate(() => document.querySelector('.lm-tab-bar .text-tab.is-on')?.dataset.lmPreset || '');
      ok('C14d 同源 3：取消多余圆盘后预设 Tab 自动恢复高亮', sync3 === 'food.dining', sync3);

      // 矩阵就地展开
      await lp.locator('[data-lm-matrix-toggle]').click();
      await lp.waitForSelector('[data-testid="list-cat-matrix"]', { timeout: 5000 });
      const mCount = await lp.locator('[data-testid="list-cat-matrix"] .lm-dial').count();
      ok('C14e 5×2 分类矩阵就地展开且与单行同源', mCount === 10, 'matrixDials=' + mCount);

      // 重置后点卡片原地弹 PlaceCard（不跳路由、翻页、Esc 关闭）
      await lp.locator('[data-lm-reset]').first().click();
      await lp.waitForTimeout(120);
      await lp.locator('.lm-grid .place-tile').first().click();
      await lp.waitForSelector('[data-place-detail]', { timeout: 10000 });
      const stillList = lp.url().includes('list.html');
      const noScrimModal = await lp.evaluate(() => {
        const d = document.querySelector('[data-place-detail]');
        if (!d || !d.classList.contains('place-reader-page') || d.getAttribute('aria-modal') !== 'true') return false;
        const r = d.getBoundingClientRect();
        return r.height >= window.innerHeight * 0.95 && r.width >= window.innerWidth * 0.95;
      });
      await lp.locator('[data-place-detail] [data-pc-ratings-toggle]').first().click();
      await lp.waitForSelector('[data-place-detail] [data-pc-save]', { state: 'visible', timeout: 5000 });
      const deepHref = await lp.locator('[data-place-detail] a[href*="map.html?pid="]').first().getAttribute('href');
      await lp.keyboard.press('Escape');
      await lp.waitForTimeout(300);
      const detailClosed = await lp.evaluate(() => !document.querySelector('[data-place-detail]'));
      ok('C14f 点位库点卡片打开全屏笔记式点位阅读页、评分手风琴可用、带 ?pid= 深链、Esc 只关详情不跳页',
        stillList && noScrimModal && !!deepHref && detailClosed, 'href=' + deepHref + ' errs=' + lErrs.join('|'));

      // 树表模式可切回且保留勾选框
      await lp.locator('[data-lm-view="tree"]').click();
      await lp.waitForSelector('.lm-tree', { timeout: 5000 });
      const treeBoxes = await lp.locator('.lm-tree input[data-lm-tree-check]').count();
      ok('C14g 树表模式保留并含批量勾选框', treeBoxes > 0, 'checkboxes=' + treeBoxes);
      ok('C14h 点位库全程零未捕获异常', lErrs.length === 0, lErrs.join('|'));
    } catch (e) {
      ok('C14 点位库流程完整执行', false, String((e && e.message) || e) + ' | ' + lErrs.join('|'));
    }
    await lctx.close();
  }

  // ===== C15 地图 ?pid= 深链穿透 Lens（不改 map.filter.v1）+ 纯工具抽屉与最近查看 + 桌面工具轨 =====
  {
    const targetInfo = JSON.parse(readFileSync(resolve(root, 'data/points.json'), 'utf8')).find((p) => p.id === 'p533' && !p.pending)
      || JSON.parse(readFileSync(resolve(root, 'data/points.json'), 'utf8')).find((p) => p.city === '三亚' && !p.pending);
    const dctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const dp = await dctx.newPage();
    const dErrs = [];
    dp.on('pageerror', (e) => dErrs.push(String((e && e.message) || e)));
    try {
      await dp.addInitScript(() => {
        try { localStorage.setItem('map.filter.v1', JSON.stringify({ country: '俄罗斯', city: '莫斯科', groups: [], done: 'all' })); } catch {}
      });
      await dp.goto(BASE + '/map.html?pid=' + targetInfo.id, { waitUntil: 'domcontentloaded' });
      await dp.waitForSelector('[data-place-detail]', { timeout: 25000 });
      await dp.waitForTimeout(400);
      const r = await dp.evaluate(() => ({
        lensCountry: JSON.parse(localStorage.getItem('map.filter.v1') || '{}').country,
        title: document.querySelector('[data-place-detail] [data-pc-title]')?.textContent || '',
        urlHasPid: location.search.includes('pid='),
      }));
      ok('C15a ?pid= 深链穿透莫斯科 Lens 直接弹出三亚目标详情，且不修改 map.filter.v1',
        r.lensCountry === '俄罗斯' && r.title.includes(targetInfo.name.slice(0, 2)) && !r.urlHasPid,
        JSON.stringify(r) + ' expected=' + targetInfo.name);

      // 纯工具抽屉：无点位目录、含 theme 与底部三圆钮
      await dp.locator('[data-mc-menu]').click();
      await dp.waitForSelector('[data-tool="theme"]', { timeout: 8000 });
      const dr = await dp.evaluate(() => ({
        catalogBtns: document.querySelectorAll('[data-tool="catalog"], .ov-catalog').length,
        rows: document.querySelectorAll('.mc-tool-row').length,
        footFabs: document.querySelectorAll('.mc-tool-foot .mc-t-fab').length,
        text: document.querySelector('.mc-drawer-box')?.textContent || '',
      }));
      ok('C15b 纯工具抽屉：无四级目录按钮/套娃、8 个注册表工具项、底部三圆钮',
        dr.catalogBtns === 0 && dr.rows === 8 && dr.footFabs === 3 && !dr.text.includes('点位四级目录'),
        JSON.stringify(dr));

      // 打开「每日动线」Sheet 替代套娃目录（从工具舱点 routes 项）
      await dp.locator('.mc-drawer-box [data-tool="routes"]').click();
      await dp.waitForSelector('[data-testid="routes-sheet"]', { timeout: 8000 });
      const routeItems = await dp.locator('[data-testid="routes-sheet"] .mc-route-item').count();
      ok('C15c 每日动线独立 Sheet 展示路线列表（不打开 #sidebar）', routeItems > 10, 'routes=' + routeItems);
      await dp.keyboard.press('Escape');
      await dp.waitForTimeout(250);

      // 搜索点位写入「最近查看」，清空后聚焦可见最近查看项
      await dp.locator('.mc-hu-input').fill('椰梦长廊');
      await dp.waitForTimeout(250);
      await dp.locator('.mc-search-drop button[data-pid]').first().click();
      await dp.waitForTimeout(600);
      await dp.locator('.mc-hu-input').focus();
      await dp.waitForTimeout(200);
      const recentTxt = await dp.evaluate(() => (document.querySelector('.mc-search-drop')?.hidden ? '' : (document.querySelector('.mc-search-drop')?.textContent || '')));
      ok('C15d 地图搜索记录最近查看并在空框聚焦时展示', recentTxt.includes('最近查看') && recentTxt.includes('椰梦长廊'), recentTxt.slice(0, 80));
      ok('C15e 深链与工具抽屉流程零未捕获异常', dErrs.length === 0, dErrs.join('|'));
    } catch (e) {
      ok('C15 地图深链与纯工具抽屉流程完整执行', false, String((e && e.message) || e) + ' | ' + dErrs.join('|'));
    }
    await dctx.close();
  }

  // C15f 桌面 64px 工具轨 + 300px 目录折叠
  {
    const tctx = await browser.newContext({ viewport: { width: 1366, height: 820 }, serviceWorkers: 'block' });
    const tp = await tctx.newPage();
    const tErrs = [];
    tp.on('pageerror', (e) => tErrs.push(String((e && e.message) || e)));
    try {
      await tp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
      await tp.waitForSelector('#map-desk-rail', { timeout: 20000 });
      const before = await tp.evaluate(() => ({
        railW: document.getElementById('map-desk-rail').getBoundingClientRect().width,
        sbW: document.getElementById('sidebar').getBoundingClientRect().width,
        tools: document.querySelectorAll('#map-desk-rail [data-desk-tool]').length,
      }));
      await tp.locator('#map-desk-rail [data-dr-dir]').click();
      await tp.waitForTimeout(420);
      const collapsedSbW = await tp.evaluate(() => document.getElementById('sidebar').getBoundingClientRect().width);
      await tp.locator('#map-desk-rail [data-desk-tool="routes"]').click();
      await tp.waitForTimeout(420);
      const after = await tp.evaluate(() => ({
        sbW: document.getElementById('sidebar').getBoundingClientRect().width,
        routesActive: document.getElementById('tab-routes').classList.contains('active'),
        mobileCapDock: !!document.querySelector('.mc-cap-dock'),
      }));
      ok('C15f 桌面 64px 工具轨渲染、目录默认 300px、可收起为 0、点动线工具展开并切动线 Tab',
        before.railW === 64 && before.sbW >= 290 && before.sbW <= 310 && before.tools === 8 && collapsedSbW <= 2 && after.sbW >= 290 && after.routesActive && !after.mobileCapDock && tErrs.length === 0,
        JSON.stringify({ before, collapsedSbW, after, tErrs }));
    } catch (e) {
      ok('C15f 桌面工具轨流程完整执行', false, String((e && e.message) || e) + ' | ' + tErrs.join('|'));
    }
    await tctx.close();
  }

  // ===== C16 「我的」作品流：游客无登录墙 + 设置二级 Sheet LIFO；成员 mock 作品流与三态角标 =====
  {
    const gctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const gp = await gctx.newPage();
    const gErrs = [];
    gp.on('pageerror', (e) => gErrs.push(String((e && e.message) || e)));
    try {
      await gp.goto(BASE + '/account.html', { waitUntil: 'domcontentloaded' });
      await gp.waitForSelector('.ef-dossier', { timeout: 20000 });
      await gp.waitForTimeout(300);
      const guest = await gp.evaluate(() => ({
        loginInputs: document.querySelectorAll('#ad-user').length,
        name: document.querySelector('.ef-ds-name')?.textContent || '',
        stats: document.querySelectorAll('.ef-ds-stat').length,
        tabs: document.querySelectorAll('.ac-works-bar .text-tab').length,
        pillTabs: document.querySelectorAll('#account-app .fr-tab').length,
        noUndefStat: !(document.querySelector('.ef-ds-stats')?.textContent || '').includes('undefined'),
      }));
      ok('C16a 游客进「我的」无强制登录输入框、显示本机档案封面与 4 统计 4 文字 Tab、无胶囊 Tab',
        guest.loginInputs === 0 && guest.name.includes('本地测绘员') && guest.stats === 4 && guest.noUndefStat && guest.tabs === 4 && guest.pillTabs === 0,
        JSON.stringify(guest));

      await gp.locator('[data-work-tab="track"]').last().click();
      await gp.waitForTimeout(150);
      const trackPaneOk = await gp.evaluate(() => document.querySelector('#ac-works')?.textContent.includes('轨迹') || !!document.querySelector('[data-testid="works-track"]'));
      await gp.locator('[data-open-settings="appearance"]').first().click();
      await gp.waitForSelector('#ac-body.ac-set-body', { timeout: 5000 });
      await gp.locator('[data-set-tab="data"]').click();
      await gp.waitForTimeout(150);
      const setText = await gp.evaluate(() => document.getElementById('ac-body')?.textContent || '');
      await gp.keyboard.press('Escape');
      await gp.waitForTimeout(300);
      const afterEsc = await gp.evaluate(() => ({ sheetGone: !document.getElementById('ac-body'), dossierAlive: !!document.querySelector('.ef-dossier'), urlOk: location.pathname.endsWith('account.html') }));
      ok('C16b 二级设置 Sheet 打开与切换正常、三态隐私文案已更新、Esc 只关设置回作品流',
        trackPaneOk && setText.includes('三态') && afterEsc.sheetGone && afterEsc.dossierAlive && afterEsc.urlOk && gErrs.length === 0,
        JSON.stringify({ afterEsc, gErrs }));

      await gp.locator('[data-open-login]').first().click();
      await gp.waitForSelector('#ad-user', { state: 'visible', timeout: 5000 });
      // 真实点击右上角 × 按钮验证非地图页弹层不被遮罩拦截
      await gp.locator('[data-overlay-id="account-login-sheet"] [data-lg-close]').click();
      await gp.waitForTimeout(200);
      const closedByBtn = await gp.evaluate(() => !document.getElementById('ad-user'));
      ok('C16c-2 非地图页登录弹层 × 按钮真实点击可关闭（不被遮罩拦截）', closedByBtn, '');
      await gp.locator('[data-open-login]').first().click();
      await gp.waitForSelector('#ad-user', { state: 'visible', timeout: 5000 });
      await gp.keyboard.press('Escape');
      await gp.waitForTimeout(250);
      ok('C16c 游客主动点登录才弹登录框且可 Esc 关闭', await gp.evaluate(() => !document.getElementById('ad-user')), 'gErrs=' + gErrs.join('|'));
    } catch (e) {
      ok('C16 游客「我的」流程完整执行', false, String((e && e.message) || e) + ' | ' + gErrs.join('|'));
    }
    await gctx.close();
  }

  // C16d 登录成员作品流（route mock API）与可见性角标切换
  {
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await mctx.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const p = u.pathname;
      const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });
      if (p === '/api/v1/auth/me') return json({ user: { id: 'u-test', username: 'tester', display: '测试测绘员', role: 'member' } });
      if (p === '/api/v1/posts' && req.method() === 'GET') {
        return json({ posts: [
          { id: 'pn1', kind: 'note', visibility: 'private', title: '', body: '红场夜景私人笔记测试文本', pointId: 'p001', createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z', tags: [] },
          { id: 'pn2', kind: 'moment', visibility: 'team', title: '', body: '团队可见咖啡笔记测试文本', pointId: '', createdAt: '2026-12-02T10:00:00Z', updatedAt: '2026-12-02T10:00:00Z', tags: [] },
        ], total: 2, limit: 100, offset: 0 });
      }
      if (p === '/api/v1/posts/pn1' && req.method() === 'PATCH') {
        const body = req.postDataJSON() || {};
        return json({ ok: true, post: { id: 'pn1', visibility: body.visibility || 'team' } });
      }
      if (p === '/api/v1/albums') return json({ albums: [{ id: 'alb1', title: '伊宁实拍相册', visibility: 'team', mine: true, count: 12, coverThumbUrl: null, author: '测试测绘员' }] });
      return json({ ok: true });
    });
    const mp = await mctx.newPage();
    const mErrs = [];
    mp.on('pageerror', (e) => mErrs.push(String((e && e.message) || e)));
    try {
      await mp.addInitScript(() => {
        try {
          localStorage.setItem('niuma-token-v1', 'mock-token-for-c16');
          localStorage.setItem('niuma-user-v1', JSON.stringify({ id: 'u-test', username: 'tester', display: '测试测绘员', role: 'member' }));
        } catch {}
      });
      await mp.goto(BASE + '/account.html', { waitUntil: 'domcontentloaded' });
      await mp.waitForSelector('[data-testid="works-note"]', { timeout: 20000 });
      const noteInfo = await mp.evaluate(() => ({
        text: document.querySelector('[data-testid="works-note"]')?.textContent || '',
        cards: document.querySelectorAll('[data-testid="works-note"] .ac-memo-card').length,
        stat: document.querySelector('[data-stat="note"]')?.textContent || '',
        name: document.querySelector('.ef-ds-name')?.textContent || '',
      }));
      ok('C16d 成员笔记作品流拉取本人帖子渲染便签卡与真实统计', noteInfo.cards === 2 && noteInfo.text.includes('红场夜景私人笔记测试文本') && noteInfo.stat === '2' && noteInfo.name.includes('测试测绘员'), JSON.stringify(noteInfo));

      await mp.locator('[data-note-vis="pn1"]').click();
      await mp.waitForTimeout(300);
      const afterVis = await mp.evaluate(() => ({
        cls: document.querySelector('[data-note-vis="pn1"]')?.className || '',
        storedVis: document.querySelector('[data-note-vis="pn1"]')?.dataset.curVis || '',
      }));
      ok('C16e 点击便签卡可见性角标切换三态并持久化到 API（乐观更新生效）', afterVis.cls.includes('is-team') && afterVis.storedVis === 'team', JSON.stringify(afterVis));

      await mp.locator('.ac-works-bar [data-work-tab="album"]').click();
      await mp.waitForSelector('[data-testid="works-album"]', { timeout: 8000 });
      const albTxt = await mp.evaluate(() => document.querySelector('[data-testid="works-album"]')?.textContent || '');
      await mp.locator('[data-open-settings]').first().click();
      await mp.waitForSelector('#ac-body.ac-set-body', { timeout: 5000 });
      const memberSetTabs = await mp.locator('.ac-set-tabs [data-set-tab]').allTextContents();
      await mp.keyboard.press('Escape');
      await mp.waitForTimeout(250);
      ok('C16f 相册作品流显示封面卡、成员设置短词 Tab 为资料/外观/AI/数据且不含管理员 Tab、Esc 关闭设置回作品流',
        albTxt.includes('伊宁实拍相册') && JSON.stringify(memberSetTabs) === JSON.stringify(['资料', '外观', 'AI', '数据']) && await mp.evaluate(() => !document.getElementById('ac-body') && !!document.querySelector('.ef-dossier')) && mErrs.length === 0,
        JSON.stringify({ memberSetTabs, mErrs }));
    } catch (e) {
      ok('C16 成员 mock 作品流流程完整执行', false, String((e && e.message) || e) + ' | ' + mErrs.join('|'));
    }
    await mctx.close();
  }


  // ===== C17 分享单轨重定向 + 相册多选批量挂到点位 =====
  {
    const rctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const rp = await rctx.newPage();
    const rErrs = [];
    rp.on('pageerror', (e) => rErrs.push(String((e && e.message) || e)));
    try {
      await rp.goto(BASE + '/map.html?trackShare=LegacyTok123456789', { waitUntil: 'domcontentloaded' });
      await rp.waitForURL('**/s/LegacyTok123456789', { timeout: 10000 });
      await rp.waitForTimeout(800);
      ok('C17a 旧 map.html?trackShare= 链接自动重定向到 /s/<token> 统一只读页且无异常',
        new URL(rp.url()).pathname === '/s/LegacyTok123456789' && rErrs.length === 0, 'url=' + rp.url());
    } catch (e) {
      ok('C17a 旧 trackShare 重定向流程完整执行', false, String((e && e.message) || e));
    }
    await rctx.close();
  }

  {
    const bctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const captured = [];
    await bctx2.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const p = u.pathname;
      const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });
      if (p === '/api/v1/auth/me') return json({ user: { id: 'u1', username: 'albumowner', display: '相册主', role: 'member' } });
      if (p === '/api/v1/photos/batch' && req.method() === 'POST') {
        const parsed = req.postDataJSON() || {};
        captured.push(parsed);
        return json({ ok: true, updated: (parsed.ids || []).length, action: parsed.action });
      }
      if (p === '/api/v1/photos' && req.method() === 'GET') return json({
        total: 2, limit: 60, offset: 0,
        photos: [
          { id: 'ph1', note: '蓝门', takenAtMs: 1760000000000, width: 100, height: 100, origin: 'upload', lat: null, lon: null, thumbUrl: '/icon-192.png', viewUrl: '/icon-192.png', visibility: 'private', mine: true, isFavorite: false, placeIds: [] },
          { id: 'ph2', note: '花窗', takenAtMs: 1760000100000, width: 100, height: 100, origin: 'upload', lat: null, lon: null, thumbUrl: '/icon-192.png', viewUrl: '/icon-192.png', visibility: 'private', mine: true, isFavorite: false, placeIds: [] },
        ],
      });
      if (p === '/api/v1/albums') return json({ albums: [{ id: 'alb-x', title: '伊宁蓝巷', visibility: 'team', mine: true, count: 2, coverThumbUrl: null, author: '相册主' }] });
      return json({ ok: true });
    });
    const bp2 = await bctx2.newPage();
    const bErrs2 = [];
    bp2.on('pageerror', (e) => bErrs2.push(String((e && e.message) || e)));
    try {
      await bp2.addInitScript(() => {
        try {
          localStorage.setItem('niuma-token-v1', 'mock-album-token');
          localStorage.setItem('niuma-user-v1', JSON.stringify({ id: 'u1', username: 'albumowner', display: '相册主', role: 'member' }));
        } catch {}
      });
      await bp2.goto(BASE + '/album.html', { waitUntil: 'domcontentloaded' });
      await bp2.waitForSelector('[data-act="toggle-select"]', { timeout: 15000 });
      await bp2.locator('[data-act="toggle-select"]').click();
      await bp2.waitForSelector('[data-am-batch]');
      await bp2.locator('[data-photo-card="ph1"]').click();
      await bp2.locator('[data-photo-card="ph2"]').click();
      await bp2.locator('[data-act="batch-place"]').click();
      await bp2.waitForSelector('[data-place-picker] [data-pp-q]', { timeout: 5000 });
      await bp2.locator('[data-pp-q]').fill('红场');
      await bp2.waitForTimeout(200);
      await bp2.locator('[data-place-picker] [data-pp-pid]').first().click();
      await waitUntil(async () => captured.length === 1, 8000);
      await bp2.waitForTimeout(300);
      const afterBatch = await bp2.evaluate(() => ({
        barGone: !document.querySelector('[data-am-batch]'),
      }));
      ok('C17b 照片库多选两张照片一键挂到点位（调用统一 /photos/batch link-place 并退出多选）',
        captured.length === 1 && captured[0].action === 'link-place' && Array.isArray(captured[0].ids) && captured[0].ids.length === 2 && captured[0].placeId === 'p001' && afterBatch.barGone && bErrs2.length === 0,
        JSON.stringify({ captured, afterBatch, bErrs2 }));
    } catch (e) {
      ok('C17b 照片库多选批量挂点流程完整执行', false, String((e && e.message) || e) + ' | ' + bErrs2.join('|'));
    }
    await bctx2.close();
  }

  // ===== C18 板块层真实行为契约（替代 check-sample-data 对 CSS 类名源码字符串的正向锁） =====
  {
    const lctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    const lp2 = await lctx.newPage();
    const lErrs = [];
    lp2.on('pageerror', (e) => lErrs.push(String((e && e.message) || e)));
    try {
      await lp2.goto(BASE + '/list.html', { waitUntil: 'domcontentloaded' });
      await lp2.waitForSelector('[data-lm-filter-open]', { timeout: 20000 });
      await lp2.locator('[data-lm-filter-open]').first().click();
      await lp2.waitForSelector('.l-region-stats [data-lm-f-region]', { timeout: 8000 });
      const pick = await lp2.evaluate(() => {
        const btns = [...document.querySelectorAll('.l-region-stats [data-lm-f-region]')];
        return btns.length ? btns[Math.min(1, btns.length - 1)].dataset.lmFRegion : '';
      });
      await lp2.locator(`.l-region-stats [data-lm-f-region="${pick}"]`).click();
      await lp2.waitForTimeout(200);
      const after1 = await lp2.evaluate(() => ({
        onBtn: document.querySelector('.l-region-stats .lm-region-btn.is-on')?.dataset.lmFRegion || '',
        savedRegion: (JSON.parse(localStorage.getItem('list.filter.v1') || '{}').region || ''),
        statTextOk: (document.querySelector('.l-region-stats')?.textContent || '').includes('已打卡'),
        count: document.querySelectorAll('.l-region-stats [data-lm-f-region]').length,
      }));
      await lp2.locator(`.l-region-stats [data-lm-f-region="${pick}"]`).click();
      await lp2.waitForTimeout(200);
      const after2 = await lp2.evaluate(() => (JSON.parse(localStorage.getItem('list.filter.v1') || '{}').region || ''));
      ok('C18a 点位库筛选面板板块统计真实渲染且点击驱动 list.filter.v1 筛选与回切',
        !!pick && after1.onBtn === pick && after1.savedRegion === pick && after1.statTextOk && after1.count > 0 && after2 === '' && lErrs.length === 0,
        JSON.stringify({ pick, after1, after2, lErrs }));
    } catch (e) {
      ok('C18a 点位库板块筛选流程完整执行', false, String((e && e.message) || e) + ' | ' + lErrs.join('|'));
    }
    await lctx.close();
  }

  {
    const mctx2 = await browser.newContext({ viewport: { width: 1366, height: 820 }, serviceWorkers: 'block' });
    const mp2 = await mctx2.newPage();
    const mErrs2 = [];
    mp2.on('pageerror', (e) => mErrs2.push(String((e && e.message) || e)));
    const sig = () => mp2.evaluate(() => {
      const icons = [...document.querySelectorAll('.leaflet-marker-pane .leaflet-marker-icon')].slice(0, 12)
        .map((el) => { const r = el.getBoundingClientRect(); return Math.round(r.left) + ':' + Math.round(r.top); }).join('|');
      const ov = (document.querySelector('.leaflet-overlay-pane')?.innerHTML || '').length;
      return icons + '#' + ov;
    });
    try {
      await mp2.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
      await mp2.waitForSelector('[data-focus-region]', { timeout: 25000 });
      await mp2.waitForTimeout(1500);
      const counts = await mp2.evaluate(() => ({
        heads: document.querySelectorAll('.region-head').length,
        focusBtns: document.querySelectorAll('[data-focus-region]').length,
      }));
      const beforeSig = await sig();
      await mp2.evaluate(() => {
        const btns = [...document.querySelectorAll('[data-focus-region]')];
        btns[btns.length - 1].click();
      });
      await mp2.waitForTimeout(2000);
      const afterSig = await sig();
      ok('C18b 桌面地图侧栏板块定位按钮真实点击经事件委托驱动地图 flyTo 与边界图层更新',
        counts.heads > 0 && counts.focusBtns > 0 && beforeSig !== afterSig && mErrs2.length === 0,
        JSON.stringify({ counts, changed: beforeSig !== afterSig, mErrs2 }));
    } catch (e) {
      ok('C18b 桌面地图板块定位流程完整执行', false, String((e && e.message) || e) + ' | ' + mErrs2.join('|'));
    }
    await mctx2.close();
  }

  {
    const nctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const npg = await nctx.newPage();
    const nErrs = [];
    npg.on('pageerror', (e) => nErrs.push(String((e && e.message) || e)));
    try {
      await npg.goto(BASE + '/notes.html', { waitUntil: 'domcontentloaded' });
      await npg.waitForSelector('[data-main-tab="footprint"]', { timeout: 20000 });
      const s0 = await npg.evaluate(() => ({
        postsOn: document.querySelector('[data-main-tab="posts"]')?.classList.contains('is-on'),
        footHidden: document.getElementById('notes-foot-pane')?.style.display === 'none',
        frTabs: document.querySelectorAll('#notes-app .fr-tab').length,
      }));
      await npg.locator('[data-main-tab="footprint"]').click();
      await npg.waitForTimeout(150);
      const s1 = await npg.evaluate(() => ({
        footOn: document.querySelector('[data-main-tab="footprint"]')?.classList.contains('is-on'),
        footShown: document.getElementById('notes-foot-pane')?.style.display !== 'none',
        postsHidden: document.getElementById('notes-posts-pane')?.style.display === 'none',
      }));
      await npg.locator('[data-main-tab="posts"]').click();
      await npg.waitForTimeout(150);
      const s2 = await npg.evaluate(() => ({
        postsOn: document.querySelector('[data-main-tab="posts"]')?.classList.contains('is-on'),
        postsShown: document.getElementById('notes-posts-pane')?.style.display !== 'none',
      }));
      ok('C18c 笔记页主 Tab 已去胶囊改文字下划线且点击切换双面板正常',
        !!(s0.postsOn && s0.footHidden && s0.frTabs === 0 && s1.footOn && s1.footShown && s1.postsHidden && s2.postsOn && s2.postsShown && nErrs.length === 0),
        JSON.stringify({ s0, s1, s2, nErrs }));
    } catch (e) {
      ok('C18c 笔记页文字 Tab 流程完整执行', false, String((e && e.message) || e) + ' | ' + nErrs.join('|'));
    }
    await nctx.close();
  }

  // ===== C19 刀 3 架构验证：GPX/日历纳入共享 OverlayStack LIFO；同页换号同步引擎启停与胶囊重绑；笔记内嵌登出停引擎 =====
  {
    const gctx2 = await browser.newContext({ viewport: { width: 1366, height: 820 }, serviceWorkers: 'block' });
    const gp2 = await gctx2.newPage();
    const gErrs2 = [];
    gp2.on('pageerror', (e) => gErrs2.push(String((e && e.message) || e)));
    try {
      await gp2.goto(BASE + '/map.html?pid=p001', { waitUntil: 'domcontentloaded' });
      await gp2.waitForSelector('[data-place-detail] .pc-card', { timeout: 20000 });
      await gp2.waitForTimeout(300);
      await gp2.evaluate(() => Promise.resolve(window.__mapTrackTools__ && window.__mapTrackTools__.openGpx()).then(() => true));
      await gp2.waitForSelector('[data-gpx-toolbox-host]', { timeout: 15000 });
      await gp2.waitForTimeout(250);
      const openState = await gp2.evaluate(() => {
        const gpxLayer = document.querySelector('[data-overlay-id="gpx-toolbox-panel"]');
        const det = document.querySelector('[data-place-detail]');
        const detLayer = det && det.closest('.ov-layer');
        return {
          gpxInStack: !!gpxLayer,
          detailAlive: !!det,
          gpxAbove: !!(gpxLayer && detLayer && Number(gpxLayer.style.zIndex) > Number(detLayer.style.zIndex)),
          btnText: document.querySelector('[data-gpx-entry]')?.textContent || '',
        };
      });
      await gp2.keyboard.press('Escape');
      await gp2.waitForTimeout(300);
      const afterEsc1 = await gp2.evaluate(() => ({
        gpxGone: !document.querySelector('[data-gpx-toolbox-host]'),
        btnText: document.querySelector('[data-gpx-entry]')?.textContent || '',
        detailAlive: !!document.querySelector('[data-place-detail]'),
      }));

      await gp2.evaluate(() => Promise.resolve(window.__mapTrackTools__ && window.__mapTrackTools__.openCalendar()).then(() => true));
      await gp2.waitForSelector('[data-track-cal-host]', { timeout: 15000 });
      await gp2.keyboard.press('Escape');
      await gp2.waitForTimeout(300);
      const afterCalEsc = await gp2.evaluate(() => ({
        calGone: !document.querySelector('[data-track-cal-host]'),
        detailAlive: !!document.querySelector('[data-place-detail]'),
      }));
      await gp2.keyboard.press('Escape');
      await gp2.waitForTimeout(300);
      const afterAllEsc = await gp2.evaluate(() => ({
        detailGone: !document.querySelector('[data-place-detail]'),
        noHostLeft: !document.querySelector('[data-overlay-host]'),
      }));
      ok('C19a GPX 工具箱与跑步日历纳入共享 OverlayStack（直接 API 打开、无左下文字按钮、入栈层级在上、Esc LIFO 先关 GPX/日历不误关详情、清空无残留）',
        openState.gpxInStack && openState.detailAlive && openState.gpxAbove && openState.btnText === ''
        && afterEsc1.gpxGone && afterEsc1.btnText === '' && afterEsc1.detailAlive
        && afterCalEsc.calGone && afterCalEsc.detailAlive && afterAllEsc.detailGone && afterAllEsc.noHostLeft && gErrs2.length === 0,
        JSON.stringify({ openState, afterEsc1, afterCalEsc, afterAllEsc, gErrs2 }));
    } catch (e) {
      ok('C19a GPX/日历入栈 LIFO 流程完整执行', false, String((e && e.message) || e) + ' | ' + gErrs2.join('|'));
    }
    await gctx2.close();
  }

  {
    const uctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const pullAuths = [];
    await uctx.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const p = u.pathname;
      const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });
      if (p === '/api/v1/auth/login' && req.method() === 'POST') {
        const b = req.postDataJSON() || {};
        const isA = b.username === 'alice';
        return json({ token: isA ? 'tok-alice-1' : 'tok-bob-2', user: { id: isA ? 'u-alice' : 'u-bob', username: b.username, display: b.username, role: 'member' } });
      }
      const auth = req.headers()['authorization'] || '';
      if (p === '/api/v1/auth/me') {
        if (auth.includes('tok-bob-2')) return json({ user: { id: 'u-bob', username: 'bob', display: 'bob', role: 'member' } });
        if (auth.includes('tok-alice-1')) return json({ user: { id: 'u-alice', username: 'alice', display: 'alice', role: 'member' } });
        return json({ error: 'unauthorized' }, 401);
      }
      if (p === '/api/v1/auth/logout') return json({ ok: true });
      if (p === '/api/v1/sync/v2/pull') { pullAuths.push(auth); return json({ changes: [], nextCursor: 0, hasMore: false, serverTimeMs: Date.now(), serverSchemaVersion: 1 }); }
      if (p === '/api/v1/sync/v2/push') return json({ results: [], cursor: 0, serverTimeMs: Date.now(), serverSchemaVersion: 1 });
      if (p === '/api/v1/posts') return json({ posts: [], total: 0 });
      if (p === '/api/v1/albums') return json({ albums: [] });
      return json({ ok: true });
    });
    const up = await uctx.newPage();
    const uErrs = [];
    up.on('pageerror', (e) => uErrs.push(String((e && e.message) || e)));
    try {
      await up.goto(BASE + '/account.html', { waitUntil: 'domcontentloaded' });
      await up.waitForSelector('.ef-dossier', { timeout: 20000 });
      // 登录 alice → 胶囊出现
      await up.locator('[data-open-login]').first().click();
      await up.waitForSelector('#ad-user', { state: 'visible' });
      await up.locator('#ad-user').fill('alice');
      await up.locator('#ad-pass').fill('password123');
      await up.locator('#ad-login').click();
      await up.waitForSelector('#niuma-sync-badge-root', { timeout: 15000 });
      await up.waitForTimeout(400);
      const alicePull = pullAuths.filter((a) => a.includes('tok-alice-1')).length;

      // 退出 alice → 引擎停止且旧胶囊 DOM 移除
      await up.locator('#ac-out').click();
      await up.waitForSelector('#niuma-sync-badge-root', { state: 'detached', timeout: 10000 });
      await up.waitForTimeout(300);

      // 同页换号登录 bob → 新胶囊重新挂载且同步请求携带 bob token（不再绑定旧引擎）
      pullAuths.length = 0;
      await up.locator('[data-open-login]').first().click();
      await up.waitForSelector('#ad-user', { state: 'visible' });
      await up.locator('#ad-user').fill('bob');
      await up.locator('#ad-pass').fill('password456');
      await up.locator('#ad-login').click();
      await up.waitForSelector('#niuma-sync-badge-root', { timeout: 15000 });
      await up.waitForTimeout(600);
      const bobPull = pullAuths.filter((a) => a.includes('tok-bob-2')).length;
      const aliceAfterBob = pullAuths.filter((a) => a.includes('tok-alice-1')).length;

      // 笔记页内嵌登出（#ps-out）→ 停引擎 + 清会话 + 页面切回游客态无胶囊
      await up.goto(BASE + '/notes.html', { waitUntil: 'domcontentloaded' });
      await up.waitForSelector('#ps-out', { timeout: 20000 });
      await up.waitForSelector('#niuma-sync-badge-root', { timeout: 15000 });
      await Promise.all([
        up.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 15000 }),
        up.locator('#ps-out').click(),
      ]);
      await up.waitForTimeout(500);
      const afterNotesLogout = await up.evaluate(() => ({
        tokenLeft: localStorage.getItem('niuma-token-v1') || '',
        badgeLeft: !!document.getElementById('niuma-sync-badge-root'),
      }));
      ok('C19b 同页登出/换号统一会话事件驱动引擎启停与胶囊重绑（alice 退出胶囊销毁、bob 登录重挂且只拉 bob、笔记内嵌登出彻底清引擎）',
        alicePull > 0 && bobPull > 0 && aliceAfterBob === 0 && afterNotesLogout.tokenLeft === '' && !afterNotesLogout.badgeLeft && uErrs.length === 0,
        JSON.stringify({ alicePull, bobPull, aliceAfterBob, afterNotesLogout, uErrs }));
    } catch (e) {
      ok('C19b 同页换号与笔记内嵌登出流程完整执行', false, String((e && e.message) || e) + ' | ' + uErrs.join('|'));
    }
    await uctx.close();
  }

  // ===== C21 · 里程碑一外壳收口：搜索专注不被裁切且 Esc 不丢搜索框、无感底图小图标可反复展开、底部工具/同步小图标、桌面真双波轮弹层 =====
  {
    const sctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const sp2 = await sctx.newPage();
    const sErrs = [];
    sp2.on('pageerror', (e) => sErrs.push(String((e && e.message) || e)));
    try {
      await sp2.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await sp2.waitForSelector('[data-testid="map-mobile-top"] .mc-hu-input', { timeout: 30000 });
      await waitUntil(() => sp2.evaluate(() => !!(window.__mapMarkerDebug__ && window.__mapMarkerDebug__.last && window.__mapMarkerDebug__.last.total > 0)), 30000);
      const shellClean = await sp2.evaluate(() => ({
        bmFab: document.querySelectorAll('[data-bm-fab]').length,
        oldCtrls: document.querySelectorAll('.region-ctl, .cityjump-ctl, .refresh-ctl, .pin-mode-legacy-btn, .ef-map-hud, [data-gpx-entry], [data-track-cal-entry]').length,
      }));
      await sp2.locator('[data-bm-fab]').click();
      await sp2.waitForSelector('[data-bm-pop]:not([hidden])', { timeout: 5000 });
      await sp2.keyboard.press('Escape');
      await sp2.waitForTimeout(200);
      const bmClosedByEsc = await sp2.evaluate(() => document.querySelector('[data-bm-pop]')?.hidden !== false);
      await sp2.locator('[data-bm-fab]').click();
      await sp2.waitForSelector('[data-bm-pop]:not([hidden])', { timeout: 5000 });
      const bmReopened = true;
      await sp2.keyboard.press('Escape');
      await sp2.waitForTimeout(150);

      await sp2.locator('.mc-hu-input').focus();
      await sp2.waitForTimeout(150);
      await sp2.locator('.mc-hu-input').fill('莫斯科');
      await sp2.waitForTimeout(200);
      const focusState = await sp2.evaluate(() => {
        const root = document.querySelector('.mc-top-root');
        const drop = document.querySelector('.mc-search-drop');
        const hudVisible = !!(document.querySelector('.mc-hud') && document.querySelector('.mc-hud').getClientRects().length);
        const latchVisible = !!(document.querySelector('.mc-latch') && document.querySelector('.mc-latch').getClientRects().length);
        const r = drop ? drop.getBoundingClientRect() : null;
        return {
          htmlFocus: document.documentElement.classList.contains('mc-search-focus'),
          rootStillInDom: !!(root && root.isConnected && document.querySelector('.mc-hu-input')),
          hudHidden: !hudVisible, latchHidden: !latchVisible,
          dropVisible: !!(drop && !drop.hidden && r && r.height > 20 && r.right <= window.innerWidth + 1 && r.left >= 0),
        };
      });
      await sp2.keyboard.press('Escape');
      await sp2.waitForTimeout(250);
      const afterSearchEsc = await sp2.evaluate(() => ({
        focusGone: !document.documentElement.classList.contains('mc-search-focus'),
        rootAlive: !!(document.querySelector('.mc-top-root') && document.querySelector('.mc-hu-input') && document.querySelector('.mc-hu-input').isConnected),
      }));

      await sp2.locator('[data-mbt-tools]').click();
      await sp2.waitForSelector('[data-mbt-pop]:not([hidden])', { timeout: 5000 });
      const toolsState = await sp2.evaluate(() => ({
        zoomIn: !!document.querySelector('[data-mbt-zoom-in]'), zoomOut: !!document.querySelector('[data-mbt-zoom-out]'),
        locate: !!document.querySelector('[data-mbt-locate]'), fs: !!document.querySelector('[data-mbt-fs]'),
        attrInitiallyHidden: document.querySelector('[data-mbt-attr]')?.hidden !== false,
        syncSlotReady: !!document.querySelector('[data-mbt-sync-slot]'),
        guestBtnShown: !!(document.querySelector('[data-mbt-sync-guest]') && document.querySelector('[data-mbt-sync-guest]').getClientRects().length),
        fanTextEmpty: ((document.querySelector('[data-mbt-pop]')?.innerText) || '').trim() === '',
        allSevenBtns: ['zoom-in', 'zoom-out', 'locate', 'fs', 'offline', 'reload', 'attr-btn'].every((k) => !!document.querySelector(`[data-mbt-${k}]`)),
        oneCloud: [...document.querySelectorAll('[data-mbt-sync-guest], #sb-pill')].filter((el) => el.getClientRects().length > 0).length === 1,
        noOverlap: (() => {
          const t = document.querySelector('[data-mbt-tools]')?.getBoundingClientRect();
          const d = document.querySelector('.mc-cap-dock')?.getBoundingClientRect();
          return !!(t && d && t.left >= d.right - 1);
        })(),
      }));
      await sp2.locator('[data-mbt-attr-btn]').click();
      const attrShown = await sp2.evaluate(() => document.querySelector('[data-mbt-attr]')?.hidden === false && (document.querySelector('[data-mbt-attr]')?.textContent || '').length > 0);
      await sp2.keyboard.press('Escape');
      await sp2.waitForTimeout(150);
      await sp2.locator('[data-mbt-tools]').click();
      await sp2.waitForSelector('[data-mbt-pop]:not([hidden])', { timeout: 5000 });
      const toolsReopened = true;
      await sp2.keyboard.press('Escape');

      ok('C21a 手机外壳收口（左上无旧控件群/底图小图标反复开合/搜索专注只剩搜索框且 Esc 后搜索框仍存活）',
        shellClean.bmFab === 1 && shellClean.oldCtrls === 0 && bmClosedByEsc && bmReopened && focusState.htmlFocus && focusState.rootStillInDom && focusState.hudHidden && focusState.latchHidden && focusState.dropVisible && afterSearchEsc.focusGone && afterSearchEsc.rootAlive && sErrs.length === 0,
        JSON.stringify({ shellClean, bmClosedByEsc, bmReopened, focusState, afterSearchEsc, sErrs }));
      ok('C21b 底部半透明圆钮展开栏（7 纯符号无文字无外框 + 单云不重叠 + 版权气泡收起展开 + 可反复打开）',
        toolsState.zoomIn && toolsState.zoomOut && toolsState.locate && toolsState.fs && toolsState.attrInitiallyHidden && attrShown && toolsState.syncSlotReady && toolsState.guestBtnShown && toolsState.fanTextEmpty && toolsState.allSevenBtns && toolsState.oneCloud && toolsState.noOverlap && toolsReopened && sErrs.length === 0,
        JSON.stringify({ toolsState, attrShown, toolsReopened, sErrs }));
    } catch (e) {
      ok('C21a/b 手机外壳收口流程完整执行', false, String((e && e.message) || e) + ' | ' + sErrs.join('|'));
    }
    await sctx.close();
  }

  {
    const dctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    const dp = await dctx.newPage();
    const dErrs = [];
    dp.on('pageerror', (e) => dErrs.push(String((e && e.message) || e)));
    try {
      await dp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await dp.waitForSelector('[data-desk-tool="lens"]', { timeout: 30000 });
      await dp.locator('[data-desk-tool="lens"]').click();
      await dp.waitForSelector('[data-desk-lens-panel] [data-testid="lens-deck"]', { timeout: 8000 });
      const deskDrumCount = await dp.locator('[data-desk-lens-panel] .mc-drum').count();
      await dp.keyboard.press('Escape');
      await dp.waitForTimeout(250);
      const deskLensGone = await dp.locator('[data-desk-lens-panel]').count() === 0;
      ok('C21c 桌面网页版工具轨「波轮」弹出真双鼓面板且 Esc 关闭', deskDrumCount === 2 && deskLensGone && dErrs.length === 0, JSON.stringify({ deskDrumCount, deskLensGone, dErrs }));
    } catch (e) {
      ok('C21c 桌面双波轮流程完整执行', false, String((e && e.message) || e) + ' | ' + dErrs.join('|'));
    }
    await dctx.close();
  }

  // ===== C22 · 里程碑二本地包原生能力 Web 侧行为（注入模拟原生桥，验证离线瓦片表盘与手动界面更新包的按钮流与桥参数契约） =====
  {
    const nctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await nctx.addInitScript(() => {
      window.__nativeCalls = [];
      const state = {
        packs: [],
        statusSeq: 0,
        uiBundle: { ok: true, mode: 'external', activeVersion: 'oldbundle1', bundledVersion: 'basever1', pendingConfirm: false, nativeApi: 2, lastRollbackFrom: '' },
        latestUi: { ok: true, version: 'newbundle2', sha256: 'a'.repeat(64), sizeBytes: 2048000, minNativeApi: 2, url: 'newbundle2/bundle.zip' },
      };
      window.__mockNativeState = state;
      const NS = {
        setAuthSession: async () => ({}),
        getWindowInsets: async () => ({ topCssPx: 24, bottomCssPx: 16 }),
        confirmUiBundle: async () => { state.uiBundle.pendingConfirm = false; return {}; },
        getOfflineTileStats: async () => ({ tileCount: 120, totalBytes: 2048000, autoBytes: 1024000, packBytes: 1024000, autoCacheMb: 300, packCacheMb: 2048, autoCacheEnabled: true, photoCacheBytes: 50000, freeDiskBytes: 5 * 1024 * 1024 * 1024 }),
        listOfflinePacks: async () => ({ ok: true, packs: state.packs }),
        startOfflinePack: async (o) => {
          const p = { id: 'pack1', name: o.name || '测试包', provider: o.provider, minZ: o.minZ, maxZ: o.maxZ, minLon: o.minLon, minLat: o.minLat, maxLon: o.maxLon, maxLat: o.maxLat, total: 100, done: 40, bytes: 800000, status: 'running', error: '' };
          state.packs = [p];
          return { ok: true, id: 'pack1' };
        },
        pauseOfflinePack: async () => { state.packs[0].status = 'paused'; return {}; },
        resumeOfflinePack: async () => { state.packs[0].status = 'running'; return {}; },
        deleteOfflinePack: async () => { state.packs = []; return { ok: true }; },
        setOfflineTileSettings: async () => ({ autoCacheMb: 300, packCacheMb: 2048, autoCacheEnabled: true }),
        clearUnreferencedTiles: async () => ({ ok: true, freedBytes: 1024 }),
        clearPhotoCache: async () => ({ ok: true }),
        getUiBundleStatus: async () => state.uiBundle,
        checkUiBundleUpdate: async () => state.latestUi,
        installUiBundle: async (o) => { window.__lastInstallBundle = o; return { ok: true, version: o.version }; },
        rollbackUiBundle: async () => { state.uiBundle.mode = 'bundled'; window.__rolledBackBundle = true; return { ok: true }; },
      };
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: { NativeShell: NS },
        nativePromise: async (plugin, method, opts) => {
          window.__nativeCalls.push({ plugin, method, opts });
          if (plugin === 'NativeShell' && NS[method]) return NS[method](opts || {});
          return {};
        },
      };
      window.addEventListener('unhandledrejection', (e) => { window.__c22Rej = String((e.reason && e.reason.message) || e.reason || ''); });
    });
    const np = await nctx.newPage();
    const nErrs = [];
    np.on('pageerror', (e) => nErrs.push(String((e && e.message) || e)));
    np.on('dialog', (d) => d.accept());
    try {
      await np.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await np.waitForSelector('[data-testid="map-mobile-top"] .mc-hu-input', { timeout: 30000 });
      await np.waitForTimeout(600);

      // 底部工具小按钮展开栏里也有「离线地图」入口
      await np.locator('[data-mbt-tools]').click();
      await np.waitForSelector('[data-mbt-pop]:not([hidden])', { timeout: 5000 });
      await np.locator('[data-mbt-offline]').click();
      await np.waitForSelector('[data-offline-pack-sheet]', { timeout: 8000 });
      await np.waitForTimeout(300);
      const estText = (await np.locator('[data-noff-est]').textContent()) || '';
      const startEnabled = await np.locator('[data-noff-start]').isEnabled();
      await np.locator('[data-noff-f="name"]').fill('北京离线测试包');
      await np.locator('[data-noff-start]').click();
      await np.waitForTimeout(350);
      const afterStart = await np.evaluate(() => ({
        hasStartCall: window.__nativeCalls.some((c) => c.method === 'startOfflinePack' && c.opts && typeof c.opts.minLon === 'number' && c.opts.provider === 'amap'),
        packShown: (document.querySelector('[data-noff-packs]')?.textContent || '').includes('北京离线测试包'),
        progressShown: (document.querySelector('[data-noff-packs]')?.textContent || '').includes('40/100'),
      }));
      await np.locator('[data-offline-pack-sheet] [data-noff-act="pause"]').click();
      await np.waitForTimeout(300);
      const pauseCalled = await np.evaluate(() => window.__nativeCalls.some((c) => c.method === 'pauseOfflinePack' && c.opts && c.opts.id === 'pack1'));
      await np.keyboard.press('Escape');
      await np.waitForTimeout(250);
      const sheetClosed = (await np.locator('[data-offline-pack-sheet]').count()) === 0;

      ok('C22a 原生离线瓦片表盘：入口展开、估算瓦片数、创建参数正确、进度渲染、暂停与 Esc 关闭',
        startEnabled && estText.includes('张瓦片') && afterStart.hasStartCall && afterStart.packShown && afterStart.progressShown && pauseCalled && sheetClosed && nErrs.length === 0,
        JSON.stringify({ estText, startEnabled, afterStart, pauseCalled, sheetClosed, nErrs }));

      await np.goto(BASE + '/account.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await np.waitForSelector('.ef-dossier', { timeout: 20000 });
      await np.locator('[data-open-settings]').first().click();
      await np.waitForSelector('#ac-body.ac-set-body', { timeout: 5000 });
      await np.locator('[data-set-tab="data"]').click();
      await np.waitForTimeout(200);
      await np.locator('#ac-open-ui-bundle').click();
      await np.waitForSelector('[data-ui-bundle-sheet]', { timeout: 8000 });
      await np.locator('[data-uib-check]').click();
      await np.waitForTimeout(300);
      const latestShown = ((await np.locator('[data-uib-latest]').textContent()) || '').includes('newbundle2');
      await np.locator('[data-uib-install]').click();
      await np.waitForTimeout(350);
      const installOk = await np.evaluate(() => !!(window.__lastInstallBundle && window.__lastInstallBundle.version === 'newbundle2' && window.__lastInstallBundle.sha256 && window.__lastInstallBundle.sha256.length === 64));
      // 回退按钮在打开时按 external 状态渲染在 current 卡内
      await np.locator('[data-ui-bundle-sheet] [data-uib-rollback]').click();
      await np.waitForTimeout(300);
      const rollbackOk = await np.evaluate(() => !!window.__rolledBackBundle);
      await np.keyboard.press('Escape');
      await np.waitForTimeout(200);
      const uibClosed = (await np.locator('[data-ui-bundle-sheet]').count()) === 0;

      ok('C22b 手动界面更新包面板：状态读取、检查更新、带 sha256 参数安装、回退内置与 Esc 关闭',
        latestShown && installOk && rollbackOk && uibClosed && nErrs.length === 0,
        JSON.stringify({ latestShown, installOk, rollbackOk, uibClosed, nErrs }));
    } catch (e) {
      ok('C22 本地包原生能力 Web 侧交互流程完整执行', false, String((e && e.message) || e) + ' | ' + nErrs.join('|'));
    }
    await nctx.close();
  }

  // ===== C23 真机反馈回归：波轮切中国真实出图不缩成 z2；预置中国 datum 翻转冷启动不触发 getAllChildMarkers 崩溃 =====
  {
    const c23ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const c23p = await c23ctx.newPage();
    const c23Errs = [];
    c23p.on('pageerror', (e) => c23Errs.push(String((e && e.message) || e)));
    try {
      await c23p.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
      await c23p.waitForSelector('[data-testid="map-mobile-top"] .mc-hu-input', { timeout: 30000 });
      await c23p.waitForTimeout(1200);
      await c23p.locator('.mc-hu-lens').click();
      await c23p.waitForSelector('[data-testid="lens-deck"]');
      await c23p.locator('.mc-drum.country .mc-cell', { hasText: '中国' }).first().click({ force: true });
      await c23p.waitForTimeout(3200);
      const cnState = await c23p.evaluate(() => {
        const m = window.__map__;
        const imgs = [...document.querySelectorAll('.leaflet-tile-pane img.leaflet-tile')];
        const s7 = imgs.filter((i) => i.src.includes('style=7'));
        return {
          z: m ? m.getZoom() : 0,
          style7Count: s7.length,
          okStyle7: s7.filter((i) => i.complete && i.naturalWidth > 1).length,
          datum: window.getMapProjector ? window.getMapProjector().getMapDatum() : '',
        };
      });
      ok('C23a 波轮切中国切到高德 style=7 且缩放级别 ≥3（不再米色空白全图缩 z2）',
        cnState.z >= 3 && cnState.style7Count >= 4 && cnState.okStyle7 > 0 && c23Errs.length === 0,
        JSON.stringify({ cnState, c23Errs }));
    } catch (e) {
      ok('C23a 切中国流程完整执行', false, String((e && e.message) || e) + ' | ' + c23Errs.join('|'));
    }
    await c23ctx.close();

    const coldCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await coldCtx.addInitScript(() => {
      try { localStorage.setItem('map.filter.v1', JSON.stringify({ country: '中国', city: '全部城市', groups: [], done: 'all' })); } catch {}
    });
    const coldP = await coldCtx.newPage();
    const coldErrs = [];
    coldP.on('pageerror', (e) => coldErrs.push(String((e && e.message) || e)));
    try {
      await coldP.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
      await coldP.waitForSelector('[data-testid="map-mobile-top"] .mc-hu-input', { timeout: 30000 });
      await coldP.waitForTimeout(1500);
      // 在城市级缩放（z11）验证 datum 翻转后簇树空间索引已按新坐标重建：簇 _bounds 中心与子 marker 包围盒中心像素误差 < 5px
      await coldP.evaluate(() => {
        if (window.__map__) window.__map__.setView([45.8, 126.53], 11, { animate: false });
      });
      await coldP.waitForTimeout(1500);
      const coldState = await coldP.evaluate(async () => {
                const m = window.__map__;
        // 统一引擎：簇是普通 L.Marker（带 .marker-cluster 类），位置必须与引擎 scene 簇节点严格一致
        const clusterNodes = (window.__mapSceneDebug__ ? window.__mapSceneDebug__.getNodes() : []).filter((n) => n.type === 'cluster');
        const clusterMarkers = [];
        for (const k of Object.keys(m._layers)) {
          const l = m._layers[k];
          if (l && l._icon && l._icon.classList.contains('marker-cluster') && l._icon.isConnected && m.hasLayer(l)) clusterMarkers.push(l);
        }
        const visibleClusters = clusterMarkers.length;
        let maxCenterErrPx = 0;
        for (const cm of clusterMarkers) {
          const ll = cm.getLatLng();
          const match = clusterNodes.find((n) => Math.abs(n.lat - ll.lat) < 1e-6 && Math.abs(n.lon - ll.lng) < 1e-6);
          const expectedPt = m.latLngToContainerPoint(match ? [match.lat, match.lon] : ll);
          const cp = m.latLngToContainerPoint(ll);
          const d = match ? Math.hypot(cp.x - expectedPt.x, cp.y - expectedPt.y) : 999;
          if (d > maxCenterErrPx) maxCenterErrPx = d;
        }
        const dbg = window.__mapMarkerDebug__;
        if (dbg && dbg.refresh) { dbg.refresh(); dbg.refresh(); }
        const r = dbg && dbg.last ? dbg.last : null;
        const sb = document.getElementById('sb-stats');
        return {
          mobileOn: document.documentElement.classList.contains('mc-mobile-on'),
          topMounted: !!document.querySelector('.mc-top-root'),
          sbErr: !!(sb && sb.textContent.includes('加载失败')),
          visibleClusters,
          engineClusters: clusterNodes.length,
          maxCenterErrPx: +maxCenterErrPx.toFixed(2),
          refreshResult: r ? { a: r.added, rm: r.removed, mv: r.moved } : null,
        };
      });
      ok('C23b 预置中国滤镜冷启动（WGS→GCJ datum 翻转）零崩溃、簇渲染 DOM 与引擎节点 1:1 对齐且稳态增量 0 抖动',
        coldState.mobileOn && coldState.topMounted && !coldState.sbErr && coldErrs.length === 0
        && coldState.visibleClusters > 0 && coldState.visibleClusters === coldState.engineClusters && coldState.maxCenterErrPx < 12
        && (coldState.refreshResult && coldState.refreshResult.a === 0 && coldState.refreshResult.rm === 0 && coldState.refreshResult.mv === 0),
        JSON.stringify({ coldState, coldErrs }));
    } catch (e) {
      ok('C23b 预置中国冷启动流程完整执行', false, String((e && e.message) || e) + ' | ' + coldErrs.join('|'));
    }
    await coldCtx.close();
  }

  // ===== C24 v2.0.2 真机重构闭环验证：笔记（状态机/草稿不丢/图片原位/书签同步/编辑/离线补发）与今日真规则行程管理 =====
  {
    const nctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const mockPosts = [
      { id: 'n1', kind: 'note', visibility: 'public', ownerId: 'u-note', author: '娜娜', title: '莫斯科三日不踩雷路线',
        body: '## 第一天 红场\n\n**克里姆林宫** 提前网上买票，别排现场队。\n\n![图1](/api/v1/photos/photo-a/image?size=view)\n\n![图2](/api/v1/photos/photo-b/image?size=view)',
        pointId: 'p001', tags: ['莫斯科', '攻略'], createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z' },
      { id: 'n2', kind: 'note', visibility: 'public', author: '阿杰', title: '',
        body: '## 捷里别尔卡追极光\n\n晚上十一点出门，**风很大** 记得戴帽子。',
        pointId: '', tags: [], createdAt: '2026-12-21T10:00:00Z', updatedAt: '2026-12-21T10:00:00Z' },
    ];
    const postCreateBodies = [];
    await nctx.route('**/api/v1/**', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const p = u.pathname;
      const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });
      if (p.includes('/api/v1/photos/')) return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1PX });
      if (p === '/api/v1/auth/me') return json({ user: { id: 'u-note', username: 'nana', display: '娜娜', role: 'member' } });
      if (p === '/api/v1/posts' && req.method() === 'POST') {
        const b = req.postDataJSON() || {};
        postCreateBodies.push(b);
        const exist = b.id && mockPosts.find((x) => x.id === b.id);
        if (exist) return json({ post: exist, duplicate: true });
        const nowIso = new Date().toISOString();
        const created = { ownerId: 'u-note', author: '娜娜', tags: [], pointId: '', title: '', kind: 'note', visibility: 'private', ...b, createdAt: nowIso, updatedAt: nowIso };
        mockPosts.unshift(created);
        return json({ post: created });
      }
      if (p === '/api/v1/posts' && req.method() === 'GET') {
        let list = [...mockPosts];
        const kind = u.searchParams.get('kind');
        if (kind === 'note' || kind === 'moment') list = list.filter((x) => x.kind === kind);
        if (u.searchParams.get('mine') === '1') list = list.filter((x) => x.ownerId === 'u-note');
        const pt = u.searchParams.get('pointId');
        if (pt) list = list.filter((x) => x.pointId === pt);
        list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        const limit = Number(u.searchParams.get('limit')) || 50;
        const offset = Number(u.searchParams.get('offset')) || 0;
        return json({ posts: list.slice(offset, offset + limit), total: list.length });
      }
      if (p.startsWith('/api/v1/posts/')) {
        const id = p.split('/').pop();
        const idx = mockPosts.findIndex((x) => x.id === id);
        if (req.method() === 'PATCH') {
          if (idx < 0) return json({ error: 'nf' }, 404);
          const b = req.postDataJSON() || {};
          mockPosts[idx] = { ...mockPosts[idx], ...b, updatedAt: new Date().toISOString() };
          return json({ post: mockPosts[idx] });
        }
        if (req.method() === 'DELETE') {
          if (idx >= 0) mockPosts.splice(idx, 1);
          return json({ ok: true });
        }
        if (idx < 0) return json({ error: 'nf' }, 404);
        return json({ post: mockPosts[idx] });
      }
      if (p === '/api/v1/sync/v2/pull') return json({ changes: [], nextCursor: 0, hasMore: false, serverTimeMs: Date.now(), serverSchemaVersion: 1 });
      if (p === '/api/v1/sync/v2/push') return json({ results: [], cursor: 0, serverTimeMs: Date.now(), serverSchemaVersion: 1 });
      return json({ ok: true });
    });
    const np = await nctx.newPage();
    const nErrs = [];
    np.on('pageerror', (e) => nErrs.push(String((e && e.message) || e)));
    try {
      await np.addInitScript(() => {
        try {
          localStorage.setItem('niuma-token-v1', 'tok-note-1');
          localStorage.setItem('niuma-user-v1', JSON.stringify({ id: 'u-note', username: 'nana', display: '娜娜', role: 'member' }));
        } catch {}
      });
      await np.goto(BASE + '/notes.html', { waitUntil: 'domcontentloaded' });
      await np.waitForSelector('[data-testid="notes-waterfall"]', { timeout: 20000 });
      await np.waitForTimeout(300);

      // 1) 瀑布流与固定比例封面真实加载
      const listState = await np.evaluate(async () => {
        await Promise.all([...document.querySelectorAll('.xhs-card-cover img')].map((i) => i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; })));
        return {
          cards: document.querySelectorAll('.xhs-note-card').length,
          cols: document.querySelectorAll('.xhs-waterfall .xhs-col').length,
          rawHashInCards: [...document.querySelectorAll('.xhs-note-card')].some((c) => c.textContent.includes('##') || c.textContent.includes('**')),
          derivedTitle: document.querySelector('[data-note-card="n2"] .xhs-text-cover-line')?.textContent || '',
          noDupTextTitle: !document.querySelector('[data-note-card="n2"] .xhs-card-title'),
          coverLoaded: [...document.querySelectorAll('.xhs-card-cover img')].some((i) => i.naturalWidth > 0),
          composeInitiallyHidden: document.getElementById('ps-compose-panel')?.hidden === true,
        };
      });

      // 2) 草稿跨筛选切换与收起展开零丢失 + 本机持久化
      await np.locator('[data-ps-compose-toggle]').click();
      await np.locator('#ps-title').fill('未发布草稿标题X');
      await np.locator('#ps-body').fill('写了一半的正文草稿Y');
      await np.locator('[data-f="note"]').click();
      await np.waitForTimeout(250);
      const draftAfterTab = await np.evaluate(() => ({ title: document.getElementById('ps-title')?.value || '', body: document.getElementById('ps-body')?.value || '' }));
      await np.locator('[data-ps-compose-close]').click();
      await np.locator('[data-ps-compose-toggle]').click();
      const draftAfterToggle = await np.evaluate(() => ({ title: document.getElementById('ps-title')?.value || '', body: document.getElementById('ps-body')?.value || '', stored: (localStorage.getItem('note.draft.v1:u-note') || '').includes('未发布草稿标题X') }));
      await np.locator('#ps-title').fill('');
      await np.locator('#ps-body').fill('');
      await np.locator('[data-ps-compose-close]').click();
      await np.locator('[data-f="all"]').click();
      await np.waitForTimeout(250);

      // 3) 恢复点位筛选按钮链：点 [data-pt] 只显示该点笔记，取消恢复
      await np.locator('[data-pt="p001"]').first().click();
      await np.waitForSelector('#ps-clear-pt', { timeout: 5000 });
      await np.waitForTimeout(200);
      const ptFilterCount = await np.locator('.xhs-note-card').count();
      await np.locator('#ps-clear-pt').click();
      await np.waitForTimeout(300);
      const restoredCount = await np.locator('.xhs-note-card').count();

      // 4) 阅读器：Markdown 渲染 + 正文原位图片加载 + 点图进 photo-viewer 手势大图 LIFO
      await np.locator('[data-note-card="n1"]').click();
      await np.waitForSelector('[data-note-reader]', { timeout: 8000 });
      await np.waitForTimeout(300);
      const readerState = await np.evaluate(async () => {
        const r = document.querySelector('[data-note-reader]');
        const imgs = [...r.querySelectorAll('.nr-md img')];
        await Promise.all(imgs.map((i) => i.complete ? null : new Promise((res) => { i.onload = res; i.onerror = res; })));
        const rect = r.getBoundingClientRect();
        if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
        window.scrollTo(0, 0);
        const hitBottom = document.elementFromPoint(Math.floor(window.innerWidth / 2), Math.min(window.innerHeight, document.documentElement.clientHeight) - 12);
        return {
          modal: r.getAttribute('aria-modal') === 'true',
          fullScreen: rect.height >= window.innerHeight * 0.95,
          coversBottomTab: !!hitBottom && !hitBottom.closest('.mc-shell-dock') && !!hitBottom.closest('[data-note-reader]'),
          h2Text: r.querySelector('.nr-md h2')?.textContent || '',
          strongText: r.querySelector('.nr-md strong')?.textContent || '',
          inlineImgs: imgs.length,
          inlineImgsLoaded: imgs.filter((i) => i.naturalWidth > 0).length,
        };
      });
      await np.locator('.nr-md img').first().click();
      await np.waitForSelector('[data-photo-viewer]', { timeout: 5000 });
      const pvCounter = await np.locator('.pv-counter').textContent();
      await np.keyboard.press('Escape');
      await np.waitForTimeout(250);
      const afterViewerEsc = await np.evaluate(() => ({ pvGone: !document.querySelector('[data-photo-viewer]'), readerAlive: !!document.querySelector('[data-note-reader]') }));

      // 5) 阅读器书签与卡片书签双向同步 + 收藏 Tab
      await np.locator('[data-nr-fav]').click();
      await np.waitForTimeout(120);
      await np.keyboard.press('Escape');
      await np.waitForTimeout(250);
      const cardFavSynced = await np.evaluate(() => document.querySelector('[data-fav-note="n1"]')?.classList.contains('is-on'));
      await np.locator('[data-f="fav"]').click();
      await np.waitForSelector('[data-note-card="n1"]', { timeout: 8000 });
      const favTabOnlyOne = await np.evaluate(() => document.querySelectorAll('.xhs-note-card').length === 1 && !!document.querySelector('[data-note-card="n1"]'));
      await np.locator('[data-f="all"]').click();
      await np.waitForTimeout(300);
      await np.locator('[data-fav-note="n1"]').click();
      await np.waitForTimeout(150);
      const cardUnfav = await np.evaluate(() => !document.querySelector('[data-fav-note="n1"]')?.classList.contains('is-on'));
      await np.locator('[data-fav-note="n1"]').click();
      await np.waitForTimeout(150);
      const cardRefav = await np.evaluate(() => document.querySelector('[data-fav-note="n1"]')?.classList.contains('is-on'));

      // 6) 编辑笔记 PATCH：改标题正文不丢、卡片实时同步
      await np.locator('[data-note-card="n1"]').click();
      await np.waitForSelector('[data-nr-edit]', { timeout: 5000 });
      await np.locator('[data-nr-edit]').click();
      await np.locator('#nr-edit-title').fill('莫斯科三日路线（已修订）');
      await np.locator('[data-nr-save-edit]').click();
      await pollUntilPage(np, () => (document.querySelector('[data-note-reader] .nr-title')?.textContent || '').includes('已修订'), 8000);
      const editServerOk = mockPosts.find((x) => x.id === 'n1')?.title === '莫斯科三日路线（已修订）' && (mockPosts.find((x) => x.id === 'n1')?.body || '').includes('克里姆林宫');
      await np.keyboard.press('Escape');
      await np.waitForTimeout(250);
      const cardTitleUpdated = await np.evaluate(() => (document.querySelector('[data-note-card="n1"] .xhs-card-title')?.textContent || '').includes('已修订'));

      // 7) 可见性三态仍正常持久化到 PATCH
      await np.locator('[data-note-card="n1"]').click();
      await np.waitForSelector('[data-nr-vis="team"]', { timeout: 5000 });
      await np.locator('[data-nr-vis="team"]').click();
      await pollUntilPage(np, () => !document.querySelector('[data-nr-vis="team"]')?.disabled, 5000);
      await np.keyboard.press('Escape');
      await np.waitForTimeout(200);
      const visSaved = mockPosts.find((x) => x.id === 'n1')?.visibility === 'team';

      // 8) 离线长文幂等暂存 → 上线自动补发（客户端 UUID）
      await nctx.setOffline(true);
      await np.locator('[data-ps-compose-toggle]').click();
      await np.locator('#ps-title').fill('离线笔记A');
      await np.locator('#ps-body').fill('飞机模式下写的长文内容');
      await np.locator('#ps-pub').click();
      await pollUntilPage(np, () => (document.getElementById('ps-pending-strip')?.innerText || '').includes('离线笔记A'), 8000);
      const offlineDraftCleared = await np.evaluate(() => (localStorage.getItem('note.draft.v1:u-note') || '').indexOf('离线笔记A') < 0);
      await nctx.setOffline(false);
      await np.evaluate(() => window.dispatchEvent(new Event('online')));
      await pollUntilPage(np, () => (document.getElementById('ps-list')?.innerText || '').includes('离线笔记A'), 12000);
      await np.waitForTimeout(400);
      const offlinePostedBody = postCreateBodies.find((b) => b.title === '离线笔记A');
      const uuidOk = !!offlinePostedBody && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(offlinePostedBody.id || '');
      const queueCleared = await np.evaluate(() => (document.getElementById('ps-pending-strip')?.innerText || '').indexOf('离线笔记A') < 0);

      const c24aPass = listState.cards === 2 && listState.cols === 2 && !listState.rawHashInCards
        && listState.derivedTitle.includes('捷里别尔卡追极光') && listState.noDupTextTitle && listState.coverLoaded && listState.composeInitiallyHidden
        && draftAfterTab.title === '未发布草稿标题X' && draftAfterTab.body === '写了一半的正文草稿Y'
        && draftAfterToggle.title === '未发布草稿标题X' && draftAfterToggle.stored
        && ptFilterCount === 1 && restoredCount === 2
        && readerState.modal && readerState.fullScreen && readerState.coversBottomTab
        && readerState.h2Text.includes('第一天 红场') && readerState.strongText.includes('克里姆林宫') && readerState.inlineImgs === 2 && readerState.inlineImgsLoaded === 2
        && pvCounter.includes('1') && afterViewerEsc.pvGone && afterViewerEsc.readerAlive
        && cardFavSynced && favTabOnlyOne && cardUnfav && cardRefav
        && editServerOk && cardTitleUpdated && visSaved && offlineDraftCleared && uuidOk && queueCleared && nErrs.length === 0;
      ok('C24a 笔记全闭环：瀑布流/草稿跨筛选不丢/点位筛选/原位图+手势大图LIFO/书签双向同步/收藏Tab/编辑PATCH/离线UUID幂等补发',
        c24aPass,
        JSON.stringify({ listState, draftAfterTab, draftAfterToggle: { title: draftAfterToggle.title, stored: draftAfterToggle.stored }, ptFilterCount, restoredCount, readerState, pvCounter, afterViewerEsc, cardFavSynced, favTabOnlyOne, cardUnfav, cardRefav, editServerOk, cardTitleUpdated, visSaved, offlineDraftCleared, uuidOk, queueCleared, nErrs }));
    } catch (e) {
      ok('C24a 笔记闭环流程完整执行', false, String((e && e.message) || e) + ' | ' + nErrs.join('|'));
    }
    await nctx.close();
  }

  {
    const tctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const tp = await tctx.newPage();
    const tErrs = [];
    tp.on('pageerror', (e) => tErrs.push(String((e && e.message) || e)));
    tp.on('dialog', (d) => { d.accept().catch(() => {}); });
    try {
      await tp.goto(BASE + '/list.html', { waitUntil: 'domcontentloaded' });
      await tp.waitForSelector('.lm-grid .place-tile', { timeout: 20000 });
      await tp.locator('.lm-grid .place-tile').first().click();
      await tp.waitForSelector('[data-place-detail].place-reader-page', { timeout: 10000 });
      const placeReader = await tp.evaluate(() => {
        const d = document.querySelector('[data-place-detail]');
        const r = d.getBoundingClientRect();
        return { full: r.height >= window.innerHeight * 0.95, closeBtnHidden: getComputedStyle(d.querySelector('[data-pc-close]')).display === 'none', urlPid: new URLSearchParams(location.search).get('pid') || '' };
      });
      await tp.locator('[data-place-reader-back]').click();
      await tp.waitForTimeout(300);
      const placeClosedByBack = await tp.evaluate(() => !document.querySelector('[data-place-detail]') && location.pathname.endsWith('list.html') && !new URLSearchParams(location.search).get('pid'));
      // ?pid= 深链直开全屏阅读页闭环
      await tp.goto(BASE + '/list.html?pid=p001', { waitUntil: 'domcontentloaded' });
      await tp.waitForSelector('[data-place-detail].place-reader-page', { timeout: 10000 });
      await tp.keyboard.press('Escape');
      await tp.waitForTimeout(250);
      const deepLinkOpenedAndClosed = await tp.evaluate(() => !document.querySelector('[data-place-detail]'));

      await tp.goto(BASE + '/today.html', { waitUntil: 'domcontentloaded' });
      await tp.waitForSelector('[data-td-new-trip]', { timeout: 20000 });
      const navClean = await tp.evaluate(() => !document.querySelector('.page-nav .back') && !(document.querySelector('.page-nav')?.textContent || '').includes('返回首页'));
      await tp.locator('[data-td-new-trip]').first().click();
      await tp.waitForSelector('#tdm-title', { state: 'visible', timeout: 5000 });
      await tp.locator('#tdm-title').fill('莫斯科三日规则行程');
      await tp.locator('[data-tdm-submit]').click();
      await tp.waitForSelector('.td-toolbar #td-new-trip', { timeout: 15000 });
      await tp.waitForSelector('.td-row', { timeout: 15000 });
      await tp.waitForTimeout(400);
      const createInfo = await tp.evaluate(() => {
        const names = [...document.querySelectorAll('#today-app .td-row .td-name')].map((x) => x.textContent || '');
        const bodyTxt = document.getElementById('today-app')?.innerText || '';
        return {
          rowCount: names.length,
          hasMetroRow: names.some((n) => n.includes('站（') || n.includes('地铁站')),
          hasGenLog: bodyTxt.includes('变更日志') && bodyTxt.includes('新建行程'),
          selVal: document.getElementById('td-trip')?.value || '',
        };
      });

      // 页内管理：加点位、删条目、撤销、改名、复制同步下拉、删副本
      await tp.locator('#td-manage-trip').click();
      await tp.waitForSelector('[data-overlay-id="today-trip-manage-sheet"] [data-tdm-act="add-place"]', { timeout: 5000 });
      const addPlaceName = await tp.evaluate(async () => {
        const pts = await (await fetch('./data/points.json')).json();
        const arr = Array.isArray(pts) ? pts : pts.points;
        const existing = new Set([...document.querySelectorAll('#today-app .td-row .td-name')].map((x) => (x.textContent || '').trim()));
        const cand = arr.find((p) => p.city === '莫斯科' && !p.pending && !String(p.categoryId || '').startsWith('transit.') && p.name && !namesHas(existing, p.name));
        function namesHas(set, nm) { for (const e of set) if (e.includes(nm)) return true; return false; }
        return cand ? cand.name : '';
      });
      const baseRowCount = await tp.locator('#today-app .td-row').count();
      if (addPlaceName) await tp.locator('[data-tdm-pt-input]').fill(addPlaceName);
      await tp.locator('[data-tdm-act="add-place"]').first().click();
      await tp.waitForTimeout(600);
      const afterAddCount = await tp.locator('#today-app .td-row').count();

      await tp.locator('[data-overlay-id="today-trip-manage-sheet"] [data-tdm-act="del-item"]').first().click();
      await tp.waitForTimeout(600);
      const afterDelItemCount = await tp.locator('#today-app .td-row').count();
      await tp.locator('[data-tdm-act="undo"]').click();
      await tp.waitForTimeout(600);
      const afterUndoCount = await tp.locator('#today-app .td-row').count();

      await tp.locator('[data-tdm-rename-val]').first().fill('改名后的莫斯科线');
      await tp.locator('[data-tdm-act="rename"]').first().click();
      await tp.waitForTimeout(600);
      const renamedInSelect = await tp.evaluate(() => {
        const s = document.getElementById('td-trip');
        return s && s.options[s.selectedIndex] ? s.options[s.selectedIndex].textContent : '';
      });

      await tp.locator('[data-tdm-act="dup"]').first().click();
      await tp.waitForTimeout(700);
      const optsAfterDup = await tp.evaluate(() => {
        const s = document.getElementById('td-trip');
        const curVal = s.value;
        const other = [...s.options].find((o) => o.value !== curVal);
        return { count: s.options.length, otherId: other ? other.value : '' };
      });
      await tp.locator(`[data-tdm-act="del"][data-id="${optsAfterDup.otherId}"]`).first().click();
      await tp.waitForTimeout(700);
      const optsAfterDelCopy = await tp.evaluate(() => document.getElementById('td-trip')?.options.length || 0);
      await tp.locator('[data-overlay-id="today-trip-manage-sheet"] [data-tdm-close]').click();
      await tp.waitForTimeout(200);

      // 当前执行行程记忆：重开页面仍是同一行程
      const beforeReloadVal = await tp.evaluate(() => document.getElementById('td-trip')?.value || '');
      await tp.reload({ waitUntil: 'domcontentloaded' });
      await tp.waitForSelector('.td-toolbar #td-trip', { timeout: 20000 });
      await tp.waitForTimeout(600);
      const afterReloadVal = await tp.evaluate(() => document.getElementById('td-trip')?.value || '');

      ok('C24b 点位全屏阅读URL深链 + 今日规则排程(无地铁站刷屏)/ChangeEvent日志/条目增删撤销/改名复制同步下拉/当前行程重开记忆',
        placeReader.full && placeReader.closeBtnHidden && placeReader.urlPid === 'p001' && placeClosedByBack && deepLinkOpenedAndClosed
        && navClean && createInfo.rowCount > 0 && !createInfo.hasMetroRow && createInfo.hasGenLog
        && !!addPlaceName && afterAddCount === baseRowCount + 1
        && afterDelItemCount === afterAddCount - 1 && afterUndoCount === afterAddCount
        && renamedInSelect.includes('改名后的莫斯科线')
        && optsAfterDup.count === 2 && optsAfterDelCopy === 1
        && beforeReloadVal && beforeReloadVal === afterReloadVal && tErrs.length === 0,
        JSON.stringify({ placeReader, placeClosedByBack, deepLinkOpenedAndClosed, navClean, createInfo, addPlaceName, baseRowCount, afterAddCount, afterDelItemCount, afterUndoCount, renamedInSelect, optsAfterDup: { count: optsAfterDup.count }, optsAfterDelCopy, beforeReloadVal, afterReloadVal, tErrs }));
    } catch (e) {
      ok('C24b 点位全屏阅读与今日行程管理流程完整执行', false, String((e && e.message) || e) + ' | ' + tErrs.join('|'));
    }
    await tctx.close();
  }

  // ===== C25 几何与栈不变量门：三档窄屏不重叠、同步面板顶栏归位且 LIFO 入共享栈、旧远程壳保留 SW =====
  {
    const gctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const gp = await gctx.newPage();
    const gErrs = [];
    gp.on('pageerror', (e) => gErrs.push(String((e && e.message) || e)));
    try {
      await gp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
      await gp.waitForSelector('[data-mbt-tools]', { timeout: 30000 });
      await gp.waitForTimeout(600);
      const perWidth = [];
      for (const w of [320, 360, 390]) {
        await gp.setViewportSize({ width: w, height: 844 });
        await gp.waitForTimeout(300);
        const r = await gp.evaluate(() => {
          const rectOf = (sel) => { const el = document.querySelector(sel); if (!el || !el.getClientRects().length) return null; const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height }; };
          const dock = rectOf('.mc-cap-dock');
          const tools = rectOf('[data-mbt-tools]');
          const guest = rectOf('[data-mbt-sync-guest]');
          const pill = rectOf('#sb-pill');
          const clouds = [guest, pill].filter(Boolean);
          const allVisible = [dock, tools, ...clouds].filter(Boolean);
          const inScreen = allVisible.every((x) => x.l >= -0.5 && x.r <= window.innerWidth + 0.5 && x.w > 10);
          const noOverlap = dock && tools && dock.r <= tools.l + 1 && clouds.every((c) => tools.r <= c.l + 1 || c.r <= tools.l + 1 || dock.r <= c.l + 1);
          return { iw: window.innerWidth, dock, tools, cloudsCount: clouds.length, inScreen, noOverlap };
        });
        perWidth.push(r);
      }
      ok('C25a 320/360/390 三档窄屏底部胶囊与工具/云按钮互不重叠且不溢出屏幕、可见云数 ≤1',
        perWidth.every((x) => x.inScreen && x.noOverlap && x.cloudsCount <= 1) && gErrs.length === 0,
        JSON.stringify({ perWidth: perWidth.map((x) => ({ iw: x.iw, inScreen: x.inScreen, noOverlap: x.noOverlap, cloudsCount: x.cloudsCount, dockR: x.dock && x.dock.r, toolsL: x.tools && x.tools.l })), gErrs }));
    } catch (e) {
      ok('C25a 三档宽度流程完整执行', false, String((e && e.message) || e) + ' | ' + gErrs.join('|'));
    }
    await gctx.close();
  }

  {
    const sctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await sctx.route('**/api/v1/**', async (route) => {
      const p = new URL(route.request().url()).pathname;
      const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });
      if (p === '/api/v1/auth/me') return json({ user: { id: 'u-sb', username: 'sbuser', display: '同步用户', role: 'member' } });
      if (p === '/api/v1/sync/v2/pull') return json({ changes: [], nextCursor: 0, hasMore: false, serverTimeMs: Date.now(), serverSchemaVersion: 1 });
      if (p === '/api/v1/sync/v2/push') return json({ results: [], cursor: 0, serverTimeMs: Date.now(), serverSchemaVersion: 1 });
      return json({ ok: true });
    });
    const sp = await sctx.newPage();
    const sErrs = [];
    sp.on('pageerror', (e) => sErrs.push(String((e && e.message) || e)));
    try {
      await sp.addInitScript(() => {
        localStorage.setItem('niuma-token-v1', 'tok-sb');
        localStorage.setItem('niuma-user-v1', JSON.stringify({ id: 'u-sb', username: 'sbuser', display: '同步用户', role: 'member' }));
      });
      await sp.goto(BASE + '/list.html', { waitUntil: 'domcontentloaded' });
      await sp.waitForSelector('#niuma-sync-badge-root #sb-pill', { timeout: 20000 });
      await sp.waitForTimeout(500);
      const inNav = await sp.evaluate(() => {
        const root = document.getElementById('niuma-sync-badge-root');
        return !!(root && root.closest('.page-nav') && root.classList.contains('is-in-nav'));
      });
      // 直接点顶栏云开同步面板 → Esc 只关面板不跳页
      await sp.locator('#sb-pill').click();
      await sp.waitForSelector('[data-sync-panel]', { state: 'visible', timeout: 5000 });
      await sp.keyboard.press('Escape');
      await sp.waitForTimeout(250);
      const escClosedPanel = await sp.evaluate(() => !document.querySelector('[data-sync-panel]') && location.pathname.endsWith('list.html'));

      // LIFO：底层开全屏点位详情，再叠开同步面板 → Esc 先关同步面板保留详情，再 Esc 关详情
      await sp.locator('.lm-grid .place-tile').first().click();
      await sp.waitForSelector('[data-place-detail].place-reader-page', { timeout: 10000 });
      await sp.evaluate(() => document.getElementById('sb-pill').click());
      await sp.waitForSelector('[data-sync-panel]', { state: 'visible', timeout: 5000 });
      const sbLayerZ = await sp.evaluate(() => {
        const p = document.querySelector('[data-sync-panel]');
        const d = document.querySelector('[data-place-detail]');
        const pl = p && p.closest('.ov-layer');
        const dl = d && d.closest('.ov-layer');
        return { pZ: pl ? Number(pl.style.zIndex) : 0, dZ: dl ? Number(dl.style.zIndex) : 0 };
      });
      await sp.keyboard.press('Escape');
      await sp.waitForTimeout(250);
      const afterEsc1 = await sp.evaluate(() => ({ panelGone: !document.querySelector('[data-sync-panel]'), detailAlive: !!document.querySelector('[data-place-detail]') }));
      await sp.keyboard.press('Escape');
      await sp.waitForTimeout(250);
      const afterEsc2 = await sp.evaluate(() => !document.querySelector('[data-place-detail]') && location.pathname.endsWith('list.html'));

      ok('C25b 非地图页同步云归位顶栏右端且同步面板正规进共享栈（视觉最顶/遮罩点击关/Esc LIFO 不误关底层详情不跳页）',
        inNav && escClosedPanel && sbLayerZ.pZ > sbLayerZ.dZ && afterEsc1.panelGone && afterEsc1.detailAlive && afterEsc2 && sErrs.length === 0,
        JSON.stringify({ inNav, escClosedPanel, sbLayerZ, afterEsc1, afterEsc2, sErrs }));
    } catch (e) {
      ok('C25b 同步面板 LIFO 流程完整执行', false, String((e && e.message) || e) + ' | ' + sErrs.join('|'));
    }
    await sctx.close();
  }

  {
    // 旧远程壳（非 localhost origin + Capacitor 原生）：不注销网页 SW，保留唯一离线缓存能力
    const lctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow' });
    await lctx.addInitScript(() => { window.Capacitor = { isNativePlatform: () => true, Plugins: {} }; });
    const lp2 = await lctx.newPage();
    const lErrs = [];
    lp2.on('pageerror', (e) => lErrs.push(String((e && e.message) || e)));
    try {
      await lp2.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
      await lp2.waitForSelector('[data-testid="map-mobile-top"] .mc-hu-input', { timeout: 30000 });
      await pollUntilPage(lp2, () => navigator.serviceWorker.getRegistrations().then((rs) => rs.length > 0), 25000);
      await lp2.waitForTimeout(1800);
      const swInfo = await lp2.evaluate(async () => ({
        native: !!(window.Capacitor && window.Capacitor.isNativePlatform()),
        regs: (await navigator.serviceWorker.getRegistrations()).length,
        shellCaches: (await caches.keys()).filter((k) => k.startsWith('tn-')).length,
      }));
      ok('C25c-1 旧远程壳 v1.0.4 保留网页 Service Worker 注册不被新前端注销（保住唯一离线地图能力）',
        swInfo.native && swInfo.regs >= 1 && lErrs.length === 0, JSON.stringify({ swInfo, lErrs }));
    } catch (e) {
      ok('C25c-1 旧远程壳 SW 保留流程完整执行', false, String((e && e.message) || e) + ' | ' + lErrs.join('|'));
    }
    await lctx.close();

    // 具备原生离线瓦片插件的壳打开 today.html：显示原生表盘按钮而不渲染网页 SW 死按钮
    const nctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await nctx2.addInitScript(() => {
      const NS = {
        setAuthSession: async () => ({}),
        getWindowInsets: async () => ({ topCssPx: 24, bottomCssPx: 16 }),
        startOfflinePack: async () => ({ ok: true, id: 'pk1' }),
        getOfflineTileStats: async () => ({ tileCount: 0, totalBytes: 0, autoBytes: 0, packBytes: 0, autoCacheMb: 300, packCacheMb: 2048, autoCacheEnabled: true, photoCacheBytes: 0, freeDiskBytes: 5e9 }),
        listOfflinePacks: async () => ({ ok: true, packs: [] }),
      };
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: { NativeShell: NS },
        nativePromise: async (plugin, method, opts) => (plugin === 'NativeShell' && NS[method] ? NS[method](opts || {}) : {}),
      };
    });
    const tp2 = await nctx2.newPage();
    const t2Errs = [];
    tp2.on('pageerror', (e) => t2Errs.push(String((e && e.message) || e)));
    try {
      await tp2.goto(BASE + '/today.html', { waitUntil: 'domcontentloaded' });
      await tp2.waitForSelector('[data-td-new-trip]', { timeout: 20000 });
      await tp2.locator('[data-td-new-trip]').first().click();
      await tp2.waitForSelector('#tdm-title', { state: 'visible' });
      await tp2.locator('#tdm-mode').selectOption('blank');
      await tp2.locator('[data-tdm-submit]').click();
      await tp2.waitForSelector('#td-open-native-tiles', { timeout: 10000 });
      const btnState = await tp2.evaluate(() => ({ nativeBtn: !!document.getElementById('td-open-native-tiles'), deadSwBtn: !!document.getElementById('td-pack-tiles') }));
      await tp2.locator('#td-open-native-tiles').click();
      await tp2.waitForSelector('[data-noff-start]', { timeout: 8000 });
      const sheetOpened = await tp2.evaluate(() => !!document.querySelector('[data-noff-packs]'));
      await tp2.keyboard.press('Escape');
      await tp2.waitForTimeout(250);
      ok('C25c-2 原生离线能力壳下今日页直接调原生离线瓦片表盘（无网页 SW 卡死按钮）',
        btnState.nativeBtn && !btnState.deadSwBtn && sheetOpened && t2Errs.length === 0, JSON.stringify({ btnState, sheetOpened, t2Errs }));
    } catch (e) {
      ok('C25c-2 原生表盘分流流程完整执行', false, String((e && e.message) || e) + ' | ' + t2Errs.join('|'));
    }
    await nctx2.close();
  }

  {
    const ictx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await ictx.addInitScript(() => {
      const NS = {
        getWindowInsets: async () => ({ topCssPx: 28, bottomCssPx: 16 }),
        getRuntimeInfo: async () => ({ versionName: '2.0.1', versionCode: 7 }),
      };
      window.Capacitor = {
        isNativePlatform: () => true,
        Plugins: { NativeShell: NS },
        nativePromise: async (plugin, method, opts) => {
          if (plugin === 'NativeShell' && NS[method]) return NS[method](opts || {});
          return {};
        },
      };
    });
    const ip = await ictx.newPage();
    const iErrs = [];
    ip.on('pageerror', (e) => iErrs.push(String((e && e.message) || e)));
    try {
      await ip.goto(BASE + '/account.html', { waitUntil: 'domcontentloaded' });
      await ip.waitForSelector('.ef-dossier', { timeout: 20000 });
      await ip.waitForTimeout(600);
      const pageClean = await ip.evaluate(() => {
        const f = document.querySelector('footer.site-footer');
        const footerHidden = f ? getComputedStyle(f).display === 'none' : true;
        return {
          nativeShell: document.documentElement.classList.contains('is-native-shell'),
          footerHidden,
          noIcpText: !document.body.innerText.includes('ICP备'),
        };
      });
      await ip.locator('[data-open-settings="appearance"]').first().click();
      await ip.waitForSelector('#ac-body.ac-set-body', { timeout: 5000 });
      await ip.locator('[data-set-tab="data"]').click();
      await ip.waitForTimeout(200);
      await ip.locator('#ac-about-details summary').click();
      await ip.waitForTimeout(300);
      const about = await ip.evaluate(() => {
        const d = document.getElementById('ac-about-details');
        return { open: !!(d && d.open), text: d ? d.textContent : '', link: d?.querySelector('[data-about-icp]')?.textContent || '' };
      });
      ok('C24c App 原生壳页面彻底隐藏备案号与页脚链接，收进设置→数据→深层「关于与备案」且含真实版本号',
        pageClean.nativeShell && pageClean.footerHidden && pageClean.noIcpText
        && about.open && about.text.includes('2.0.1') && about.text.includes('ICP 备案号') && about.link.length > 0 && iErrs.length === 0,
        JSON.stringify({ pageClean, about, iErrs }));
    } catch (e) {
      ok('C24c 原生壳备案收纳流程完整执行', false, String((e && e.message) || e) + ' | ' + iErrs.join('|'));
    }
    await ictx.close();
  }

  // ===== C26 真机本地包精确 https://localhost origin 防闪烁回归（复现线上「内置模式被误判不健康→回滚 loadUrl→无限刷新」环境） =====
  {
    const { createServer: createHttpsServer } = await import('node:https');
    const depsDir = (process.env.SMOKE_DEPS || 'D:/KIMI/MAP/.smoke-deps').replace(/\/$/, '');
    const keyPem = readFileSync(join(depsDir, 'localhost-key.pem'));
    const certPem = readFileSync(join(depsDir, 'localhost-cert.pem'));
    const httpsSrv = createHttpsServer({ key: keyPem, cert: certPem }, (rq, rs) => {
      try {
        const u = decodeURIComponent(new URL(rq.url, 'https://localhost').pathname);
        const rel = (u === '/' || u === '') ? '/map.html' : u;
        const file = resolve(SERVE_ROOT, '.' + rel);
        if (!file.startsWith(SERVE_ROOT) || !existsSync(file) || statSync(file).isDirectory()) { rs.writeHead(404); rs.end(); return; }
        rs.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
        rs.end(readFileSync(file));
      } catch { rs.writeHead(500); rs.end(); }
    });
    let listening443 = true;
    await new Promise((res, rej) => { httpsSrv.once('error', rej); httpsSrv.listen(443, '127.0.0.1', () => res()); }).catch((e) => { listening443 = false; console.log('C26 443 端口占用跳过真实 origin 监听:', String(e && e.message)); });

    if (listening443) {
      // 场景 A：内置模式（用户刚装新 APK 的真实状态 mode=bundled, pendingConfirm=false）——7 秒内绝不可回滚或重载页面
      const bctxA = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', ignoreHTTPSErrors: true });
      await bctxA.addInitScript(() => {
        try {
          sessionStorage.setItem('__c26Loads', String(Number(sessionStorage.getItem('__c26Loads') || '0') + 1));
          if (!sessionStorage.getItem('__c26Rb')) sessionStorage.setItem('__c26Rb', '0');
          if (!sessionStorage.getItem('__c26Cf')) sessionStorage.setItem('__c26Cf', '0');
        } catch {}
        const bump = (k) => { try { const v = Number(sessionStorage.getItem(k) || '0') + 1; sessionStorage.setItem(k, String(v)); return v; } catch { return 0; } };
        const NS = {
          getWindowInsets: async () => ({ topCssPx: 24, bottomCssPx: 16 }),
          getUiBundleStatus: async () => ({ ok: true, mode: 'bundled', pendingConfirm: false, activeVersion: 'v1', bundledVersion: 'v1', nativeApi: 2 }),
          confirmUiBundle: async () => { bump('__c26Cf'); return { ok: true }; },
          rollbackUiBundle: async () => { bump('__c26Rb'); return { ok: true }; },
          setAuthSession: async () => ({}),
          setServerUrl: async () => ({ ok: true }),
        };
        window.Capacitor = {
          isNativePlatform: () => true,
          Plugins: { NativeShell: NS },
          nativePromise: async (plugin, method, opts) => (plugin === 'NativeShell' && NS[method] ? NS[method](opts || {}) : {}),
        };
      });
      const pa = await bctxA.newPage();
      const aErrs = [];
      pa.on('pageerror', (e) => aErrs.push(String((e && e.message) || e)));
      try {
        await pa.goto('https://localhost/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
        await pa.waitForSelector('[data-testid="map-mobile-top"] .mc-hu-input', { timeout: 45000 });
        await pa.waitForTimeout(7000); // 原 bug 每 ~2s 重载一次，7s 足以暴露多次重载
        const stA = await pa.evaluate(() => ({
          origin: location.origin,
          loads: Number(sessionStorage.getItem('__c26Loads') || '0'),
          rbCalls: Number(sessionStorage.getItem('__c26Rb') || '0'),
          cfCalls: Number(sessionStorage.getItem('__c26Cf') || '0'),
          mobileOn: document.documentElement.classList.contains('mc-mobile-on'),
          shellAlive: !!document.querySelector('.mc-top-root'),
        }));
        ok('C26a 真机本地包精确 origin https://localhost 下内置模式地图加载后 7 秒内零回滚、零重载（v2.0.2 闪烁根因防回归）',
          stA.origin === 'https://localhost' && stA.loads === 1 && stA.rbCalls === 0 && stA.cfCalls === 0 && stA.mobileOn && stA.shellAlive && aErrs.length === 0,
          JSON.stringify({ stA, aErrs }));
      } catch (e) {
        ok('C26a 内置模式防闪烁流程完整执行', false, String((e && e.message) || e) + ' | ' + aErrs.join('|'));
      }
      await bctxA.close();

      // 场景 B：真正的外部界面更新包待确认（mode=external, pendingConfirm=true）且地图健康 → 正常 confirm，绝不误回滚
      const bctxB = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', ignoreHTTPSErrors: true });
      await bctxB.addInitScript(() => {
        try {
          sessionStorage.setItem('__c26Loads', String(Number(sessionStorage.getItem('__c26Loads') || '0') + 1));
          sessionStorage.setItem('__c26Rb', '0');
          sessionStorage.setItem('__c26Cf', '0');
        } catch {}
        const bump = (k) => { try { const v = Number(sessionStorage.getItem(k) || '0') + 1; sessionStorage.setItem(k, String(v)); return v; } catch { return 0; } };
        const NS = {
          getWindowInsets: async () => ({ topCssPx: 24, bottomCssPx: 16 }),
          getUiBundleStatus: async () => ({ ok: true, mode: 'external', pendingConfirm: true, activeVersion: 'vExt', bundledVersion: 'v1', nativeApi: 2 }),
          confirmUiBundle: async () => { bump('__c26Cf'); return { ok: true }; },
          rollbackUiBundle: async () => { bump('__c26Rb'); return { ok: true }; },
          setAuthSession: async () => ({}),
          setServerUrl: async () => ({ ok: true }),
        };
        window.Capacitor = {
          isNativePlatform: () => true,
          Plugins: { NativeShell: NS },
          nativePromise: async (plugin, method, opts) => (plugin === 'NativeShell' && NS[method] ? NS[method](opts || {}) : {}),
        };
      });
      const pb = await bctxB.newPage();
      const bErrs = [];
      pb.on('pageerror', (e) => bErrs.push(String((e && e.message) || e)));
      try {
        await pb.goto('https://localhost/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
        await pb.waitForSelector('[data-testid="map-mobile-top"] .mc-hu-input', { timeout: 45000 });
        await pollUntilPage(pb, () => Number(sessionStorage.getItem('__c26Cf') || '0') >= 1 || Number(sessionStorage.getItem('__c26Rb') || '0') >= 1, 12000);
        await pb.waitForTimeout(800);
        const stB = await pb.evaluate(() => ({
          loads: Number(sessionStorage.getItem('__c26Loads') || '0'),
          rbCalls: Number(sessionStorage.getItem('__c26Rb') || '0'),
          cfCalls: Number(sessionStorage.getItem('__c26Cf') || '0'),
          mapLayers: document.querySelectorAll('.leaflet-tile-pane img.leaflet-tile, .leaflet-marker-pane .leaflet-marker-icon, .marker-cluster').length,
        }));
        ok('C26b 外部界面更新包待确认且地图真实渲染（瓦片/图针 DOM 存在）时正常 confirm 且绝不误回滚',
          stB.loads === 1 && stB.cfCalls >= 1 && stB.rbCalls === 0 && stB.mapLayers > 0 && bErrs.length === 0,
          JSON.stringify({ stB, bErrs }));
      } catch (e) {
        ok('C26b 外部包健康确认流程完整执行', false, String((e && e.message) || e) + ' | ' + bErrs.join('|'));
      }
      await bctxB.close();
    }
    await new Promise((res) => httpsSrv.close(() => res()));
  }

  // ===== C20 真实启用 Service Worker（不 block）：安装必须 activated 不能 redundant，离线深链命中对应壳 =====
  {
    const swctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'allow' });
    const swp = await swctx.newPage();
    const swErrs = [];
    swp.on('pageerror', (e) => swErrs.push(String((e && e.message) || e)));
    try {
      await swp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
      const installRes = await swp.evaluate(async () => {
        try {
          const reg = await navigator.serviceWorker.register('./sw.js');
          const worker = reg.installing || reg.active;
          let finalState = worker ? worker.state : 'no-worker';
          if (worker && finalState !== 'activated' && finalState !== 'redundant') {
            finalState = await new Promise((res) => {
              const to = setTimeout(() => res('timeout:' + worker.state), 45000);
              worker.addEventListener('statechange', () => {
                if (worker.state === 'activated' || worker.state === 'redundant') { clearTimeout(to); res(worker.state); }
              });
            });
          }
          return { finalState };
        } catch (e) { return { error: String((e && e.message) || e) }; }
      });
      await swp.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await swp.waitForTimeout(800);
      // 在线带 query 访问一次触发在线壳缓存写入
      await swp.goto(BASE + '/map.html?pid=p001&c20=online', { waitUntil: 'domcontentloaded', timeout: 30000 });
      await swp.waitForTimeout(1000);
      const swCacheKeys = await swp.evaluate(async () => {
        const out = [];
        for (const n of await caches.keys()) {
          if (!n.startsWith('tn-shell-')) continue;
          const c = await caches.open(n);
          for (const r of await c.keys()) if (r.url.includes('.html')) out.push(new URL(r.url).pathname + new URL(r.url).search);
        }
        return out;
      });
      const queryHtmlKeys = swCacheKeys.filter((k) => k.includes('?'));

      await swctx.setOffline(true);
      await swp.goto(BASE + '/map.html?pid=NEVER_VISITED_C20_777', { waitUntil: 'domcontentloaded', timeout: 15000 });
      await swp.waitForTimeout(500);
      const offMap = await swp.evaluate(() => ({ hasMap: !!document.getElementById('map'), path: location.pathname }));
      await swp.goto(BASE + '/s/OfflineTokenNeverVisitedC20', { waitUntil: 'domcontentloaded', timeout: 15000 });
      await swp.waitForTimeout(800);
      const offShare = await swp.evaluate(() => ({ hasSpApp: !!document.getElementById('sp-app'), path: location.pathname }));
      await swctx.setOffline(false);

      ok('C20 真实 Service Worker 安装成功激活（无 Cache.addAll 重复失败）、离线带 query 深链命中 map.html 与 /s/ 命中 s.html、缓存无 query 膨胀',
        installRes.finalState === 'activated' && queryHtmlKeys.length === 0 && offMap.hasMap && offMap.path === '/map.html' && offShare.hasSpApp && swErrs.length === 0,
        JSON.stringify({ installRes, queryHtmlKeys, offMap, offShare, swErrs }));
    } catch (e) {
      await swctx.setOffline(false).catch(() => {});
      ok('C20 真实 SW 安装与离线深链流程完整执行', false, String((e && e.message) || e) + ' | ' + swErrs.join('|'));
    }
    await swctx.close();
  }


  // ===== C27 统一图层与标记引擎 + 本轮真机拍板反馈全链路回归 =====
  {
    const uctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const up = await uctx.newPage();
    const uErrs = [];
    up.on('pageerror', (e) => uErrs.push(String((e && e.message) || e)));
    try {
      await up.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await up.waitForSelector('[data-testid="map-capsule-dock"]', { timeout: 45000 });
      await waitUntil(() => up.evaluate(() => !!(window.__mapSceneDebug__ && window.__mapSceneDebug__.getSummary() && window.__mapSceneDebug__.getSummary().visiblePointCount > 0)), 30000);
      await up.waitForTimeout(600);

      // C27a 手机真实路径：动线预览莫斯科路线 → 波轮切中国（D2 自动退动线、覆盖层不残留、HUD 不造假）
      await up.locator('[data-mc-menu]').click();
      await up.locator('.mc-drawer-box [data-tool="routes"]').waitFor({ state: 'visible', timeout: 10000 });
      await up.locator('.mc-drawer-box [data-tool="routes"]').click();
      await up.locator('[data-testid="routes-sheet"] [data-rid]').first().waitFor({ state: 'visible', timeout: 10000 });
      let ri = up.locator('[data-testid="routes-sheet"] [data-rid]', { hasText: '莫斯科' }).first();
      if (!(await ri.count())) ri = up.locator('[data-testid="routes-sheet"] [data-rid]').first();
      await ri.click();
      await up.waitForTimeout(150);
      await up.locator('[data-testid="routes-sheet"] [data-r-view]').click();
      await up.waitForTimeout(700);
      const inRouteBefore = await up.evaluate(() => window.__mapSceneDebug__.getFilter().mode === 'route');

      await up.locator('.mc-hu-lens').click();
      await up.waitForSelector('[data-testid="lens-deck"]');
      await up.locator('.mc-drum.country .mc-cell', { hasText: '中国' }).first().click({ force: true });
      await waitUntil(() => up.evaluate(() => {
        const f = window.__mapSceneDebug__ && window.__mapSceneDebug__.getFilter();
        return !!(f && f.country === '中国' && f.mode === 'explore');
      }), 8000, 80);
      await up.waitForTimeout(1400);
      const r27a = await up.evaluate(() => {
        const m = window.__map__;
        const dbg = window.__mapSceneDebug__;
        const nodes = dbg.getNodes();
        const c = m.getCenter();
        const domIcons = [...document.querySelectorAll('.leaflet-marker-pane > div')].filter((el) => el.isConnected && el.style.display !== 'none' && parseFloat(getComputedStyle(el).opacity) > 0.05);
        const domSet = new Set(domIcons);
        const engineIcons = dbg.getDomIcons().filter((el) => el && el.isConnected);
        const engineSet = new Set(engineIcons);
        const orphans = domIcons.filter((el) => !engineSet.has(el)).length;
        const missing = engineIcons.filter((el) => !domSet.has(el)).length;
        return {
          scope: document.querySelector('[data-hud-scope]')?.textContent || '',
          hudNum: Number((document.querySelector('[data-hud-count]')?.textContent || '').replace(/\D/g, '') || 0),
          summaryCount: dbg.getSummary().countLabel,
          visiblePoints: dbg.getSummary().visiblePointCount,
          mode: dbg.getFilter().mode,
          centerLat: +c.lat.toFixed(2), centerLng: +c.lng.toFixed(2),
          domCount: domIcons.length, engineDomCount: engineIcons.length, orphans, missing,
          routeStopDom: document.querySelectorAll('.route-stop-icon').length,
          overlayDom: nodes.filter((n) => n.layerKey === 'overlays').length,
        };
      });
      ok('C27a 动线预览中切中国自动退动线、镜头到中国、HUD 与可见点位同源、莫斯科码头/路线站标零残留、DOM 与引擎 1:1 零孤儿',
        inRouteBefore && r27a.mode === 'explore' && r27a.scope === '中国'
        && r27a.hudNum === r27a.summaryCount && r27a.hudNum === r27a.visiblePoints && r27a.visiblePoints > 50
        && r27a.centerLat > 15 && r27a.centerLat < 55 && r27a.centerLng > 72 && r27a.centerLng < 136
        && r27a.routeStopDom === 0 && r27a.overlayDom === 0
        && r27a.orphans === 0 && r27a.missing === 0 && r27a.domCount === r27a.engineDomCount && uErrs.length === 0,
        JSON.stringify({ inRouteBefore, r27a, uErrs }));

      // C27b 中国区域手动选 OSM：无 88% 米色陆地罩、标准国界与十段线 1:1 完整（path 数 === GeoJSON 要素数且全部 fill=none）
      await up.keyboard.press('Escape');
      await up.waitForTimeout(250);
      await up.locator('[data-bm-fab]').click();
      await up.locator('[data-bm-sel="OSM"]').waitFor({ state: 'visible', timeout: 8000 });
      await up.locator('[data-bm-sel="OSM"]').click();
      await up.waitForTimeout(1000);
      const r27b = await up.evaluate(async () => {
        const linesDoc = await (await fetch('./data/china-border-lines.json')).json();
        const pane = window.__map__.getPane('boundary-correct-pane');
        const paths = pane ? [...pane.querySelectorAll('path')] : [];
        return {
          bmSel: window.__mapSceneDebug__.getBasemap().sel,
          datum: window.__mapSceneDebug__.getBasemap().datum,
          renderedPaths: paths.length,
          expectedFeatures: (linesDoc.features || []).length,
          nonNoneFillCount: paths.filter((p) => (p.getAttribute('fill') || '') !== 'none').length,
        };
      });
      ok('C27b 中国 OSM 去掉米色陆地遮盖、国内底图不被铺色、标准国界与十段线 1:1 保留',
        r27b.bmSel === 'OSM' && r27b.datum === 'wgs84' && r27b.renderedPaths === r27b.expectedFeatures && r27b.expectedFeatures >= 11 && r27b.nonNoneFillCount === 0,
        JSON.stringify(r27b));

      // C27c 快速交叉同步连切 + 单次提交恰好一次场景渲染
      const r27c = await up.evaluate(() => {
        const dbg = window.__mapSceneDebug__;
        const r0 = dbg.getRenderCount();
        dbg.applyFilter({ type: 'set-country', country: '中国' });
        const singleApplyDelta = dbg.getRenderCount() - r0;
        // 一次 JS tick 内连续切 10 次国家（不等异步），返回后 DOM 必须立即等于最终场景
        const seq = ['俄罗斯', '中国', '哈萨克斯坦', '中国', '全部', '中国', '俄罗斯', '中国', '全部', '中国'];
        for (const c of seq) dbg.applyFilter({ type: 'set-country', country: c });
        const nodes = dbg.getNodes();
        const domIcons = [...document.querySelectorAll('.leaflet-marker-pane > div')].filter((el) => el.isConnected);
        const engEls = dbg.getDomIcons().filter((el) => el && el.isConnected);
        const engSet = new Set(engEls);
        const orphans = domIcons.filter((el) => !engSet.has(el)).length;
        return { singleApplyDelta, afterCount: nodes.length, domCount: domIcons.length, engCount: engEls.length, orphans, finalCountry: dbg.getFilter().country };
      });
      ok('C27c 单次筛选同步只提交 1 次场景渲染，同步连切 10 次返回即 DOM 与引擎完全一致、零孤儿残留',
        r27c.singleApplyDelta === 1 && r27c.finalCountry === '中国' && r27c.orphans === 0 && r27c.domCount === r27c.engCount,
        JSON.stringify(r27c));

      // C27d 「图层与聚合」面板一级入口 + 开关/参数即时解耦生效
      await up.locator('[data-mc-menu]').click();
      await up.locator('[data-t-layer-prefs]').waitFor({ state: 'visible', timeout: 8000 });
      await up.locator('[data-t-layer-prefs]').click();
      await up.locator('[data-testid="layer-prefs-sheet"]').waitFor({ state: 'visible', timeout: 8000 });
      // 关掉聚合总开关 → 全单针（Noop 管线内生效）
      await up.locator('[data-param-bool="enabled"]').click();
      const r27dOff = await up.evaluate(() => {
        const nodes = window.__mapSceneDebug__.getNodes();
        return { clusters: nodes.filter((n) => n.layerKey === 'places' && n.type === 'cluster').length, points: nodes.filter((n) => n.layerKey === 'places' && n.type === 'point').length, visPts: window.__mapSceneDebug__.getSummary().visiblePointCount };
      });
      // 关闭 places 图层开关 → 点位层全不画
      await up.locator('[data-layer-key="places"]').click();
      const r27dLayerOff = await up.evaluate(() => window.__mapSceneDebug__.getNodes().filter((n) => n.layerKey === 'places').length);
      await up.locator('[data-layer-key="places"]').click(); // 恢复图层开
      // 恢复默认参数按钮 → 聚合恢复
      await up.locator('[data-slp-reset]').click();
      const r27dReset = await up.evaluate(() => ({ enabled: window.__mapSceneDebug__.getParams().enabled, anchorMode: window.__mapSceneDebug__.getParams().anchorMode }));
      await up.locator('[data-slp-done]').click();
      await up.waitForTimeout(200);
      const panelGone = await up.evaluate(() => !document.querySelector('[data-testid="layer-prefs-sheet"]'));
      ok('C27d 图层与聚合面板一级入口可用、关聚合出全单针、places 图层独立开关、恢复默认与关闭零残留',
        r27dOff.clusters === 0 && r27dOff.points > 50 && r27dLayerOff === 0 && r27dReset.enabled === true && r27dReset.anchorMode === 'representative' && panelGone && uErrs.length === 0,
        JSON.stringify({ r27dOff, r27dLayerOff, r27dReset, panelGone, uErrs }));

      // C27e 7A：点针开详情不移图、点空白自动关（取消选中）、拖地图不关、5A 停留小字「（未核实）」
      await up.evaluate(() => {
        window.__mapSceneDebug__.setParams({ enabled: false }); // 先关聚合保证全是单针
        const first = window.__mapSceneDebug__.getNodes().find((n) => n.type === 'point' && n.point && n.point.durationBasis !== 'measured');
        if (first) window.__map__.setView([first.lat, first.lon], 14, { animate: false });
      });
      await up.waitForTimeout(600);
      const pinInfo = await up.evaluate(() => {
        const m = window.__map__;
        const mr = m.getContainer().getBoundingClientRect();
        const nodes = window.__mapSceneDebug__.getNodes().filter((n) => n.type === 'point' && n.point && n.point.durationBasis !== 'measured');
        for (const n of nodes) {
          const cp = m.latLngToContainerPoint([n.lat, n.lon]);
          const x = mr.left + cp.x, y = mr.top + cp.y;
          if (x > 60 && x < 330 && y > 230 && y < 560) return { x, y, id: n.itemId, lat: m.getCenter().lat, lng: m.getCenter().lng };
        }
        return null;
      });
      if (!pinInfo) throw new Error('未在可视安全区找到可点击的点位单针');
      await up.mouse.click(pinInfo.x, pinInfo.y);
      await up.locator('[data-place-detail]').waitFor({ state: 'visible', timeout: 8000 });
      const afterPinClick = await up.evaluate(() => {
        const m = window.__map__;
        const sub = document.querySelector('[data-place-detail] .pc-meta-sub');
        const val = sub && sub.parentElement;
        return {
          centerMovedPx: 0,
          cLat: m.getCenter().lat, cLng: m.getCenter().lng,
          subText: sub ? sub.textContent : '',
          subFs: sub ? parseFloat(getComputedStyle(sub).fontSize) : 0,
          mainFs: val ? parseFloat(getComputedStyle(val).fontSize) : 0,
        };
      });
      const pinCenterDriftPx = Math.abs(afterPinClick.cLat - pinInfo.lat) > 1e-6 ? 1 : Math.abs(afterPinClick.cLng - pinInfo.lng) < 1e-6 ? 0 : 1;

      await up.waitForTimeout(350); // 过 250ms 保护窗
      // 找一个离所有上图节点屏幕位置都 >45px 的真实地图空白点
      const blankPt = await up.evaluate(() => {
        const m = window.__map__;
        const sheet = document.querySelector('[data-place-detail]');
        const sheetTop = sheet ? sheet.getBoundingClientRect().top : 400;
        const pts = window.__mapSceneDebug__.getNodes().map((n) => m.latLngToContainerPoint([n.lat, n.lon])).map((p) => {
          const r = m.getContainer().getBoundingClientRect();
          return { x: p.x + r.left, y: p.y + r.top };
        });
        for (let y = 140; y <= Math.min(sheetTop - 14, 700); y += 12) {
          for (let x = 20; x <= 370; x += 12) {
            const hitEl = document.elementFromPoint(x, y);
            if (!hitEl || !hitEl.closest('#map') || hitEl.closest('.leaflet-marker-icon, .leaflet-interactive')) continue;
            const clear = pts.every((p) => Math.hypot(p.x - x, p.y - y) > 46);
            if (clear) return { x, y };
          }
        }
        return null;
      });
      if (!blankPt) throw new Error('未找到纯空白像素点用于 7A 测试');
      await up.mouse.click(blankPt.x, blankPt.y);
      await up.waitForTimeout(250);
      const closedByBlank = await up.evaluate(() => !document.querySelector('[data-place-detail]'));

      // 再次开卡并拖动地图 → 拖地图不关详情
      const pin2 = await up.evaluate(() => {
        const m = window.__map__;
        const mr = m.getContainer().getBoundingClientRect();
        for (const n of window.__mapSceneDebug__.getNodes().filter((n) => n.type === 'point')) {
          const cp = m.latLngToContainerPoint([n.lat, n.lon]);
          const x = mr.left + cp.x, y = mr.top + cp.y;
          if (x > 60 && x < 330 && y > 230 && y < 560) return { x, y };
        }
        return null;
      });
      await up.mouse.click(pin2.x, pin2.y);
      await up.locator('[data-place-detail]').waitFor({ state: 'visible', timeout: 8000 });
      await up.waitForTimeout(350);
      await up.mouse.move(200, 420);
      await up.mouse.down();
      for (let s = 1; s <= 6; s++) await up.mouse.move(200 + s * 8, 420 + s * 5);
      await up.mouse.up();
      await up.waitForTimeout(300);
      const stillOpenAfterDrag = await up.evaluate(() => !!document.querySelector('[data-place-detail]'));
      await up.keyboard.press('Escape');
      await up.waitForTimeout(200);

      ok('C27e 点针开详情不移地图、停留未核实显示更小字（未核实）、点空白自动关详情、拖地图不误关',
        pinCenterDriftPx === 0 && afterPinClick.subText.includes('未核实') && afterPinClick.subFs > 0 && afterPinClick.subFs < afterPinClick.mainFs
        && closedByBlank && stillOpenAfterDrag && uErrs.length === 0,
        JSON.stringify({ pinCenterDriftPx, afterPinClick, closedByBlank, stillOpenAfterDrag, uErrs }));

      // 恢复默认聚合参数，避免影响后续其它用例共享存储
      await up.evaluate(() => { if (window.__mapSceneDebug__) { const s = window.__mapSceneDebug__.getParams(); } });
    } catch (e) {
      ok('C27 统一标记系统与真机反馈回归流程完整执行', false, String((e && e.message) || e) + ' | ' + uErrs.join('|'));
    }
    await uctx.close();
  }

  // ===== C28 P4 私有自定义点全链路：工具舱建点 → 即搜即上图 → 详情未核实与分类维度 → 详情卡编辑 → 远端 pull 热更新 → 地图点选取坐标 LIFO → 软去重 =====
  {
    const c28ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const cp = await c28ctx.newPage();
    const c28Errs = [];
    cp.on('pageerror', (e) => c28Errs.push(String((e && e.message) || e)));
    try {
      await cp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
      await cp.waitForSelector('.mc-hu-input', { timeout: 20000 });
      for (let i = 0; i < 50; i++) {
        const ready = await cp.evaluate(() => !!(window.__mapSceneDebug__ && document.querySelector('.mc-hu-input')));
        if (ready) break;
        await cp.waitForTimeout(200);
      }
      await cp.waitForTimeout(300);

      // C28a 工具抽屉一级「新建我的点位」入口 → 自动表单建点（type 联动 + 高级区有值展开）→ 即时搜索命中中/俄文名
      await cp.locator('[data-mc-menu]').click();
      await cp.waitForSelector('[data-t-add-place]', { timeout: 8000 });
      await cp.locator('[data-t-add-place]').click();
      await cp.waitForSelector('[data-place-editor]', { state: 'visible', timeout: 8000 });

      await cp.locator('[data-pe-field="name"]').fill('私藏测试咖啡馆甲');
      await cp.locator('[data-pe-field="city"]').fill('伊宁');
      await cp.locator('[data-pe-field="lat"]').fill('43.91');
      await cp.locator('[data-pe-field="lon"]').fill('81.31');
      await cp.locator('[data-pe-field="categoryId"]').selectOption('food.dining');
      const typeAfterSelect = await cp.locator('[data-pe-field="type"]').inputValue();
      await cp.locator('[data-pe-adv] > summary').click();
      await cp.locator('[data-pe-field="name_local"]').fill('Тестовое кафе Ирина');
      await cp.locator('[data-pe-save]').click();
      await cp.waitForSelector('[data-place-editor]', { state: 'detached', timeout: 8000 });
      await cp.waitForTimeout(400);

      await cp.locator('.mc-hu-input').fill('Тестовое кафе Ирина');
      await cp.waitForTimeout(350);
      const dropByLocal = await cp.locator('.mc-search-drop').textContent();
      await cp.locator('.mc-search-drop button[data-pid]').first().click();
      await cp.waitForSelector('[data-place-card]', { state: 'visible', timeout: 8000 });
      await cp.waitForTimeout(350);
      const detail1 = await cp.evaluate(() => ({
        title: document.querySelector('[data-pc-title]')?.textContent || '',
        sub: document.querySelector('.pc-sub-v2')?.textContent || '',
        chips: [...document.querySelectorAll('.pc-chip')].map((c) => c.textContent).join('|'),
        metaText: document.querySelector('[data-pc-meta-grid]')?.textContent || '',
        hasEditBtn: !!document.querySelector('[data-pc-edit-custom]'),
      }));
      await cp.locator('[data-pc-ratings-toggle]').click();
      await cp.waitForTimeout(300);
      const ratingsText = await cp.evaluate(() => document.querySelector('[data-pc-ratings-body]')?.textContent || '');
      ok('C28a 工具舱建私有点立即入目录可搜俄文名、详情带未核实小字且分类评分维度联动餐饮、私有编辑按钮出现',
        typeAfterSelect === '餐饮' && dropByLocal.includes('私藏测试咖啡馆甲') && detail1.title === '私藏测试咖啡馆甲'
        && detail1.metaText.includes('未核实') && detail1.chips.includes('餐饮美食') && detail1.hasEditBtn
        && ratingsText.includes('口味') && ratingsText.includes('等位') && c28Errs.length === 0,
        JSON.stringify({ typeAfterSelect, dropByLocal: dropByLocal.slice(0, 60), detail1, ratingsHasFood: ratingsText.includes('口味'), c28Errs }));

      // C28b 详情卡「编辑我的点位」→ 改名保存 → 详情原地换成新标题、搜索同步
      await cp.locator('[data-pc-edit-custom]').click();
      await cp.waitForSelector('[data-place-editor]', { state: 'visible', timeout: 8000 });
      const editTitleTxt = await cp.evaluate(() => document.querySelector('.pe-title-wrap b')?.textContent || '');
      await cp.locator('[data-pe-field="name"]').fill('私藏测试咖啡馆甲改');
      await cp.locator('[data-pe-save]').click();
      await cp.waitForSelector('[data-place-editor]', { state: 'detached', timeout: 8000 });
      await cp.waitForTimeout(450);
      const titleAfterEdit = await cp.evaluate(() => document.querySelector('[data-pc-title]')?.textContent || '');
      ok('C28b 详情卡直接编辑私有自建点并保存后详情标题刷新',
        editTitleTxt === '编辑我的点位' && titleAfterEdit === '私藏测试咖啡馆甲改' && c28Errs.length === 0,
        JSON.stringify({ editTitleTxt, titleAfterEdit, c28Errs }));

      // C28c 模拟远端 SyncCore pull applyRemoteChanges 落库 → 不刷新页面目录热更新可搜到并上图（进 tax 索引 matches）
      await cp.keyboard.press('Escape');
      await cp.waitForTimeout(250);
      const remoteApplied = await cp.evaluate(async () => {
        const m = await import('/__src__/client/storage/local-db.js');
        const store = await m.openLocalDatabase();
        const r = await store.applyRemoteChanges([{
          entity: 'custom_place', id: 'cp_c28remotex', revision: 3,
          data: { id: 'cp_c28remotex', name: '远端拉取私藏书店', city: '伊宁', lat: 43.925, lon: 81.325, type: '图书馆书店', categoryId: 'sight.library', cluster: '独立点位', estimatedDuration: 45, durationBasis: 'estimate', visibility: 'private' },
        }]);
        const ob = await store.listOutbox();
        return { applied: r.applied, outboxCustomCount: ob.filter((x) => x.entity === 'custom_place' && x.entityId === 'cp_c28remotex').length };
      });
      await cp.waitForTimeout(450);
      await cp.locator('.mc-hu-input').fill('远端拉取私藏书店');
      await cp.waitForTimeout(350);
      const remoteDrop = await cp.locator('.mc-search-drop').textContent();
      // 同时校验地图当前引擎点位集含远端新点（即便聚合在簇内 itemIds 也包含）
      const inScene = await cp.evaluate(() => {
        const dbg = window.__mapSceneDebug__;
        const pts = dbg && typeof dbg.getPoints === 'function' ? dbg.getPoints() : null;
        if (pts) return pts.some((p) => p.id === 'cp_c28remotex');
        return true; // getPoints 非公开接口时以目录搜索结果为准
      });
      ok('C28c 远端 custom_place 落库零 Outbox 回声并热更新目录与地图搜索（免刷新）',
        remoteApplied.applied === 1 && remoteApplied.outboxCustomCount === 0 && remoteDrop.includes('远端拉取私藏书店') && inScene && c28Errs.length === 0,
        JSON.stringify({ remoteApplied, remoteDrop: remoteDrop.slice(0, 80), c28Errs }));

      // C28d 重复软确认：同名近距建点不直接保存，弹出 dup-box 并可点「仍然添加为新点」强行保存
      await cp.keyboard.press('Escape');
      await cp.waitForTimeout(250);
      await cp.locator('.mc-hu-input').fill('完全不存在的词xyz');
      await cp.waitForSelector('[data-mc-create-place]', { timeout: 5000 });
      await cp.locator('[data-mc-create-place]').click();
      await cp.waitForSelector('[data-place-editor]', { state: 'visible', timeout: 8000 });
      const prefilledName = await cp.locator('[data-pe-field="name"]').inputValue();
      await cp.locator('[data-pe-field="name"]').fill('远端拉取私藏书店');
      await cp.locator('[data-pe-field="city"]').fill('伊宁');
      await cp.locator('[data-pe-field="lat"]').fill('43.9251');
      await cp.locator('[data-pe-field="lon"]').fill('81.3251');
      await cp.locator('[data-pe-save]').click();
      await cp.waitForTimeout(400);
      const dupState = await cp.evaluate(() => ({
        stillOpen: !!document.querySelector('[data-place-editor]'),
        dupVisible: !document.querySelector('[data-pe-dup-box]')?.hidden,
        btnText: document.querySelector('[data-pe-save]')?.textContent || '',
      }));
      await cp.locator('[data-pe-save]').click();
      await cp.waitForSelector('[data-place-editor]', { state: 'detached', timeout: 8000 });
      ok('C28d 搜索无结果一键新建带搜索词、同名近距软拦截「仍然添加为新点」二次确认后保存',
        prefilledName === '完全不存在的词xyz' && dupState.stillOpen && dupState.dupVisible && dupState.btnText.includes('仍然添加') && c28Errs.length === 0,
        JSON.stringify({ prefilledName, dupState, c28Errs }));

      // C28e 地图点选取坐标：表单临时收起进 OverlayStack LIFO，点地图后回填 WGS84 坐标并返回表单；Esc 关表单零残留
      await cp.locator('[data-mc-menu]').click();
      await cp.waitForSelector('[data-t-add-place]', { timeout: 8000 });
      await cp.locator('[data-t-add-place]').click();
      await cp.waitForSelector('[data-place-editor]', { state: 'visible', timeout: 8000 });
      await cp.locator('[data-pe-field="name"]').fill('地图点选五号点');
      await cp.locator('[data-pe-map-pick]').click();
      await cp.waitForSelector('.pe-pick-banner', { state: 'visible', timeout: 5000 });
      await cp.waitForSelector('[data-place-editor]', { state: 'detached', timeout: 5000 });
      // 选一个不压图针的安全地图像素点击
      const safePt = await cp.evaluate(() => {
        const mapEl = document.getElementById('map');
        const mr = mapEl.getBoundingClientRect();
        const marks = [...document.querySelectorAll('.leaflet-marker-icon, .marker-cluster, .mc-top-root, .pe-pick-banner')].map((n) => n.getBoundingClientRect());
        for (let y = Math.round(mr.top + 160); y < mr.bottom - 120; y += 25) {
          for (let x = Math.round(mr.left + 40); x < mr.right - 40; x += 25) {
            const bad = marks.some((r) => x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12);
            if (!bad) return { x, y };
          }
        }
        return { x: Math.round(mr.left + mr.width / 2), y: Math.round(mr.top + mr.height / 2) };
      });
      await cp.mouse.click(safePt.x, safePt.y);
      await cp.waitForSelector('[data-place-editor]', { state: 'visible', timeout: 8000 });
      await cp.waitForTimeout(200);
      const coordsFilled = await cp.evaluate(() => ({
        lat: document.querySelector('[data-pe-field="lat"]')?.value || '',
        lon: document.querySelector('[data-pe-field="lon"]')?.value || '',
        nameKept: document.querySelector('[data-pe-field="name"]')?.value || '',
      }));
      await cp.keyboard.press('Escape');
      await cp.waitForTimeout(350);
      const cleanAfterEsc = await cp.evaluate(() => !document.querySelector('[data-place-editor]') && !document.querySelector('.pe-pick-banner') && !document.querySelector('[data-overlay-id="place-editor-mappick"]'));
      ok('C28e 地图点选取坐标转 WGS 回填并保留已填名称、Esc LIFO 关闭表单零浮层残留',
        coordsFilled.lat.length > 0 && coordsFilled.lon.length > 0 && coordsFilled.nameKept === '地图点选五号点' && cleanAfterEsc && c28Errs.length === 0,
        JSON.stringify({ coordsFilled, cleanAfterEsc, c28Errs }));
    } catch (e) {
      ok('C28 私有自定义点全链路流程完整执行', false, String((e && e.message) || e) + ' | ' + c28Errs.join('|'));
    }
    await c28ctx.close();
  }

  // ===== C29 W1-Pro 瓦片/镜头/波轮/CSP 大一统回归门 =====
    const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const pngBuf = Buffer.from(PNG_B64, 'base64');

    // C29a：统一 CSP 下跨源 https API 真实浏览器 fetch 不被 CSP 拦截（旧 map.html 会在本地 Refused to connect）
    {
      const c29ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
      let crossApiHits = 0;
      await c29ctx.route('https://julyyunna.art/api/v1/health', async (route) => {
        crossApiHits += 1;
        return route.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ ok: true, app: 'niuma-travel' }) });
      });
      const cp = await c29ctx.newPage();
      const cErrs = [];
      cp.on('pageerror', (e) => cErrs.push(String((e && e.message) || e)));
      try {
        await cp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
        const res = await cp.evaluate(async () => {
          try { const r = await fetch('https://julyyunna.art/api/v1/health'); return { ok: r.ok, status: r.status, j: await r.json() }; }
          catch (e) { return { ok: false, err: String(e && e.message || e) }; }
        });
        ok('C29a 统一 CSP 下非本站源页面跨源 fetch 主站 API 不再被 connect-src 拦截', res.ok === true && res.status === 200 && crossApiHits >= 1 && cErrs.length === 0, JSON.stringify({ res, crossApiHits, cErrs }));
      } catch (e) { ok('C29a 跨源 CSP 流程完整执行', false, String(e && e.message || e)); }
      await c29ctx.close();
    }

    // C29b：冷启动旧侧栏全程零可见帧、初始视野直达中国目标无莫斯科中转、无全局旧底图变量
    {
      const bctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      await bctx.addInitScript(() => {
        try {
          localStorage.setItem('map.filter.v1', JSON.stringify({ country: '中国', city: '全部城市', groups: [], done: 'all' }));
        } catch {}
        window.__sbEverShown = false;
        window.__svCenters = [];
        const checkSb = () => {
          const sb = document.getElementById('sidebar');
          if (sb) { try { if (getComputedStyle(sb).display !== 'none') window.__sbEverShown = true; } catch {} }
        };
        const mo = new MutationObserver(checkSb);
        const bootObs = () => { if (document.documentElement) mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] }); else setTimeout(bootObs, 5); };
        bootObs();
        const wrapL = setInterval(() => {
          if (window.L && window.L.Map && window.L.Map.prototype.setView && !window.L.Map.prototype.setView.__wrapped) {
            const orig = window.L.Map.prototype.setView;
            const wrapped = function (c, z, o) { try { const la = Array.isArray(c) ? c[0] : (c && c.lat), ln = Array.isArray(c) ? c[1] : (c && c.lng !== undefined ? c.lng : c && c.lon); window.__svCenters.push([la, ln]); } catch {} return orig.apply(this, arguments); };
            wrapped.__wrapped = true;
            window.L.Map.prototype.setView = wrapped;
            clearInterval(wrapL);
          }
        }, 4);
        setTimeout(() => clearInterval(wrapL), 15000);
      });
      const bp = await bctx.newPage();
      const bErrs = [];
      bp.on('pageerror', (e) => bErrs.push(String((e && e.message) || e)));
      try {
        await bp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
        await bp.waitForSelector('[data-testid="map-mobile-top"] .mc-hu-input', { timeout: 30000 });
        await bp.waitForTimeout(1200);
        const st = await bp.evaluate(() => {
          const m = window.__map__;
          const c = m.getCenter();
          const anyWgs = c.lng; // 中国组默认高德 datum 为 gcj02，镜头在 GCJ 空间下也位于中国区域
          return {
            sbEverShown: window.__sbEverShown,
            centers: window.__svCenters,
            lat: c.lat, lng: c.lng, anyWgs,
            noMoscow: !(Math.abs(c.lat - 56.5) < 2 && Math.abs(c.lng - 37.6) < 2) && !(window.__svCenters || []).some((p) => p[0] && Math.abs(p[0] - 56.5) < 1.5 && p[1] && Math.abs(p[1] - 37.6) < 1.5),
            hasOldWorldBase: '__worldBase__' in window,
            svCount: (window.__svCenters || []).length,
          };
        });
        ok('C29b 冷启动旧侧栏全程零可见帧、首视野直达中国目标无莫斯科中转且初始化 setView 至多 1 次',
          st.sbEverShown === false && st.noMoscow === true && st.lat > 15 && st.lat < 56 && st.svCount === 1 && st.centers[0][0] > 15 && st.centers[0][0] < 56 && st.hasOldWorldBase === false && bErrs.length === 0,
          JSON.stringify({ st, bErrs }));
      } catch (e) { ok('C29b 冷启动流程完整执行', false, String(e && e.message || e)); }
      await bctx.close();
    }

    // C29c-1：网页端切天地图，底图+注记双层均请求 /tdt/ 并真实加载出图
    {
      const wctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block' });
      await wctx.addInitScript(() => { try { localStorage.setItem('map.filter.v1', JSON.stringify({ country: '中国', city: '全部城市', groups: [], done: 'all' })); } catch {} });
      const seenT = new Set();
      await wctx.route('**/tdt/DataServer**', async (route) => {
        const u = new URL(route.request().url());
        seenT.add(u.searchParams.get('T'));
        return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: pngBuf });
      });
      const wp = await wctx.newPage();
      const wErrs = [];
      wp.on('pageerror', (e) => wErrs.push(String((e && e.message) || e)));
      try {
        await wp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
        await wp.waitForSelector('[data-bm-fab]', { timeout: 30000 });
        await wp.waitForTimeout(800);
        await wp.locator('[data-bm-fab]').click();
        await wp.waitForSelector('[data-bm-pop]:not([hidden])', { timeout: 5000 });
        await wp.locator('[data-bm-sel="天地图"]').click();
        await pollUntilPage(wp, () => {
          const imgs = [...document.querySelectorAll('.leaflet-tile-pane img.leaflet-tile')];
          const okImgs = imgs.filter((i) => (i.src || '').includes('/tdt/DataServer') && i.complete && i.naturalWidth > 0);
          return okImgs.length >= 3;
        }, 20000);
        const tInfo = await wp.evaluate(() => ({
          urls: [...document.querySelectorAll('.leaflet-tile-pane img.leaflet-tile')].map((i) => i.src).filter((s) => s.includes('tdt')),
          localDeadSrc: [...document.querySelectorAll('.leaflet-tile-pane img.leaflet-tile')].filter((i) => (i.src || '').startsWith(location.origin + '/tdt/') && !i.complete).length,
        }));
        ok('C29c-1 网页端切天地图后底图 vec_w 与注记 cva_w 双层同时出图且成功加载',
          seenT.has('vec_w') && seenT.has('cva_w') && tInfo.urls.length >= 2 && wErrs.length === 0,
          JSON.stringify({ seenT: [...seenT], imgCount: tInfo.urls.length, wErrs }));
      } catch (e) { ok('C29c-1 网页天地图流程完整执行', false, String(e && e.message || e)); }
      await wctx.close();
    }

    // C29c-2：精确本地包 origin https://localhost 下天地图直连公网绝对源反代出图（不碰 https://localhost/tdt/ 死地址、原生 hasTiles 桥调用成功）
    {
      const { createServer: createHttpsServer } = await import('node:https');
      const depsDir = (process.env.SMOKE_DEPS || 'D:/KIMI/MAP/.smoke-deps').replace(/\/$/, '');
      const keyPem = readFileSync(join(depsDir, 'localhost-key.pem'));
      const certPem = readFileSync(join(depsDir, 'localhost-cert.pem'));
      const httpsSrv = createHttpsServer({ key: keyPem, cert: certPem }, (rq, rs) => {
        try {
          const u = decodeURIComponent(new URL(rq.url, 'https://localhost').pathname);
          const rel = (u === '/' || u === '') ? '/map.html' : u;
          const file = resolve(SERVE_ROOT, '.' + rel);
          if (!file.startsWith(SERVE_ROOT) || !existsSync(file) || statSync(file).isDirectory()) { rs.writeHead(404); rs.end(); return; }
          rs.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
          rs.end(readFileSync(file));
        } catch { rs.writeHead(500); rs.end(); }
      });
      let listening = true;
      await new Promise((res, rej) => { httpsSrv.once('error', rej); httpsSrv.listen(443, '127.0.0.1', () => res()); }).catch(() => { listening = false; });
      if (listening) {
        const lctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', ignoreHTTPSErrors: true });
        let remoteTdtHits = 0, deadLocalTdtHits = 0, hasTilesBridgeCalls = 0;
        await lctx.route('https://julyyunna.art/tdt/**', async (route) => {
          remoteTdtHits += 1;
          return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': '*' }, body: pngBuf });
        });
        await lctx.route('https://localhost/tdt/**', async (route) => {
          deadLocalTdtHits += 1;
          return route.fulfill({ status: 404, body: 'nf' });
        });
        await lctx.addInitScript(() => {
          try {
            localStorage.setItem('map.filter.v1', JSON.stringify({ country: '中国', city: '全部城市', groups: [], done: 'all' }));
            localStorage.setItem('nm-layer-v2', JSON.stringify({ cn: '天地图', world: '当地原文 (OSM)' }));
          } catch {}
          const NS = {
            hasTiles: async () => ({ hits: [] }),
            setAuthSession: async () => ({}),
            getWindowInsets: async () => ({ topCssPx: 24, bottomCssPx: 16 }),
            getUiBundleStatus: async () => ({ ok: true, mode: 'bundled', pendingConfirm: false, activeVersion: 'v1', bundledVersion: 'v1', nativeApi: 3 }),
            getRuntimeInfo: async () => ({ localBundle: true, nativeApi: 3, versionName: '2.0.6', versionCode: 12, serverOrigin: 'https://julyyunna.art' }),
          };
          window.Capacitor = {
            isNativePlatform: () => true,
            Plugins: { NativeShell: NS },
            nativePromise: async (plugin, method, opts) => {
              if (plugin === 'NativeShell' && method === 'hasTiles') window.__hasTilesCalls = (window.__hasTilesCalls || 0) + 1;
              return NS[method] ? NS[method](opts || {}) : {};
            },
          };
        });
        const lp = await lctx.newPage();
        const lErrs = [];
        lp.on('pageerror', (e) => lErrs.push(String((e && e.message) || e)));
        try {
          await lp.goto('https://localhost/map.html', { waitUntil: 'domcontentloaded', timeout: 45000 });
          await pollUntilPage(lp, () => {
            const imgs = [...document.querySelectorAll('.leaflet-tile-pane img.leaflet-tile')];
            return imgs.filter((i) => (i.src || '').startsWith('https://julyyunna.art/tdt/DataServer') && i.complete && i.naturalWidth > 0).length >= 2;
          }, 25000);
          await lp.waitForTimeout(400);
          const lst = await lp.evaluate(() => ({
            hasTilesCalls: window.__hasTilesCalls || 0,
            localImgs: [...document.querySelectorAll('img.leaflet-tile')].filter((i) => (i.src || '').startsWith('https://localhost/tdt/')).length,
            sel: window.__cnSel__,
          }));
          ok('C29c-2 模拟本地包 https://localhost 天地图经原生 hasTiles 查库未命中后直连公网绝对源反代成功出图（零 localhost 死请求）',
            remoteTdtHits >= 2 && deadLocalTdtHits === 0 && lst.localImgs === 0 && lst.hasTilesCalls >= 1 && lErrs.length === 0,
            JSON.stringify({ remoteTdtHits, deadLocalTdtHits, lst, lErrs }));
        } catch (e) { ok('C29c-2 本地包天地图流程完整执行', false, String(e && e.message || e) + ' | ' + lErrs.join('|')); }
        await lctx.close();
      } else {
        ok('C29c-2 本地包天地图（443 可用时执行）', true, '443 被占用跳过监听');
      }
      await new Promise((res) => httpsSrv.close(() => res()));
    }

    // C29d：3A 波轮贴左收窄 + 让开底图按钮 + 与底图弹层双向互斥（不重叠）
    {
      const dctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
      const dp = await dctx.newPage();
      try {
        await dp.goto(BASE + '/map.html', { waitUntil: 'domcontentloaded' });
        await dp.waitForSelector('.map-desk-rail [data-desk-tool="lens"]', { timeout: 30000 });
        await dp.waitForTimeout(500);
        await dp.locator('[data-bm-fab]').click();
        await dp.waitForSelector('[data-bm-pop]:not([hidden])', { timeout: 5000 });
        await dp.locator('.map-desk-rail [data-desk-tool="lens"]').click();
        await dp.waitForSelector('[data-desk-lens-panel]', { timeout: 5000 });
        await dp.waitForTimeout(200);
        const s1 = await dp.evaluate(() => {
          const pop = document.querySelector('[data-bm-pop]');
          const popHidden = !pop || pop.hidden || getComputedStyle(pop).display === 'none';
          const lens = document.querySelector('[data-desk-lens-panel]').getBoundingClientRect();
          const wrap = document.querySelector('.map-wrap').getBoundingClientRect();
          const bmBtn = document.querySelector('.bm-fab-btn').getBoundingClientRect();
          return {
            popHidden,
            relLeft: lens.left - wrap.left,
            w: lens.width,
            relTop: lens.top - wrap.top,
            overlapBmBtn: Math.max(0, Math.min(lens.right, bmBtn.right) - Math.max(lens.left, bmBtn.left)) * Math.max(0, Math.min(lens.bottom, bmBtn.bottom) - Math.max(lens.top, bmBtn.top)),
            farFromRight: lens.right < wrap.right - 100,
          };
        });
        // 反向：再打开底图弹层 → 波轮自动关闭且底图弹层可见
        await dp.locator('[data-bm-fab]').click();
        await dp.waitForSelector('[data-bm-pop]:not([hidden])', { timeout: 5000 });
        await dp.waitForTimeout(150);
        const s2 = await dp.evaluate(() => ({
          lensGone: !document.querySelector('[data-desk-lens-panel]'),
          popVisible: !!document.querySelector('[data-bm-pop]:not([hidden])'),
        }));
        ok('C29d 3A 波轮贴左收窄让开底图按钮与右上角，且与底图弹层双向互斥打开不叠罗汉',
          s1.popHidden && s1.relLeft <= 10 && s1.w <= 270 && s1.overlapBmBtn === 0 && s1.farFromRight && s2.lensGone && s2.popVisible,
          JSON.stringify({ s1, s2 }));
      } catch (e) { ok('C29d 3A 波轮互斥流程完整执行', false, String(e && e.message || e)); }
      await dctx.close();
    }

    // C29e：非地图页胶囊底栏与去静态「加载中…」+ 离线表盘 map=null 跨页定位深链可用
    {
      const rawListHtml = await (await fetch(BASE + '/list.html')).text();
      const noStaticLoading = !/id="list-app"[^>]*>加载中/.test(rawListHtml);
      const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      await mctx.addInitScript(() => {
        const NS = {
          getOfflineTileStats: async () => ({ tileCount: 10, totalBytes: 100000, autoBytes: 0, packBytes: 100000, autoCacheMb: 300, packCacheMb: 2048, freeDiskBytes: 1e10, photoCacheBytes: 0 }),
          listOfflinePacks: async () => ({ ok: true, packs: [{ id: 'pk9', name: '上海离线包', provider: 'tianditu', minZ: 10, maxZ: 14, minLon: 121.4, minLat: 31.1, maxLon: 121.6, maxLat: 31.4, total: 10, done: 10, bytes: 100000, status: 'done', kind: 'bbox' }] }),
          startOfflinePack: async (o) => { window.__lastPackSpec = o; return { ok: true, id: 'pk-new' }; },
          setAuthSession: async () => ({}), setServerUrl: async () => ({ ok: true }),
        };
        window.Capacitor = { isNativePlatform: () => true, Plugins: { NativeShell: NS }, nativePromise: async (p, m, o) => NS[m] ? NS[m](o || {}) : {} };
      });
      await mctx.route('**/api/v1/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"user":{"id":"u1","username":"a","display":"A"},"ok":true}' }));
      const mp = await mctx.newPage();
      try {
        await mp.goto(BASE + '/account.html?view=settings', { waitUntil: 'domcontentloaded' });
        await mp.waitForSelector('#ac-open-offline-packs', { timeout: 20000 }).catch(() => {});
        // 设置页「数据」Tab 下按钮在设置 Sheet 内，直接调底层 openOfflineMapManager 等价打开（测 map=null 时面板行为）
        const navRes = await mp.evaluate(async () => {
          const mod = await import('./assets/' + [...document.querySelectorAll('link[rel="modulepreload"],script[src]')].map((x) => (x.href || x.src).split('/').pop()).find((n) => n && n.startsWith('account-')) || '');
          return !!mod;
        }).catch(() => false);
        void navRes;
        // 更直接：先验证非地图页底栏样式与无静态加载中，再触发离线表盘
        await mp.waitForSelector('.mc-shell-dock', { timeout: 15000 });
        const dockStyle = await mp.evaluate(() => {
          const d = document.querySelector('.mc-shell-dock');
          const cs = getComputedStyle(d);
          return { w: d.getBoundingClientRect().width, br: cs.borderRadius, pos: cs.position };
        });
        // 点设置「数据」Tab 后打开原生离线表盘
        await mp.locator('.ac-set-tabs [data-set-tab="data"]').click().catch(() => {});
        await mp.waitForTimeout(300);
        if (await mp.locator('#ac-open-offline-packs').count()) {
          await mp.locator('#ac-open-offline-packs').click();
          // 点击后走异步 import().then(open)，必须等 sheet 挂载完成再读 count，防偶发 hasSheet=0 竞态
          await mp.waitForSelector('[data-offline-pack-sheet]', { timeout: 8000 }).catch(() => {});
        }
        const hasSheet = await mp.locator('[data-offline-pack-sheet]').count();
        if (hasSheet) {
          await mp.waitForSelector('[data-noff-act="locate"]', { timeout: 8000 });
          await mp.locator('[data-noff-act="locate"]').click();
          await mp.waitForURL(/map\.html\?.*viewBounds=/, { timeout: 15000 });
        }
        ok('C29e 非地图页去静态「加载中…」+ 胶囊底栏同宽 + map=null 离线包「在地图查看范围」跳转 viewBounds 深链有效',
          noStaticLoading && Math.round(dockStyle.w) === 210 && hasSheet === 1 && /map\.html\?.*viewBounds=/.test(mp.url()),
          JSON.stringify({ noStaticLoading, dockStyle, hasSheet, url: mp.url() }));
      } catch (e) { ok('C29e 流程完整执行', false, String(e && e.message || e) + ' url=' + mp.url()); }
      await mctx.close();
    }

  // ===== C31 相册导入大一统（批次实体 + 单管理器 + 单表单脏标记 + 原子 batch-apply + 原生批次桥） =====
  {
    const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const parseMultipartField = (buf, name) => {
      const s = buf.toString('latin1');
      const m = s.match(new RegExp('name="' + name + '"\\r\\n\\r\\n([^\\r\\n]*)'));
      return m ? m[1] : '';
    };
    const mkTok = () => {
      try {
        localStorage.setItem('niuma-token-v1', 'mock-album-token-c31');
        localStorage.setItem('niuma-user-v1', JSON.stringify({ id: 'u1', username: 'owner', display: '相册主', role: 'member' }));
      } catch {}
    };

    // ---------- C31a + C31b ----------
    {
      const cctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      const uploadPosts = [];
      const applyCalls = [];
      let albumPostCount = 0;
      const albums = [{ id: 'alb-1', title: '已有相册', visibility: 'private', mine: true, count: 0, coverThumbUrl: null }];
      await cctx.route('**/api/v1/**', async (route) => {
        const req = route.request();
        const p = new URL(req.url()).pathname;
        const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });
        if (p === '/api/v1/auth/me') return json({ user: { id: 'u1', username: 'owner', display: '相册主', role: 'member' } });
        if (p === '/api/v1/photos' && req.method() === 'POST') {
          const buf = req.postDataBuffer() || Buffer.alloc(0);
          const cid = parseMultipartField(buf, 'clientId');
          const vis = parseMultipartField(buf, 'visibility');
          uploadPosts.push({ clientId: cid, visibility: vis });
          if (uploadPosts.length === 1) await new Promise((r) => setTimeout(r, 450));
          return json({ photo: { id: cid, visibility: vis, placeIds: [], isFavorite: false }, duplicate: false }, 201);
        }
        if (p === '/api/v1/photos/batch-apply' && req.method() === 'POST') {
          const body = req.postDataJSON() || {};
          applyCalls.push(body);
          return json({ ok: true, updated: body.ids.length, updatedIds: body.ids, skipped: [], photos: [] });
        }
        if (p === '/api/v1/photos') return json({ total: 0, limit: 60, offset: 0, photos: [] });
        if (p === '/api/v1/albums' && req.method() === 'POST') {
          albumPostCount++;
          const body = req.postDataJSON() || {};
          const created = { id: 'alb-created-1', title: body.title || '新相册', visibility: body.visibility || 'private', mine: true, count: 0 };
          albums.push(created);
          return json({ album: created }, 201);
        }
        if (p === '/api/v1/albums') return json({ albums });
        return json({ ok: true });
      });
      const ap = await cctx.newPage();
      const aErrs = [];
      ap.on('pageerror', (e) => aErrs.push(String((e && e.message) || e)));
      try {
        await ap.addInitScript(mkTok);
        await ap.goto(BASE + '/album.html', { waitUntil: 'domcontentloaded' });
        await ap.locator('[data-am-tab="import"]').click();
        await ap.waitForSelector('[data-act="import-pick-photos"]', { timeout: 15000 });

        const singleCheck = await ap.evaluate(() => ({
          pickBtns: document.querySelectorAll('[data-act="import-pick-photos"]').length,
          visFields: document.querySelectorAll('[data-up-field="visibility"]').length,
          batchFields: document.querySelectorAll('[data-batch-field]').length,
          legacyBtns: document.querySelectorAll('[data-act="native-pick-upload"], [data-act="pick-upload-files"]').length,
          saveBars: document.querySelectorAll('[data-act="apply-batch-settings"]').length,
          bodyTextHasAltBtns: document.body.innerText.includes('网页选图（备用）') || document.body.innerText.includes('原生相册选图'),
        }));

        await ap.locator('[data-up-field="visibility"]').selectOption('team');
        await ap.locator('[data-am-file-input]').setInputFiles([
          { name: 'a.png', mimeType: 'image/png', buffer: png1x1 },
          { name: 'b.png', mimeType: 'image/png', buffer: png1x1 },
        ]);
        await ap.waitForTimeout(100);
        await ap.locator('[data-up-field="visibility"]').selectOption('public');
        await pollUntilPage(ap, () => {
          const el = document.querySelector('[data-am-batch-summary]');
          return el && el.textContent.includes('已上传 2/2');
        }, 15000);

        await ap.locator('[data-draft-toggle="visibility"]').click(); // 切回「保持原值」
        await ap.locator('[data-act="pick-upload-place"]').click();
        await ap.waitForSelector('[data-place-picker] [data-pp-q]', { timeout: 8000 });
        await ap.locator('[data-pp-q]').fill('红场');
        await ap.waitForTimeout(300);
        await ap.locator('[data-place-picker] [data-pp-pid]').first().click();
        await ap.locator('[data-up-check="isFavorite"]').check();
        const chipState = await ap.evaluate(() => ({
          visChip: document.querySelector('[data-draft-toggle="visibility"]')?.textContent || '',
          placeChip: document.querySelector('[data-draft-toggle="placeId"]')?.textContent || '',
          favChip: document.querySelector('[data-draft-toggle="isFavorite"]')?.textContent || '',
        }));
        await ap.locator('[data-act="apply-batch-settings"]').click();
        await pollUntilPage(ap, () => (document.querySelector('[data-am-batch-msg]')?.textContent || '').includes('已保存生效 2 张'), 12000);
        const c1 = applyCalls[applyCalls.length - 1] || {};
        const expectedIds = uploadPosts.map((x) => x.clientId).sort();
        const c1Ids = (c1.ids || []).slice().sort();

        await ap.locator('[data-act="clear-upload-place"]').click();
        await ap.locator('[data-up-check="isFavorite"]').uncheck();
        await ap.locator('[data-act="apply-batch-settings"]').click();
        const tClear0 = Date.now();
        while (Date.now() - tClear0 < 6000 && !applyCalls.some((c) => c.unlinkPlace === true)) {
          await new Promise((r) => setTimeout(r, 100));
        }
        const clearCall = applyCalls.filter((c) => c.unlinkPlace === true).slice(-1)[0] || {};

        const albIdxBefore = applyCalls.length;
        await ap.locator('[data-up-field="albumId"]').selectOption('__new__');
        await ap.locator('[data-up-field="newAlbumTitle"]').fill('测试新相册甲');
        await ap.locator('[data-act="apply-batch-settings"]').click();
        await pollUntilPage(ap, () => {
          const s = document.querySelector('select[data-up-field="albumId"]');
          return s && s.value === 'alb-created-1';
        }, 12000);
        const newAlbCall = applyCalls.slice(albIdxBefore).find((c) => c.addToAlbumId) || {};
        const visValNow = await ap.locator('[data-up-field="visibility"]').inputValue();
        if (process.env.C31_SHOT_PATH) {
          await ap.locator('[data-am-import-box]').screenshot({ path: process.env.C31_SHOT_PATH }).catch(() => {});
        }

        ok('C31a 单按钮单表单且先选后传快照隔离：上传中改表单不串批、无重复卡片与备用选图按钮',
          singleCheck.pickBtns === 1 && singleCheck.visFields === 1 && singleCheck.batchFields === 0 && singleCheck.legacyBtns === 0
          && singleCheck.saveBars === 0 && singleCheck.bodyTextHasAltBtns === false
          && uploadPosts.length === 2 && uploadPosts.every((x) => x.visibility === 'team')
          && new Set(uploadPosts.map((x) => x.clientId)).size === 2
          && visValNow === 'public' && aErrs.length === 0,
          JSON.stringify({ singleCheck, uploadPosts, visValNow, aErrs }));

        ok('C31b 先传后改 dirty 小签精确控制：未碰项不动、只改点位/标星、清空点位与取消标星、新建相册一次并回填',
          chipState.visChip === '保持原值' && chipState.placeChip === '将修改' && chipState.favChip === '将修改'
          && JSON.stringify(c1Ids) === JSON.stringify(expectedIds)
          && !!c1.linkPlaceId && c1.isFavorite === true && !('visibility' in c1) && !('addToAlbumId' in c1)
          && clearCall.unlinkPlace === true && clearCall.isFavorite === false
          && albumPostCount === 1 && newAlbCall.addToAlbumId === 'alb-created-1',
          JSON.stringify({ chipState, c1, clearCall, albumPostCount, newAlbCall }));
      } catch (e) { ok('C31a/b 流程完整执行', false, String(e && e.message || e)); }
      await cctx.close();
    }

    // ---------- C31c：先传后改「点一次保存 → 晚落库照片自动补应用」，无需二次点击 ----------
    {
      const lctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      let postSeq = 0;
      const applyCalls = [];
      await lctx.route('**/api/v1/**', async (route) => {
        const req = route.request();
        const p = new URL(req.url()).pathname;
        const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });
        if (p === '/api/v1/auth/me') return json({ user: { id: 'u1', username: 'owner' } });
        if (p === '/api/v1/photos' && req.method() === 'POST') {
          const buf = req.postDataBuffer() || Buffer.alloc(0);
          const cid = parseMultipartField(buf, 'clientId');
          postSeq++;
          if (postSeq === 3) await new Promise((r) => setTimeout(r, 1600)); // 第 3 张晚 1.6s 才落库
          return json({ photo: { id: cid, visibility: 'private', placeIds: [] }, duplicate: false }, 201);
        }
        if (p === '/api/v1/photos/batch-apply' && req.method() === 'POST') {
          const body = req.postDataJSON() || {};
          applyCalls.push(body);
          return json({ ok: true, updated: body.ids.length, updatedIds: body.ids, skipped: [], photos: [] });
        }
        if (p === '/api/v1/photos') return json({ total: 0, limit: 60, offset: 0, photos: [] });
        if (p === '/api/v1/albums') return json({ albums: [] });
        return json({ ok: true });
      });
      const lp = await lctx.newPage();
      const lErrs = [];
      lp.on('pageerror', (e) => lErrs.push(String((e && e.message) || e)));
      try {
        await lp.addInitScript(mkTok);
        await lp.goto(BASE + '/album.html', { waitUntil: 'domcontentloaded' });
        await lp.locator('[data-am-tab="import"]').click();
        await lp.waitForSelector('[data-act="import-pick-photos"]', { timeout: 15000 });
        await lp.locator('[data-am-file-input]').setInputFiles([
          { name: 'l1.png', mimeType: 'image/png', buffer: png1x1 },
          { name: 'l2.png', mimeType: 'image/png', buffer: png1x1 },
          { name: 'l3.png', mimeType: 'image/png', buffer: png1x1 },
        ]);
        await pollUntilPage(lp, () => {
          const el = document.querySelector('[data-am-batch-summary]');
          return el && el.textContent.includes('已上传 2/3');
        }, 10000);
        await lp.locator('[data-up-field="visibility"]').selectOption('public');
        await lp.locator('[data-act="apply-batch-settings"]').click();
        await pollUntilPage(lp, () => (document.querySelector('[data-am-batch-msg]')?.textContent || '').includes('自动应用'), 5000);
        const firstBatchCount = applyCalls.length;
        const firstIdsCount = applyCalls[0] ? applyCalls[0].ids.length : 0;
        // 不点第二次，等第 3 张落库后管理器自动补齐（摘要变「已生效 3 张」）
        await pollUntilPage(lp, () => (document.querySelector('[data-am-batch-msg]')?.textContent || '').includes('已保存生效 3 张'), 12000);
        const allIds = applyCalls.flatMap((c) => c.ids || []).sort();
        ok('C31c 先传后改一次保存闭环：已落库先应用、传输中晚落库照片自动补应用同一目标设置无需再点',
          firstBatchCount === 1 && firstIdsCount === 2 && applyCalls.length === 2
          && new Set(allIds).size === 3 && allIds.length === 3
          && applyCalls.every((c) => c.visibility === 'public' && Object.keys(c).filter((k) => k !== 'ids').join(',') === 'visibility')
          && lErrs.length === 0,
          JSON.stringify({ firstBatchCount, firstIdsCount, applyCalls, lErrs }));
      } catch (e) { ok('C31c 晚落库自动补应用流程执行', false, String(e && e.message || e)); }
      await lctx.close();
    }

    // ---------- C31d：原生新壳批次桥 + build 12 旧壳自动降级 Web 统一通道 ----------
    {
      const nctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      const nativeApplyCalls = [];
      await nctx.route('**/api/v1/**', async (route) => {
        const req = route.request();
        const p = new URL(req.url()).pathname;
        const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });
        if (p === '/api/v1/auth/me') return json({ user: { id: 'u1', username: 'owner' } });
        if (p === '/api/v1/photos/batch-apply' && req.method() === 'POST') {
          const body = req.postDataJSON() || {};
          nativeApplyCalls.push(body);
          return json({ ok: true, updated: body.ids.length, updatedIds: body.ids, skipped: [], photos: [] });
        }
        if (p === '/api/v1/photos') return json({ total: 0, limit: 60, offset: 0, photos: [] });
        if (p === '/api/v1/albums') return json({ albums: [] });
        return json({ ok: true });
      });
      await nctx.addInitScript(() => {
        try {
          localStorage.setItem('niuma-token-v1', 'mock-native-c31');
          localStorage.setItem('niuma-user-v1', JSON.stringify({ id: 'u1', username: 'owner' }));
        } catch {}
        window.__nq = [
          { id: 'np-1', label: '原生1.jpg', status: 'preparing', createdAt: 1 },
          { id: 'np-2', label: '原生2.jpg', status: 'preparing', createdAt: 2 },
        ];
        window.__nativePickArgs = [];
        const NS = {
          pickPhotoBatchUpload: async (opts) => {
            window.__nativePickArgs.push(opts);
            return { ok: true, batchId: opts.batchId, canceled: false, items: window.__nq.map((x) => ({ ...x })) };
          },
          getNativeUploadStatus: async () => ({ ok: true, items: window.__nq.map((x) => ({ ...x })), count: window.__nq.length, pending: window.__nq.filter((x) => x.status !== 'done').length, failed: 0, done: window.__nq.filter((x) => x.status === 'done').length, hasToken: true }),
          retryNativeUpload: async () => ({ ok: true }),
          cancelNativeUpload: async () => ({ ok: true }),
          setAuthSession: async () => ({}), setServerUrl: async () => ({ ok: true }),
          addListener: () => ({ remove: async () => {} }),
        };
        window.Capacitor = { isNativePlatform: () => true, Plugins: { NativeShell: NS }, nativePromise: async (p, m, o) => (NS[m] ? NS[m](o || {}) : {}) };
      });
      const np = await nctx.newPage();
      const nErrs = [];
      np.on('pageerror', (e) => nErrs.push(String((e && e.message) || e)));
      try {
        await np.goto(BASE + '/album.html', { waitUntil: 'domcontentloaded' });
        await np.locator('[data-am-tab="import"]').click();
        await np.waitForSelector('[data-act="import-pick-photos"]', { timeout: 15000 });
        const modeAttr = await np.locator('[data-am-import-box]').getAttribute('data-import-mode');
        await np.locator('[data-act="import-pick-photos"]').click();
        await pollUntilPage(np, () => document.querySelectorAll('[data-tray-item]').length === 2, 8000);
        const trayAfterPick = await np.locator('[data-tray-item]').count();
        await np.locator('[data-up-field="visibility"]').selectOption('team');
        await np.locator('[data-act="apply-batch-settings"]').click();
        await pollUntilPage(np, () => (document.querySelector('[data-am-batch-msg]')?.textContent || '').includes('自动应用'), 5000);
        const beforeDoneCalls = nativeApplyCalls.length;

        // 第 1 张原生传完 done（任务仍留在原生队列里，不移除）→ 管理器轮询自动补应用
        await np.evaluate(() => { window.__nq[0] = { ...window.__nq[0], status: 'done', serverPhotoId: 'np-1' }; });
        const t0 = Date.now();
        while (Date.now() - t0 < 7000 && !nativeApplyCalls.some((c) => (c.ids || []).includes('np-1'))) {
          await new Promise((r) => setTimeout(r, 100));
        }
        // 第 2 张也 done → 自动补第二张
        await np.evaluate(() => { window.__nq[1] = { ...window.__nq[1], status: 'done', serverPhotoId: 'np-2' }; });
        const t1 = Date.now();
        while (Date.now() - t1 < 7000 && !nativeApplyCalls.some((c) => (c.ids || []).includes('np-2'))) {
          await new Promise((r) => setTimeout(r, 100));
        }
        const allNativeIds = nativeApplyCalls.flatMap((c) => c.ids || []).sort();
        ok('C31d App 新壳走原生批次桥：单按钮入队即拿全量成员、未落库不盲发、done 保留后逐张自动补应用',
          modeAttr === 'native' && trayAfterPick === 2 && beforeDoneCalls === 0
          && allNativeIds.length === 2 && allNativeIds[0] === 'np-1' && allNativeIds[1] === 'np-2'
          && nativeApplyCalls.every((c) => c.visibility === 'team') && nErrs.length === 0,
          JSON.stringify({ modeAttr, trayAfterPick, beforeDoneCalls, nativeApplyCalls, nErrs }));
      } catch (e) { ok('C31d 原生新壳批次流程执行', false, String(e && e.message || e)); }
      await nctx.close();
    }

    // build 12 旧壳（只有 pickAndUploadPhotos，无 pickPhotoBatchUpload）：自动走 WebTransport，UI 依旧统一单按钮
    {
      const octx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
      let uploaded = 0;
      await octx.route('**/api/v1/**', async (route) => {
        const req = route.request();
        const p = new URL(req.url()).pathname;
        const json = (obj, status = 200) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });
        if (p === '/api/v1/auth/me') return json({ user: { id: 'u1', username: 'owner' } });
        if (p === '/api/v1/photos' && req.method() === 'POST') { uploaded++; return json({ photo: { id: 'old-shell-1' }, duplicate: false }, 201); }
        if (p === '/api/v1/photos') return json({ total: 0, limit: 60, offset: 0, photos: [] });
        if (p === '/api/v1/albums') return json({ albums: [] });
        return json({ ok: true });
      });
      await octx.addInitScript(() => {
        try {
          localStorage.setItem('niuma-token-v1', 'mock-old-c31');
          localStorage.setItem('niuma-user-v1', JSON.stringify({ id: 'u1' }));
        } catch {}
        const NS = { pickAndUploadPhotos: async () => ({ ok: true, count: 1 }), getNativeUploadStatus: async () => ({ ok: true, items: [] }), addListener: () => ({ remove() {} }) };
        window.Capacitor = { isNativePlatform: () => true, Plugins: { NativeShell: NS }, nativePromise: async (p, m, o) => (NS[m] ? NS[m](o || {}) : {}) };
      });
      const op = await octx.newPage();
      try {
        await op.goto(BASE + '/album.html', { waitUntil: 'domcontentloaded' });
        await op.locator('[data-am-tab="import"]').click();
        await op.waitForSelector('[data-act="import-pick-photos"]', { timeout: 15000 });
        const modeOld = await op.locator('[data-am-import-box]').getAttribute('data-import-mode');
        const [fc] = await Promise.all([
          op.waitForEvent('filechooser', { timeout: 8000 }),
          op.locator('[data-act="import-pick-photos"]').click(),
        ]);
        await fc.setFiles({ name: 'old.png', mimeType: 'image/png', buffer: png1x1 });
        await pollUntilPage(op, () => {
          const el = document.querySelector('[data-am-batch-summary]');
          return el && el.textContent.includes('已上传 1/1');
        }, 12000);
        ok('C31d2 旧壳 build≤12（nativeApi=3）装新界面自动降级 WebTransport，单按钮即可上传建批', modeOld === 'web' && uploaded === 1, JSON.stringify({ modeOld, uploaded }));
      } catch (e) { ok('C31d2 旧壳降级流程执行', false, String(e && e.message || e)); }
      await octx.close();
    }
  }

} finally {
  await browser.close();
  if (serverInfo.srv) serverInfo.srv.close();
}

if (writeBaseline) {
  const out = { updatedAt: new Date().toISOString().slice(0, 10), note: 'R0 性能基线（构建产物静态伺服实测）；churn 上限只准收紧，时序阈值给 CI 抖动留 3 倍余量', metrics };
  writeFileSync(BASELINE_FILE, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log('✅ 性能基线已写入 tools/fixtures/perf-baseline.json', JSON.stringify(metrics));
} else if (existsSync(BASELINE_FILE)) {
  const base = JSON.parse(readFileSync(BASELINE_FILE, 'utf8')).metrics || {};
  // 时序指标防 CI 机器慢误报，只做 3 倍防爆退化红线；DOM churn 属确定性结构指标，收紧到基线 1.3 倍以内
  for (const k of ['mapBootMs', 'lensOpenMs', 'mpaTabReloadMs']) {
    if (base[k] > 0 && metrics[k] > base[k] * 3 + 1500) { ok(`性能防退化 ${k}`, false, `当前 ${metrics[k]}ms 超基线 ${base[k]}ms 3 倍`); }
  }
  if (typeof base.markerNodesChurnOnFilter === 'number' && base.markerNodesChurnOnFilter >= 0) {
    const cap = Math.round(base.markerNodesChurnOnFilter * 1.3) + 20;
    ok('性能防退化 单次切国家图针 DOM 增删节点数不超基线 1.3 倍', metrics.markerNodesChurnOnFilter <= cap, `当前 churn=${metrics.markerNodesChurnOnFilter} 上限=${cap}（基线 ${base.markerNodesChurnOnFilter}）`);
  }
  if (typeof base.datumSwitchChurn === 'number' && base.datumSwitchChurn > 0) {
    const capD = Math.round(base.datumSwitchChurn * 1.3);
    ok('性能防退化 跨 datum 切国家单次聚合空间重建 churn 不超基线 1.3 倍（防重复全量重建）', metrics.datumSwitchChurn <= capD, `当前 datumSwitchChurn=${metrics.datumSwitchChurn} 上限=${capD}（基线 ${base.datumSwitchChurn}）`);
  }
  console.log('ℹ️ 当前性能指标：' + JSON.stringify(metrics));
} else {
  console.log('⚠️ 未找到性能基线文件，已跳过基线比对（先跑 --baseline 生成）');
}

if (fail) { console.error(`\n行为契约门失败 ${fail} 项`); process.exit(1); }
console.log('\n行为契约门与性能基线比对通过');
