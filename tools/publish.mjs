#!/usr/bin/env node
// 一键发布：体检 → check-data → vite build → assemble → 产物同步回仓库根 → commit → push VPS → 线上版本核验
// 2026-12-28 起（Phase 0）：origin 指向 VPS bare 仓（SSH 直推），服务器 post-receive 钩子即时装配白名单
// public/ 并原子切换 current 软链（不再经过 GitHub，也不依赖服务器 cron 拉取）。
// push 后强制核验线上 /version.json 的 sha 等于本次 HEAD，未生效即退出码 1（禁止盲推报成功）。
//
// 用法：
//   node tools/publish.mjs [-m "commit 信息"] [--dry-run] [--no-verify]
//     --dry-run   构建+同步但不动 git（用来预览产物差异）
//     --no-verify 跳过线上 version.json 核验（特殊场景用）
import { execFileSync, execSync } from 'node:child_process';
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const WAIT = args.includes('--wait'); // 兼容旧参数（现在默认就会等）
const NO_VERIFY = args.includes('--no-verify');
const mIdx = args.indexOf('-m');
const MSG = mIdx >= 0 ? args[mIdx + 1] : null;

// 发布时同步回仓库根的文件集合：入口 HTML（assemble 后从 site-out 动态枚举，新增页面无需改这里）+ sw.js + assets/ 产物
let HTML_FILES = [];
const ASSETS_KEEP = new Set(['tdt-key.js', 'tdt-key.example.js']); // 豁免：非构建产物，不入 git/不上线

const run = (cmd, cmdArgs, opt = {}) =>
  (execFileSync(cmd, cmdArgs, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opt }) || '').trim();
const step = (n, s) => console.log(`\n[${n}] ${s}`);

// git 走代理：沿用会话约定的 clash 端口；env 里有 HTTP_PROXY 时优先用
const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || 'http://127.0.0.1:7897';
const git = (gitArgs, opt = {}) => run('git', ['-c', `http.proxy=${proxy}`, ...gitArgs], opt);

