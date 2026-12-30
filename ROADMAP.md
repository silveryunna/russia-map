# 牛马旅行 · 当前活路线（ROADMAP）

> **【2026-12-30 里程碑路线刷新 · 最高优先级指引】** 当前正在推进用户拍板的「三里程碑大修」，详见同目录 **`HANDOFF.md` 顶部「里程碑一/二/三」最新交接条目**：
> - **里程碑一（本轮发布网页版，现有远程壳 APK v1.0.4 刷新即生效）**：地图外壳收口 + 唯一 PlaceCard 详情卡（FieldSpec + Section 插件）+ 照片库 V2（`016` 四表、固定 URL 实时权限、多相册/点位封面、回收站、照片地图/一键草稿/标星）+ **N1 去在线 NAS/Immich**（NAS 只做 `nas-pull-backup.sh` 只增不删异地拉取，VPS 改 `cp -al` 硬链接每日快照）+ 小红书式设置顶栏与安全区。
> - **里程碑二（本地包 APK 原生增强，代码已落地，见 HANDOFF 顶部交接）**：选 B 前端内置本地包 + `/api/v1/catalog/snapshot` 离线数据快照、原生 `media.niuma.local` 照片离线缓存、原生选图 HEIC 直传与原生后台上传队列、原生直跳地图 App（已预留 `mapAppLaunchFor`/`tryOpenMapAppNative`）、手动界面资源更新包（1A 选 B）、跨域高德/腾讯瓦片全部可离线缓存的 **MBTiles 原生离线瓦片库 + 可视化管理表盘**、原生 `getWindowInsets` 精确上下安全区字段启用。
> - **里程碑三（装机稳定后）**：点位修订与合并引擎 W5（点位 ChangeSet/合并/Point Studio 收件箱）与部分点位短简介补写。
> 下文历史方案里与上述冲突的旧条目（如「Track 与相册共用 BlobStore」「每日打全量 tar.gz + Immich/媒体密钥打包」「异地 NAS 拉取暂不做」「014 `media.place_id`/`place-covers`/`Immich 导入`」「`popupHtml`/`完整档案`旧弹窗」等）**一律视为历史归档记录，勿按旧条目施工**。

## 已实施里程碑 · 里程碑二（本地包 APK v2.0.0）

> 状态：原生 Java 与前端本地包接缝、离线瓦片库与表盘、原生选图 HEIC 与后台上传队列、用户隔离照片离线缓存、手动界面资源更新包（带 SHA-256 校验与双防砖回滚）、`post-receive` 持久 `ui-bundles` 合并与上传脚本全部落地；详细交接、测试与安装迁移指引见 **`HANDOFF.md` 顶部「里程碑二」条目**。



