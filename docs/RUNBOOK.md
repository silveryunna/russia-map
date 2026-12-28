# 牛马旅行 · 运维与构建 Runbook（当前生效版）

> 2026-12-28 起生效，覆盖当前 **Node 22/Fastify/`node:sqlite` + Vite MPA + VPS bare 仓部署 + 安卓 APK 构建分发** 架构。
> 旧 `docs/RESTORE-RUNBOOK.md` 针对已退役的 PHP `api/index.php` 轨，**仅作历史存档，不用于当前生产库操作**。
> 日常工程约定与测试门说明看 `AGENTS.md`；本文聚焦「出问题怎么救、APK 怎么出、密钥怎么保管」。

---

## 1. 日常上线与回滚

### 上线
```bash
npm test                     # 全部阻断质量门（并行 runner + META_GATES）
npm run build:data           # 由单源重新生成 data/points.json 与 data/ratings.json（幂等）
npm run publish              # 体检 → build:data + check-data → vite build + assemble → ESM/引用/体积门 → commit → push origin → 前后端 sha 双核验
```
- 远端约定：`origin` 是 VPS bare 仓 `ssh://root@124.221.104.242/srv/niuma/git/russia-map.git`（SSH 直推，**不需要代理**）。
- 本机 `git config core.sshCommand` 应指向 VPS 私钥（当前机器为 `C:/Users/yd1660/.ssh/julyyunna_ed25519`）；手动 ssh/scp 用 `~/.ssh/config` 里的别名 **`russia-vps`**（`ssh russia-vps`、`scp 文件 russia-vps:/路径`）。
- 钩子母本是 `tools/deploy/post-receive`。改了母本时，**push 前先手动把它 scp 到服务器 bare 仓 `hooks/post-receive` 并 `chmod 755` + `bash -n`**，保证本次 push 就按新规则装配（钩子自身虽会自更新，但自更新在本次部署末尾才生效）。

### 回滚（钩子已自动回滚时的背景知识）
钩子在任何自检失败（前端 `version.json` sha 不符、后端 `/api/v1/health` 非 200 等）时**会自动切回 PREV 软链并恢复旧后端**。需要人工回滚时：
```bash
ssh russia-vps
ls -1dt /srv/niuma/releases/*/
REL=/srv/niuma/releases/<目标完整sha>
ln -s "$REL" /srv/niuma/.current-tmp && mv -Tf /srv/niuma/.current-tmp /srv/niuma/current
systemctl restart niuma-api.service
curl -s https://julyyunna.art/version.json
curl -s https://julyyunna.art/api/v1/health
```
- 数据库 `/srv/niuma/data/app.db` 与媒体目录在 release 之外，切软链不动数据；相册签名密钥 `.media-sign-secret`、Immich 加密密钥 `.immich-crypto-key` 在 DB 目录，不随发版改变。
- 安卓安装包目录 `/srv/niuma/app/` 也在 release 之外，任何回滚/发版都不丢 APK。

### 后端数据库快照与恢复（当前 Node `app.db`）
- **自动备份**：服务器每天 03:53 把 `/srv/niuma/data/app.db` 快照到 `/srv/niuma/backups/`（保留 14 天）。
- **手动备份**：用组长账号调 `POST /api/v1/admin/backup`（服务端用 SQLite `VACUUM INTO` 写一致性快照到 `/srv/niuma/backups/`，**禁止直接 cp 正在写入的 WAL 库文件**）。也可在服务器执行：
  ```bash
  sudo -u niuma /opt/node22/bin/node --no-warnings -e "const{DatabaseSync}=require('node:sqlite');const db=new DatabaseSync('/srv/niuma/data/app.db');db.exec(\"VACUUM INTO '/srv/niuma/backups/manual-\"+new Date().toISOString().slice(0,10)+\".db'\");db.close();"
  ```
- **恢复**（低峰执行，先另存一份当前库）：
  1. `systemctl stop niuma-api.service`
  2. `cp -a /srv/niuma/data/app.db /srv/niuma/data/app.db.before-restore`（连同 `-wal`/`-shm` 若有先 `checkpoint` 或一起拷）
  3. 用选定备份文件替换 `/srv/niuma/data/app.db`（保持属主 `niuma:niuma`、权限 `640`/`600`），删除残留旧 `-wal`/`-shm`
  4. `systemctl start niuma-api.service`，检查 `curl -s http://127.0.0.1:8787/api/v1/health` 与一次真实登录。

