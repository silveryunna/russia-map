# 第三方依赖与参考仓库

> 目的：把"我们参考了什么、抄没抄、许可证是否相容"写清楚，避免商业化时踩到许可证红线。
> 维护规则：新增依赖、新增参考仓库、新增数据源时同步更新本文件。

## 1. 架构参考仓库（未复制代码）

2026-10-31 为撰写 `docs/PLATFORM-STRATEGY-2026-11.md` 浅克隆并走读了以下仓库。
**只读结构、借鉴架构思路，未复制任何源码进本仓库。**

| 仓库 | Commit | 许可证 | 我们取用的 | 红线 |
|---|---|---|---|---|
| [liketrek/TREK](https://github.com/liketrek/TREK) | `dc36c21` | **AGPL-3.0** | 实体清单当检查表、addon 式功能开关、迁移前快照 | 复制代码会传染 AGPL（含网络服务），**只读不抄** |
| [shouzhuoshouzhuo/FloatTrip](https://github.com/shouzhuoshouzhou/FloatTrip) | `8c8972f` | **无 LICENSE** | "LLM 只做语义、排程必须确定性"、权威候选池、质量门抛错 | 无许可证 = 保留所有权利，**一行都不能抄** |
| [do-tongxue/Travel-Plan-Page](https://github.com/do-tongxue/Travel-Plan-Page) | `ed869d2` | MIT | 事实/行程分离、source-facts 字段设计、去重矩阵文档 | 保留版权声明即可复用 |
| [Prism-Shadow/travel-agent](https://github.com/Prism-Shadow/travel-agent) | `dd0ac16` | Apache-2.0 | ADR 决策记录习惯、"止步于支付"的边界、trip-as-folder | 保留 NOTICE 与专利授权 |
| [TokenHungryMash/personalized-travel-guide-skill](https://github.com/TokenHungryMash/personalized-travel-guide-skill) | `66e5442` | MIT | 结构化 intake 问卷、8 模块手册 IA、"模板≠证据"纪律 | 保留版权声明 |
| [dengmeiluan/ticket-monitoring](https://github.com/dengmeiluan/ticket-monitoring) | `5cff7f5` | Apache-2.0 | 告警去重与节流、健康自诊断、历史版本 | 保留 NOTICE |

> 结论：本仓库最终采用的许可证（代码 MIT）与上述任何许可证都不冲突，因为我们没有复制 AGPL / 无许可证仓库的代码。

### 1b. 2026-12-30 大修参考的开源项目（交互与架构思路参考，全部 clean-room 自写，零复制源码）

| 仓库 / 规范 | 许可证（已逐项核验官方 LICENSE / API） | 借鉴的产品/机制思路 | 红线与边界 |
|---|---|---|---|
| [Organic Maps](https://github.com/organicmaps/organicmaps) | 代码 **Apache-2.0**（地图数据 ODbL 另计） | 地图默认极简干净、底图切换收纳成单一小图标/弹层、设置项与底图解耦 | 未复制其 C++/Java 源码；保留 Apache 版权意识（未来若抄任何片段须附 NOTICE） |
| [OsmAnd](https://github.com/osmandapp/OsmAnd) | **代码 GPLv3**，美术资源 **CC-BY-NC-ND 4.0** | 底图配置与图层来源分离、离线数据按区域管理的表盘化交互概念（里程碑二离线瓦片表盘参考方向） | **GPLv3 代码与 CC-BY-NC-ND 美术绝不复制、不改图、不搬字符串资源**；仅独立设计交互 |
| [uMap](https://github.com/umap-project/umap) | **AGPL-3.0**（官方 LICENSE 首段确认 Affero GPL v3 or later） | 地图工具轨收纳、点位详情与地图状态分离的面板组织方式 | **AGPL-3.0 一行不抄**（防网络服务传染） |
| [OSM iD](https://github.com/openstreetmap/iD) | **ISC** | FieldSpec 声明式字段注册（`type/options/strings`、字段归属与前置条件）驱动详情/表单 Section 插件化，替代散写模板 | 未复制 iD 源码；字段词表与模型按本站 `fields.js`/`taxonomy` 自建 |
| [MBTiles 1.3 规范](https://github.com/mapbox/mbtiles-spec) | 规范文档 **CC BY 3.0 Unported** | 里程碑二离线瓦片包的 SQLite 瓦片容器与 `metadata` 表结构约定 | 自行按规范实现读写；规范署名 Mapbox；不引入无许可证的旧 `node-mbtiles` 包 |
| [Capgo capacitor-updater](https://github.com/Cap-go/capacitor-updater) | **MPL-2.0**（GitHub API `spdx_id` 实测为 MPL-2.0） | 仅借鉴「手动界面资源更新包 + 版本校验 + 失败自动回滚到内置包」的状态机思路（里程碑二 1A 包参考） | 未复制其 MPL-2.0 源码（若未来复制或修改其文件会触发文件级 MPL 开源义务，默认坚持 clean-room） |
| [googlemaps/js-markerclusterer](https://github.com/googlemaps/js-markerclusterer) | **Apache-2.0**（已拉取官方 LICENSE 原文核验） | 借鉴 Algorithm（算法）/ Renderer（渲染器）接口解耦与 `NoopAlgorithm`（关闭聚合也作为管线内一种正常策略）架构思想 | 只读官方 README/文档与 LICENSE，未复制/翻译代码；它绑定 Google Maps JS API 不可直接用于 Leaflet，故不安装此 npm 包 |
| [mapbox/supercluster](https://github.com/mapbox/supercluster) 与 [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 聚合源模型 | `supercluster` **ISC**（LICENSE 原文已核验，作为 npm 运行时依赖引入）；MapLibre GL JS **BSD-3-Clause**（LICENSE.txt 已核验，仅借鉴声明式 Source/Filter/Visibility 思想） | 同级 zoom 预计算分簇不随平移改变；`getClusterExpansionZoom` 精确放大级别、`getLeaves` 取簇内列表；Source（唯一数据）+ Layer（声明 filter/visibility）分层 | `supercluster` 为 ISC 直接引入（在运行时依赖表登记）；MapLibre 不引入不复制代码（保持 Leaflet 引擎与自有 SVG 信标样式） |
| [OpenLayers `ol/source/Cluster`](https://openlayers.org/en/latest/apidoc/module-ol_source_Cluster.html) | **BSD-2-Clause**（已核验官方 package.json license 字段） | `geometryFunction` 自定义聚合锚点思想，以及「簇位置是否等于子点中心应作为显式取舍参数暴露」的设计 | 未引入 OpenLayers 包、未复制代码；自有 `anchorMode`（representative/centroid）纯函数实现 |
| [Lychee](https://github.com/LycheeOrg/Lychee) / [PiGallery2](https://github.com/bpatrik/pigallery2) / [LibrePhotos](https://github.com/LibrePhotos/librephotos) / [Aves](https://github.com/deckerst/aves) | **MIT** / **MIT** / **MIT** / **BSD-3-Clause**（均已拉取官方 LICENSE 原文核验） | 相册领域建模：照片资产独立、相册为合集（多对多）、按日期/地点聚类成集、标星精选与回收站、胶片条与网格列数切换、照片地图模式 | 未复制上述仓库代码（Lychee 为 PHP、PiGallery2 为 Node/TS、Aves 为 Flutter/Dart，技术栈亦不同），仅参考领域概念与产品形态 |

> N1 去 NAS 说明：本仓库曾在旧相册试验 Immich API 导入（已在本轮物理删除 `server/modules/immich.js`）。现行架构**不调用 Immich 任何接口**；文档给用户的可选玩法仅是用户在**自己的 NAS 上**把已拉取备份的文件夹以只读方式挂进用户**自行安装的 Immich** 官方 External Library（Immich 本体 AGPL-3.0，与本站进程完全隔离，本站代码零链接零调用）。


## 2. 运行时依赖

| 包 | 用途 | 许可证 |
|---|---|---|
| `leaflet` | 地图引擎 | BSD-2-Clause |
| `supercluster`（v9.x，传递依赖 `kdbush`） | 统一地图引擎的纯数据地理点聚合内核（KD 树按缩放预计算不可变索引，`getClusters` 同步查询；已无 `leaflet.markercluster` 运行时依赖） | **ISC**（已核验包内 LICENSE：Copyright (c) 2024 Mapbox；与 MIT 相容） |
| `kdbush`（v4.x，supercluster 依赖） | KD 树二维空间索引（纯 JS、无原生二进制） | **ISC**（已核验包内 LICENSE：Copyright (c) 2026 Vladimir Agafonkin） |
| `marked` | Markdown 渲染 | MIT |
| `zod` | 前后端共享请求/响应契约校验 | MIT |
| `@fastify/multipart`（`server/package.json`） | 照片库 V2 `view`/`thumb`/可选 `orig` multipart 上传（传递依赖 @fastify/busboy 等全为 MIT 纯 JS，已实测无 .node 二进制，Fastify 5.x 对应） | MIT |
| `fastify` | Node 服务端 HTTP 框架（`/api/v1`，纯 JS，传递依赖全为 MIT/ISC/BSD-3-Clause，已实测无原生 `.node` 二进制） | MIT |
| `vite`（dev） | 构建 | MIT |
| `@capacitor/core` / `@capacitor/android`（7.6.11） | 安卓 native-shell 壳运行时（远程加载 `https://julyyunna.art`，不打包业务源码） | MIT |
| `@capacitor/cli`（7.6.11，dev） | 生成/同步 `android/` 原生工程 | MIT |
| `@capacitor/local-notifications`（7.0.7） | App 内今日行程本地通知（纯本机闹钟，不用 FCM） | MIT |
| `@capacitor/share`（7.0.4） / `@capacitor/filesystem`（7.1.9） | App 内文件导出后走系统分享面板（FileProvider，写应用 Cache 目录） | MIT |
| `@capacitor/preferences`（7.0.4） / `@capacitor/app`（7.1.2） | 原生偏好存储与生命周期/返回键支持 | MIT |

许可证以各包 `package.json` / `LICENSE` 为准；升级依赖时若许可证变化，需回到本表更新。

## 3. 数据与底图来源

| 来源 | 用途 | 约束 |
|---|---|---|
| OpenStreetMap / OSM-DE | 境外底图 | ODbL：需署名，衍生数据库需同许可 |
| Esri World Imagery | 境外卫星底图 | 遵守 Esri 服务条款 |
| 天地图 | 境内可选底图之一 + `frykit` 天地图国界数据源（生成 `china-land-mask.json`/`china-border-lines.json`） | Key 为服务端类型，只存在服务器 nginx `/tdt/` 反代，前端不持有；国界辅助层基于天地图行政边界数据整理，仅用于地图国界合规显示 |
| 高德地图瓦片（`webrd0{1-4}.is.autonavi.com`） | 中国默认底图（GCJ-02 自动补偿）与导航跳转 | 按高德地图服务条款使用，不在网页 SW 离线缓存跨域瓦片；点位原始坐标仍存 WGS84 |
| 腾讯地图瓦片（`rt{0-3}.map.gtimg.com`） | 中国可选底图（GCJ-02 自动补偿） | 按腾讯位置服务条款使用，不在网页 SW 离线缓存跨域瓦片 |
| 2GIS Routing API | `data/transit-matrix.json` 路线样本（主力来源，83 条） | 仅存时长/距离等派生数值，不落原始响应、不转售；配额受限 |
| FOSSGIS OSRM（`routing.openstreetmap.de`） | `data/transit-matrix.json` 补采的 6 条驾车样本（2GIS Demo Key 覆盖不到或配额耗尽的段） | 底层数据为 OpenStreetMap（**ODbL**）：需署名，衍生数据库需同许可；公共实例由志愿者运营，只补缺口，禁止批量抓取 |
| 携程 / 问道 API | `data/ratings.json` 第三方评分 | 按接口条款使用，标注来源 |
| 百度地图 Agent Plan API | 国内点位坐标交叉核对（`tools/audit-baidu.mjs`，第四商业源） | 按百度地图开放平台服务条款使用：结果**只写本地 `tools/.cache/`（已 gitignore），不落 `data/`**，不转售、不再分发 POI 原始数据；返回 GCJ-02，经 `gcj2wgs()` 转 WGS84 后只用于「支持/反对/未命中」判断 |
| 高德 / 腾讯 Web 服务 | 国内点位坐标交叉核对（`tools/audit-china-cross.mjs`） | 同上：只做核对，坐标调整一律人工裁决 |
| 场馆官网 / 官方预约页 | 开放时间、票价等事实 | 记录 `source.url` 与 `collectedAt`；不做整站镜像 |
| 用户投稿 | 点位补充、笔记、照片 | 投稿需勾选"我有权使用"；建立下架流程 |

算法与产品机制参考说明：PathTracker（漫迹 Waytrace，`https://github.com/lxyeternal/PathTracker`）采用 **PolyForm Noncommercial License 1.0.0**（非 OSI 开源许可证，与本仓库 MIT 代码许可证不兼容）。本项目仅独立参考通用算法与产品机制思路（不可变分块、针尖往返异常清洗、区间并集差集去重、Douglas–Peucker 多档抽稀、隐私区纯函数裁剪），全部代码由本仓库 clean-room 从零编写，**未复制或逐行翻译其 Swift 源码，也未搬运其测试数据**。

算法与产品机制参考说明（小红书式笔记流，2026-12-30）：笔记瀑布流卡片、全屏笔记详情阅读与发布入口收起的信息架构参考了市面仿小红书开源项目的通用产品逻辑，**全部代码与样式均由本仓库独立 clean-room 实现（CSS multi-column 瀑布流 + 自有令牌体系），未复制或改写下列任何仓库的源码、模板或 CSS**：

| 参考项目 | 许可证 | Stars（参考时约数） | 借鉴边界 |
|---|---|---|---|
| `ZTMYO/XiaoShiLiu` | **AGPL-3.0** | 295 | **仅阅读模块划分概念**（瀑布流组件、笔记详情页、作者信息卡、发布页的分工思路）；AGPL-3.0 与本仓库 MIT 不兼容，**严禁复制/翻译任何代码或样式文本** |
| `XJingWei/imitation-xiaohongshu-app` | MulanPSL-2.0 | 86 | 仅参考「发现流 → 点开笔记详情 → 返回」的用户交互路径概念，未引入其代码 |
| `wenqiii/vue-redbk` | **无 LICENSE** | 228 | **无许可证=默认保留全部权利（红线）**，只看产品页面布局概念，严禁复制代码/CSS/HTML |
| `DrssXpro/waterfall-demo` | **无 LICENSE** | 143 | 同上：无许可证红线，严禁复制代码；本项目瀑布流使用原生 CSS `column-count` 自行实现 |

## 4. 合规红线（对应 §12.2）

1. 不复制 AGPL 代码；不从无许可证仓库复制代码。
2. 不转售第三方原始数据；只分发我们核验过的派生事实，并标注来源与核验日期。
3. 连续定位轨迹仅在使用者明确开启并处于可见记录状态时采集（全天自动记录为默认关闭的可选模式）；不做设备指纹；埋点可在设置中关闭。GPX 文件导入工具在游客模式下全程本地处理、不上传。
4. 收到侵权/许可证通知时，24 小时内先下架再沟通。

### 1c. 2026-12-31 点位契约重构复用的宽松许可源码/数据与工具依赖（路线 1 拍板：保持代码 MIT）

| 来源 / 包 | 许可证（已核实官方 LICENSE / package.json） | 复用方式与落点 | 合规动作与边界 |
|---|---|---|---|
| `@jsonforms/core` v3.9.0（`eclipsesource/jsonforms`，`packages/core/src/util/runtime.ts`、`path.ts`、`resolvers.ts`、`uischema.ts`） | **MIT**（Copyright (c) 2017-2019 EclipseSource Munich；包内 LICENSE 为 Copyright (c) 2019 EclipseSource GmbH） | **复制并改编源码**为 `src/domain/place/ui-rules.js`：提供 `RuleEffect`、`resolveData`/`composeWithUi`/`toDataPathSegments` 与 `evalVisibility`/`evalEnablement`/`evalReadonly`；TS 转纯 JS，去 lodash/ajv 改零依赖 `matchSchemaSubset` | 原 MIT 许可证全文与版权头逐字保留在 `src/domain/place/ui-rules.js` 文件顶部；零外部依赖，前后端共用 |
| `@openstreetmap/id-tagging-schema` v7.4.0（`data/presets/*.json` 的 `terms` 英文搜索关键词） | **ISC**（`LICENSE.md`：Copyright (c) iD Contributors，允许 use, copy, modify, distribute，须保留版权声明） | 少量英文搜索关键词本地化整理进 `src/domain/taxonomy/registry.js` 的 `CATEGORY_PROFILES.*.terms`（与自写中文关键词合并） | ISC 许可全文（见下）在此登记并保留版权归属 `Copyright (c) iD Contributors`；未整包引入几千个 OSM 预设，不进前端大包 |
| `@mapbox/togeojson` v0.16.2（`mapbox/togeojson`，传递依赖 `@xmldom/xmldom` MIT、`concat-stream` MIT、`minimist` MIT） | **BSD-2-Clause** | 仅作根目录 **devDependencies** 供 `tools/add-places.mjs` / `tools/lib/place-io.mjs` 在电脑端解析 KML | 不进浏览器打包产物、不被 `server/` 生产代码 import；BSD-2-Clause 保留版权于原包 LICENSE（node_modules 内） |

ISC License 全文（`@openstreetmap/id-tagging-schema`，Copyright (c) iD Contributors）：

> Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

- 孤儿空文件清理：删除 `data/friend-aliases.json`（内容为 `{}` 且全站代码 0 引用的历史空壳）；点位别名统一走点位自带 `aliases` 字段（`place-schema.js` 正式字段）与统一搜索 `search-places.js`。
- 公共点位 id 上限放宽为 `pNNN/pNNNN`（`/^p\d{3,4}$/`）、允许同名（软去重走 `place-merge.js` 外部 ID 优先 + `data/place-dedup-ignores.json` 忽略配对账本），均不涉及第三方代码许可变化。

> 批次 2（P4 私有自定义点、多源搜索代理、自动表单 Sheet、SharePack S1）说明：全部为按本仓库契约 clean-room 自写代码，未复制或改编任何 AGPL/GPL 或无许可证仓库源码；未新增任何 npm 依赖（仍复用批次 1 已登记的 `@mapbox/togeojson` 等宽松许可包与仓库自有 `zod`）。


## 瓦片与离线缓存参考说明（2026-12-31 W1-Pro）
- Leaflet 自定义 `L.TileLayer` / `createTile` / `maxNativeZoom` / `errorTileUrl` 扩展点：使用项目既有 BSD-2-Clause 依赖 Leaflet 官方公开 API。
- 离线容量预算与删除共享规则参考 MapLibre Native `OfflineManager` / `OfflineRegion` 公开设计文档理念，Java/JS 代码全部为独立原创实现。
- `allartk/leaflet.offline` 为 **LGPL-3.0**、`liketrek/TREK` 为 **AGPL-3.0**：本次仅阅读公开源码/文档学习架构思路，**未复制、未内嵌、未引入其任何代码或依赖**（代码门禁 `tools/check-tile-arch.mjs` 守护）。
