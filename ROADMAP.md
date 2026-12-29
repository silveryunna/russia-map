# 牛马旅行 · 当前活路线（ROADMAP）

> 生效日期：2026-12-29（第二轮更新：纳入信标/GPX、方案 A 地图架构、移动端刀 1/刀 2 外壳与选点打卡）。
> 本文件是**唯一当前活路线**。此前 2026-11-01 的 v4「长期开发策划书」、v5 `docs/PLATFORM-STRATEGY-2026-11.md` 及各自 P 编号均为**历史规划档案**（保留在 git 历史与 `docs/` 中供查证据，不再作为施工顺序或验收口径）。
> 架构裁决与工程细则见 `AGENTS.md`、`docs/RUNBOOK.md`；仓库外 `D:\KIMI\MAP\` 下的历次方案稿（如 `重构总方案-热更新与地图要素平台化-20261229.md`、`方案A定稿优化-展开工具栏与地图专属筛选-20261229.md`）仅作设计参考，**未落地的条目一律以本文件「待办与远期目标」章节为准**，不再按旧方案的包名/TS Monorepo 结构盲目对齐。

## 一、产品定位与硬边界（已拍板）

- **20 人以内小团体私域互动旅行平台**（个人与团队共用，不做大众公开 SaaS、不开放公开注册、不上应用商店）。
- **完整前后端交互网站**：Node 22 / Fastify / `node:sqlite` 后端提供账号、同步、帖子、相册、Immich、AI 代理、轨迹块与只读分享；原生 ES Modules + Vite 多页前端（`src/` 8 个 HTML：首页、地图、清单、笔记、相册、计划、今日执行、账号）。
- **账号与可见性**：角色 `admin | member`；可见性严格两级 `public`（团体公开可读）/ `private`（仅本人可读，admin 也不读正文）。
- **成员上云、游客纯本机**：游客身份可在互联网浏览与使用工具性功能（本地打卡、本地排程、GPX 解析/导出/回放、本机筛选与偏好），**不开放匿名上传、不上传内容**；登录成员的内容可云同步。
- **分享只读、不做协同**：对外/对团队分享一律走只读脱敏快照；**不做多人协同编辑**。
- **热更策略**：安卓采用 Capacitor **远程加载壳**（线上当前分发 `v1.0.4` / `versionCode 5`）。纯 Web 前端改动经 `npm run publish` 即热更生效；只有新增/修改原生插件才发布新 APK。现阶段不为热更重写 TS Monorepo 或改打包进 APK。
- **AI 与许可证红线**：默认免费离线规则生成 + 服务端公共 Key 代理（按天计数）+ 用户自定义 endpoint/model/Key 存本机 localStorage。只借架构思路，禁抄 AGPL/GPL/无许可证或 PolyForm NC 代码；新增依赖限 MIT/Apache-2.0/BSD 并登记 `THIRD-PARTY.md`。

## 二、已完成阶段（均已上线到腾讯云 `https://julyyunna.art`）