> 生效日期：2026-12-29（P0 收口版，取代 20:52 的 R0–R6 版）。
> 本文件是**唯一当前施工路线**。旧 R0–R6 中合理的机制（增量图针、坐标统一出口、唯一浮层栈/返回链、行为契约、三类线分治、Map Studio 终局）已吸收进下方 P1–P4；R0 原文标「已完成」已撤销——它的浏览器门此前在 `CI_ONLY` 且 GitHub Actions 自 2026-11-05 起从未触发，未接入真实流水线且漏测非地图页。
> 历史方案稿归档在仓库外 `D:\KIMI\MAP\plans-archive-202612\`（仅供查设计背景，不作施工依据；归档索引写明了每份吸收/废弃了哪些部分）。唯一交接文件为仓库根 `HANDOFF.md`。

## 一、站主 2026-12-29 五项已拍板决定（不再重开，直接内建约束）

1. **内容可见性：三态分明、默认私有**
   - `private`（仅本人可读，admin 也不读正文，**默认**）/ `team`（登录团队成员可读）/ `public`（互联网公开可读，必须显式勾选才生效）。
   - 给外部朋友分享优先走带随机 token 的只读脱敏快照 `SharePack`（可撤销、可过期）；P1 收口默认可见性并清理旧 `public` 默认与无消费者的公开行程广场接口。
2. **公共点位与公共分类：Git 单源可追溯**
   - 公共点位主数据与公共分类修正统一走仓库源文件 → `npm run build:data` → `npm run publish` 生效（可追溯、可 diff、可回滚、两台电脑一致）。
   - **淘汰公共分类「在线直写 DB 立即生效 + 脚本 `--from-url` 拉回 git」的双向搬运**。P2 移除 `public-publish` 在线写库通道（或改为生成 Git 补丁提案，绝不直接写服务端公共表）；成员个人自定义点、个人分类覆盖、个人偏好走云端数据库 + 统一同步。
3. **安卓 App 路线：近期远程壳，远期过渡打包进 APK（为功能沉淀与秒开未缓存页）**
   - 近期继续 Capacitor 远程加载壳（当前线上 APK `v1.0.4` / `versionCode 5`，签名证书 SHA256 `5929e55e…`），不做自研 OTA zip 容器、不搞 TS Monorepo、不引 React/Vue。
   - **远期保留并准备打包进 APK 的过渡目标**（应对大量功能沉淀与「秒开任意未缓存页面」）：从现在起做架构预留——所有 API 请求收口到可注入 `baseUrl` 的 `HttpClient`，所有公共数据读取走可注入数据源/缓存层的 `PlaceDirectory`（不散写 `./data/*.json` 与 `/tdt/` 裸路径字面量到业务深处），使未来切本地 origin 只需改适配器配置。未来切本地打包时优先评估 Capacitor 官方本地资产 + `baseUrl` 指向腾讯云 API/天地图反代，仍不自造 OTA 容器。
4. **UI 形态收口**
   - 地图筛选确认保留**双波轮**（收敛为统一样式原语 `Dial`，双实例即国家/城市双波轮，淘汰「鼓面/薄轨/Lens/波轮」多套平行样式命名）。
   - 点位详情统一用 `BottomSheet`（悬浮、入 `OverlayStack`）+ `PlaceCard`（含用户早前拍板的**三级权重翻页评分卡**：我的私人米其林 > 朋友结构化评分[按人去重] > 第三方平台分，平台/成员一页、我的米其林一页）。
   - **点位库「分类圆盘 + 纯文字频道 Tab」已于 2026-12-30 经站主重新拍板并实施（取代旧「近期不施工」记录）**：圆盘仅在点位库（`CategoryDial`：单行圆盘常驻 + 5×2 矩阵就地展开），与纯文字 Tab 读写**同一个 `listFilterStore`**（`list.filter.v1`）；地图双波轮 `Dial` 只管空间国家/城市（`map.filter.v1`），两套状态严格隔离。
5. **监控与异地备份边界**
   - 告警采用**腾讯云自带监控告警**（控制台配置 HTTP 可用性监控 + 通知模板，见 `docs/RUNBOOK.md` 3 分钟配置步骤）。
   - 服务器本地完整备份必须修全（已修：DB 热备快照 + 媒体目录 + 轨迹压缩块目录 + Immich/媒体密钥文件打包，保留 14 天）；**异地（NAS/本机）自动拉取暂不做**，远期再开。

## 二、硬边界（沿用不变）

- 20 人以内小团体私域，角色 `admin | member`，不开放公开注册、不做多人协同编辑（分享只读快照）。
- 纯函数 `src/domain/` 为算法与契约资产；许可证红线不变（不抄 AGPL/GPL/PolyForm NC/无许可代码，新增依赖限 MIT/Apache/BSD 并登记 `THIRD-PARTY.md`）。
- 代码与上线事实源：Git `main`（`origin` = VPS bare 仓 SSH 直推）+ `npm run publish`；**不以 GitHub Actions 为上线门禁**（GitHub 仅镜像，长期未推送）。

## 三、当前施工路线 P0 → P4（每期独立上线、独立可证伪验收）

### P0 · 线上止血、真测试门、发布/备份/交接收口（本提交实施）
- 修复打包串页：消除 `map.js` 模块顶层副作用（改为纯导出 `mountMapPage()`，仅 `src/entries/map.js` 显式调用），Rolldown `codeSplitting` 将 `rolldown/runtime` 与 Leaflet 拆为非入口共享 vendor chunk；新增 `tools/test-chunk-isolation.mjs`（带 3 类负向自检）进 `npm test`。
- 行为门真执行：`tools/behavior-contract-test.mjs` 覆盖**全部 8 个页面**冷加载 + 桌面跨页连续导航（`pageerror` 与 `unhandledrejection` 零容忍），自动发现本机 Playwright，找不到包直接失败绝不静默跳过；`tools/smoke-test.mjs` 的 `fatal` 改为所有 `pageerror` 必红。
- `tools/publish.mjs` 必经：第 2 步 `npm test`、第 5.2 步对 `site-out/` 跑浏览器行为契约门（`--skip-browser-gate` 仅限紧急运维显式使用并大字告警）。
- 下线 PHP 上线/健康门禁：`post-receive` 自检不再查 `/api/index.php`，服务器 `health-check.sh` 只查 `version.json` sha 与本机/公网 `/api/v1/health`；`site-monitor.mjs` 改探 Node `/health` 与前后端同版本一致性（NAS 降为观察项）。清理服务器 cron 中两个退役备份任务。
- 完整备份：`tools/deploy/backup-app-db.sh` 升级为 DB 在线热备 + `media-files/` + `track-files/` + `.immich-crypto-key` + `.media-sign-secret` + `immich-config.json` 打 tar.gz（`/srv/niuma/backups/full/`，保留 14 天），安装时已做真实解压与 `PRAGMA integrity_check` 恢复校验。
- 清理死文件与文档：`src/pages/notes.css` 删除、失效设计基线键清理、外层旧方案稿归档并写索引、根 `HANDOFF.md` 定为唯一交接文件、`AGENTS.md` 消除自相矛盾句。

### P1 · 本地一库事务 Outbox + 服务端 `SyncCore` + 可见性三态落地 ✅（P1.1/P1.2/P1.3 已全部上线，2026-12-29）
- 本地单一按身份分区 IndexedDB 库（合并现在分散的 `travel-trips*` 与 `travel-tracks*`，跨库迁移写零丢失测试与迁移前自动快照）：业务写与 `outbox` 入队在**同一个 IndexedDB 事务**提交（废除「先写库再靠 BroadcastChannel 异步桥补 Outbox」的崩溃窗口）；导出备份改为全量单库快照（含轨迹、Outbox 未传项、偏好/分类草稿）。
- 服务端通用变更流水 `sync_ops`（`entity_type` 用应用层注册表校验，去掉 SQL `CHECK` 枚举限制）+ `/api/v1/sync/v2/push|pull`；**一个 Outbox、一个调度器、一个同步胶囊、一个冲突面板**。实体只写 `EntityAdapter`（validate / baseRevision 或 fieldMerge），先迁 Trip/Visit/**Leg（补上 D1 通行先验跨设备同步）**，再迁 Prefs、个人分类覆盖、Track 元数据；Track 二进制块与相册图片共用 `BlobStore`（内容寻址 + 标记清除 GC + 24h 宽限期，替代手写引用计数）。修复 `Discard` 假丢弃与游标超前导致的永久分歧（放弃本地未传修改时拉服务端值覆盖本地）。
- 可见性三态落地：`posts`/`contracts` 默认值由 `public` 改为 `private`；读权限按 `private` 仅本人、`team` 需登录成员、`public` 所有人；新增统一 `SharePack` 快照表与 `/s/:token` 只读页（内嵌最小点位几何与名称），迁移现有 `track_share_snapshots`（兼容旧 token 跳转），删除 `/trips/shared` 与有撞 id 缺陷的裸 `/trips/:id` 半链接口，仓库旧 `api/` PHP 目录正式删除。

### P2 · 评分三分离 + 三级权重翻页详情卡 + `PlaceDirectory` + 分类单源 ✅（P2.1/P2.2/P2.3 已全部上线，2026-12-29）
> 三批全部完成上线：P2.1 `place_ratings` 入 SyncCore 与本地 DB v5 Outbox（Visit/Post 剥离评分、013 迁移、`michelin-manual` 归位）；P2.2 三级权重翻页 `PlaceCard` + 无黑遮罩悬浮 `BottomSheet` 入共享 `OverlayStack`（点针 0 位移根治 `autoPanOnFocus`、Esc/安卓返回 LIFO 只关详情不退出地图）；P2.3 `PlaceDirectory` 统一查询入口（`baseUrl`/`source` 可注入、预留 `customPlacesProvider`）+ 公共分类 Git 单源（在线公共读写 404 退役、`--from-url` 退役、管理员改出 Git 提案 JSON 走仓库发布）。
- 概念解耦：`Visit` 只管到访事实；新建 `place_ratings` 表（**`(owner_id, place_id)` 复合唯一主键**——一人一点位永远一行，天然防刷票、可改分、`visibility` 独立，走 `SyncCore`）；`Post` 只存心得文字不再背 `rating_json`（迁移现有 `Visit.rating` 与评分帖进 `place_ratings`，处理 `michelin-manual.json` 命名错位）。
- 新建 `PlaceDirectory` 查询服务作为全站点位唯一查询入口（合并公共库、个人覆盖、个人分类三层纯函数；预留给未来私有自定义点统一 `get/query`）。公共分类改单源：移除在线公共写库 `public-publish` 或改为生成 Git 补丁提案，撤掉 `--from-url` 双向搬运。
- UI 落地统一 `BottomSheet` + `PlaceCard`（含三级权重翻页评分：页 1 平台分+朋友去重均分、页 2 我的私人米其林维度卡可编辑），并按定稿 v2 0.2 把详情做成**无全屏黑遮罩的悬浮卡并注册进 `OverlayStack`**（修复安卓返回键退出地图而非关详情的线上行为）。

### P3 · 地图增量内核、浮层/返回链收口与渐进式壳（吸收旧 R1/R2，绝不一次性四页重写）
> 施工进度：**P3.1（增量图针 + `Projector`）、P3.2（唯一返回中枢 `BackManager`/`getAppOverlayStack()`）、P3.3a（8 个非地图页 `mount/dispose` 与 `entries/`）与 P3.3b（`map.js` 拆瘦为 `<300` 行纯组装根——实测 <50 行，业务拆至 `src/pages/map/map-*.js` 8 个工厂子模块共享 `ctx` 上下文）均已完成上线**。窄屏跨页 `MapView` KeepAlive 壳保留为远期可选增强（需站主确认交互形态后单独立项，当前 `.html` 深链与 MPA 行为保持）。
- `MapEngine`（持有 Leaflet）+ `Projector`（图层声明 `datum: 'wgs84'|'gcj02'`，引擎层自动投影，删除业务 20 处手调 `xy()` 与全局 `window.__amapActive__`、label trim 判断底图）+ 增量 `MarkerLayer`（id diff + `styleSignature`，未变图针 0 `setIcon`/0 DOM 重建写进行为门并真实在 publish 跑）。
- 唯一 `BackManager`（合并原生 `backButton`、`history.pushState` 虚拟层与 `Escape`，删除全仓分散的 7 处 `Escape` 监听），唯一三档 `BottomSheet` 承载详情、GPX、日历、分享、主题、分类编辑；`OverlayStack` 空栈无残留 DOM。
- 所有页面模块改 `mount(el, ctx) → dispose`（模块顶层零 DOM/window/localStorage 写/订阅副作用，chunk 隔离门守住）。先在**窄屏/App** 上轻量壳与 `MapView` KeepAlive（桌面保留宽屏布局与 `.html` 深链兼容映射）；`map.js` 瘦身 `<300` 行纯组装，内页按确认方向**一次只迁一页**验收后再下一页。

### P4 · 私有建点建线与 Map Studio（注册进既有 `SyncCore`）+ 远期项储备
- `CustomPlace`（`cp_<id>`）**已于 2026-12-31 提前落地（方案 A 批次 2）**：走既有 `SyncCore` `/sync/v2` 行级实体（迁移 `018_custom_places.sql` + 默认行 adapter + 主库 DB v7 `customPlaces` 同事务 Outbox + `ENTITY_STORE_MAP` 单表映射）；`PlaceDirectory` 统一合并查询并支持 `subscribe`/`refresh` 热更新；`SharePack` 内嵌本人自定义点最小只读几何快照（S1）；另同步交付 `FieldSpec` 自动建点表单、外部多源代理（高德可选 Key 藏服务端 / OSM 限流 / Overpass 周边）、公共提案转公共 CLI。
- `CustomRoute`（`cr_<uuid>`）与 W5 完整 ChangeSet/合并收件箱 **仍为后续待施工项**（届时同样走既有 `SyncCore` 适配器与 `PlaceDirectory` 出口，严禁另开同步通道）。未接线的区间合并孤儿模块 `import-merge.js` 已于 2026-12-30 瘦身第 1 批连同测试一并删除（未来若做合并去重按新契约重写）。
- Map Studio 独立懒加载工作台（GeoJSON/GPX `<rte>`→`CuratedRoute` vs `<trk>`→`TrackSession` 严格分流预览、CSV 分类人工指派、个人草稿与公共 Git 补丁提案分离）；三类线（`CuratedRoute`/`RouteGeometry`/`TrackSession`）统一走 `MapEngine` 图层插件；收编 `overlays.json` 5 条线（示意线标 `kind:'schematic'`）。
- 原生录制改进（若需改 Java 再发一次 APK）：分页读点 `readPoints({offset, limit})` 替代停止时一次导出 5 万点 JSON、原生状态事件推送替代 2s 轮询、「上次未结束录制恢复」引导；`TrackRecorder` 锁屏/国产 ROM 保活真机测试与电池白名单引导。
- **远期储备（已拍板记录，近期不动工）**：
  - 本地打包进 APK 的过渡（配合 `HttpClient.baseUrl` 与 `PlaceDirectory` 数据源可注入设计，目标是功能沉淀后秒开任意页面）；
  - （已销项：点位库「分类圆盘 + 纯文字 Tab」已于 2026-12-30 拍板落地并上线，见下方专项记录。）

### 已拍板落地专项 · 方案 A 小红书 IA 三件套（2026-12-30 站主拍板，分两批上线）
> 五项站主拍板：① 手机纯工具抽屉 + 搜索最近查看；② 桌面同步改 64px 工具轨（落地为 64px 轨 + 300px 可折叠目录 + 悬浮详情不固定右栏）；③ 保留分类圆盘（3-① 单行常驻 + 矩阵展开，严格同源）；④ 封面「4a 图纸打底 + 4b 本人实拍融合」、相册补 `team` 三态（4c）；⑤ 卡片原地弹 PlaceCard。
- **批次一（服务端先行，已上线）**：迁移 `014_album_team_place.sql`（`albums`/`media` 重建表放开 `team` CHECK 且列默认 `private`、加 `media.place_id`，外键安全顺序先子后父删表，`AlbumVisibilitySchema` 复用 `VisibilitySchema`）；相册/照片组合权限取更严一级；`POST /api/v1/media/place-link` 批量挂本人照片（非本人整批事务回滚）、`GET /api/v1/media/place-covers`（本人照片封面只发本人，公共兜底必须双重 public，`no-store` 防共享缓存）；上传不传 `visibility` 默认 `private`；非公开签名 TTL 缩至 10 分钟。回归 `tools/test-album-team-place.mjs`。
- **批次二（前端三件套与地图深链）**：
  - **同源模型**：`src/domain/list/list-filter.js`（`list.filter.v1` 本机存储，分类 `cats` 存真实子类 `categoryId` 复用原匹配口径；Tab 为 `cats` 预设写入器、高亮由 `activePresetId` 派生；`done/facets/query/region` 正交叠加不改分类 Tab 高亮；筛选面板含板块统计 `regionStats`/`l-region-stats`）；点位库 `list.js` 默认双列 `PlaceTile` 卡片流（首批 30 张 + IntersectionObserver 加载更多）、原地弹 PlaceCard（复用 `createDetailPresenter` 封装 `src/client/ui/place-detail-opener.js`）、卡片/树表双模式（树表保留勾选打卡）；`filterChipsHtml` 胶囊海与裸跳 `./map.html` 已退役。
  - **统一缩略卡**：`src/shared/ui/place-tile.js`（`PlaceTile`：图纸网格 + `data-coat` 信标涂装色环 + `stencilInner` 图标打底，照片 `<img class="pt-photo">` 捕获阶段 `load/error` 淡入/移除兜底，零内联事件防裂图零 CLS；含 `trackCoverHtml` 轨迹矢量封面）+ `src/shared/ui/ui-icons.js`（线性 SVG 图标与三态角标）。
  - **地图页**：`?pid=` 深链用 `ctx.focusExemptPid` 临时豁免穿透当前 Lens（不改 `map.filter.v1`，关闭详情解除豁免并恢复过滤）；手机纯工具抽屉基于 `src/domain/map/tools-registry.js` + `map-tools-runner.js`，手机端 `#sidebar` 直接 `display:none`、旧 `openCatalog`/`mc-catalog`/假节点 `MutationObserver` 套娃已物理删除，「每日动线」改由独立 `mc-routes-sheet` 浏览绘制/播放；搜索支持「最近查看点位」（`map.recentPids.v1`）；桌面新增 `src/pages/map/desk-rail.js` 64px 工具轨（同源 registry）与 300px 可折叠目录列（`--map-sb-w` 同步驱动 `#sidebar` 与 `.sb-inner`，收起调 `invalidateSize()`）。
  - **「我的」与相册**：`account.js` 改为作品流主页（4 真实统计替掉全库点数充数、3 工具格、`笔记|相册|轨迹|打卡` 纯文字 Tab、笔记便签卡/相册封面卡/轨迹矢量卡/打卡卡、角标点击直切三态，游客无登录墙可看本机作品流、主动点击才弹登录 Sheet）；所有设置表单与原 admin 成员/系统功能收进 `OverlayStack` 二级设置 Sheet（URL `?view=settings` 直达，LIFO 返回作品流）；`album.js` 支持相册/照片三态下拉、上传默认私有权限选择、照片查看器内搜索挂到点位（`placeId`）与 `?open=<albumId>` 直达详情；**2026-12-30 第 2 批补齐「多选照片 → 一键批量挂点 / 取消挂点」多选模式与批量 Sheet（行为门 C17b 实证）**。
  - **质量门**：新增 `tools/test-list-filter-tools.mjs` 入 `test-manifest.mjs`；`design-lint` 基线已收紧（`account.js`/`list.js`/`list.css` 零 emoji/零违规新增）；行为契约门新增 **C14/C15/C16** 真实浏览器断言（同源、隔离、原地详情翻页、深链豁免不改 Lens、纯抽屉与最近查看、桌面轨折叠、作品流与角标三态切换）。

### 已拍板落地专项 · 架构瘦身与单轨化 4 批（2026-12-30 站主拍板 6 项决定）
> 站主 6 项拍板：① 按批次逐步上线；② 旧分享链删掉定向 `/s/<token>`；③ 相册补多选批量挂点 UI；④ 旧 REST 兼容壳直接下线；⑤ zod 契约归服务端（`server/contracts/`）；⑥ 第 5 批（发布链去产物回写 Git）本轮暂不实施，保留为远期可选。
- **第 1 批（线上 `81116d5`）**：`api.js`/`sync-v2.js` zod 契约迁入 `server/contracts/`（前后端共享纯常量留 `src/domain/sync-constants.js`）；根 `package.json` 卸载 `zod` 与 `leaflet.locatecontrol`（zod 由 `server/package.json` 独立提供）；删除孤儿 `import-merge.js`、`tools/verify-rebuild.mjs`、退役 `deploy/backup-db.php` 与重复恢复手册（统一 `docs/RUNBOOK.md`）；12 份过期 11 月文档归档 `docs/archive/`；新增零白名单孤儿模块检测门 `tools/test-no-orphan-modules.mjs`。
- **第 2 批（线上 `ccdf5f2`）**：分享单轨化——工具箱轨迹分享改走 `createSharePackApi`（`kind:'track'`），公开查看统一 `/s/<token>`，`map.html?trackShare=` 仅做客户端 `location.replace('./s/'+token)` 兼容跳转；删除 `server/modules/{track-shares,preferences,taxonomy}.js` 与前端旧 `track-shares.js`/`share-viewer.js`（共 8 条旧 REST 路由全部返回 404 并有测试负向断言）；`entity-extensions`/`preferences` 只走 SyncCore；相册补多选批量挂点；把弹层盒 `.mc-sheet-box/.mc-sheet-band/.mc-sheet-body` 样式从 `mobile-shell.css` 上移到全站 `mc-shell.css`（根治非地图页弹层被遮罩拦截点击）；行为门扩至 C17。
- **第 3 批（线上 `846bbea`）**：首屏静态闭包瘦身——个人分类同步控制器独立 `src/client/storage/taxonomy-sync-controller.js`（斩断 `list → entity-extensions → cloud-pack/chunk-codec`）；`loadUserSyncEngine()` 动态加载 `runtime-sync`（`notes` 闭包 57→34 模块 / 377→256KB，`posts-section` 同步去静态链）；`detail-presenter.js` 与 `detail-sheet.css` 归位 `src/client/ui/`，非地图页经 `place-detail-opener` 动态 import 懒加载；`album.js` 的 `openLocalDatabase` 改动态 import（`album` 静态闭包 26→13 模块 / 205→113KB，`map` 入口 100→82 模块）；侧栏卡片模式复用 `PlaceTile` 图纸卡去掉假山 SVG；窄屏跳过隐藏 `#sidebar` 树表空拼接。
- **第 4 批（本批提交）**：上帝文件拆分（`account.js` 986→181 行组装根 + `src/pages/account/{works-feed,settings-sheet,login-sheet,admin-panels}.js`；`mobile-shell.js` 655→368 行 + `lens/{drum-view,lens-sheets,lens-search}.js`）；模块归位（`src/pages/visits/repository.js` → `src/client/storage/visit-repository.js` 并删除空目录 `src/pages/visits/`；`place-detail-opener.js` → `src/client/ui/`；纯服务端 `share-clean.js` 与 `public-view.js` 迁入 `server/share/`，前端 `src/domain/` 不再残留纯后端专用模块）；CSS 化石归并（`friend.css`→`form-common.css`、`notes2.css`→`notes.css`，`.text-tabs` 抽成 `src/shared/ui/text-tabs.css`，`notes.js` 与 `posts-section.js` 最后两处 `.fr-tab` 胶囊全部退役）；测试去脆弱字符串锁（删 `check-sample-data` 对 `l-region-stats` 等 CSS 类名源码锁与详情组件内部字符串锁，改为行为门真实点击实证 C11d、C18a/b/c）。
- **远期未做（站主本轮拍板不做）**：第 5 批发布链去产物回写（让 `site-out` 构建产物不提交回 Git 根目录，仅由 VPS 钩子构建发布）保留为远期可选项，实施前需同步调整 `post-receive` 本地构建与回滚策略。

### 已拍板落地专项 · 架构级收口三刀（2026-12-30 站主授权整体重构，不贴旧链）
- 核心成果：同步实体全部收敛主干模型「主库行级表 + 同事务 Outbox + 统一 `applyRemoteChanges` 落库」；`taxonomy_personal` 行级化（迁移 `015` + DB v6 `personalTaxonomy`），`track_meta` 去 localItems/baseline 对账改主库事务 Outbox + 纯块载荷准备钩子，`prefs` 保留 localStorage 对账；指纹去重与软删生命周期闭环（软删释放指纹键+活性认领、本地主键归一真身）；删除冲突自动 rebase；旧轨迹 PUT/DELETE 写壳下线 404、restore/permanent 补齐流水；SW 离线深链按壳归一；会话事件总线统一引擎启停与胶囊重绑；GPX/日历入共享 OverlayStack；孤儿门覆盖 server 内部。详见 `HANDOFF.md` 1.1b 与 `AGENTS.md`。

## 四、贯穿性欠账（不随重构延期遗忘）

1. **真机验收**：安卓 v1.0.4（含 `TrackRecorder`）在实体手机的安装覆盖登录、飞行模式已缓存页与打包离线瓦片、杀后台重开无白屏、本地通知弹出、GPX 分享微信、原生轨迹锁屏/国产 ROM 保活与精度。
2. **内容与数据**：莫斯科 11 条过期事实复核（`p004/p010/p014/p022/p368` 门票、`p077/p078/p079` 时间与门票，查官网后更新 `reviewAfter` 跑 `npm run build:data`，不伪造日期）；动线契约缺口 255 条棘轮只降不升；中国点位开放时间与票价普遍缺（开放时间已知 5/134、票价已知 14/134）；`nas.julyyunna.art` 外网探针当前返回 HTTP 404（NAS 联调已拍板等后续同步，届时一并排查反代）。
3. **用户明确暂缓项**：真实 NAS Immich 联调（等用户同步）、GitHub 镜像补推（代理开启时手动）、密钥归档加密包（暂不做）、异地自动备份（暂不做）、评论与点赞（按需另立项）。

## 五、执行纪律

1. 只在 `D:\KIMI\MAP\russia-map-work` 开发；为预览**禁止开公网隧道**（`localhost.run`/`ngrok` 等）暴露开发服务。
2. 改源码/数据先 commit 干净 → `npm run publish`（内含 `npm test` 与生产产物全 9 页浏览器行为门）。`data/points.json`、`data/ratings.json` 禁止手改，改源后 `npm run build:data`。
3. 新测试门只进 `tools/test-manifest.mjs` 单一清单；删文件同步清 `design-lint-baseline.json` 对应键；新增模块依赖不得破坏分层（domain 不依赖上层，shared 不依赖 client/pages，visit 仓储已迁至 `src/client/storage/visit-repository.js`，勿再在 `src/pages/` 新建存储/基础设施层）。
