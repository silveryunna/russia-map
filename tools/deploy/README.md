# 部署与回滚手册（2026-12-28 Phase 1：前后端同版本单软链发布）

## 架构一句话

`npm run publish` → 本地构建并把产物同步进仓库根 → commit + `git push origin main`（`origin` 为腾讯云 VPS bare 仓，走 SSH 直推，不经 GitHub）→ 服务器 `post-receive` 钩子同步装配白名单 `public/` + 在 release 根 `npm ci --omit=dev` 安装纯 JS 后端依赖 → 预检 `server/app.js` 可导入与 HTML 引用齐全 → **原子切换同一个软链 `/srv/niuma/current`** → `systemctl restart niuma-api` → 双健康自检（`version.json` sha + 本机与 nginx `/api/v1/health`）→ **任一失败自动切回上一软链并恢复旧后端**。

## 服务器目录与进程布局

| 路径 / 单元 | 作用 |
|---|---|
| `/srv/niuma/git/russia-map.git` | 生产 bare 仓库（`origin`；钩子 `hooks/post-receive` 母本为 `tools/deploy/post-receive`） |
| `/srv/niuma/releases/<sha>/public/` | 静态目录（nginx `root`）：仅 HTML、`assets/`、`sw.js`、`data/`、`content/`、`photos/`、图标、`manifest.json`、`version.json`；**不含** PHP、`server/`、`src/`、`node_modules`、`.md` |
| `/srv/niuma/releases/<sha>/server/` | Node/Fastify 后端源码（来自 git） |
| `/srv/niuma/releases/<sha>/src/domain/`、`/srv/niuma/releases/<sha>/server/contracts/` | 后端 import 的共享纯领域（`src/domain/`）与后端 zod 契约（`server/contracts/`） |
| `/srv/niuma/releases/<sha>/node_modules/` | 钩子内用 `/opt/node22/bin/npm ci` 装在 **release 根**（`server/` 与 `src/domain/` 向上解析到 release 根 `node_modules`，zod 由 `server/package.json` 提供；纯 JS，服务器走 npmmirror 约 1s） |
| `/srv/niuma/current` | 当前生效 release 软链（前端 nginx root 与后端 systemd `ExecStart` 同时指向它 → 前后端永远同 commit） |
| `niuma-api.service` | systemd 单元：`User=niuma`（无登录权限系统账号）、`/opt/node22/bin/node /srv/niuma/current/server/index.js` 监听 `127.0.0.1:8787` |
| `/etc/niuma-api.env` | 后端环境变量（`root:niuma 0640`）：`APP_DB_PATH`、`TOKENHUB_API_KEY`、`TOKENHUB_MODEL`、`ADMIN_INITIAL_PASSWORD`（仅无可用 admin 时首次建库引导生效）等 |
| `/srv/niuma/data/app.db` | Node 后端 SQLite 数据库（WAL 模式，`node:sqlite`，外键开启）；每天 03:53 由 `/srv/niuma/bin/backup-app-db.sh` 做在线热备 |
| `/srv/niuma/backups/` | 每日备份目录（硬链接快照制，取代旧全量 tar.gz）：`snapshots/YYYYMMDD/`（一致性 `app.db` + `cp -al` 硬链接的 `media-files/` 与 `track-files/` + `BACKUP-INFO.txt`）与 `app-YYYYMMDD.db`，均保留 14 天；未变化的 sha 照片在 14 份快照中只占 1 份磁盘空间。母本 `tools/deploy/backup-app-db.sh`（`post-receive` 每次发布自动同步到 `/srv/niuma/bin/` 并幂等确保 03:53 cron）。异地备份由 NAS 在内网主动跑 `tools/deploy/nas-pull-backup.sh` 拉取（只增不删不带 `--delete`），NAS 不直接参与网站运行。 |
| `/srv/niuma/bin/health-check.sh` | 每 10 分钟检查 `version.json` sha == git main、本机与公网 `/api/v1/health` 200（**不查 PHP**）。母本 `tools/deploy/health-check.sh` |
| `/srv/niuma/app/` | 安卓签名 APK（`niuma-travel.apk`）与元数据（`release.json`）持久目录（不入 git）；`post-receive` 每次把此目录内容合并进新 release 的 `public/app/`，配合 git 内 `app/index.html` 下载页提供 `https://julyyunna.art/app/` 下载，发版与软链回滚均不丢安装包 |
| `/opt/node22` | Node 22 LTS（`/opt/node-v22.x.x-linux-x64` 软链，npmmirror 官方包 + SHA256 校验安装） |
| `/www/wwwroot/julyyunna.art` | **旧 PHP 冻结目录**（非 webroot）：nginx `location ^~ /api/` 的 `root` 指到此处，仅供过渡期旧 release 回滚兜底；新前端全部走 `/api/v1/` |
| `/www/wwwroot/julyyunna-art-data/` | 旧 PHP 数据目录（`friends.db` 旧表为空；新 Node 后端不使用它） |

