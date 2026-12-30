#!/usr/bin/env node
// 把本地已构建好的界面更新包上传到 VPS 持久目录 /srv/niuma/ui-bundles 并同步到当前线上 public/ui-bundles：
// - scp 先传 .part 临时文件，远端 sha256sum 强校验 zip 哈希通过后才原子 mv 就位（坏包绝不会替换线上可用包）；
// - index.json 最后原子替换（先数据后索引，避免新索引指向未传完的 zip）；
// - 同步刷新 /srv/niuma/current/public/ui-bundles（nginx 即时可下载，post-receive 也会在每次发版自动从持久目录合并）；
// - 保留最近 10 个历史版本目录供回滚；上传后公网下载 index.json 与 bundle.zip 实测 sha256 全匹配才算成功。
import { readFileSync, existsSync, createReadStream } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function resolveSshTools() {
  let sshCmd = '';
  try { sshCmd = execFileSync('git', ['config', 'core.sshCommand'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { /* ignore */ }
  const parts = sshCmd ? sshCmd.split(/\s+/) : ['ssh'];
  const sshBin = parts[0] || 'ssh';
  const commonArgs = [];
  for (let i = 1; i < parts.length; i++) commonArgs.push(parts[i]);
  commonArgs.push('-o', 'BatchMode=yes');
  const scpBin = sshBin.endsWith('ssh') ? sshBin.slice(0, -3) + 'scp' : 'scp';
  return { sshBin, scpBin, commonArgs };
}

export function fileSha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export function uploadUiBundle({ outDir = resolve(ROOT, 'build-android/ui-bundles'), version, vpsHost = '124.221.104.242', vpsUser = 'root' } = {}) {
  const idxPath = resolve(outDir, 'index.json');
  const idx = JSON.parse(readFileSync(idxPath, 'utf8'));
  const ver = version || idx.version;
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(ver)) throw new Error('非法版本号 ' + ver);
  const zipPath = resolve(outDir, ver, 'bundle.zip');
  if (!existsSync(zipPath)) throw new Error('找不到界面包 zip：' + zipPath);
  const localSha = fileSha256(zipPath);
  if (localSha !== idx.sha256) throw new Error(`本地 zip sha256 与 index.json 不一致（${localSha} vs ${idx.sha256}）`);

  const { sshBin, scpBin, commonArgs } = resolveSshTools();
  const target = `${vpsUser}@${vpsHost}`;
  const remoteRun = (script) => execFileSync(sshBin, [...commonArgs, target, 'bash', '-s'], { input: script, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'] });
  const remoteScp = (local, remote) => execFileSync(scpBin, [...commonArgs, local, `${target}:${remote}`], { stdio: 'inherit' });

  remoteRun(`set -e
mkdir -p /srv/niuma/ui-bundles/.incoming
chmod 755 /srv/niuma/ui-bundles
chmod 700 /srv/niuma/ui-bundles/.incoming
`);
  console.log('[ui-bundle] 上传 zip 到临时目录…');
  remoteScp(zipPath, `/srv/niuma/ui-bundles/.incoming/${ver}.zip.part`);
  remoteScp(idxPath, `/srv/niuma/ui-bundles/.incoming/index.json.part`);

  console.log('[ui-bundle] 远端 sha256 强校验并原子落位…');
  remoteRun(`set -euo pipefail
cd /srv/niuma/ui-bundles
echo "${localSha}  .incoming/${ver}.zip.part" | sha256sum -c -
mkdir -p "${ver}"
mv -f ".incoming/${ver}.zip.part" "${ver}/bundle.zip"
chmod 644 "${ver}/bundle.zip"
mv -f .incoming/index.json.part .index.json.tmp
mv -f .index.json.tmp index.json
chmod 644 index.json
# 同步到当前生效 public/ui-bundles：先拷包后换索引，nginx 立即能下且绝不出现半截索引
if [ -d /srv/niuma/current/public ]; then
  mkdir -p "/srv/niuma/current/public/ui-bundles/${ver}"
  cp -f "${ver}/bundle.zip" "/srv/niuma/current/public/ui-bundles/${ver}/bundle.zip"
  cp -f index.json /srv/niuma/current/public/ui-bundles/.index.json.tmp
  mv -f /srv/niuma/current/public/ui-bundles/.index.json.tmp /srv/niuma/current/public/ui-bundles/index.json
  chmod -R a+rX /srv/niuma/current/public/ui-bundles
fi
# 保留最近 10 个版本目录，超出自然淘汰
find /srv/niuma/ui-bundles -mindepth 1 -maxdepth 1 -type d ! -name '.*' -printf '%T@ %f\\n' | sort -nr | tail -n +11 | cut -d' ' -f2- | while read -r d; do
  if [ -n "$d" ]; then rm -rf "/srv/niuma/ui-bundles/$d"; fi
done
`);

  return verifyPublicUiBundle({ version: ver, expectedSha: localSha }).then(() => {
    console.log(`✅ 界面更新包已上线并通过公网字节校验：v${ver}（sha256 ${localSha.slice(0, 16)}…）`);
    return { version: ver, sha256: localSha };
  });
}

export async function verifyPublicUiBundle({ version, expectedSha }) {
  const base = 'https://julyyunna.art';
  const r = await fetch(`${base}/ui-bundles/index.json?_=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`公网 /ui-bundles/index.json 返回 HTTP ${r.status}`);
  const j = await r.json();
  if (j.version !== version || j.sha256 !== expectedSha) throw new Error(`公网 index.json 与本次包不一致：${j.version} / ${j.sha256}`);
  const zr = await fetch(`${base}/ui-bundles/${encodeURIComponent(version)}/bundle.zip?_=${Date.now()}`, { cache: 'no-store' });
  if (!zr.ok) throw new Error(`公网下载 bundle.zip 返回 HTTP ${zr.status}`);
  const buf = Buffer.from(await zr.arrayBuffer());
  const dlSha = createHash('sha256').update(buf).digest('hex');
  if (dlSha !== expectedSha) throw new Error('公网下载的 bundle.zip 字节 sha256 与本地不一致');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const vIdx = args.indexOf('--version');
  const oIdx = args.indexOf('--out');
  await uploadUiBundle({
    outDir: oIdx >= 0 ? resolve(args[oIdx + 1]) : undefined,
    version: vIdx >= 0 ? args[vIdx + 1] : undefined,
  });
}
