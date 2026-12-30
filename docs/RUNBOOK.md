# 牛马旅行 · 运维与构建 Runbook（当前生效版）

> 2026-12-28 起生效，覆盖当前 **Node 22/Fastify/`node:sqlite` + Vite MPA + VPS bare 仓部署 + 安卓 APK 构建分发** 架构。
> 本文件同时是**唯一现行备份与恢复手册**（旧 PHP 版 `RESTORE-RUNBOOK.md` 与退役脚本 `deploy/backup-db.php` 已于 2026-12-30 删除，恢复只看下文「完整恢复演练/操作步骤」）。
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

### 腾讯云自带监控告警（站主拍板方案，2026-12-29 已代配上线）

**1. 云监控采集器（barad）已修复并正常上报**
- 原镜像自带 `/usr/local/qcloud/monitor/python26` 损坏（Python 2.6 混加载 2.7 库报 `IterableUserDict`，导致轻量后台 CPU/内存/磁盘监控图「无数据」）。
- 已用腾讯云官方内网安装器（官方文档 `product/248/6211` 的 `http://update2.agent.tencentyun.com/update/linux_stargate_installer`）修复：当前 `barad_agent` 3 进程常驻、`sgagent` 正常、每 5 分钟保活 cron 在位，`/usr/local/qcloud/monitor/barad/log/dispatcher.log` 持续 `nws send succ`（含 `disk_usage` 等指标）。控制台实测：轻量后台「监控」页 CPU 利用率（均值 ~0.77%）、内存利用率（~26.4%）、概要页系统盘（22.7%，与上报 `disk_usage=22.7` 一致）均已出真实数值，不再是「无数据」。

**2. 主机资源兜底告警（长期免费，不受云拨测 15 天试用影响）**
- 策略名：`牛马旅行-服务器资源告警`，ID **`policy-0rq3f4pf`**，状态**已启用**，类型「轻量应用服务器-基础监控」，对象 `lhins-81y4je7a`（上海四区）。
- 触发条件（满足任意一条即告警）：CPU 利用率 >85%、内存利用率 >85%、磁盘利用率 >85%（均为 1 分钟统计粒度、连续 5 次满足、每 1 小时最多告警一次）。
- 通知模板：`系统预设通知模板`（模板详情已核实）：接收人为主账号本人（昵称「开发商」），全周通知，**告警触发与告警恢复都通知**，**邮件 + 短信均已勾选**（账户每月 1000 条免费告警短信配额，当前充足；微信未勾选——需先关注绑定「腾讯云助手」公众号，绑定后在「告警管理 → 通知模板 → 系统预设通知模板」勾上微信即可）。
- 原有默认策略 `policy-fkq5dtm1`（流量包剩余 ≤10%）也保持启用。

**3. 站点/API 可用性告警（云拨测，15 天免费试用）**
- 云拨测任务：ID **`task-5xifckb4`**，名称 `牛马旅行-API健康HTTPS监测`，状态「运行中」，地址 `https://julyyunna.art/api/v1/health`。
- 配置：页面性能（PC端 IDC），**3 个节点**（上海电信、北京电信、广东广州电信，均为 `[IDC]`），频率 **10 分钟**，长期执行。（注意：端口性能地址栏只收 `域名:端口` 不能带路径，所以 API 完整路径选「页面性能」；页面性能关注指标为整体性能/首屏用时/可用性。）
- 可用性告警策略（已创建并启用，详情页提供「停用」按钮佐证处于启用态）：名称 `牛马旅行-网站可用性告警`，ID **`policy-32jd6cw1`**。
  - 监控类型「云拨测」→ 策略类型「页面性能」；筛选条件 **`域名 = https://julyyunna.art/api/v1/health`**（注意：云拨测的「域名」维度值是完整任务 URL，不是裸域名；官方口径见 `product/280/117288`）。
  - 触发条件：指标 `可用性 < 50%`，统计粒度 `1分钟`，异常持续 `1个数据点`，告警频率 `每1小时告警一次`；通知模板 `系统预设通知模板`（接收人 1 个，邮件+短信）。
  - 为什么阈值是 `< 50%` 而不是 `< 100%`：3 个节点下，单个节点偶发抖动失败时可用性为 66.67%，**不会触发**；至少 2 个节点同时失败（可用性 ≤33.33%）才触发，兼顾灵敏度与防误报。
