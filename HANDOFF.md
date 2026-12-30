# HANDOFF · 牛马旅行项目唯一交接文件（随仓库走）

> 本文件是**唯一权威交接文件**（位于源码仓库根，随 git 提交与版本管理同步）。
> 仓库外 `D:\KIMI\MAP\HANDOFF.md` 只是一行指针指向本文件。历史方案稿在 `D:\KIMI\MAP\plans-archive-202612\`（仅归档，非当前计划）。
> 当前施工路线看同目录 `ROADMAP.md`（P0–P4 与用户 5 项拍板）；工程细则看 `AGENTS.md` 与 `docs/RUNBOOK.md`。

## 1. 一句话现状与关键坐标

- **P0 已于 2026-12-29 上线并实测验收**（首版部署 sha `da8fe84d54352bd129b216657edcfd047d552b12`；此后如仅有文档提交，线上 sha 以实时 `/version.json` 为准，均经钩子自检健康）。线上验收结果：9 个页面独立全新上下文冷加载 `errors=0`（含 `unhandledrejection`），桌面/手机同上下文连续跳页 `errors=0`（SW 开启状态），线上 `plan`/`notes` 入口 bundle 零引用 map 入口 chunk；服务器 `post-receive` 自更新后 `bash -n` 通过且不再含 `api/index.php` 检查，crontab 两条退役备份已清零，完整备份包解压后 `PRAGMA integrity_check` 为 `ok`。

- **项目**：20 人以内小团体私域互动旅行平台（Leaflet PWA + Node 22/Fastify/`node:sqlite` 后端 `/api/v1` + Capacitor 7 安卓远程加载壳）。代码 MIT；数据 CC BY-NC-SA；禁抄 AGPL/PolyForm NC 代码。
- **唯一开发仓库**：`D:\KIMI\MAP\russia-map-work`（分支 `main`）。
- **远端与发布**：`origin` = VPS bare 仓 `ssh://root@124.221.104.242/srv/niuma/git/russia-map.git`（SSH 直推免代理，走 `core.sshCommand` 的 `C:/Users/yd1660/.ssh/julyyunna_ed25519`；手动 ssh 用别名 `russia-vps`）。`github` 仅镜像（长期未推，GitHub Actions 因此**不会运行**，不要指望它拦问题）。
- **上线与回滚**：`npm run publish`（自动 `build:data` + `check-data` + `npm test` + vite build/assemble + ESM/产物门 + **生产产物全 9 页浏览器行为门** → commit → push VPS `post-receive` → 服务器装配 `public/` + 后端 `npm ci` → 原子切 `/srv/niuma/current` 软链 + 重启 `niuma-api` → **自检 version.json sha 与 `/api/v1/health`（已不查 PHP）**，失败自动回滚）。
- **安卓 APK**：当前分发 `v1.0.4`（build 5）在服务器 `/srv/niuma/app/`（含持久 `release.json` 与 `niuma-travel.apk`），下载页 `https://julyyunna.art/app/`。构建需 **JDK 21**（`D:\DevTools\jdk-21`）+ SDK `D:\DevTools\Android\Sdk`，命令 `npm run build:android`；APK 输出在 `build-android/`，上传 `scp build-android/niuma-travel.apk build-android/release.json russia-vps:/srv/niuma/app/` 即可（钩子每次会自动合并进 `public/app/`，不随发版丢失）。签名密钥备份三处：`D:\DevTools\android-keystore\`、`D:\KIMI\MAP\密钥归档-待转移NAS\android-keystore\`、VPS `/root/niuma-android-keystore-backup/`（密码不打印、不入 git；归档目录待转 NAS `dev/key-archive/`）。

## 1.1 最新交接 · 2026-12-30（小红书 IA 三件套 + 相册三态/点位实拍封面，两批上线）

- **批次一（服务端 `014` 迁移与接口）已上线**：发布 sha `f7adb5e`（前后端同版本核验通过）。线上库已确认执行 `014_album_team_place.sql`、`media` 外键正确指向 `albums`、公网 `/api/v1/media/place-covers` 200（`cache-control: no-store`）。发布前已手动跑 `/srv/niuma/bin/backup-app-db.sh` 完整备份。
- **批次二（点位库市集化 + 地图纯工具抽屉/桌面 64px 轨/深链 + 「我的」作品流与相册挂点）已上线**：线上前后端同版本 sha `fd703677a7cbbb670ac0bdfbe5b03e59e2f21ec8`（已用 Playwright 直连公网 https://julyyunna.art 复测同源、原地详情、纯抽屉 8 项、?pid=p533 深链、游客作品流无登录墙、桌面 64/300 轨宽，0 pageerror）。全量 `npm test` **91 项全绿**、生产产物浏览器行为门 **C0–C16 全绿**（新增 C14 同源与原地弹详情、C15 深链穿透 Lens/纯抽屉/最近查看/桌面轨、C16 作品流/三态角标/二级设置 LIFO），并已在 390×844 与 1366×820 真实截图目检通过。具体文件与架构契约见 `ROADMAP.md`「已拍板落地专项 · 方案 A 小红书 IA 三件套」。
- **后续接手的坑与边界（务必遵守）**：
  1. **不要再给手机抽屉塞回点位树**：手机端 `#sidebar` 已由 CSS 强制 `display:none`，`openCatalog`/`mc-catalog` 已物理删除并有单测/行为门拦截。手机看列表去「点位」Tab，看路线走工具舱「每日动线」（独立 `mc-routes-sheet`）。
  2. **工具改动只改 `src/domain/map/tools-registry.js` 和对应 runner 实现表**：手机抽屉与桌面 64px 轨共用该注册表与 `map-tools-runner.js`；`theme` 项 `id` 不能改（行为门 C13 依赖 `[data-tool="theme"]`）。
  3. **同源纪律**：点位库圆盘、文字 Tab、筛选面板圆盘全部共用 `list.filter.v1`（`src/domain/list/list-filter.js`），**绝不能**再引入第二个分类 `Set` 或去读地图的 `map.filter.v1`。`activePresetId` 只按 `cats` 算预设高亮，`done/facets/query/region` 是正交条件。
  4. **跨页详情只用现成封装**：非地图页弹详情统一调 `createSharedPlaceDetailOpener`（`src/client/ui/place-detail-opener.js`），不要在 `list`/`account` 另写详情弹窗；跳地图定位统一 `./map.html?pid=<id>`（走临时豁免，勿改用户波轮存储）。
  5. **封面与相册口径**：公共点位封面兜底**只取「相册 public 且照片 public」双重公开照片**（`team` 相册内的 `public` 照片不进公共封面兜底，防半公开照片墙）；本人挂点照片即使是 `private` 也只作为本人视角封面签发。上传照片未指定 `visibility` 默认 `private`（`Immich` 导入行内仍显式写 `'public'`，由新建相册默认 `private` 保护，若以后改 Immich 默认需同步看 Immich 导入测试）。照片挂点入口已支持相册「照片查看器 → 挂到点位」单张操作与**多选模式一键批量挂点/取消挂点**（`place-link` 接口）；公开/团队切换相册三态用下拉选择器（`album.html` 支持 `?open=<id>` 深链）。
