// 组装完整站点：vite 产物（dist/）+ 仓库内的静态资产 → site-out/
// 用法：node tools/assemble.mjs [输出目录，默认 site-out]
// P3 的 publish.mjs 与本地 smoke 都走这里，保证"本地看到的 == 线上部署的"
import { cpSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const OUT = process.argv[2] || 'site-out';
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function gitSha() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return 'nogit-' + Date.now().toString(36);
  }
}

if (!existsSync(join(ROOT, 'dist/index.html'))) {
  console.error('dist/ 不存在，先跑 npm run build');
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// 1) vite 产物（排除 hidden sourcemap，不上线）
cpSync(join(ROOT, 'dist'), OUT, { recursive: true, filter: s => !s.endsWith('.map') });

// 2) 整目录直拷（api/ PHP 已退出新站点 public，仅服务器冻结旧目录做过渡期回滚兜底）
for (const d of ['data', 'photos']) {
  if (existsSync(join(ROOT, d))) cpSync(join(ROOT, d), join(OUT, d), { recursive: true });
}

// 3) 根目录散文件
for (const f of ['sw.js', 'manifest.json', 'favicon.png', 'icon-192.png', 'icon-512.png', 'robots.txt', 'sitemap.xml', 'tile-manifest.json']) {
  if (!existsSync(join(ROOT, f))) continue;
  if (f === 'sw.js') {
    // SW 版本号构建期注入：tn-v<git short sha>，保留 tn- 前缀（缓存清理逻辑按此前缀匹配）
    const sha = gitSha();
    const src = readFileSync(join(ROOT, f), 'utf8');
    // 预缓存清单：本次构建的 JS/CSS（文件名带内容哈希）+ 页面首屏必需的数据 JSON。
    // tdt-key* 是密钥文件，永不预缓存。
    const assetsDir = join(OUT, 'assets');
    const buildAssets = existsSync(assetsDir)
      ? readdirSync(assetsDir).filter(n => /\.(js|css)$/.test(n) && !n.startsWith('tdt-key')).map(n => `./assets/${n}`)
      : [];
    // 数据文件：地图/清单/计划/今日页在初始化时用 Promise.all 拉取，缺任何一个都会让整页断网不可用。
    // 只列运行时真正 fetch 的文件；dianping-manual/michelin-manual 等仅构建期使用，不预缓存。
    const DATA_ASSETS = [
      'data/points.json',
      'data/regions.json',
      'data/routes.json',
      'data/meta.json',
      'data/site.json',
      'data/transit-matrix.json',
      'data/overlays.json',
      'data/ratings.json',
      'data/china-boundary.json',
      'data/china-land-mask.json',
      'data/china-border-lines.json',
    ];
    const shellBlock = (src.match(/const SHELL_ASSETS\s*=\s*\[([\s\S]*?)\]/) || [])[1] || '';
    const shellSet = new Set([...shellBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]));
    // Cache.addAll 遇重复 URL 会抛 InvalidStateError 使整个 SW install 失败！构建期过滤掉与 SHELL_ASSETS 重叠的数据 JSON，并硬校验零交集
    const dataAssets = DATA_ASSETS.filter((p) => existsSync(join(OUT, p))).map((p) => `./${p}`).filter((u) => !shellSet.has(u));
    if (dataAssets.some((u) => shellSet.has(u))) { console.error('BUILD_ASSETS 与 SHELL_ASSETS 存在重复项（会触发 Cache.addAll InvalidStateError）'); process.exit(1); }
    // 注意：判断「是否匹配到」必须测正则存在，不能比替换前后字符串是否相等——产物无变化时两者相等会误报未匹配
    if (!/const VERSION = '[^']*'/.test(src)) { console.error('sw.js VERSION 注入失败：未匹配 const VERSION 行'); process.exit(1); }
    if (!/const BUILD_ASSETS = \[[^\]]*\];/.test(src)) { console.error('sw.js BUILD_ASSETS 注入失败：未匹配 const BUILD_ASSETS 行'); process.exit(1); }
    const out = src
      .replace(/const VERSION = '[^']*'/, `const VERSION = 'tn-v${sha}'`)
      .replace(/const BUILD_ASSETS = \[[^\]]*\];/, `const BUILD_ASSETS = ${JSON.stringify([...buildAssets, ...dataAssets])};`);
    writeFileSync(join(OUT, f), out);
    console.log(`sw.js VERSION → tn-v${sha}；预缓存 ${buildAssets.length} 个 JS/CSS + ${dataAssets.length} 个数据 JSON`);
  } else {
    copyFileSync(join(ROOT, f), join(OUT, f));
  }
}

// 4) 天地图 key（gitignore 豁免，本机/服务器持有）→ assets/
if (existsSync(join(ROOT, 'assets/tdt-key.js'))) {
  mkdirSync(join(OUT, 'assets'), { recursive: true });
  copyFileSync(join(ROOT, 'assets/tdt-key.js'), join(OUT, 'assets/tdt-key.js'));
}

// 5) 本地预览版本标识（生产由 post-receive 写入权威推送 sha）
writeFileSync(join(OUT, 'version.json'), JSON.stringify({ sha: gitSha(), builtAt: new Date().toISOString() }) + '\n');

const n = readdirSync(OUT).length;
console.log(`assembled → ${OUT}/（顶层 ${n} 项）`);
