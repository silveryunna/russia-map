# HANDOFF · 牛马旅行项目唯一交接文件（随仓库走）

> 本文件是**唯一权威交接文件**（位于源码仓库根，随 git 提交与版本管理同步）。
> 仓库外 `D:\KIMI\MAP\HANDOFF.md` 只是一行指针指向本文件。历史方案稿在 `D:\KIMI\MAP\plans-archive-202612\`（仅归档，非当前计划）。
> 当前施工路线看同目录 `ROADMAP.md`（P0–P4 与用户 5 项拍板）；工程细则看 `AGENTS.md` 与 `docs/RUNBOOK.md`。

## 1. 一句话现状与关键坐标

- **P0 已于 2026-12-29 上线并实测验收**（首版部署 sha `da8fe84d54352bd129b216657edcfd047d552b12`；此后如仅有文档提交，线上 sha 以实时 `/version.json` 为准，均经钩子自检健康）。线上验收结果：8 个页面独立全新上下文冷加载 `errors=0`（含 `unhandledrejection`），桌面/手机同上下文连续跳页 `errors=0`（SW 开启状态），线上 `plan`/`notes` 入口 bundle 零引用 map 入口 chunk；服务器 `post-receive` 自更新后 `bash -n` 通过且不再含 `api/index.php` 检查，crontab 两条退役备份已清零，完整备份包解压后 `PRAGMA integrity_check` 为 `ok`。

- **项目**：20 人以内小团体私域互动旅行平台（Leaflet PWA + Node 22/Fastify/`node:sqlite` 后端 `/api/v1` + Capacitor 7 安卓远程加载壳）。代码 MIT；数据 CC BY-NC-SA；禁抄 AGPL/PolyForm NC 代码。
- **唯一开发仓库**：`D:\KIMI\MAP\russia-map-work`（分支 `main`）。
- **远端与发布**：`origin` = VPS bare 仓 `ssh://root@124.221.104.242/srv/niuma/git/russia-map.git`（SSH 直推免代理，走 `core.sshCommand` 的 `C:/Users/yd1660/.ssh/julyyunna_ed25519`；手动 ssh 用别名 `russia-vps`）。`github` 仅镜像（长期未推，GitHub Actions 因此**不会运行**，不要指望它拦问题）。
- **上线与回滚**：`npm run publish`（自动 `build:data` + `check-data` + `npm test` + vite build/assemble + ESM/产物门 + **生产产物全 8 页浏览器行为门** → commit → push VPS `post-receive` → 服务器装配 `public/` + 后端 `npm ci` → 原子切 `/srv/niuma/current` 软链 + 重启 `niuma-api` → **自检 version.json sha 与 `/api/v1/health`（已不查 PHP）**，失败自动回滚）。
- **安卓 APK**：当前分发 `v1.0.4`（build 5）在服务器 `/srv/niuma/app/`（含持久 `release.json` 与 `niuma-travel.apk`），下载页 `https://julyyunna.art/app/`。构建需 **JDK 21**（`D:\DevTools\jdk-21`）+ SDK `D:\DevTools\Android\Sdk`，命令 `npm run build:android`；APK 输出在 `build-android/`，上传 `scp build-android/niuma-travel.apk build-android/release.json russia-vps:/srv/niuma/app/` 即可（钩子每次会自动合并进 `public/app/`，不随发版丢失）。签名密钥备份三处：`D:\DevTools\android-keystore\`、`D:\KIMI\MAP\密钥归档-待转移NAS\android-keystore\`、VPS `/root/niuma-android-keystore-backup/`（密码不打印、不入 git；归档目录待转 NAS `dev/key-archive/`）。

## 2. 账号与登录（当前）

- 管理员用户名：`admin`（服务器初始密码已给站主；若后续站主在「账号页」改过以新密码为准；初始记录文件在服务器 `/root/niuma-admin-initial.txt` `0600`）。
- 建成员账号：管理员登录后「账号 → 成员」开通。角色 `admin | member`，可见性当前代码 `public` 对游客可见，**P1 将按用户拍板改为三态 `private`（默认）/`team`/`public`**。

## 3. 本地质量门与浏览器测试怎么跑

- 快速全量门（约 5 秒，已含打包 chunk 隔离门 `test-chunk-isolation.mjs`）：`npm test`
- 只读报告：`npm run report`
- 生产产物真实浏览器行为门（需先 `npm run build && node tools/assemble.mjs`，或直接跑 `npm run publish` 自动执行）：`node tools/behavior-contract-test.mjs`（默认自动找 `D:/KIMI/MAP/.smoke-deps` 的 Playwright，也可用 `SMOKE_DEPS` 指定；`BEHAVIOR_ROOT` 指定被测静态目录，默认仓库根）。**找不到 playwright 会红，不会静默跳过**。
- 数据改动：`npm run build:data` 后 `node tools/check-data.mjs ./data`；生成文件 `points.json`/`ratings.json` 禁手改。

## 4. 当前架构关键点（真实代码走向，防文档误导）

- **前端 8 页 MPA**：`index, map, plan, today, list, notes, album, account`（源在 `src/*.html` + `src/pages/*.js`）。`map.html` 唯一入口是 `src/entries/map.js`（显式调 `mountMapPage()` + `registerSW()` + `renderIcpFooter()`），`src/pages/map.js` 本身**模块顶层零 DOM/window/订阅副作用**（改地图必须守住这条，由 `test-chunk-isolation.mjs` 机检）。
- **地图点针详情现状**：点图针由 `DetailPresenter`（手机 `.ef-ds-sheet` / 桌面 `.ef-insp`）接管展示简要详情，「完整档案」才开旧 `popupHtml`；**Brief 目前还有遮罩且未入 `OverlayStack`**（P2 修），平台/成员评分在「完整档案」里（P2 提到首屏三级翻页卡）。地图筛选是双机械波轮 `Lens`（本机 `map.filter.v1`）。
- **同步现状（多轨，P1 收敛为一核 `SyncCore`）**：
  - Trip/Visit/离线 moment 走 `sync-engine.js` + `outbox.js`（`/sync/push|pull`），**`legs`/`events` 目前不上云**（D1 先验 P1 补同步）；Outbox 本地写入与入队之间有事件桥窗口、Discard 不回滚本地（P1 用单库事务修复）。
  - Prefs（`user_preferences`）、个人/公共分类（`member_taxonomy_overrides` / `catalog_category_overrides`）、轨迹元数据+不可变压缩块（`track_*` 表与磁盘 `track-files/`）、相册（`albums`/`media`）**各自有独立同步/上传逻辑**，同步胶囊只反映 Trip Outbox。
- **数据单源**：公共点位与公共分类改 `data/points.base.json` / `data/category-overrides.json` / `data/facts/*.json` 后 `npm run build:data`（用户已拍板 Git 单源，P2 将撤掉公共分类在线直写 DB 的双写）。
- **服务端目录与持久数据（release 之外）**：
  - DB `/srv/niuma/data/app.db`（迁移 `server/db/migrations/001`–`008` 启动自动执行）；
  - 磁盘资产 `/srv/niuma/data/media-files/`、`track-files/`、密钥文件 `.immich-crypto-key`、`.media-sign-secret`、`immich-config.json`；
  - 环境变量 `/etc/niuma-api.env`（`root:niuma 640`）；
  - 服务器 Node `/opt/node22`、systemd 单元 `niuma-api.service`（`User=niuma`，`127.0.0.1:8787`）；nginx 配置 `/www/server/panel/vhost/nginx/julyyunna.art.conf`（root 指向 `/srv/niuma/current/public`，`/api/v1/` 反代 Node，`/tdt/` 天地图反代 Key 在服务端）。

## 5. 服务器运维自动化（P0 已切换，母本均在 `tools/deploy/`）

- **发布钩子**：`/srv/niuma/git/russia-map.git/hooks/post-receive`（母本 `tools/deploy/post-receive`；改钩子母本时 push 前手动上传并 `bash -n` 预装，保证本次即生效；钩子末尾也会自更新）。
- **健康检查**：`/srv/niuma/bin/health-check.sh`（母本 `tools/deploy/health-check.sh`，每 10 分钟 cron）：只查 `version.json` sha == git main + 本机/公网 `/api/v1/health`；异常写 `/srv/niuma/.health-alert` 与日志，**不再依赖 PHP**。
- **每日备份**：`/srv/niuma/bin/backup-app-db.sh`（母本 `tools/deploy/backup-app-db.sh`，每天 03:53 cron）：产出 `/srv/niuma/backups/app-YYYYMMDD.db` 和 **`/srv/niuma/backups/full/niuma-full-YYYYMMDD.tar.gz`**（DB 快照 + `media-files/` + `track-files/` + 密钥文件），均留 14 天。服务器本地备份在 `/srv/niuma` 同盘（用户拍板异地拉取暂不做）。
- **退役已清理**：服务器 cron 中 `/root/backup-friends-db.sh` 与 `/root/backup-site-data.sh` 两行已于 P0 移除（原 crontab 与旧脚本备份在 `/root/niuma-ops-backup-*` 目录）。
- **站外告警主通道（腾讯云自带监控告警，2026-12-29 已代配）**：barad 采集器已用官方内网包修复并正常上报；资源告警 `policy-0rq3f4pf`（`牛马旅行-服务器资源告警`：CPU/内存/磁盘 >85% 连续 5 分钟、每小时最多 1 次）已启用，走「系统预设通知模板」（主账号「开发商」邮件+短信，触发与恢复均通知，长期免费）；云拨测任务 `task-5xifckb4`（`牛马旅行-API健康HTTPS监测`，3 个电信 IDC 节点上海/北京/广州，10 分钟）已运行并有成功拨测记录，可用性告警 `牛马旅行-网站可用性告警`（`policy-32jd6cw1`，筛选 `域名 = https://julyyunna.art/api/v1/health`，可用性 <50% 持续 1 点、每小时最多 1 次，系统预设通知模板）已创建并启用。**注意云拨测仅 15 天免费试用（约 2027-01-13 到期），到期/超额自动暂停、不自动扣费**；完整参数与处置见 `docs/RUNBOOK.md`「腾讯云自带监控告警」。Lighthouse 实例 `lhins-81y4je7a` 到期 `2027-01-29 17:38:50`，续费由站主自办。仓库外 `monitor.yml` 仅作备用且受 GitHub 60 天不活动自动停用限制；`node tools/site-monitor.mjs` 可随时本地手动跑。

## 6. 当前路线与未闭环欠账（速查，详见 `ROADMAP.md`）

- 路线：**P0（本提交）** → **P1（本地一库事务 Outbox + SyncCore + Leg 同步 + 可见性三态 + SharePack）** → **P2（Rating 独立唯一表 + 三级翻页评分卡进详情 + PlaceDirectory + 公共分类 Git 单源收口）** → **P3（MapEngine 增量图针/图层 datum 投影 + 唯一 BottomSheet/BackManager + 视图 mount/dispose 与窄屏 KeepAlive）** → **P4（Map Studio 私有建点建线走 SyncCore）**。
- 远期储备：打包 APK 过渡（需架构提前留 `HttpClient.baseUrl` 与 `PlaceDirectory` 可注入数据源，秒开任意页）、`list` 的 5×2 圆盘矩阵与频道 Tab（用户拍板留远期）。
- 真机欠账：v1.0.4（含 TrackRecorder 原生轨迹）真机续航/保活/精度、通知、分享、飞行模式离线尚未做全项签核；11 条莫斯科过期事实待官网复核；NAS Immich 联调等用户后续同步（`nas.julyyunna.art` 当前外网探针 HTTP 404）。
