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
钩子在任何自检失败（前端 `version.json` sha 不符、后端 `/api/v1/health` 非 200 等；不再检查旧 PHP）时**会自动切回 PREV 软链并恢复旧后端**。需要人工回滚时：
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

### 备份范围与真实恢复（当前 Node + 磁盘资产，P0 起）

服务器每天 **03:53** cron 跑 `/srv/niuma/bin/backup-app-db.sh`（版本受控母本 `tools/deploy/backup-app-db.sh`），同时产出两类文件（均保留 14 天）：
- `/srv/niuma/backups/app-YYYYMMDD.db`：SQLite 在线热备快照（`.backup`）；
- **`/srv/niuma/backups/full/niuma-full-YYYYMMDD.tar.gz`（推荐用这个恢复）**，内含：
  - `app.db`（一致性快照）
  - `media-files/`（相册图片，若在）
  - `track-files/`（轨迹压缩块，若在）
  - `.immich-crypto-key`、`.media-sign-secret`、`immich-config.json`（密钥与 Immich 配置，若在，0600）
  - `BACKUP-INFO.txt`（备份时间、release 路径、git sha、DB 大小）

手动立即备份：`ssh russia-vps "/srv/niuma/bin/backup-app-db.sh"`。
> 边界说明（站主拍板）：目前只做了服务器本地完整备份，**未做异地自动拉取**（备份与数据库在同一台 VPS 磁盘上；异地 NAS/本机拉取列为远期项）。手动异地留档可随时在本机跑：`scp "russia-vps:/srv/niuma/backups/full/niuma-full-*.tar.gz" ./`。

**完整恢复演练/操作步骤**（先恢复到临时目录校验，再替换）：
1. 校验包完好（无需停服）：
   ```bash
   TMP=$(mktemp -d /tmp/restore-check-XXXX)
   tar -xzf /srv/niuma/backups/full/niuma-full-YYYYMMDD.tar.gz -C "$TMP"
   /opt/node22/bin/node --no-warnings -e 'const{DatabaseSync}=require("node:sqlite");const db=new DatabaseSync(process.argv[1],{readOnly:true});console.log(db.prepare("PRAGMA integrity_check").get());db.close();' "$TMP/app.db"
   ```
   `integrity_check` 必须返回 `ok`（P0 安装时已实测通过）。
2. 正式替换（低峰执行，先另存当前库）：
   ```bash
   systemctl stop niuma-api.service
   cp -a /srv/niuma/data/app.db /srv/niuma/data/app.db.before-restore.$(date +%s)
   install -o niuma -g niuma -m 600 "$TMP/app.db" /srv/niuma/data/app.db
   rm -f /srv/niuma/data/app.db-wal /srv/niuma/data/app.db-shm
   # 媒体与轨迹目录：把包内目录合并回去（不删除现有目录中多出文件，避免误删用户新传数据）
   [ -d "$TMP/media-files" ] && cp -a "$TMP/media-files/." /srv/niuma/data/media-files/ && chown -R niuma:niuma /srv/niuma/data/media-files
   [ -d "$TMP/track-files" ] && cp -a "$TMP/track-files/." /srv/niuma/data/track-files/ && chown -R niuma:niuma /srv/niuma/data/track-files
   # 密钥文件：仅当当前目录缺失或确认要回滚密钥时覆盖，保持属主 niuma 与 600 权限
   for f in .immich-crypto-key .media-sign-secret immich-config.json; do
     if [ -f "$TMP/$f" ]; then install -o niuma -g niuma -m 600 "$TMP/$f" "/srv/niuma/data/$f"; fi
   done
   systemctl start niuma-api.service
   curl -s http://127.0.0.1:8787/api/v1/health
   rm -rf "$TMP"
   ```

### 腾讯云自带监控告警配置（站主拍板方案，控制台 3 分钟，需站主本人操作）

后端 `/etc/niuma-api.env` 未存腾讯云 OpenAPI `SecretId/SecretKey`，因此云监控策略由站主在控制台点选创建（服务器侧健康脚本与 URL 已就绪）：
1. **主告警（前后端可用性，最关键）**：打开腾讯云控制台 → 搜索进入「**云拨测（CAT）/ 云监控 → 云拨测**」（或「云监控 → 可用性监控」）→ 新建监控任务：
   - 监控类型：`HTTP(S)`，地址填 `https://julyyunna.art/api/v1/health`，监测频率 `1 分钟`；
   - 判定条件：HTTP 状态码 `!= 200` 或响应正文**不包含** `"ok":true` 时告警（连续 2 次异常触发，防单次抖动误报）；
   - 关联「通知模板」→ 新建通知模板：告警接收人添加站主账号，通知方式勾选**微信（关注腾讯云助手公众号绑定）/ 邮件 / 短信**。
2. **主机资源兜底告警（磁盘满 / CPU 打满 / 宕机）**：腾讯云控制台 → 「**轻量应用服务器 Lighthouse**」→ 选中实例 `lhins-81y4je7a`（`124.221.104.242`）→ 「监控/告警」或在「云监控 → 告警管理 → 告警策略」新建策略，策略类型选「云产品监控 → 轻量应用服务器」，指标勾 `CPU 利用率`、`内存利用率`、`磁盘使用率`（建议阈值 >85% 持续 5 分钟），绑定同一个通知模板。
3. **服务器本地兜底自检**（已配置每 10 分钟 cron）：`/srv/niuma/bin/health-check.sh`（母本 `tools/deploy/health-check.sh`）检查 `version.json` sha 与 git main 一致 + 本机与公网 `/api/v1/health` 200，异常写 `/srv/niuma/.health-alert` 文件（供未来需要时读取）；仓库内 `node tools/site-monitor.mjs` 可随时在任意电脑手动做全站外探针（含前后端版本一致性与 TLS 证书剩余天数）。

### 换行与钩子维护纪律（P0 新增）
- 根 `.gitattributes` 已强制 `*.sh`、`tools/deploy/post-receive`、`gradlew` 用 LF 入库/检出（CRLF 会导致 Linux `bash` 报 `\r: command not found`）。
- 修改 `tools/deploy/post-receive` 母本后，**push 前先手动预装到服务器钩子**（本次就生效）：
  `scp tools/deploy/post-receive russia-vps:/tmp/post-receive.new` 然后 `ssh russia-vps "sed -i 's/\r$//' /tmp/post-receive.new && bash -n /tmp/post-receive.new && chmod 755 /tmp/post-receive.new && mv -f /tmp/post-receive.new /srv/niuma/git/russia-map.git/hooks/post-receive"`。
- 修改 `health-check.sh` / `backup-app-db.sh` 母本同理上传到 `/srv/niuma/bin/` 并 `chmod 755`、`bash -n`。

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
