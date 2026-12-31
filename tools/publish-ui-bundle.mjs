#!/usr/bin/env node
// 给本地包手机 App 手动推送「界面资源更新包」（不重打 APK、不改动仓库根构建产物）：
//   用法：npm run publish:ui-bundle [-- --notes "本次界面改动说明"]
// 流程：检查 src/ data/ 无未提交源码（保证版本可追溯到 Git commit）→ vite build + assemble 到临时 site-out
//   → 打标准 zip 界面更新包 → 上传 VPS 并远端/公网双 sha256 校验 → 用户在 App「设置 → 数据 → 界面资源更新包 → 检查界面更新」手动安装。
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildUiBundle, currentGitSha10 } from './build-ui-bundle.mjs';
import { uploadUiBundle } from './upload-ui-bundle.mjs';
import { UI_BUNDLE_MIN_NATIVE_API } from '../src/shared/native-env.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const nIdx = args.indexOf('--notes');
const notes = nIdx >= 0 ? args[nIdx + 1] : '';

const dirty = execFileSync('git', ['status', '--porcelain', '--', 'src/', 'data/', 'server/'], { cwd: ROOT, encoding: 'utf8' }).trim();
if (dirty) {
  console.error('❌ src/、data/ 或 server/ 有未提交改动。请先 commit 再发布界面更新包（确保版本 sha 可追溯）：\n' + dirty);
  process.exit(1);
}

const run = (cmd, cmdArgs) => execFileSync(cmd, cmdArgs, { cwd: ROOT, stdio: 'inherit' });
console.log('[ui-bundle] 构建最新网页产物到 site-out（不改仓库根 HTML/assets）…');
if (process.platform === 'win32') run('cmd', ['/d', '/s', '/c', 'npm run build']);
else run('npm', ['run', 'build']);
run('node', ['tools/assemble.mjs']);

const version = currentGitSha10();
const outDir = resolve(ROOT, 'build-android/ui-bundles');
// minNativeApi 显式取 UI_BUNDLE_MIN_NATIVE_API（当前 3）：新界面通过特性探测自动在 build 12 (nativeApi=3) 降级 WebTransport，
// 让已装 build 12 的用户无需先换 APK 就能热更新到统一单表单/批次管理界面；装上 build 13 后自动切换原生后台批次引擎。
const r = buildUiBundle({ sourceDir: resolve(ROOT, 'site-out'), outDir, version, minNativeApi: UI_BUNDLE_MIN_NATIVE_API, notes });
console.log(`[ui-bundle] 已生成 v${version} 界面包（${(r.sizeBytes / 1024 / 1024).toFixed(2)} MB，${r.fileCount} 项文件）`);

await uploadUiBundle({ outDir, version: r.version });
console.log(`\n✅ 推送完成！请在手机 App 中打开：我的 → 设置 → 数据 →「界面资源更新包」→「检查界面更新」手动安装 v${r.version}。`);