- **离线壳兼容**：本次仅 Web/后端改动，安卓远程壳 v1.0.4 热更即生效，无需重发 APK；`account` 设置内仍保留「App 服务器设置与离线缓存页」（`NativeShell.openShell`）入口。

## 1.1a 最新交接 · 2026-12-30（架构瘦身与单轨化 4 批）

- **第 1 批已上线**：线上 sha `81116d5`（zod 契约归 `server/contracts/`、卸载前端 zod/leaflet.locatecontrol、删孤儿与退役脚本、零白名单孤儿模块门 `tools/test-no-orphan-modules.mjs`）。
- **第 2 批已上线**：线上 sha `ccdf5f2`（分享单轨 `/s/<token>`，下线 `track-shares`/`preferences`/`taxonomy-overrides` 共 8 个旧 REST 兼容接口并 404 负向守卫；相册多选批量挂点；`.mc-sheet-*` 样式移全站 `mc-shell.css` 修复非地图页弹层被遮罩拦截；行为门 C17）。
- **第 3 批已上线**：线上 sha `846bbea`（首屏静态闭包瘦身：拆 `taxonomy-sync-controller.js`、`loadUserSyncEngine` 动态加载 runtime-sync、`detail-presenter` 归位 `src/client/ui/` 且非地图页动态 import、`album` 静态闭包 26→13 模块；侧栏复用 `PlaceTile` 去假山、窄屏跳过隐藏 `#sidebar` 空渲染；行为门 C0–C17 全绿）。
- **第 4 批**：线上 sha `e416c0d2da23509e8fb03bcec02049bcafcfb89c`（`npm run publish` 自动跑 91 项测试与 C0–C18 行为门）。要点：
  1. 组装根拆瘦：`src/pages/account.js` 986→**181 行**（子模块在 `src/pages/account/`：`works-feed.js`/`settings-sheet.js`/`login-sheet.js`/`admin-panels.js`，所有设置 DOM 只在 `settingsBox` 内查 `#ac-body`）；`mobile-shell.js` 655→**368 行**（子模块在 `src/pages/map/lens/`：`drum-view.js`/`lens-sheets.js`/`lens-search.js`——**注意经 `getStack()` 惰性取栈实例，切勿在工厂顶层解构 `deps.stack` 拿到未初始化 null**）。`lens-search.js` 含局部 input keydown 白名单（`test-back-stack.mjs` 已同步）。
  2. 归位：打卡仓储唯一入口改为 `src/client/storage/visit-repository.js`（`src/pages/visits/` 目录已删除）；非地图页详情 opener 在 `src/client/ui/place-detail-opener.js`（内部动态 import `./detail-presenter.js`）；纯后端 `share-clean.js` 与 `public-view.js` 在 `server/share/`（不再留在 `src/domain/` 被孤儿门算作前端模块）。
  3. 样式去化石：`form-common.css`（原 `friend.css`）、`src/pages/notes.css`（原 `notes2.css`），`.text-tabs` 样式抽至 `src/shared/ui/text-tabs.css`（由 `place-tile.css` `@import` 及 `notes.js`/`account.js`/`posts-section.js` 显式 import），全站 `.fr-tab` 胶囊 Tab 已清零（新增 C18c 防回潮）。
  4. 测试口径：`check-sample-data.mjs` 不再锁 `l-region-stats`/`data-focus-region` CSS 类名源码字符串，改由行为门 **C18a/C18b** 真实点击板块按钮断言筛选与 `flyTo`；详情打卡按钮由 **C11d** 真实点击断言。`AGENTS.md` 的 GPX 超长条目已抽至 `docs/GPX-ARCHITECTURE.md`。
