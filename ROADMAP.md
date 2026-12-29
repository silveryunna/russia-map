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

## 四、待办与远期目标（按依赖顺序分组；A/B 为近期优先候选）

### A 组 · 真机验收与数据/文档欠账（短平快兜底）
1. **安卓与原生定位真机验收**：确认手机装的是含定位插件的 `v1.0.4`（build 5）→ 完成登录、飞行模式已缓存页面与打包瓦片、杀后台无白屏、本地通知、GPX 导出调起系统分享发微信/保存的验收单；**原生 `TrackRecorder` 锁屏 2 小时续航、国产 ROM 后台保活与 GPS 精度实测**。未实测前不宣称物理设备验收完成。
2. **11 个过期事实字段复核（内容侧，不伪造日期）**：莫斯科 `p004/p010/p014/p022/p368` 门票、`p077/p078/p079` 开放时间与门票（原 `reviewAfter` 2026-11-30 / 12-01）。重查官方页面确认后更新 `collectedAt` 与新 `reviewAfter`，再跑 `npm run build:data`。
3. **动线契约缺口棘轮**：当前基线 **255 条**字段缺口（只准降不准升），结合资料补全逐步收紧（补齐后跑 `check-route-contract.mjs --tighten`）。

### B 组 · 界面与容器彻底收口（纯 Web 热更即可交付）
1. **点位库内页按方案 A 换骨**：`list.html` 对齐已定稿原型的频道 Tab / 分类圆盘矩阵 / 卡片与树表切换（保留现有真实打卡与筛选数据链，不另造状态）；行程/今日执行与「我的」内部视觉分层同步收口，桌面端维持宽屏分栏。
2. **唯一二级 BottomSheet 壳 + 全量 OverlayStack 化**：详情 Sheet、日历、GPX/分享预览统一容器托管，移除 `detail-presenter` 私有 Esc 监听，确保 Esc/安卓返回严格「只关最上层」。
3. **`map.js` 瘦身与投影出口统一**：拆侧栏/图层/搜索子模块；建立统一 `project(lat, lon)` 渲染边界，图层插件只交 WGS84 坐标。

### C 组 · 点位/路线/图标大型归一与 Map Studio（中期核心工程，严格按 ①→④ 依赖推进）
- **① 模型四分与三种线分治（纯领域）**：`Place` 拆分主分类 `categoryId` / 空间归属 / Facets 体验标签（`tags` 确定性映射归并）/ 事实与状态；`openCalendar` 归一结构；明确 `CuratedRoute`（主题步骤）/ `RouteGeometry`（真实地理几何线）/ `TrackSession`（带时间戳实测轨迹）边界，收编 `overlays.json`（`constructivism-day` 核实后并入对应动线步骤或标 `schematic`）。
- **② MapFeature 图层插件契约 + LayerManager**：图层插件只声明数据与 WGS84 几何，投影变换统一在渲染出口完成；信标、几何线、轨迹共用统一可见性与样式注册表。
- **③ 私有自定义点与私有路线（沿用只读分享红线）**：成员可建私有自定义点/私有路线，默认 `private` 云同步（复用乐观锁/软删/用户分区纪律）；游客仅本机 IndexedDB 与 GeoJSON/GPX 导出；对外分享走只读脱敏快照，**不做多人协同编辑**。
- **④ Map Studio 可编辑工作台**：类型/分类/图标注册表实时预览；「成员个人偏好」与「管理员公共目录修正」双轨编辑（沿用 `taxonomy` 双层契约）；导入支持 GeoJSON 映射预览与 GPX `<rte>`（转路线草稿）/`<trk>`（参考线或轨迹，绝不伪造实测统计）区分，CSV 未匹配分类显式人工指派。

### D 组 · 每日 GPX 与足迹进阶（在现有轨迹底座上增量）
- 周/月维度汇总与运动类型标签（跑步/徒步/骑行）、配速与爬升统计曲线（沿用 `metrics.js` 秒/公里口径与 `daily.js` 时区归属规则）。
- 轨迹与计划/动线联动：轨迹转参考线（不伪造 `TrackSession` 统计）、“今日足迹 vs 计划动线”对比回放、脱敏轨迹卡分享。
- 远期弱网离线底图：仅评估合规瓦片源离线区域包（严禁批量抓 `tile.openstreetmap.org`，优先同源天地图或合规源），不阻塞其他模块。

### E 组 · 按需立项 / 明确暂缓（用户未拍板前不动工）
- **真实 NAS Immich 联调**：用户明确等后续同步时再配参数（代码与 SSRF 白名单、断 NAS 缓存已就绪）。
- **GitHub 镜像补推**：留后再推（唯一事实源是 VPS `origin/main`；本机代理开启后手动 `git push github main`）。
- **小团体轻互动**：笔记/相册/行程点赞可按需立项；**评论首版裁决不做**（除非用户改裁决）。
- **跨设备密钥归档加密包**：用户决定暂不管。
- **更多城市官方事实覆盖**：持续扩展非核心城市官方来源占比（现有 7 城账本、231 条事实、官方来源 88 个，以 `data/facts` 实际账本与 `check-facts` 校验为准）。

## 五、执行纪律

1. 唯一开发工作区：`D:\KIMI\MAP\russia-map-work`（或约定协作者克隆仓），禁止把 OneDrive 目录当源码工作区；两台电脑同一时刻只一边改数据，改完 commit + 部署再换边。
2. 改源码/数据统一 `npm run publish`（源码须先 commit 干净）；`data/points.json` 与 `data/ratings.json` 是生成产物，改源文件后 `npm run build:data`（publish 也会自动跑）。
3. 每期独立上线即见；删旧轨不留孤儿模块与样式文件；测试门只进 `tools/test-manifest.mjs` 单一清单。
4. 不允许为贴合旧链条牺牲新架构边界：新模块优先纯模型（`src/domain/`）+ 薄视图/适配器解耦；原生插件一律运行时探测 `globalThis.Capacitor.Plugins`，严禁静态 `import '@capacitor/*'`。
