#!/usr/bin/env node
// 安全上传签名 APK 与 release.json 到 VPS 分发目录（先备份线上旧 APK 到 /srv/niuma/app-backups，原子替换 + 公网下载 sha256 核验）
//   用法：node tools/upload-apk.mjs [--apk <path>] [--meta <path>]
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolveSshTools, fileSha256 } from './upload-ui-bundle.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function uploadApk({ apkPath = resolve(ROOT, 'build-android/niuma-travel.apk'), metaPath = resolve(ROOT, 'build-android/release.json'), vpsHost = '124.221.104.242', vpsUser = 'root' } = {}) {
  if (!existsSync(apkPath) || !existsSync(metaPath)) throw new Error('找不到待上传的 APK 或 release.json（先跑 npm run build:android）');
  const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
  const localSha = fileSha256(apkPath);
  if (meta.sha256 && meta.sha256 !== localSha) throw new Error('APK 实际 sha256 与 release.json 记录不一致，拒绝上传');

  const { sshBin, scpBin, commonArgs } = resolveSshTools();
  const target = `${vpsUser}@${vpsHost}`;
  const remoteRun = (script) => execFileSync(sshBin, [...commonArgs, target, 'bash', '-s'], { input: script, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] });
  const remoteScp = (local, remote) => execFileSync(scpBin, [...commonArgs, local, `${target}:${remote}`], { stdio: 'inherit' });

  console.log('[apk] 备份服务器当前旧版 APK 到 /srv/niuma/app-backups/…');
  remoteRun(`set -e
mkdir -p /srv/niuma/app /srv/niuma/app-backups
TS=$(date +%Y%m%d-%H%M%S)
if [ -f /srv/niuma/app/niuma-travel.apk ]; then
  OLD_V=$(grep -o '"version"[^,}]*' /srv/niuma/app/release.json 2>/dev/null | head -1 | cut -d'"' -f4 || true)
  OLD_V=$(echo "$OLD_V" | tr -cd 'A-Za-z0-9._-' || true)
  BK="/srv/niuma/app-backups/v\${OLD_V:-old}-$TS"
  mkdir -p "$BK"
  cp -f /srv/niuma/app/niuma-travel.apk "$BK/niuma-travel.apk"
  [ -f /srv/niuma/app/release.json ] && cp -f /srv/niuma/app/release.json "$BK/release.json"
  echo "[apk] 旧 APK 已备份到 $BK"
fi
`);

  console.log('[apk] 上传新 APK 到临时文件…');
  remoteScp(apkPath, '/srv/niuma/app/.niuma-travel.apk.part');
  remoteScp(metaPath, '/srv/niuma/app/.release.json.part');

  remoteRun(`set -euo pipefail
cd /srv/niuma/app
echo "${localSha}  .niuma-travel.apk.part" | sha256sum -c -
chmod 644 .niuma-travel.apk.part .release.json.part
mv -f .niuma-travel.apk.part niuma-travel.apk
mv -f .release.json.part release.json
# 同步产出带版本号的独立文件名副本（避免手机浏览器/下载器把同名 URL 的旧缓存或半截任务当成新版）
VER_SAFE=$(echo '${meta.version}' | tr -cd 'A-Za-z0-9._-')
VER_FILE="niuma-travel-v$VER_SAFE.apk"
cp -f niuma-travel.apk ".$VER_FILE.part"
mv -f ".$VER_FILE.part" "$VER_FILE"
chmod 644 "$VER_FILE"
# 只保留最近 3 个带版本号文件，防持久目录堆积撑盘（不动 niuma-travel.apk 主文件）
ls -1t niuma-travel-v*.apk 2>/dev/null | tail -n +4 | while read -r oldf; do rm -f "$oldf"; done
# 同步到当前 public/app（APK 先、release.json 后，最后做清理多余 .part）
if [ -d /srv/niuma/current/public/app ]; then
  cp -f niuma-travel.apk /srv/niuma/current/public/app/niuma-travel.apk
  cp -f "$VER_FILE" /srv/niuma/current/public/app/$VER_FILE.tmp
  mv -f /srv/niuma/current/public/app/$VER_FILE.tmp /srv/niuma/current/public/app/$VER_FILE
  cp -f release.json /srv/niuma/current/public/app/.release.json.tmp
  mv -f /srv/niuma/current/public/app/.release.json.tmp /srv/niuma/current/public/app/release.json
  chmod 644 /srv/niuma/current/public/app/niuma-travel.apk /srv/niuma/current/public/app/$VER_FILE /srv/niuma/current/public/app/release.json
fi
`);

  console.log('[apk] 公网下载 APK 校验完整 sha256…');
  const r = await fetch(`https://julyyunna.art/app/niuma-travel.apk?_=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`公网 APK 下载返回 HTTP ${r.status}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const dlSha = createHash('sha256').update(buf).digest('hex');
  if (dlSha !== localSha) throw new Error(`公网下载 APK sha256 不一致：${dlSha} vs ${localSha}`);
  const verUrl = `https://julyyunna.art/app/niuma-travel-v${encodeURIComponent(String(meta.version))}.apk?_=${Date.now()}`;
  const vr = await fetch(verUrl, { cache: 'no-store' });
  if (!vr.ok) throw new Error(`版本化 APK 公网下载返回 HTTP ${vr.status}`);
  const vbuf = Buffer.from(await vr.arrayBuffer());
  if (createHash('sha256').update(vbuf).digest('hex') !== localSha) throw new Error('版本化 APK 公网 sha256 不一致');
  console.log(`✅ 带版本号独立链接亦通过核验：${verUrl.split('?')[0]}`);
  const mr = await fetch(`https://julyyunna.art/app/release.json?_=${Date.now()}`, { cache: 'no-store' });
  const mj = await mr.json();
  if (mj.sha256 !== localSha || String(mj.version) !== String(meta.version)) throw new Error('公网 release.json 与新版本信息不一致');

  console.log(`✅ APK v${meta.version} (${meta.versionCode}) 已上线并通过公网完整 sha256 核验（${(localSha || '').slice(0, 16)}…，大小 ${(buf.length / 1048576).toFixed(2)} MB）`);
  return { sha256: localSha, version: meta.version };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? resolve(args[i + 1]) : undefined; };
  await uploadApk({ apkPath: opt('--apk'), metaPath: opt('--meta') });
}
