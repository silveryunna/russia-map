#!/usr/bin/env node
// 一键构建签名安卓本地包 APK（里程碑二「标准本地包」）：
//   npm run build:android [-- --no-bump] [--clean] [--upload]
// 步骤：bump android/version.properties → vite build + assemble 到 site-out（webDir 为 site-out，业务前端完整内置进 APK）
//   → 生成与内置完全同版的界面更新包 zip/index.json（输出 build-android/ui-bundles 供手动界面更新服务保持与内置一致）
//   → cap sync android（拷入 site-out 与官方插件）→ gradlew clean assembleRelease --no-daemon（clean 清掉旧远程壳 webDir 残留资产）
//   → apksigner verify --print-certs 校验签名并导出 build-android/niuma-travel.apk 与 release.json（含 sha256 / 证书指纹）。
// 可选：--upload 构建后自动安全上传 APK（先备份旧 APK）与同版界面更新包到 VPS 并做公网 sha256 核验。
// 密钥只从 gitignored 的 android/keystore.properties 读取，脚本不打印密码。
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildUiBundle, currentGitSha10 } from './build-ui-bundle.mjs';
import { UI_BUNDLE_MIN_NATIVE_API } from '../src/shared/native-env.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AND = resolve(ROOT, 'android');
const args = process.argv.slice(2);
const NO_BUMP = args.includes('--no-bump');
const UPLOAD = args.includes('--upload');

// JDK 21（Capacitor 7.6.x 源码级别为 VERSION_21）
const jdkCandidates = [process.env.NIUMA_JDK21_HOME, 'D:\\DevTools\\jdk-21', process.env.JAVA_HOME].filter(Boolean);
const JAVA_HOME = jdkCandidates.find((p) => existsSync(resolve(p, 'bin/java.exe')));
if (!JAVA_HOME) { console.error('❌ 找不到 JDK 21（请安装到 D:\\DevTools\\jdk-21 或设置 JAVA_HOME）'); process.exit(1); }

const ANDROID_HOME = process.env.ANDROID_HOME || 'D:\\DevTools\\Android\\Sdk';
const env = {
  ...process.env,
  JAVA_HOME,
  ANDROID_HOME,
  ANDROID_SDK_ROOT: ANDROID_HOME,
  PATH: `${resolve(JAVA_HOME, 'bin')};${process.env.PATH}`,
};

// 1) version.properties
const vpPath = resolve(AND, 'version.properties');
const vpText = existsSync(vpPath) ? readFileSync(vpPath, 'utf8') : 'versionCode=1\nversionName=1.0.0\n';
let vc = Number((vpText.match(/versionCode=(\d+)/) || [])[1] || 1);
let vn = (vpText.match(/versionName=([^\s]+)/) || [])[1] || '1.0.0';
if (!NO_BUMP) {
  vc += 1;
  const parts = vn.split('.').map((n) => Number(n) || 0);
  while (parts.length < 3) parts.push(0);
  parts[2] += 1;
  vn = parts.slice(0, 3).join('.');
  writeFileSync(vpPath, `versionCode=${vc}\nversionName=${vn}\n`);
}
console.log(`[android] 版本 v${vn} (${vc})，JAVA_HOME=${JAVA_HOME}`);

const runInherit = (cmd, cmdArgs, cwd = ROOT) => execFileSync(cmd, cmdArgs, { cwd, env, stdio: 'inherit', shell: false });

// 2) 先构建前端产物到 site-out（本地包 webDir 就是 site-out，必须先产出再 cap sync）
console.log('[android] 构建本地包前端产物 npm run build + assemble → site-out …');
if (process.platform === 'win32') execFileSync('cmd', ['/d', '/s', '/c', 'npm run build'], { cwd: ROOT, env, stdio: 'inherit' });
else runInherit('npm', ['run', 'build'], ROOT);
runInherit('node', ['tools/assemble.mjs'], ROOT);
// 确保 site-out/version.json 带当前 Git sha（UiBundleManager 读内置版本号展示给用户）
writeFileSync(resolve(ROOT, 'site-out/version.json'), JSON.stringify({ sha: currentGitSha10(), builtAt: new Date().toISOString() }) + '\n');