---

## 2. 安卓 APK 构建、签名与分发

### 本机一次性环境（已配置好）
- JDK：**Temurin JDK 21** 在 `D:\DevTools\jdk-21`（Capacitor 7.6.x 源码级 `VERSION_21`，**JDK 17 编不过**）。
- Android SDK：`D:\DevTools\Android\Sdk`（`platforms;android-35`、`build-tools;35.0.0`）。
- 构建加速已固化在 `android/`：Gradle wrapper 走腾讯云镜像，Maven 走阿里云镜像（`google()`/`mavenCentral()` 兜底），**不需要开代理**。

### 出包（一条命令）
```bash
npm run build:android              # 自动 versionCode+1、patch+1，重跑 cap sync，出签名包并验签
npm run build:android -- --no-bump # 不改版本号重打（调试用）
```
产物在仓库根 **`build-android/`**（已 gitignore）：
- `niuma-travel.apk`：已用 release keystore 签名，且经 `apksigner verify --print-certs` 验证；
- `release.json`：`version`、`versionCode`、`sha256`、`sizeBytes`、`certSha256`、`builtAt`、`notes`。

### 发布 APK 到 `/app/` 下载页
```bash
# 1. 上传 APK 与元数据到服务器持久目录（幂等覆盖）
ssh russia-vps "mkdir -p /srv/niuma/app"
scp build-android/niuma-travel.apk build-android/release.json russia-vps:/srv/niuma/app/
# 2. 正常发版（或纯服务器验证后手动同步到当前 public/app，下次 publish 也会自动带上）
npm run publish
```
验证必须做两步（2026-12-28 首次上线 v1.0.1 (2) 已实测线上 APK sha256 与本机一致）：
1. 下载线上 APK 比对 sha256 与本地完全一致：`curl -s https://julyyunna.art/app/niuma-travel.apk -o /tmp/x.apk` → sha256 对比 `release.json`；
2. 再跑一次普通前端发布后，确认 `/app/niuma-travel.apk` 的 sha256 不变（验证跨发版持久性）。

### 签名 Keystore 保管红线
- **丢失 keystore = 所有已装用户无法覆盖安装，只能卸载重装（丢本机未同步数据）**。比服务器密码丢了严重得多。
- 绝不放进 git（根 `.gitignore` 已忽略 `*.keystore`、`*.jks`、`keystore.properties`）。
- 当前三处存放（密码不打印在任何聊天记录/日志里）：
  1. 构建机工作副本：`D:\DevTools\android-keystore\niuma-release.keystore` + `android/keystore.properties`（纯英文路径，避免 Java Properties 中文路径乱码）；
  2. NAS 密钥归档暂存：`D:\KIMI\MAP\密钥归档-待转移NAS\android-keystore\`（**下次同步 NAS 时移入 `dev/key-archive/` 正式密钥归档目录**；用户已决定密钥加密包暂不做）；
  3. VPS 异地备份：`/root/niuma-android-keystore-backup/`（目录 `700`、文件 `600`）。
- **新电脑恢复签名**：
  1. 把 `niuma-release.keystore` 放到本机纯英文目录（如 `D:\DevTools\android-keystore\`）；
  2. 在该目录或项目 `android/` 建 `keystore.properties`（不入库）写 `storeFile=<正斜杠绝对路径>`、`storePassword`、`keyAlias=niuma`、`keyPassword`（值见 `keystore-credentials.txt`）；
  3. `npm ci && npm run build:android`，用 `apksigner verify --print-certs` 对比下载页公布的证书 SHA-256 与旧包一致，确认可用同证书覆盖安装。

### 安卓壳远程加载的维护注意
- `capacitor.config.json` 保持**不配 `server.url`**（原因见 `AGENTS.md`：避免 `WebViewLocalServer` 代理 HTML 压缩流）。
- 改 `android-shell/` 后必须重跑 `npm run build:android` 并重发 APK（壳页在 APK assets 里）；只改 `src/` 网页代码只需 `npm run publish`（远程页即时生效，用户不用重装 APK）。
- 若以后后端改了 `/api/v1/health` 的 `nativeApi`/`minNativeApi` 区间，记得同步 `android-shell/shell-logic.js` 的 `CLIENT_NATIVE_API` 并重发 APK。