- **未做项（用户拍板本轮不做）**：第 5 批「发布链去产物回写 Git」（`publish.mjs` 把 `site-out` 同步回仓库根并二次 commit 的机制保留原样）。若未来要做，需先改 VPS `post-receive` 为服务端构建或独立产物仓发布，不可只删本地回写导致 VPS 拉到无产物源码。

## 1.1b 最新交接 · 2026-12-30 架构重构三刀（个人分类/轨迹收口进主库同事务 Outbox + 会话与浮层统一）

> 本批按站主「允许为整体架构重构、不强行贴合旧链条」授权实施，把偏离主干的单例 `self` 分类实体与轨迹混合同步旁路收编到 `place_rating` 同款主干模型（主库行级表 + 同事务 Outbox + 默认 `applyRemoteChanges`）。安卓远程壳热更即生效，无需重打 APK。

- **刀 1 已上线**（线上 sha `1f8bfb5`，发布前已手动执行 VPS 完整热备）：个人分类 `taxonomy_personal` 从 `id='self'` 单例整表 `drafts/deletedKeys` 重构为**行级实体**（`id=placeId`）。服务端迁移 `015_personal_taxonomy_rows.sql` 建新表 `personal_taxonomy_rows`（`json_each` 展开旧 `member_taxonomy_overrides`、23 合法分类白名单过滤、清旧 `self` 流水并播种行级流水，已在线上库确认登记）；adapter 走 `adapters.js` 默认行 storage，旧 `extra-adapters` 的 `mergeData` 单例删除，`id='self'` 旧格式推送被 `validate` 拒绝。主库升 **DB v6** 新增 `personalTaxonomy` 表（业务写/恢复默认墓碑与 Outbox 同事务，`applyRemoteChanges`/`setServerRevision`/导出导入原生支持）；`openLocalDatabase` 一次性迁移旧 localStorage 草稿与旧 `self` Outbox 并删旧键。`taxonomy_personal` extension Handler、`sharedTaxonomyRef`、`taxonomy-sync-controller.js` **全部删除**；内存 `index` 退为纯视图（`cloud-bootstrap` 主库订阅自动刷新 + 先落库后改视图）。从架构上根除审计报告 P0 跨页丢拉与旧值反推。
- **刀 2 已上线**（线上 sha `0a1a11e`）：
  - 轨迹 `track_meta` 保存/删除收口主库事务：`saveTrackSession` / `deleteTrackSession` 成员库业务行与 Outbox **同一 IDB 事务**（`deleteTrackSession` 同事务删本地行+写 `op:'delete'`，不再先物理删后入队丢删除），UI `toolbox.js` 与 `track-store.js` 去掉 `if (isMember && sync)` 保存/删除分叉（sync 门面未加载不再退化为无同步直删）；远端落库走默认 `applyRemoteChanges`（前置 `prepareRemoteChange` 纯下载重建完整记录钩子，空清单/异常抛错阻断游标，不再维护 baseline/localItems 对账补推）。
  - 指纹与软删生命周期（修审计报告没抓到的两个新黑洞）：① 服务端 `track_meta` 软删**同事务释放 `track_import_keys`**，`claim-fingerprint` 加活性校验（未软删、`revision>0`）并对指向墓碑/占位的残留 key 原子重绑新 `sessionId`（根治「软删后 14 天内重导同文件永不上云」）；② 认领命中云端已有真身时本地临时行 `reconcileCanonicalTrack` 归并到真身 `id`（`cloudDedupOf` 持久标记退役，根治「恒待同步 + 删空气假成功」）。
  - 删除 `op:'delete'` 遇 `baseRevision` 冲突在引擎内自动按服务端最新 revision rebase 重推（上限 2 次，不再卡 conflict 假排队）。
  - 旧轨迹 REST 写壳 `PUT/DELETE /api/v1/me/tracks/:id` **已下线公网实测 404**；`POST .../restore` 保留并同事务补写 `sync_ops` 流水；`DELETE .../permanent` 硬删前经 SyncCore 补写删除流水；`pull` 对物理已删行下发真实删除 `revision`。
  - **重大线上修复（上线后公网实测发现并根治）**：公网 SW 此前因 `SHELL_ASSETS` 与构建注入的 `BUILD_ASSETS` 重复含 5 个数据 JSON（`meta/points/ratings/routes/transit-matrix`），`Cache.addAll` 遇重复请求 URL 按规范抛 `InvalidStateError`，导致**公网 SW 每次安装都失败进入 `redundant`（线上离线壳实际从未装上）**！已双保险修复：`sw.js` install `payload` 用 `new Set` 去重 + `assemble.mjs` 构建期剔除与 `SHELL_ASSETS` 重叠项并硬校验零交集；`sw-policy-test` 加静态防回潮断言；**行为门新增 C20（真实启用 `serviceWorkers:'allow'` 浏览器安装必须 `activated` 不能 `redundant` + 离线未访问深链回退实测）**进 publish 必经链，彻底补上「全部测试 block SW 导致线上 SW 装不上无人知」的测试盲区。
  - **SW 离线深链修复**：`navCacheKeyForUrl` 按 pathname 归一（`/s/` → `./s.html`，带 query 页面 → 对应 HTML 壳），在线只按无 query 壳 key 写 `SHELL_CACHE`，离线先查当前壳缓存再兜底 `index.html`（沙箱离线导航实测通过）。