- 首轮实测证据：任务创建后 21:56:37 北京电信 IDC 节点（出口 `49.7.99.153`）已完成首次真实拨测，云拨测详情记录状态「正常」，整体性能 ~982ms / 首屏 ~558ms（nginx 访问日志同步核实 HTTP 200，UA 含 `NetworkBench`）。10 分钟频率按时间窗口错峰调度，新建任务首批各节点在随后窗口内陆续覆盖；若以后改了拨测地址/端口导致域名维度值变化，需同步检查本条筛选条件。

**4. 费用红线与 15 天到期处置（必读，官方条款核实）**
- 依据官方《云拨测计费概述》（`https://cloud.tencent.com/document/product/280/70804`）：新用户 **15 天免费试用**（创建第一个任务 2026-12-29 21:47 起算，约 **2027-01-13** 到期）。试用版限制：≤5 个任务、单任务 ≤6 个节点、频率最高 5 分钟、仅 IDC/LastMile——本任务全部在限制内。
- **「试用版超出免费额度或试用版到期后，拨测任务将自动暂停」**，不自动转按量扣费、不自动扣钱。到期后想继续用需手动「开通专家版（按量后付费）」——**代操作时绝不点击「升级专家版」**（官方明确：开通专家版后试用期剩余免费额度立即失效）。
- 云监控告警本身（`product/248/6126`）：每种策略类型配额 300 条；告警短信每用户每月 1000 条免费（1 号重置）。因此 `policy-0rq3f4pf` 资源告警**永久免费**；云拨测 15 天到期自动暂停后，`牛马旅行-网站可用性告警` 策略保留但因无新拨测数据不再触发。
- 若不想为云拨测付费又想要长期免费的站外 HTTP 探测：15 天后可让任务自动停，改用外部免费拨测（如 UptimeRobot 免费档 5 分钟间隔）或仅靠「资源告警 + systemd `Restart=always` 进程自恢复 + 服务器本地自检」。另注意 Lighthouse 实例 `lhins-81y4je7a` 到期时间为 **2027-01-29 17:38:50**，需站主自行续费（续费/自动续费涉及扣费授权，未代改）。

**5. 其他**
- 运营商短信会对告警内容里的 IP/链接打码，收到短信后看邮件或登录控制台查看完整详情。
- **服务器本地兜底自检**（已配置每 10 分钟 cron）：`/srv/niuma/bin/health-check.sh`（母本 `tools/deploy/health-check.sh`）检查 `version.json` sha 与 git main 一致 + 本机与公网 `/api/v1/health` 200，异常写 `/srv/niuma/.health-alert` 文件；仓库内 `node tools/site-monitor.mjs` 可随时在任意电脑手动做全站外探针（含前后端版本一致性与 TLS 证书剩余天数）。

### 旧 PHP 公网入口永久封死（2026-12-29 P1.1 补充收口）
- 生产 nginx（`/www/server/panel/vhost/nginx/julyyunna.art.conf`）的 `location ^~ /api/`（非 `/api/v1/` 的请求）已改为 `default_type application/json; return 404 '{"error":"旧接口已退役，请使用 /api/v1/"}';`，不再连接 `php-fpm`。
- 原因：此前即使 `public/` 与上线自检去掉了 PHP，nginx 仍把 `/api/index.php` 指向 `/www/wwwroot/julyyunna.art/api/` 的冻结 PHP 文件（公网可返回 401 执行旧逻辑、读写另一套旧 SQLite 库，构成安全暴露面与双后端双库多轨）。
- 旧 PHP 文件已移出 webroot 到 `/root/niuma-php-retired-backup/api-20261229-222438/`；vhost 改前备份在 `/root/niuma-ops-backup-nginx-20261229-222438.conf`。SSL 续期路径 `location ^~ /.well-known/acme-challenge/` 仍指 `/www/wwwroot/julyyunna.art`，未受影响。
- 回滚方式仅限回滚到 `post-receive` 的历史 **Node release**（`/srv/niuma/releases/<sha>` 切 `current` 软链），**严禁再恢复 PHP location 或 PHP-FPM 路由**。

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