| 阶段 | 交付内容 | 状态 |
|---|---|---|
| Phase 0 · 发布与事实源收敛 | `origin` 指向 VPS bare 仓（SSH 直推）；`post-receive` 原子软链切换前后端 + 自检失败自动回滚；下线 GitHub 拉取 cron 与旧 PHP 轨 | 已上线 |
| Phase 1 · Node 后端与领域收口 | Fastify + `node:sqlite`（scrypt、sha256 会话、限流、角色/可见性矩阵、AI 配额与幂等）；统一 `src/domain/` 纯领域层；`test-manifest.mjs` 单一清单并行 runner | 已上线 |
| Phase 2 · 团体互动闭环 | 行程/打卡 `/sync/push` `/sync/pull`（seq 游标、mutationId 幂等、乐观锁冲突、软删墓碑）+ 按 userId 分区 IndexedDB + Outbox 退避；`notes.html` 帖子流与私人米其林；在线相册/EXIF 剥离/签名 URL/引用计数回收 + Immich 导入与缓存；旧 PHP 轨退役 | 已上线 |
| Phase 3 · 数据与计划引擎 | `points.base.json` + `data/facts` → `build-points.mjs` 单源生成（当前 **615 点位**）；`build-ratings.mjs` 确定性合并评分；`routes.json` **28 条动线**；离线规则生成、可行性/时间轴/自动减负/Plan B/局部求解/交通矩阵；今日执行 M1 与离线包/离线瓦片打包 | 已上线 |
| Phase 2.5 · 安卓远程壳与原生桥 | Capacitor 7.6.11（JDK 21）远程加载壳：开屏直进远程站、桥脚本幂等注入、系统分享导出、本地通知、下载页与持久 APK 分发；v1.0.4（build 5）补 `NativeShell.getWindowInsets()` 精确状态栏避让桥 | 已上架；整体验收单待真机签核 |
| 信标平台化与分类双层覆盖 | `categoryId` 注册表 + `buildPinStyle`/`beaconPinHtml` 纯 SVG 信标；分类 `base → public → personal` 双层覆盖（服务端表 + 独立同步，与 Outbox 解耦）；615 点位开启中国板块 | 已上线 |
| 地图方案 A 架构与偏好云同步 | `SelectionStore` 唯一选中、`CalloutSceneEngine`（含 `hitTestSceneNode` 供未来 Canvas/SVG 渲染器平移）、`LayoutArbiter` 禁压区、`DetailPresenter`（窄屏底部 Sheet / 桌面 356px 检查器）接管点针；`PrefsService` 统一管理主题/副行/涂装，`dialFinish`（black/silver）云同步；小卡开关仅本机并镜像原生 Preferences；首页终末地风换肤 | 已上线 |
| GPX 轨迹与每日回顾（GPX-0~3） | clean-room GPX 解析/清洗/区间并集去重（不学 PathTracker 80% 整段丢弃）/断段不连线/合成段虚线且导出排除/隐私区裁剪；PTC1 二进制块 + gzip 防爆解码；本机按身份分区 + 成员云端不可变块同步（14 天软删）；只读脱敏分享快照；回放与跑步日历；AOSP 前台服务定位原生插件（`TrackRecorder`，不依赖 GMS） | 已上线（原生记录真机续航/精度未实测） |
| 移动端刀 1：稳定与外观底座 | 修复 `getUserSyncEngine()` 包装对象未解包导致的笔记/足迹页崩溃并做局部隔离容错；`dialFinish` 入偏好模型、云同步白名单与主题弹窗 | 已上线 |
| 移动端刀 2：方案 A 外壳重构 | 删除旧 `mobile-dock.js/css`；模块化 `OverlayStack`（模态/非模态 inPlace、LIFO Esc/返回键、`onBeforeClose`）、`ExpandDock`（无文字 `[+]` 展开 4 白胶囊，游客照片仅提示）、`ShellNav`（地图 236px 纯图标悬浮胶囊 / 非地图窄屏常规 5 槽底栏，桌面零渲染）；双 3D 机械鼓面（`drum-math.js` 自动弹簧吸附、国家↔城市联动、窗口不重复词）+ 非模态 `map.filter.v1` 本机 Lens（只作用于地图，绝不进 Prefs 云同步）；EdgeLatch 收放与工具舱抽屉；窄屏侧栏改固定抽屉浮层；`map.js` `visiblePoints()` 叠加谓词让图针/聚合/小卡同源过滤 | 已上线 |
| 选点打卡与 GPX 短面板收口 | 「一次地图选点打卡模式」（`checkin-arm` 纯状态机、防连点、清选中防 `reopenSelectedPopup` 回拉）+ 详情 Sheet/检查器一键打卡条；统一 `toggleVisitById` → `visitRepo.toggle` 单写入口；`[+]` 的 GPX 升级为三选一短面板（导入定位 / 原生记录锚点高亮 / 跑步日历）接入 `OverlayStack` | 已上线 |

## 三、已知的链条断层与工程债（客观记录，修一项销一项）