- **刀 3 已上线**（代码与产物上线 sha `087c2e3`，随后仅本交接 sha 回填文档提交，实时线上版本以 `/version.json` 为准）：
  - 统一会话事件总线：`auth-session.js` `saveSession/clearSession` 派发 `AUTH_CHANGED_EVENT`；`runtime-sync.js` 模块级会话协调器串行对齐启停引擎与胶囊（昵称变更 userId 不变自动忽略）。删掉 `account.js` 手动启停引擎代码；`notes.js` 给内嵌 `posts-section` 传 `onAuthChange`（内嵌登出/换号停引擎并干净切到对应身份库）。同步胶囊 `mountSyncBadge` 支持 `rebind` 换号重绑与 `destroy` 销毁，退出/换号无条件清理旧胶囊与订阅（根治假幂等死胶囊）。附带修复 `account` 的 `visitRepo` 跨换号缓存串本机库问题。
  - GPX 工具箱与跑步日历作为**非模态浮层纳入共享 `OverlayStack`**（`getAppOverlayStack`），层级由栈分配（移除内联 `z-index:650/665` 游离层），Esc/安卓返回 LIFO 先关 GPX/日历不误关底层详情；按地图容器视口矩形换算 fixed 坐标保持原视觉位置。行为门新增 **C19a/C19b**（入栈 LIFO 与清空无残留、同页登出/换号引擎与胶囊重绑、笔记内嵌登出）。
  - 桌面轨清理：删 `desk-rail.js` `.forEach(()=>{})` 空循环；`lens` 按钮桌面 tooltip 对齐实际动作；`offline` 工具（桌面与手机）跳 `today.html#offline-pack` 直接定位到离线瓦片打包卡（`today` 支持 hash/查询参数定位）。
  - 孤儿门扩展 **`server/` 内部孤儿扫描**（`test-no-orphan-modules.mjs` 同时校验 src 与 server 生产可达，当前 server 32 个 JS 全可达）；删除化石原型 `prototype/timeline-editor.html`。
- **另注（已知留作后续独立项，未混入本批冒进改）**：`sync-engine` pull 的 `busyKeys` 将 Outbox 中 `failed/conflict` 项也算忙碌而跳过该实体 pull 并推进游标（服务端 pull 下发当前最新快照，云端有新写或 push 回写可自愈；仅「Outbox 长期卡死失败 + 云端无新写」需胶囊处理）。属核心 trip/visit 覆盖保护语义，如需调整「按实体水位补拉」建议单独立项。腾讯云云拨测 15 天试用约 2027-01-13 到期自动暂停（不扣费；主机资源告警 `policy-0rq3f4pf` 永久免费，**切勿点「升级专家版」否则剩余试用立即作废**）。

