#!/usr/bin/env node
// 一键构建签名安卓 APK（Phase 2.5 native-shell）：
//   npm run build:android [-- --no-bump]
// 步骤：bump android/version.properties → cap sync android（拷入最新 android-shell）→ gradlew assembleRelease（JDK 21）
//   → apksigner verify --print-certs 校验签名 → 生成 build-android/niuma-travel.apk 与 release.json（含 sha256 / 证书指纹）。
// 密钥只从 gitignored 的 android/keystore.properties 读取，脚本不打印密码。
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AND = resolve(ROOT, 'android');
const args = process.argv.slice(2);
const NO_BUMP = args.includes('--no-bump');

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

const run = (cmd, cmdArgs, cwd = ROOT) =>
  execFileSync(cmd, cmdArgs, { cwd, env, stdio: 'inherit', shell: false });

// 2) cap sync android（同步 webDir 与官方插件）
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
if (process.platform === 'win32') {
  execFileSync('cmd', ['/d', '/s', '/c', 'npx --no-install cap sync android'], { cwd: ROOT, env, stdio: 'inherit' });
} else {
  run(npxCmd, ['--no-install', 'cap', 'sync', 'android']);
}

// 3) gradlew assembleRelease（后台守护进程关闭，避免笔记本残留 JVM）
const gradleRun = (clean) => {
  const taskArgs = clean ? 'clean assembleRelease --no-daemon' : 'assembleRelease --no-daemon';
  if (process.platform === 'win32') {
    execFileSync('cmd', ['/d', '/s', '/c', `gradlew.bat ${taskArgs}`], { cwd: AND, env, stdio: 'inherit' });
  } else {
    run('./gradlew', clean ? ['clean', 'assembleRelease', '--no-daemon'] : ['assembleRelease', '--no-daemon'], AND);
  }
};
try {
  gradleRun(false);
} catch (e) {
  // Windows 下 AAPT2 增量 mergeReleaseResources 偶发 merged.dir 路径缓存错误：clean 一次自动恢复
  console.warn('[android] 首次增量构建失败，自动 clean 后重试一次…');
  gradleRun(true);
}

const apkPath = resolve(AND, 'app/build/outputs/apk/release/app-release.apk');
if (!existsSync(apkPath)) { console.error('❌ 未找到签名 APK：' + apkPath); process.exit(1); }

// 4) apksigner 验签 + 证书指纹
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
  notes: `v${vn}：Capacitor 7 native-shell 远程壳（https://julyyunna.art），本地通知、系统分享导出、离线地图缓存。`,
};
writeFileSync(resolve(outDir, 'release.json'), JSON.stringify(releaseMeta, null, 2) + '\n');
console.log(`\n[android] ✅ 签名 APK 已就绪：\n  APK: ${finalApk} (${(sizeBytes / 1048576).toFixed(2)} MB)\n  SHA256: ${sha256}\n  证书 SHA256: ${certSha256}`);
