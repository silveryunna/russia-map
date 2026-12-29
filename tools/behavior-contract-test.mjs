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
      ok(`C0 ${item.label}（${item.file}）冷加载零未捕获异常且有实质内容`,
        all.length === 0 && bodyLen > 40, all.length ? all.join(' | ') : `文本长度=${bodyLen}`);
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
  metrics.markerNodesChurnOnFilter = churn;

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

        // v3 → v5 升级不丢旧数据，且新增 placeRatings 表可用
        const oldTrip = await store.getTrip('t_pre_v3');
        check(!!oldTrip && oldTrip.title === 'v3老行程', 'v3→v5 升级后旧行程丢失');
        const prSave = await store.savePlaceRating({ placeId: 'p_c9_pr', overall: 4.5, visibility: 'private' });
        check(prSave.ok === true && !!(await store.getPlaceRating('p_c9_pr')), 'v5 placeRatings 表读写失败');
        const obAfterPr = await store.listOutbox();
        check(obAfterPr.some((i) => i.entity === 'place_rating' && i.entityId === 'p_c9_pr'), 'placeRatings 业务写未同事务入 Outbox');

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
      ok('C9 真实 IndexedDB v3→v5 升级（含 placeRatings 同事务 Outbox）/跨库迁移零丢失/单库单例/abort 双表回滚', r.ok && all.length === 0, all.join(' | '));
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

      let detailOk = false, zeroShift = false, noScrim = false, flipOk = false, rateSaved = false, backToP1 = false, lifoOk = false, stayedMap = false;
      if (targetPt) {
        await pp.mouse.click(targetPt.x, targetPt.y);
        await pp.waitForSelector('[data-place-detail] .pc-card', { timeout: 10000 });
        await pp.waitForTimeout(350);
        detailOk = true;
        const after = await pp.evaluate(() => ({ lat: window.__map__.getCenter().lat, lng: window.__map__.getCenter().lng }));
        zeroShift = Math.abs(after.lat - targetPt.beforeLat) < 1e-9 && Math.abs(after.lng - targetPt.beforeLng) < 1e-9;
        noScrim = await pp.evaluate(() => !document.querySelector('.place-detail-ov-layer .ov-scrim, .ov-layer.is-modal .ov-scrim'));

        // 默认第 1 页 → 点翻面到第 2 页
        const p0InitiallyVisible = await pp.evaluate(() => { const p0 = document.querySelector('[data-pc-page="0"]'), p1 = document.querySelector('[data-pc-page="1"]'); return p0 && !p0.hidden && p1 && p1.hidden; });
        await pp.locator('[data-pc-page="0"] [data-pc-flip]').click();
        const p1NowVisible = await pp.evaluate(() => { const p0 = document.querySelector('[data-pc-page="0"]'), p1 = document.querySelector('[data-pc-page="1"]'); return p0 && p0.hidden && p1 && !p1.hidden; });
        flipOk = !!(p0InitiallyVisible && p1NowVisible);

        // 第 2 页给第一个维度选 5 分并保存 → 权重条来源切到「我的私人米其林」
        await pp.evaluate(() => {
          const sel = document.querySelector('select[data-pc-dim]');
          if (sel) { sel.value = '5'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        });
        await pp.locator('[data-pc-save]').click();
        await waitUntil(async () => pp.evaluate(() => (document.querySelector('[data-pc-status]') || {}).textContent?.includes('已保存')), 8000);
        rateSaved = await pp.evaluate(() => (document.querySelector('.pc-weight-src') || {}).textContent?.includes('我的私人米其林'));

        // 再点第 2 页的翻面按钮翻回第 1 页
        await pp.locator('[data-pc-page="1"] [data-pc-flip]').click();
        backToP1 = await pp.evaluate(() => {
          const p0 = document.querySelector('[data-pc-page="0"]'), p1 = document.querySelector('[data-pc-page="1"]');
          return p0 && !p0.hidden && p1 && p1.hidden && (document.querySelector('.pc-weight-src') || {}).textContent?.includes('我的私人米其林');
        });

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
      ok('C11b PlaceCard 翻页往返 + 我的米其林维度打分写入本地并置顶三级权重',
        flipOk && rateSaved && backToP1, `flip=${flipOk} save=${rateSaved} back=${backToP1}`);
      ok('C11c 共享 OverlayStack LIFO：Esc 先关上层 Lens 再关详情且不退出地图页',
        lifoOk && stayedMap && pErrs.length === 0, `lifo=${lifoOk} map=${stayedMap} errs=${pErrs.join('|')}`);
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
  console.log('ℹ️ 当前性能指标：' + JSON.stringify(metrics));
} else {
  console.log('⚠️ 未找到性能基线文件，已跳过基线比对（先跑 --baseline 生成）');
}

if (fail) { console.error(`\n行为契约门失败 ${fail} 项`); process.exit(1); }
console.log('\n行为契约门与性能基线比对通过');