## nginx 路由分工（`/www/server/panel/vhost/nginx/julyyunna.art.conf`）

- `location ^~ /api/v1/` → `proxy_pass http://127.0.0.1:8787`（Node/Fastify；`client_max_body_size 20m` 支撑照片 multipart 上传，后端 Fastify multipart `fileSize:18MB`/`bodyLimit:19MB`；`proxy_read_timeout 120s` 给 AI 留余量）。`^~` 保证不落入静态 `js/json` 正则缓存规则；后端 `security.js` 对未自设缓存头的 API 响应默认补 `Cache-Control: no-store`，但照片图片接口 `/api/v1/photos/:id/image`（公开 86400s / 非公开 3600s，ETag 304）与公共目录快照 `/api/v1/catalog/snapshot`（`public, max-age=60`，ETag 304）会保留路由自设的缓存头。非 `/api/v1/` 的 `/api/` 路径由 nginx 直接返回 404 JSON（旧 PHP 已彻底退役）。
- `location ^~ /api/` → 冻结的旧 PHP（`root /www/wwwroot/julyyunna.art`），不随 release 变化，保证回滚到旧前端时仍可用。
- `/tdt/` → 天地图瓦片服务端反代（Key 只在 nginx 配置里，前端不持有）。

## Git 远端约定

- `origin`：`ssh://root@124.221.104.242/srv/niuma/git/russia-map.git`（唯一上线主通道，SSH 直推，无需代理）
- `github`：`https://github.com/silveryunna/russia-map.git`（镜像备份；本机代理开启时手动 `git push github main`。**注意：GitHub Actions `on:[push]` 因不向 GitHub 推送而不会运行**，真正的本地与发布门禁为 `npm test` 与 `npm run publish` 内置的生产产物浏览器行为门）
- 新机器配置：`git config core.sshCommand "ssh -i <你的 VPS 私钥路径>"`（私钥绝不入库）
- 旧的 `tools/deploy/update-site.sh`（服务器 cron 拉 GitHub）与 `tools/apply-changesets.mjs`（投稿 changeset）**已于 Phase 1 删除，禁止恢复**。

## 发布命令

```bash
npm run publish              # 体检 → check-data → vite build + assemble → 产物回写仓库根 → ESM/产物门 → commit → push origin → 前后端 sha 双核验
git push origin main         # 纯代码/文档提交（如后端改动未改前端产物）也可直推，钩子同样原子切换并自检
```

钩子自检通过后线上才切到新版本；自检失败钩子**已经**自动回滚，`npm run publish` 第 7 步也会因版本不一致退出码 1（不会盲报成功）。

## 手动回滚（30 秒内，前后端一起回）

```bash
ls -1dt /srv/niuma/releases/*/
REL=/srv/niuma/releases/<要回退的完整sha>
ln -s "$REL" /srv/niuma/.current-tmp && mv -Tf /srv/niuma/.current-tmp /srv/niuma/current
if [ -f "$REL/server/index.js" ]; then systemctl restart niuma-api.service; else systemctl stop niuma-api.service; fi
curl -s https://julyyunna.art/version.json
curl -s https://julyyunna.art/api/v1/health   # 若回退目标含后端，version 应与目标 sha 一致
```

数据库 `/srv/niuma/data/app.db` 在 release 目录之外，软链回滚不会丢帖子/账号数据；SQL 迁移为只增不改的 `001_init.sql` 式版本文件，回滚旧代码不破坏新表结构。

## 安全运维注意

- 初始 admin 密码首次写入在 `/root/niuma-admin-initial.txt`（`0600`），登录后请立即在「我的与成员」页修改，改完可删除该文件；改密后 `ADMIN_INITIAL_PASSWORD` 不会覆盖新密码（已有可用 admin 时引导逻辑自动跳过）。
- 不要把 `server/` 或 `node_modules` 拷进 `public/`；nginx `root` 只指向 `current/public`。
- `niuma` 用户对 release 目录只有读权限（文件属主 `root:root` + `a+rX`），只能写 `/srv/niuma/data`。