## 1.1c 最新交接 · 2026-12-30 补丁：track_meta Discard/保留服务端回滚修复 + 文档清口径

- **问题（第三方复核发现，属实）**：刀 2 把 `track_meta` 远端落库改走 `prepareRemoteChange` + 默认 `applyRemoteChanges` 后，`sync-engine.js` 的 `restoreEntityFromServer`（`discardItem` 与 `resolveConflict('server')` 共用）仍只检查 `ext.applyRemote`，导致 `track_meta` 落入裸传元数据 DTO 给 `store.applyRemoteChanges`，被主库「拒绝写半成品（缺 session）」硬闸抛错——胶囊面板里所有 `track_meta` 项的「Discard 丢弃」与冲突「保留服务端」点了必报错、冲突解不掉。
- **修复**：① `restoreEntityFromServer` 增加 `else if (ext && typeof ext.prepareRemoteChange === 'function')` 分支：先 `await ext.prepareRemoteChange(change, { force: true })` 下载块重建完整 session（或墓碑）再 `store.applyRemoteChanges([mapped], { force: true })`；② `prepareRemoteChange(ch, opts)` 支持 `opts.force` 跳过「本地 serverRevision >= 远端即返回 null」的增量早退（否则同版本/本地版本虚高时 Discard 静默不写库）；③ 离线/网络/块下载失败时抛错原样保留队列与本地数据不动。
- **回归测试**：`tools/test-track-cloud-sync.mjs` 新增第 11 段真实块存储端到端用例，覆盖 A) 本地改名且 `serverRevision` 虚高 999 时 `discardItem` 仍从云端块完整恢复；B) 本地改短轨迹段制造 conflict 后 `resolveConflict('server')` 恢复完整几何且指纹一致；C) 本地误删产生 `op:'delete'` 后 Discard 放弃删除把轨迹拉回本机恢复显示。
- **文档同步**：清干净 `AGENTS.md` 第 10/11/14 行与 `HANDOFF.md` 80/78 行刀 1 前的旧口径残留（`travel-taxonomy-public-cache-v1` 供离线首屏、`taxonomy-sync-controller`/`personalSyncFactory`/`drafts+deletedKeys` 接线、`account.js` 手动启停引擎、重复的 `test-preferences-sync` 文件名、`DB v4`/`extra-adapters` 复用 `member_taxonomy_overrides` 旧句、`localExtras` 含分类草稿旧句），并在 `test-taxonomy-sync.mjs` 加文档旧口径回潮断言防再犯。
- **过渡提醒（无需改码）**：若有成员设备还开着刀 1 协议切换前的旧网页标签，刷新一次即可加载行级新版（旧 `self` 上传会被服务端安全拒绝；SW 去重修复后已能正常安装激活并弹出更新提示）。

## 2. 账号与登录（当前）

- 管理员用户名：`admin`（服务器初始密码已给站主；若后续站主在「账号页」改过以新密码为准；初始记录文件在服务器 `/root/niuma-admin-initial.txt` `0600`）。
- 建成员账号：管理员登录后「账号 → 成员」开通。角色 `admin | member`。**可见性三态已于 P1.1 落地**：`private`（仅本人，admin 也不读正文，新建默认）/ `team`（登录团队成员可读，游客 404，不进公开实况与公开评分聚合）/ `public`（所有人，须显式选择）；存量已 `public` 内容与欢迎种子帖保持 `public` 未暗改。

## 3. 本地质量门与浏览器测试怎么跑

- 快速全量门（约 5 秒，已含打包 chunk 隔离门 `test-chunk-isolation.mjs`）：`npm test`
- 只读报告：`npm run report`
- 生产产物真实浏览器行为门（需先 `npm run build && node tools/assemble.mjs`，或直接跑 `npm run publish` 自动执行）：`node tools/behavior-contract-test.mjs`（默认自动找 `D:/KIMI/MAP/.smoke-deps` 的 Playwright，也可用 `SMOKE_DEPS` 指定；`BEHAVIOR_ROOT` 指定被测静态目录，默认仓库根）。**找不到 playwright 会红，不会静默跳过**。
- 数据改动：`npm run build:data` 后 `node tools/check-data.mjs ./data`；生成文件 `points.json`/`ratings.json` 禁手改。

## 4. 当前架构关键点（真实代码走向，防文档误导）