// ── 1) 体检：已跟踪文件干净 + 不落后远端（防覆盖并行会话的提交） ──
// 未跟踪文件（??）放行：publish 的 git add 是具名范围，不会动它们（如另一会话的草稿文档）
step(1, '体检');
const dirty = run('git', ['status', '--porcelain']).split('\n').filter((l) => l && !l.startsWith('??')).join('\n');
if (dirty) {
  console.error('❌ 工作区有未提交改动，先 commit 或 stash 再发布：\n' + dirty);
  process.exit(1);
}
try {
  git(['fetch', 'origin', 'main'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const behind = +run('git', ['rev-list', '--count', 'HEAD..origin/main']);
  if (behind > 0) {
    console.error(`❌ 本地落后 origin/main ${behind} 个提交，先 git pull --rebase`);
    process.exit(1);
  }
  console.log('✅ 工作区干净，且不落后 origin/main');
} catch {
  console.warn('⚠️ fetch origin 失败（代理未开？），跳过远端同步检查');
}

// ── 2) 数据校验 ──
step(2, 'build:data + check-data');
run('node', ['tools/build-points.mjs'], { stdio: 'inherit' });
run('node', ['tools/build-ratings.mjs'], { stdio: 'inherit' });
run('node', ['tools/check-data.mjs', './data'], { stdio: 'inherit' });
// P0 起：发布必经全部本地质量门（含 test-chunk-isolation 打包隔离门）
if (process.platform === 'win32') execSync('npm test', { cwd: ROOT, stdio: 'inherit' });
else run('npm', ['test'], { stdio: 'inherit' });

// ── 3) 构建 + 组装（assemble 内注入 sw.js VERSION = git short sha） ──
step(3, 'vite build + assemble');
// Windows：execFileSync + shell:true 在含空格的 cwd（如 "kimi code"）下会把参数传丢，
// 改用 execSync 跑整条命令（cwd 作为选项传入，不参与命令行拼接）
if (process.platform === 'win32') execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
else run('npm', ['run', 'build'], { stdio: 'inherit' });
try {
  run('node', ['tools/assemble.mjs'], { stdio: 'inherit' });
} catch (e) {
  if (String(e).includes('EPERM')) {
    console.error('❌ site-out 被占用（本地 :8899 测试服务器未关？）。先杀进程再重跑：');
    console.error('   for pid in $(netstat -ano | grep \':8899\' | grep LISTENING | awk \'{print $NF}\' | sort -u); do taskkill //PID $pid //F; done');
  }
  process.exit(1);
}

// 入口 HTML 以 site-out 为准（site-out 是唯一事实源）
HTML_FILES = readdirSync(join(ROOT, 'site-out')).filter((f) => f.endsWith('.html'));
// 清理已删除页面遗留的旧根 HTML（防残留 HTML 引用已清除的旧 hash bundle）
const staleHtml = readdirSync(ROOT).filter((f) => f.endsWith('.html') && !HTML_FILES.includes(f));

// ── 4) 产物同步回仓库根（site-out → /） ──
step(4, '同步 site-out → 仓库根');
for (const f of staleHtml) { rmSync(join(ROOT, f)); console.log('已清理退役根 HTML：' + f); }
for (const f of [...HTML_FILES, 'sw.js']) copyFileSync(join(ROOT, 'site-out', f), join(ROOT, f));
// assets/：清掉旧哈希产物（豁免 tdt-key*），再拷新产物
const assetsDir = join(ROOT, 'assets');
for (const f of readdirSync(assetsDir)) {
  if (!ASSETS_KEEP.has(f)) rmSync(join(assetsDir, f));
}
for (const f of readdirSync(join(ROOT, 'site-out', 'assets'))) {
  if (!ASSETS_KEEP.has(f)) copyFileSync(join(ROOT, 'site-out', 'assets', f), join(assetsDir, f));
}
console.log(`✅ ${HTML_FILES.length} 个 HTML + sw.js + assets/ 已同步`);

// ── 5) ESM 严格解析自检（白屏事故防线，CI 也会再查一遍） ──
step(5, 'ESM 严格解析');
execSync(
  `node --experimental-vm-modules tools/check-esm.mjs`,
  { cwd: ROOT, stdio: 'inherit' },
);

// ── 5.1) 发布前必过的产物门（审计 P1-8：不能等 CI 在 push 之后才发现坏引用） ──
step(5.1, '产物引用与体积');
run('node', ['tools/check-artifact-refs.mjs'], { stdio: 'inherit' });
run('node', ['tools/check-asset-budget.mjs'], { stdio: 'inherit' });

// ── 5.2) 生产产物真实浏览器行为门（全 9 页零 pageerror / 零未处理拒绝） ──
// 测的是 assemble 刚产出的 site-out/（与即将提交/上线的文件逐字节一致），不过门绝不 commit/push
step(5.2, '生产产物浏览器行为契约门（全 9 页零异常）');
if (args.includes('--skip-browser-gate')) {
  console.warn('⚠️ 本次发布显式传了 --skip-browser-gate，跳过了浏览器行为门（仅限紧急运维场景，正常发布严禁使用）');
} else {
  const bEnv = { ...process.env, BEHAVIOR_ROOT: join(ROOT, 'site-out') };
  if (!bEnv.SMOKE_DEPS && existsSync('D:/KIMI/MAP/.smoke-deps')) bEnv.SMOKE_DEPS = 'D:/KIMI/MAP/.smoke-deps';
  run('node', ['tools/behavior-contract-test.mjs'], { env: bEnv, stdio: 'inherit' });
}

const trackedDiff = run('git', ['status', '--porcelain']).split('\n').filter((l) => l && !l.startsWith('??')).join('\n');
if (trackedDiff) {
  console.log('\n产物变更：\n' + trackedDiff);
}
if (DRY) {
  console.log('\n--dry-run：不动 git，结束');
  process.exit(0);
}

// ── 6) commit（如有产物变更）+ push（含已存在未推送提交） ──
if (trackedDiff) {
  step(6, 'commit + push');
  git(['add', '-A', '--', ...HTML_FILES, ...staleHtml, 'sw.js', 'assets', 'data/points.json', 'data/ratings.json']);
  const sha = run('git', ['rev-parse', '--short', 'HEAD']);
  try {
    git(['commit', '-m', MSG || `publish: 构建产物同步（基于 ${sha}）`]);
  } catch {
    console.error('❌ commit 失败（pre-commit 钩子拦截？可手动 git commit 查看原因）');
    process.exit(1);
  }
} else {
  step(6, '无产物差异，检查是否有未推送提交');
}
const ahead = +(run('git', ['rev-list', '--count', 'origin/main..HEAD']) || 0);
if (ahead === 0) {
  // 仍走一遍线上核验（可能线上落后或版本不一致）
  console.log('本地与 origin/main 提交一致，直接核验线上版本');
} else {
  try {
    git(['push', 'origin', 'main'], { stdio: 'inherit' });
  } catch {
    console.error('\n❌ push 被拒：远端有新提交（另一台机器/另一个会话刚 push 过？）');
    console.error('   处理：git pull --rebase 后重跑 npm run publish');
    process.exit(1);
  }
}
const fullSha = run('git', ['rev-parse', 'HEAD']);
console.log(`✅ 已推送 ${fullSha.slice(0, 7)} 到 VPS（post-receive 同步部署完成）`);

// ── 7) 强制核验线上版本（前端 version.json + 后端 /api/v1/health 双核验，禁止盲推报成功） ──
if (!NO_VERIFY) {
  step(7, '核验线上前端 version.json 与后端 /api/v1/health');
  const deadline = Date.now() + (WAIT ? 120 : 60) * 1000;
  let liveSha = '';
  let apiVer = '';
  let apiOk = false;
  while (Date.now() < deadline) {
    try {
      const body = execFileSync('curl', ['-s', '--max-time', '8', `https://julyyunna.art/version.json?_=${Date.now()}`], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      liveSha = JSON.parse(body).sha || '';
    } catch { /* 重试 */ }
    try {
      const hbody = execFileSync('curl', ['-s', '--max-time', '8', `https://julyyunna.art/api/v1/health?_=${Date.now()}`], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
      const hj = JSON.parse(hbody);
      apiOk = hj.ok === true;
      apiVer = String(hj.version || '');
    } catch { /* 重试 */ }
    if (liveSha === fullSha && apiOk && apiVer === fullSha) break;
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (liveSha !== fullSha || !apiOk || apiVer !== fullSha) {
    console.error(`❌ 线上前后端版本未同时追平：前端=${liveSha || '(无)'} 后端=${apiVer || '(无)'} ok=${apiOk}，期望=${fullSha}`);
    process.exit(1);
  }
  console.log(`✅ 前后端均已生效且同版本 ${fullSha.slice(0, 7)}（version.json 与 /api/v1/health 一致）`);
}