1. **「方案 A 三页」只统一了底栏、未换内页**：`list.html` 仍是旧清单列表（未上原型的频道 Tab、5×2 分类圆盘矩阵、插画双列卡与树表切换统一），`today.html`/`plan.html` 未换黑 DAY 卡与时间线布局，`account.html` 仅部分封面换肤；桌面网页端仍需保留宽屏布局，不能硬套手机壳。
2. **浮层与二级容器未完全收口**：`detail-presenter.js` 仍自管 DOM 与 Esc 监听，未完全并入 `OverlayStack`；GPX 工具箱、跑步日历、分享预览各自维护容器与关闭逻辑，缺统一的二级 `BottomSheet` 壳。
3. **点位/路线/图标归一化只完成一半**：分类 `categoryId` 与信标渲染已归一，但 `type`/`tags`/`cluster` 职责混杂未拆净，`openCalendar` 仍有 `'unknown'` 字符串与对象混存；三类线要素（`CuratedRoute` 步骤动线、`RouteGeometry` 地理线/航线、`TrackSession` 实测轨迹）未分治，`overlays.json` 5 条线（含 `constructivism-day` 示意线）未收编。
4. **`map.js` 组装根过重且投影未收口**：`src/pages/map.js` 约 1600 行（侧栏树、搜索、聚合图层、播放器、弹窗混杂）；`xy()` GCJ 补偿仍由各业务调用点手动执行，未收敛到统一渲染投影出口。
5. **可编辑只到分类归属、未支持建点建线**：成员只能改分类归属覆盖（个人/公共双层），**不能新建或编辑私有自定义点位、不能画私有路线**；公共点位增改仍须改 `points.base.json` 走 `build:data` 发布链。总方案里的 Map Studio 工作台尚未实现。

## 四、重构施工路线 R0–R6（裁决原则：架构优雅与性能第一，允许推翻旧骨架）

> 用户裁决（2026-12-29 20:48）：**不再受最小改动原则约束，不贴合旧链条妥协**。允许重构数据流、地图渲染层、浮层栈与页面形态。
> 技术选型三不做：**不引 React/Vue 全家桶重写**（保留纯函数 `src/domain/` 与高帧率原生 transform 交互，用轻量原生 ESM Store/Router）；**暂不更换 MapLibre/3D 底座**（615 点瓶颈在全量重建而非 Leaflet，图层与渲染器插件化隔离 Leaflet）；**不搞 TS Monorepo 大搬家**（维持 Vite + Node 测试门，靠 schema 校验与迁移测试守数据边界）。

### 目标骨架与核心机制
- **单向数据流**：自研轻量 `core/store.js`（reducer + selector 订阅 + microtask/rAF 批处理合并通知）与 `core/disposable.js`（统一解绑生命周期）。Slices：`session` / `prefs` / `visitProjection`（直接由 Visit repository 订阅派生，UI 不再另存 `state.checked` 镜像）/ `selection` / `mapFilter`（本机 Lens）/ `directoryFilter`（点位库筛选，独立于地图）/ `syncStatus`。废除「手动连调 `refreshMarkers(); renderSidebar(); renderChrome();`」（当前 `map.js` 1613 行、`state.` 引用 157 处、`refreshMarkers` 调用 18 处）。
- **增量图针内核**：`map-core` 下 `MapCore`（唯一持有 Leaflet 实例）/ `Projector`（唯一坐标投影出口，业务永不直调 `xy()`，消除当前 21 处手调隐患）/ `LayerManager` 与标准 `MapLayerPlugin` 契约；`MarkerLayer` 按 id diff + `styleSignature` 比较，未变图针 **0 次 setIcon、0 次 DOM 重建**；点选只经 `SelectionStore` 驱动前后两针变化。
- **渲染器可插拔**：Pin SVG 渲染与 `CalloutRenderer` 接口分离（默认 DOM 小卡；当密集 DOM 成为实测瓶颈时直接换 Canvas/SVG 后端，复用 `CalloutSceneEngine` 的 scene + `hitTestSceneNode`，业务零改动）。
- **AppShell 单壳 SPA + MapView KeepAlive**：常驻外壳只挂一次底部导航、`[+]` 与 `OverlayStack`；地图切后台仅隐藏不销毁（保留 Leaflet 实例、聚合状态与相机中心），切回只 `invalidateSize` + 排小卡。旧 8 个 `.html` 保留兼容入口映射进单壳路由，避免外链失效。
- **唯一 BackManager 与 BottomSheet**：OverlayStack 与 `history.pushState` 浮层虚拟条目打通，安卓返回/popstate 自然 LIFO（浮层→路由→退 App）；删除 `detail-presenter` 私有 Esc 监听；唯一 `BottomSheet`（紧凑/半屏/近全屏 + 下拉关闭）承载详情、GPX、日历、分享、筛选。
- **统一服务门面**：`SearchService`（本地点位加权检索 + 可插拔在线地理编码 Provider 适配器，消灭 `matchPoints`/`.sb-search`/`leaflet-geosearch` 三搜索链并存与 CSS 隐藏补丁）；`native-gateway.js`（原生桥唯一门面，统一能力探测缓存与降级）。