- **前端 9 页 MPA**：`index, map, plan, today, list, notes, album, account, s`（源在 `src/*.html` + `src/pages/*.js`；`s.html` 为 `/s/:token` SharePack 只读页）。`map.html` 唯一入口是 `src/entries/map.js`（显式调 `mountMapPage()` + `registerSW()` + `renderIcpFooter()`），`src/pages/map.js` 本身**模块顶层零 DOM/window/订阅副作用**（改地图必须守住这条，由 `test-chunk-isolation.mjs` 机检）。
- **地图点针详情现状（P2.2 已收口，2026-12-30 补充）**：统一为无全屏黑遮罩悬浮 `BottomSheet + PlaceCard`（`src/client/ui/detail-presenter.js`，`modal:false` 入共享 `getAppOverlayStack()`，三级权重翻页卡 `place_ratings` 写本机主库），点图针 `autoPanOnFocus:false` 0 位移；「完整档案」按钮才显式开旧 `popupHtml`。地图空间筛选为双机械波轮 `Lens`（本机 `map.filter.v1`），`?pid=` 深链以临时豁免穿透、关闭详情恢复。
- **同步现状（P1 已全部完成收口：一个 SyncCore 内核 + 一条 `sync_ops` 流水 + 客户端一个主库一个 Outbox 一个引擎一个同步胶囊）**：
  - **服务端（P1.1 已完成）**：`server/sync/core.js` + `server/sync/adapters.js` 单一 SyncCore 内核，流水只写 **`sync_ops`**（`change_seq` 已停止写入）；注册 `trip`/`visit`/`leg`（`leg` → `transit_legs` 表，D1 通行先验服务端已可存取）；`/api/v1/sync/v2/push|pull` 正式路径与 `/api/v1/sync/push|pull` 过渡别名同一 handler；内置 `mergeData` fieldMerge 分支与「内容未变不空转 revision/流水」快路径；迁移 `009_sync_core.sql` 把 `posts`/`trips.visibility` 升级为三态默认 `private`、建 `blob_gc` 表。BlobStore `server/storage/blob-store.js` 统一接管相册 JPEG 与轨迹 `.gz` 删除（标记进 `blob_gc` → 24h 宽限期 → sweep 复查 0 引用才删盘 + 孤儿磁盘清理，删用户/删相册/轨迹墓碑到期同机制）。已删 `/trips/shared`、裸 `/trips/:id` 与仓库 `api/` PHP 目录。**服务器 nginx 旧 PHP 入口也已封死**：`location ^~ /api/`（非 v1 的 `/api/*`）改为直接返回 `404` JSON（旧块曾用 PHP-FPM 跑 `/www/wwwroot/julyyunna.art/api/index.php`，本批次上线后发现并切断），旧 PHP 文件移出 webroot 归档至 `/root/niuma-php-retired-backup/api-20261229-222438/`，vhost 备份在 `/root/niuma-ops-backup-nginx-20261229-222438.conf`；`location ^~ /api/v1/` 与 `/.well-known/acme-challenge/`（SSL 续期）均未受影响（已实测 `/api/index.php` 返回 404 JSON、`/api/v1/health` 与首页 200）。回归门新增 `tools/test-server-sync-v2.mjs`、`tools/test-blob-store.mjs`（全量 `npm test` 84 项过）。
  - **客户端（P1.2 已完成）**：统一主库 `travel-trips[-u-<userId>]` **DB v6**（`src/client/storage/trip-store.js`（注：本小节为 P1.2 历史过程描述，写 DB v4 处指当时版本；当前版本 DB v6，含 `trackSessions`/`placeRatings`/`personalTaxonomy`），已从 `src/pages/trip/` 迁入消除层级倒挂；含 `trackSessions` store），**全站唯一开库入口 `src/client/storage/local-db.js` 的 `openLocalDatabase`**（按身份单例缓存，成员库 `syncOutbox=true` 业务写与 Outbox 同一 IDB 事务提交且**提交成功后才广播 notify**；游客库 `syncOutbox=false` 零上云队列）；首次打开自动把旧 `travel-tracks*` 只读迁移进主库 `trackSessions`（迁移前原始快照写 `meta`、同事务零丢失复核、失败整事务回滚、旧库不删不写），`track-store.js` 变为兼容原 API 的薄适配层；**`sync-engine.js` 已彻底删除 bridge**，一个 Outbox 调度 Trip/Visit/**Leg**（`/api/v1/sync/v2/push|pull` 唯一同步协议，Leg 补 D1 通行先验跨设备）+ 离线 moment；游标改用独立键 `sync:v2:cursor`（不复用旧 `change_seq` 游标）且**先 `applyRemoteChanges` 成功落库再写游标**；**Discard 与「保留服务端」改为调 `GET /api/v1/sync/v2/entity` 拉服务端权威快照 `force:true` 覆盖本地**（根治假丢弃与游标超前永久分歧；离线或拉取失败不删队列不改本地并明确报错）；全量单库导出 `exportAll` 含 `trackSessions`/`placeRatings`/`personalTaxonomy`/`outbox` 与 `localExtras`（仅偏好/隐私区键白名单）。主库 `store` 由 `plan.js`/`today.js`/`client/storage/visit-repository.js`/`runtime-sync.js` 统一经 `openLocalDatabase` 共享同一实例（当前主库 DB v6，含 `placeRatings` 与 `personalTaxonomy`）。回归门新增 `tools/test-one-db-sync.mjs`，并在 `behavior-contract-test.mjs` 增 **C9 真实 Chromium IndexedDB** 测试（v3→当前主库版本升级、跨库迁移、单例、同事务可见、abort 双表回滚，publish 必跑）。
  - **P1.3 已完成（同步单核收口 + SharePack）**：
    - 当前 7 类实体全部接入**同一个 SyncCore、同一个 `sync_ops` 流水、同一个客户端 Outbox 与 `SyncEngine`**（刀 1/刀 2 后现状：默认行 storage 5 类 `trip`/`visit`/`leg`/`place_rating`/`taxonomy_personal`；`extra-adapters.js` 自定义 `storage` 仅 `prefs` 与 `track_meta` 两类，分别复用 `user_preferences`/`track_sessions` 表；客户端 `entity-extensions.js` 仅剩 `prefs` 对账与 `track_meta` 块载荷钩子，`taxonomy_personal` 走主库默认分支）；迁移 `011_seed_sync_ops.sql` 把存量三表播种进 `sync_ops`。旧协调器 `track-sync-coordinator.js`、`prefs/cloud-sync.js`、`taxonomy/sync-personal.js` 与旧 v1 契约 `contracts/sync.js` **已物理删除**；旧 `/api/v1/sync/push|pull` URL 别名已删除（返回 404）。个人分类 `PUT /me/taxonomy-overrides`、偏好 `GET/PUT /me/preferences` 与 `GET/PUT /me/track-shares` 旧兼容壳已于 2026-12-30 瘦身第 2 批**全部物理删除并返回 404**（`server/modules/{preferences,taxonomy,track-shares}.js` 已删），偏好与个人分类只走 SyncCore `/sync/v2/push|pull`。
    - 轨迹块仍走不可变 PTC1 chunk（`track-blob-transfer.js` 负责 gzip 原字节重试复用、sha256 验真重建、冲突比对收敛）；元数据经 `track_meta` 先指纹认领去重（重复留本地副本标 `cloudDedupOf` 不重复建云端库）、再传块（服务端双哨兵占位父行 `revision=0/updated_at_ms=0` 不进流水、列表不可见）、后推元数据（首次正式 revision=1）；删除直接走 Outbox `op:'delete'`（`preparePush` 放行不吞）写服务端软删并抹隐私字段。运行时装配唯一入口 `src/client/storage/runtime-sync.js`（`getUserSyncEngine` 单例 + `getTrackSyncFacade` + `mountSyncBadge`），工具箱/日历经门面接入；个人分类与 Prefs 对账共用同一引擎。
    - **SharePack 统一分享快照**：表 `share_packs`（迁移 `010_share_packs.sql` 已把旧 `track_share_snapshots` 迁入，token 不变）+ 组装 `server/share/share-store.js` + 通用路由 `server/modules/share-packs.js`（`/api/v1/me/share-packs*`、`/api/v1/public/share-packs/:token`）。公开只读页 **`/s/<token>`**（`src/s.html` + `src/pages/share-pack-page.js`，含 `<base href="/">` 与三类快照渲染），支持行程（内嵌白名单点位名称/坐标）、轨迹（本地隐私区裁剪草稿）、笔记心得；可设有效期（默认 30 天，可 `null` 永久有效）与随时撤销；公开 DTO 绝不泄露 `owner_id`/用户名/来源内部字段。行程页与 GPX 工具箱统一走 `SharePack`（`kind:trip|track`）生成 `/s/<token>`；旧 `map.html?trackShare=<token>` 仅客户端 `location.replace` 跳 `/s/<token>`，独立 `share-viewer.js` 已删。
    - **nginx 必须包含 `/s/` 回退**：`location ^~ /s/ { try_files $uri /s.html; }`（配置于 `/www/server/panel/vhost/nginx/julyyunna.art.conf`，备份在 `/root/` 下 `niuma-ops-backup-nginx-*`）。行为门新增 C10 `/s/<token>` 深链测试（相对脚本/样式零 404、说明卡正常）。
- **数据单源**：公共点位与公共分类改 `data/points.base.json` / `data/category-overrides.json` / `data/facts/*.json` 后 `npm run build:data`（用户已拍板 Git 单源，P2 将撤掉公共分类在线直写 DB 的双写）。
- **服务端目录与持久数据（release 之外）**：
  - **P2.1 / P2.2 已完成上线**：P2.1（sha `bc935a6`）`place_ratings` 一人一点位一行表入 SyncCore 第 7 类实体 `place_rating`、本地主库 DB v5 `placeRatings` 同事务 Outbox、`Post`/`Visit` 剥离 `rating` 并经迁移 `013` 与 `migrateVisitRatingsIntoPlaceRatings` 迁移存量、`michelin-manual` 从平台 `ratings.json` 剥离改作站长 `place_ratings` 种子、只读聚合 `/api/v1/places/:id/ratings` 与 `/api/v1/place-ratings/summary`。P2.2 详情统一为**无全屏黑遮罩悬浮 BottomSheet + `PlaceCard`**（三级权重：我的米其林 > 朋友去重均分 > 平台分；页 1 平台与朋友/页 2 我的维度卡可编辑，点击翻页按钮往返）；入地图唯一共享 `mapOverlayStack`（详情+Lens+工具栈 LIFO，Esc/安卓返回只关栈顶详情不退出地图）；关闭 `L.Marker` 默认 `autoPanOnFocus` 根治点圆针聚焦平移（`autoPan:false` 管不到的 `_panOnFocus`），行为门新增 **C11/C11b/C11c**（偏右图针点击 0 位移、无遮罩、翻页打分往返、Esc LIFO）实证。
  - **P2.3 已完成上线**：`src/shared/place-directory.js`（`PlaceDirectory`）成为全站点位唯一查询与公共数据加载入口，数据源 `source` 与 `baseUrl` 可注入（预留未来 APK 本地 origin 切源）与 `customPlacesProvider`（预留 P4 私有建点），`src/pages/` 下 8 处 `fetch('./data/points.json')` 全部收口并加静态门禁止回潮；**公共分类改 Git 单源**：在线公共读/写接口全部 404 退役（服务端零写公共表），`public-publish.js` 与 `client/api/modules/taxonomy.js` 已删，公共覆盖直接来自 `points.json.categoryId`（构建期合并 `data/category-overrides.json`），`cloud-bootstrap` 不再拉在线公共覆盖/写 `travel-taxonomy-public-cache-v1`，管理员编辑器「公共 Git 提案」页签生成并下载提案 JSON（绝不直写线上库），用 `node tools/import-category-overrides.mjs --in <文件>` 合入 Git 后 `npm run publish` 全员生效。
  - DB `/srv/niuma/data/app.db`（迁移 `server/db/migrations/001`–`013` 启动自动执行；`012_backfill_sync_ops.sql` 补齐存量 trip/visit/leg 到 `sync_ops`；`013_place_ratings.sql` 建第一方评分表 `place_ratings` 并由 `server/db/place-ratings-migrate.js` 幂等迁移存量 `posts.rating_json`/`visits.data_json.rating` 与 `michelin-manual` 种子）；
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

- 路线：**P0（已完成上线）** → **P1（已完成上线：P1.1 SyncCore/三态默认私有/BlobStore/删旧行程接口与 PHP，P1.2 客户端一库 v4/同事务 Outbox/Leg/Discard 修复，P1.3 Prefs/个人分类/Track元数据统一收口 + SharePack `/s/:token` + 删 v1 同步别名）** → **P2（已全部完成上线：P2.1 评分 `place_ratings` 三分离入 SyncCore/DB v5 Outbox，P2.2 三级权重翻页 PlaceCard + 无黑遮罩 BottomSheet 入共享 OverlayStack 与根治 `autoPanOnFocus`，P2.3 `PlaceDirectory` 统一查询入口 + 公共分类 Git 单源收口）** → **P3（P3.1 增量图针+Projector、P3.2 唯一返回中枢、P3.3a 全部 8 个非地图页 `mount/dispose` 与 `src/entries/`、P3.3b `map.js` 拆瘦到纯组装根均已完成上线：`map.js` 仅 <50 行纯组装，业务拆为 `src/pages/map/map-*.js` 8 个工厂子模块经共享 `ctx` 协同，C0–C13 全绿；窄屏 KeepAlive 跨页不刷新壳列为远期可选增强暂不强推）** → **P4（Map Studio 私有建点建线走 SyncCore）**。
- 远期储备：打包 APK 过渡（需架构提前留 `HttpClient.baseUrl` 与 `PlaceDirectory` 可注入数据源，秒开任意页）、`list` 的 5×2 圆盘矩阵与频道 Tab（用户拍板留远期）。
- 真机欠账：v1.0.4（含 TrackRecorder 原生轨迹）真机续航/保活/精度、通知、分享、飞行模式离线尚未做全项签核；11 条莫斯科过期事实待官网复核；NAS Immich 联调等用户后续同步（`nas.julyyunna.art` 当前外网探针 HTTP 404）。