// 生成与 APK 内置完全同版的界面更新包（服务器 index.json 与内置基线一致）
const uiVersion = currentGitSha10();
const uiOut = resolve(ROOT, 'build-android/ui-bundles');
const uiBuilt = buildUiBundle({ sourceDir: resolve(ROOT, 'site-out'), outDir: uiOut, version: uiVersion, minNativeApi: UI_BUNDLE_MIN_NATIVE_API, notes: process.env.UI_BUNDLE_NOTES || `与 APK v${vn} 内置界面一致（sha ${uiVersion}）` });
console.log(`[android] 同版界面更新包已生成：${uiVersion}（${(uiBuilt.sizeBytes / 1024 / 1024).toFixed(2)} MB）`);

// 3) cap sync android（同步 webDir=site-out 与官方插件到 android/app/src/main/assets/public）
if (process.platform === 'win32') {
  execFileSync('cmd', ['/d', '/s', '/c', 'npx --no-install cap sync android'], { cwd: ROOT, env, stdio: 'inherit' });
} else {
  runInherit('npx', ['--no-install', 'cap', 'sync', 'android'], ROOT);
}

// 4) gradlew clean assembleRelease（本地包模式默认 clean，杜绝旧远程壳 webDir 残留文件混入 APK assets）
const cleanArgs = 'clean assembleRelease --no-daemon';
if (process.platform === 'win32') {
  execFileSync('cmd', ['/d', '/s', '/c', `gradlew.bat ${cleanArgs}`], { cwd: AND, env, stdio: 'inherit' });
} else {
  runInherit('./gradlew', ['clean', 'assembleRelease', '--no-daemon'], AND);
}

const apkPath = resolve(AND, 'app/build/outputs/apk/release/app-release.apk');
if (!existsSync(apkPath)) { console.error('❌ 未找到签名 APK：' + apkPath); process.exit(1); }

// 5) apksigner 验签 + 证书指纹
let signerBat = '';
const btDir = resolve(ANDROID_HOME, 'build-tools');
for (const v of ['35.0.0', '34.0.0']) {
  const p = resolve(btDir, v, 'apksigner.bat');
  if (existsSync(p)) { signerBat = p; break; }
}
let certSha256 = '';
if (signerBat) {
  const out = execFileSync(signerBat, ['verify', '--print-certs', apkPath], {
    env, encoding: 'utf8', shell: process.platform === 'win32',
  });
  console.log(out.trim());
  const m = out.match(/SHA-256 digest:\s*([0-9a-f]+)/i);
  if (m) certSha256 = m[1].toLowerCase();
  if (!certSha256) { console.error('❌ apksigner 未输出证书 SHA-256（APK 可能未签名）'); process.exit(1); }
}

const buf = readFileSync(apkPath);
const sha256 = createHash('sha256').update(buf).digest('hex');
const sizeBytes = statSync(apkPath).size;
const outDir = resolve(ROOT, 'build-android');
mkdirSync(outDir, { recursive: true });
const finalApk = resolve(outDir, 'niuma-travel.apk');
copyFileSync(apkPath, finalApk);
const releaseMeta = {
  version: vn,
  versionCode: vc,
  sha256,
  sizeBytes,
  certSha256,
  builtAt: new Date().toISOString(),
  notes: process.env.RELEASE_NOTES || `v${vn}（原生接口 4）：相册上传与批次大一统（单入口选图、先设后传快照隔离、后传后改脏标记小签一次保存且晚落库自动补写、服务端原子批量补丁、批次缩略图托盘；原生后台批次同步拿全量成员并保留完成凭据）；W1-Pro 瓦片离线大一统与首屏防闪；笔记收藏 Discard 强制覆盖与离线删私有建点服务端原子解挂治理。`,
};
writeFileSync(resolve(outDir, 'release.json'), JSON.stringify(releaseMeta, null, 2) + '\n');
console.log(`\n[android] ✅ 签名 APK 已就绪：\n  APK: ${finalApk} (${(sizeBytes / 1048576).toFixed(2)} MB)\n  SHA256: ${sha256}\n  证书 SHA256: ${certSha256}`);

if (UPLOAD) {
  const { uploadApk } = await import('./upload-apk.mjs');
  const { uploadUiBundle } = await import('./upload-ui-bundle.mjs');
  // 先发布同版界面更新包到 VPS（APK 装好后检查更新立即能看到一致的基线包），再上传 APK
  await uploadUiBundle({ outDir: uiOut, version: uiVersion });
  await uploadApk({ apkPath: finalApk, metaPath: resolve(outDir, 'release.json') });
}