### R0 · 测试护栏行为化与性能基线（已完成，2026-12-29）
- 放宽 `test-map-popup.mjs` 锁死 lambda 字面量的正则，允许绑定迁入 `src/map-core/`，保留函数纯度/CSP/autoPan 守护。
- 新增 `tools/behavior-contract-test.mjs`（Playwright 直接测**构建产物**，自带静态服务器；规避 CSP `unsafe-eval` 用 Node 侧 `page.evaluate` 轮询）：已入 `check.yml` smoke job 与 `check-ci-parity.mjs` 的 `CI_ONLY`（不在仓库内装 Playwright）。
- 行为契约覆盖：移动/桌面壳隔离、Lens 非模态与 `map.filter.v1` 零侵 Prefs、切国家重置城市、OverlayStack LIFO 两级 Esc 逆序、选点打卡 Esc 零写入/点针写 IndexedDB `visits` 事实库且不误开详情、游客全流程 0 非 GET `/api/` 请求、0 未捕获 JS 异常。
- 首份性能基线已入 `tools/fixtures/perf-baseline.json`（生产静态产物实测：地图启动到可用约 460ms、Lens 打开约 61–73ms、切国家同步提交约 237–239ms、可见图针 DOM churn 17 节点、跨页 MPA 跳回约 366–742ms）；CI 比对时序 3 倍防爆红线 + churn ≤ 基线 1.3 倍结构红线。

### R1 · 响应式 Store 与增量地图渲染内核（先换发动机，不改可见外观）
- 落地 `core/store.js`/`disposable.js` 与上述 slice；拆 `map.js` 为 `<300` 行薄组装根 + 侧栏/搜索/播放控制器；`Projector` 收口 `xy()`。
- `MarkerLayer` 增量 Diff 替换 `refreshMarkers` 全量 `clearLayers` 重建；删除手动 18 处刷新编排与 `reopenSelectedPopup` 隐式回拉。
- **验收红线**：未变图针 0 `setIcon`/0 DOM 重建（加入行为契约硬断言）；同帧变更合并为 1 次批处理；切底图 WGS/GCJ 全图层零偏移；`npm test` 与行为契约门全过。

### R2 · 唯一 BottomSheet 与 BackManager（浮层只认一个栈）
- 实现三档高度 + 下拉手势关闭的 `BottomSheet` 壳；GPX 工具箱、跑步日历、分享预览、更多筛选统一经 OverlayStack 托管；`DetailPresenter` 退化为纯模板，删自有 Esc 监听。
- `BackManager` 把模态虚拟 `pushState` 与浏览器/安卓 `backButton` 合并为唯一返回链。
- **验收红线**：叠开「波轮 → 更多筛选 → 详情 → 完整档案」后连按返回严格 LIFO 逐层关闭，无越级退出页面；Overlay 空栈时宿主 DOM 为 0。

### R3 · AppShell 单壳化与核心内页重构（消灭 MPA 整跳割裂）
- 落地 `AppShell` + History Router 与旧 8 `.html` 深链兼容映射（同步升级 `test-p2b-contracts` 等 8 页静态断言为路由行为契约）；`MapView` KeepAlive 常驻，底部导航与 `[+]` 全局单例。
- 点位库 `list` 按方案 A 原型重写为独立模块视图（频道 Tab + 5×2 分类圆盘 + 树表/插画双列卡切换，消费 `visitProjection` 与分类注册表）；`today`/`account` 换骨对齐方案 A（桌面保留宽屏分栏）；`plan.js`（1228 行）先经隔离适配器挂载保全功能再拆。
- 上线 `SearchService` 并删除三搜索并存与隐藏 geosearch 的 CSS 补丁。
- **验收红线**：切离地图再切回 Leaflet 实例仍 1 个、瓦片缓存内 0 重请求、恢复 <50ms；连续切 Tab 20 次无监听器/定时器泄漏；静态 JS 总加载体积不高于当前预算且公共内核不重复执行。

