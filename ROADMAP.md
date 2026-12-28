# 牛马旅行 · 当前活路线（ROADMAP）

> 生效日期：2026-12-28。
> 本文件是**唯一当前活路线**。此前 2026-11-01 的 v4「长期开发策划书」、v5 `docs/PLATFORM-STRATEGY-2026-11.md` 及各自 P 编号均为**历史规划档案**（保留在 git 历史与 `docs/` 中供查证据，不再作为施工顺序或验收口径）。
> 权威架构与裁决细则见仓库外交接文档 `D:\KIMI\MAP\方案-团体互动旅行平台-v2-20261228.md` 与 `D:\KIMI\MAP\架构蓝图-模块化与解耦契约-20261228.md`；工程操作细节见 `AGENTS.md` 与 `docs/RUNBOOK.md`。

## 一、产品定位（已拍板）

- **20 人以内小团体私域互动旅行平台**（个人与团队共用，不做大众公开 SaaS、不上应用商店）。
- **完整前后端交互网站**，不再追求纯静态站：Node 22 / Fastify / `node:sqlite` 后端提供账号、同步、帖子、相册、Immich 与 AI 代理；原生 ES Modules + Vite 多页前端（`src/` 8 个 HTML：首页、地图、清单、笔记、相册、计划、今日执行、账号）。
- **账号不砍**：角色 `admin | member`，支持朋友参与；行程、笔记、相册、心得可见性严格两级 `public`（团体公开，任何人可读）/ `private`（仅本人可读，admin 也不读正文）。
- **AI 保留**：默认免费离线规则生成 + 服务端公共 Key 代理（只按天计数、不存用户 Key）+ 用户自定义 endpoint/model/Key 持久化存本机 localStorage（团队互信已授权）。
- **许可证红线**：只借架构思路不抄 AGPL/GPL/无许可证代码；新增依赖限 MIT/Apache-2.0/BSD 并登记 `THIRD-PARTY.md`。

## 二、已完成阶段（均已上线到腾讯云 `https://julyyunna.art`）

| 阶段 | 交付内容 | 状态 |
|---|---|---|
| Phase 0 · 发布与事实源收敛 | `origin` 改指 VPS bare 仓（SSH 直推免代理）；`post-receive` 原子软链切换前后端 + 自检失败自动回滚；下线 GitHub 拉取 cron 与旧 PHP 轨 | 已上线 |
| Phase 1 · Node 后端与领域收口 | Fastify + `node:sqlite`（scrypt 密码、sha256 会话、双阈值限流、角色/可见性矩阵、AI 按天配额与幂等）；Zod `/api/v1` 契约；统一 `src/domain/` 纯领域层与纯度门；`test-manifest.mjs` + 并行 runner | 已上线 |
| Phase 2 · 团体互动闭环 | 行程/打卡 `/sync/push` `/sync/pull`（seq 游标、mutationId 幂等、乐观锁冲突、软删墓碑、schemaVersion 闸）+ 按 userId 分区 IndexedDB + Outbox 退避与冲突处理 + 同步胶囊；`notes.html` 双 Tab（帖子流 + 私人米其林评分/心得/地图弹窗聚合）；在线相册上传/EXIF/GPS 剥离/签名 URL/引用计数回收 + Immich 导入与本地缓存 + 目录导入 + 手动备份；8 页统一导航；旧 PHP/静态 notes/field 退役 | 已上线 |
| Phase 3 · 数据与体验收尾 | `points.base.json` + `data/facts` → `build-points.mjs` 单源生成 `points.json`；`build-ratings.mjs` 确定性合并携程 base 与人工点评/小红书/站长分（幂等、checked 不用系统当天）；D1 `history-prior` 个人通行时间先验（`[0.6,1.8]`、`w=n/(n+5)`、`n>=3`、按 userId 隔离、保留证据轴原值）；今日页行程离线瓦片打包（禁 `tile.openstreetmap.org`，仅 OSM DE 与同源天地图，未授权持久化自动降级 300 块/z12，跨版本缓存 `tn-trip-tiles`）；账本过期事实进入出发前核验任务；清理 `map-annotations.js` 与一次性坐标脚本 | 已上线 |
| Phase 2.5 · 安卓 Capacitor 壳 | Capacitor 7.6.11（JDK 21 编译）`native-shell`：`android-shell` 启动页 + 健康握手 + 远程同源加载 + 原生文档起始桥注入；本地通知、系统分享导出；`/app/` 下载页与 VPS `/srv/niuma/app/` 持久 APK 分发 | 已构建并上架（真机验收待做） |

## 三、待办（按明确边界，不偷偷扩大）

1. **安卓真机验收（需要实体安卓手机）**：访问 `https://julyyunna.art/app/` 下载安装 → 自动进入并登录 → 核对地图/行程/笔记/相册 → 飞行模式验证已缓存页面与打包瓦片 → 杀后台重开无白屏 → 「开启今日本地提醒」收到系统通知 → 导出 GPX 调起分享面板发微信/保存。未在真机验证前，不宣称物理设备验收完成。
2. **11 条过期事实复核（内容侧，不伪造日期）**：莫斯科 `p004/p010/p014/p022/p368` 门票、`p077/p078/p079` 开放时间与门票（原 `reviewAfter` 2026-11-30 / 12-01）。需重查官方页面确认后更新 `collectedAt` 与新的 `reviewAfter`，再跑 `npm run build:data`。
3. **真实 NAS Immich 联调**：用户明确**等他后续同步时再配**（代码已支持 Immich URL/Key、SSRF 白名单与断 NAS 本地缓存，目前不填生产 Immich 连接）。
4. **GitHub 镜像补推**：用户明确**留后再推**（代码唯一事实源为 VPS `origin/main`；本机代理开启后手动 `git push github main`）。
5. **小团体后续增强（按需立项，未排期）**：笔记/相册/行程互相点赞或轻量评论（首版按裁决不做评论）；跨设备密钥归档加密包（用户决定暂不管）；更多城市官方来源事实覆盖；动线契约缺口棘轮收紧。

## 四、执行纪律

1. 唯一开发工作区：`D:\KIMI\MAP\russia-map-work`（或约定协作者克隆仓），禁止把 OneDrive 目录当源码工作区。
2. 改源码/数据统一 `npm run publish`；`data/points.json` 与 `data/ratings.json` 是生成产物，改源文件后 `npm run build:data`（publish 也会自动跑并提交产物）。
3. 每期独立上线即见；删旧轨不留孤儿模块；测试门只进 `tools/test-manifest.mjs` 单一清单。