### 安卓本地包与界面更新包的维护注意（里程碑二起，远程加载壳与 android-shell/ 已退役）
- `capacitor.config.json` 保持**不配 `server.url`**，`webDir` 固定为 `site-out`（先 `npm run build` 再 `node tools/assemble.mjs` 生成 `site-out`，`npm run build:android` 会自动完成这一步）。`allowNavigation: []`，网页跳 `https://julyyunna.art` 的外链一律由系统浏览器打开。
- 改了原生 Java（`android/app/src/main/java/...`）或需要用户获得新原生能力：必须跑 `npm run build:android`（传 `-- --no-bump` 不递增版本；传 `-- --upload` 自动备份旧 APK 并上传新 APK 与同版界面更新包到 VPS），用户在下载页覆盖安装。签名证书保持一致时覆盖安装不清除本机数据；但**跨 origin（v1.0.x 公网源 → v2.0 localhost 源）换包时 IndexedDB 不自动跟随**，用户需先导出备份 JSON 再在新版恢复。
- 只改了 Web 界面/交互代码（`src/`）且没改原生接口：跑 `npm run publish` 更新网页版，再跑 `npm run publish:ui-bundle` 把界面更新包推到服务器（或只在已 commit 后跑后者只推界面不动网页）。本地包用户在「设置 → 数据 → 界面资源更新包」手动检查安装即可，无需重装 APK；更新包出错或没来得及启动确认会自动回退内置界面。
- 原生能力清单在 `NativeShellPlugin.java` 与 `src/client/offline/native-offline-service.js`（前端用方法存在性探测降级，旧远程壳 v1.0.4 不会误调新方法）；原生接口版本握手常量为 `src/shared/native-env.js` 的 `CLIENT_NATIVE_API` 与 `UiBundleManager.RUNTIME_NATIVE_API`（手动界面包包内 `minNativeApi` 不高于本机原生接口才允许安装）。


## SharePack 只读分享短链与同步运维（P1 完成后）
- **唯一同步协议**：`/api/v1/sync/v2/push|pull|entity`（写 `sync_ops`）；旧 `/api/v1/sync/push|pull` 已 404 退役。偏好、个人分类、轨迹元数据均只走 SyncCore `/api/v1/sync/v2/push|pull|entity`（旧 PUT/REST 兼容路由已删除返回 404）。
- **SharePack**：存 `share_packs` 表（含 `trip`/`track`/`note` 三类），公开读取 `GET /api/v1/public/share-packs/:token`（`Cache-Control: no-store`）。撤销立即物理删行；过期快照返回 404。
- **nginx `/s/` 配置**：vhost `/www/server/panel/vhost/nginx/julyyunna.art.conf` 必须含 `location ^~ /s/ { try_files $uri /s.html; }`（改配置先 `cp -a` 备份到 `/root/niuma-ops-backup-nginx-<时间戳>.conf`，再 `nginx -t && nginx -s reload`）。`s.html` 内带 `<base href="/">`，资源按站点根加载。天地图 Key 所在的 `location ^~ /tdt/` 与 ACME 续期段 `/.well-known/acme-challenge/` 严禁改动。
- **旧 PHP 状态**：`/www/wwwroot/julyyunna.art/api/` 已移出 webroot 至 `/root/niuma-php-retired-backup/`（归档留底，不再被 PHP-FPM 执行）；`location ^~ /api/` 对非 `/api/v1/` 请求直接 `return 404` JSON。切勿把 PHP 文件放回 webroot 或恢复 PHP-FPM location。
- **磁盘文件备份**：`track-files/`（轨迹 `.gz`）与 `media-files/`（相册 JPEG）均在 `/srv/niuma/data/` 下、webroot 之外，已由每日完整备份脚本 `tools/deploy/backup-app-db.sh` 打包；物理删除统一经 `blob_gc` 24h 宽限期由后端 sweep 执行。