### R4 · 要素模型归一与分类/图标注册表
- `Place` 四分（身份与 `categoryId` / 空间归属 / 受控 Facets 体验标签 / 事实引用）；`visited` 等用户态绝不混入 Place 对象；`tags` 确定性映射到 Facet 词表；`openCalendar` 统一结构；迁移脚本写源层 `points.base.json` 后跑 `build:data`，账本交叉校验不漂移。
- `CategoryRegistry` + `IconRegistry` 合并 `CATEGORY_NODES`/`category-badge`/`buildPinStyle` 三处映射，支持外部/成员自定义图标包插槽。
- 三种线分治 `CuratedRoute`（步骤动线）/ `RouteGeometry`（真实地理线）/ `TrackSession`（实测轨迹），收编 `overlays.json` 5 条线（`constructivism-day` 核实后并入动线或标 `schematic`）。
- **验收红线**：`check-data`/`check-facts`/`check-route-contract` 全过且缺口只减不增；分类样式改动只改注册表一处。

### R5 · 私有建点建线与 Map Studio（兑现可编辑终局）
- 服务端新增迁移表与 `/api/v1` 模块（成员私有自定义点/路线：`owner_id` 强隔离、乐观锁 `revision`、软删墓碑；独立同步通道，不污染 Trip Outbox）；只读分享快照支持合入自定义要素并保持脱敏（不做协同编辑）。
- 成员私有自定义点/路线 CRUD 云同步；游客仅本机 IndexedDB + GeoJSON/GPX 导出。
- Map Studio 独立懒加载工作台：分类/图标/涂装实时矩阵预览；「成员个人偏好」与「管理员公共目录修正」双轨编辑；GeoJSON 字段映射导入预览、GPX 严格区分 `<rte>`（转 `CuratedRoute` 草稿）与 `<trk>`（转 `TrackSession` 或显式参考线，不伪造实测）、CSV 未匹配分类人工指派。

### R6 · 度量驱动的渲染极限优化与轨迹进阶
- 仅当实测密集小卡 DOM 布局超预算时启用 `CalloutRenderer` 的 Canvas/SVG 后端（复用 SceneEngine）。
- 原生壳弱网冷启动本地骨架屏/缓存优先策略（若涉及原生改动再发一次 APK，并同步提升 `nativeApi` 兼容检查）。
- 每日轨迹进阶：周/月汇总与运动类型标签、配速/爬升曲线（`metrics.js` 秒/公里口径）、“今日足迹 vs 计划动线”对比回放、轨迹转参考线。

## 五、贯穿性真机/数据欠账与暂缓边界（不随 R0–R6 延期而遗忘）

1. **安卓与原生定位真机验收（建议 R1 期间并行真机做）**：确认手机为含定位插件的 `v1.0.4`（build 5）→ 登录、飞行模式缓存页与打包瓦片、杀后台无白屏、本地通知、GPX 导出系统分享验收单；`TrackRecorder` **锁屏 2 小时续航、国产 ROM 后台保活与精度实测**。未实测前不宣称物理设备验收完成。
2. **11 个过期事实字段复核（不伪造日期）**：莫斯科 `p004/p010/p014/p022/p368` 门票、`p077/p078/p079` 开放时间与门票；查官方页后更新 `collectedAt`/`reviewAfter` 并跑 `npm run build:data`。
3. **动线契约缺口**：基线 **255 条**字段缺口只准降不准升，随资料补全跑 `--tighten` 收紧。
4. **用户明确暂缓/未拍板项（未拍板前不动工）**：真实 NAS Immich 联调（等后续同步再配）；GitHub 镜像补推（本机代理开启后手动 `git push github main`）；跨设备密钥归档加密包（暂不管）；笔记/相册点赞（按需立项）与**评论（首版裁决不做，除非改口）**。

## 六、执行纪律

1. 唯一开发工作区：`D:\KIMI\MAP\russia-map-work`（或约定协作者克隆仓），禁止把 OneDrive 目录当源码工作区；两台电脑同一时刻只一边改数据，改完 commit + 部署再换边。
2. 改源码/数据统一 `npm run publish`（源码须先 commit 干净）；`data/points.json` 与 `data/ratings.json` 是生成产物，改源文件后 `npm run build:data`（publish 也会自动跑）。
3. 每期独立上线即见；删旧轨不留孤儿模块与样式文件；测试门只进 `tools/test-manifest.mjs` 单一清单。
4. 不允许为贴合旧链条牺牲新架构边界：新模块优先纯模型（`src/domain/`）+ 薄视图/适配器解耦；原生插件一律运行时探测 `globalThis.Capacitor.Plugins`，严禁静态 `import '@capacitor/*'`。
