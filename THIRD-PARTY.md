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

## 2. 运行时依赖

| 包 | 用途 | 许可证 |
|---|---|---|
| `leaflet` | 地图引擎 | BSD-2-Clause |
| `leaflet-geosearch` | 地点搜索控件 | 见 npm 包声明 |
| `leaflet.fullscreen` | 全屏控件 | 见 npm 包声明 |
| `leaflet.locatecontrol` | 定位控件 | 见 npm 包声明 |
| `leaflet.markercluster` | 点位聚合 | 见 npm 包声明 |
| `marked` | Markdown 渲染 | MIT |
| `zod` | 前后端共享请求/响应契约校验 | MIT |
| `@fastify/multipart` | 相册 JPEG 双文件 multipart 上传（传递依赖 @fastify/busboy 等全为 MIT 纯 JS，已实测无 .node 二进制，Fastify 5.x 对应） | MIT |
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
| 天地图 | 境内底图 | Key 为服务端类型，只存在服务器 nginx `/tdt/` 反代，前端不持有 |
| 2GIS Routing API | `data/transit-matrix.json` 路线样本（主力来源，83 条） | 仅存时长/距离等派生数值，不落原始响应、不转售；配额受限 |
| FOSSGIS OSRM（`routing.openstreetmap.de`） | `data/transit-matrix.json` 补采的 6 条驾车样本（2GIS Demo Key 覆盖不到或配额耗尽的段） | 底层数据为 OpenStreetMap（**ODbL**）：需署名，衍生数据库需同许可；公共实例由志愿者运营，只补缺口，禁止批量抓取 |
| 携程 / 问道 API | `data/ratings.json` 第三方评分 | 按接口条款使用，标注来源 |
| 百度地图 Agent Plan API | 国内点位坐标交叉核对（`tools/audit-baidu.mjs`，第四商业源） | 按百度地图开放平台服务条款使用：结果**只写本地 `tools/.cache/`（已 gitignore），不落 `data/`**，不转售、不再分发 POI 原始数据；返回 GCJ-02，经 `gcj2wgs()` 转 WGS84 后只用于「支持/反对/未命中」判断 |
| 高德 / 腾讯 Web 服务 | 国内点位坐标交叉核对（`tools/audit-china-cross.mjs`） | 同上：只做核对，坐标调整一律人工裁决 |
| 场馆官网 / 官方预约页 | 开放时间、票价等事实 | 记录 `source.url` 与 `collectedAt`；不做整站镜像 |
| 用户投稿 | 点位补充、笔记、照片 | 投稿需勾选"我有权使用"；建立下架流程 |

算法与产品机制参考说明：PathTracker（漫迹 Waytrace，`https://github.com/lxyeternal/PathTracker`）采用 **PolyForm Noncommercial License 1.0.0**（非 OSI 开源许可证，与本仓库 MIT 代码许可证不兼容）。本项目仅独立参考通用算法与产品机制思路（不可变分块、针尖往返异常清洗、区间并集差集去重、Douglas–Peucker 多档抽稀、隐私区纯函数裁剪），全部代码由本仓库 clean-room 从零编写，**未复制或逐行翻译其 Swift 源码，也未搬运其测试数据**。

## 4. 合规红线（对应 §12.2）

1. 不复制 AGPL 代码；不从无许可证仓库复制代码。
2. 不转售第三方原始数据；只分发我们核验过的派生事实，并标注来源与核验日期。
3. 连续定位轨迹仅在使用者明确开启并处于可见记录状态时采集（全天自动记录为默认关闭的可选模式）；不做设备指纹；埋点可在设置中关闭。GPX 文件导入工具在游客模式下全程本地处理、不上传。
4. 收到侵权/许可证通知时，24 小时内先下架再沟通。
