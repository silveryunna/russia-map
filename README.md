# 牛马打工人的旅行笔记

个人旅行记录网站：**互动地图打卡 · 每日动线 · 旅行笔记 · 相册 · AI 日程计划 · 行中执行**。

线上地址：<https://julyyunna.art>（PWA，可"添加到主屏幕"离线使用）

## 这是什么

一个以地图为中心的旅行手账。目前收录 **654 个打卡点位**（俄罗斯主线 + 国内三亚/哈尔滨/伊宁等）、28 条每日动线，支持：

- 🗺️ **地图页**（`map.html`）：Leaflet 地图，双机械波轮国家/城市筛选（手机与桌面网页版通用），已打卡置灰，动线顺序播放；境外用 OSM/Esri 底图（叠合规国界矫正层），中国默认高德（可切腾讯/天地图/OSM）且按波轮国家与地图中心自动切换，左上角仅一个底图小图标，底部并列「工具/同步」小图标
- ✅ **打卡清单**（`list.html`）：按城市分组的打卡进度
- 📝 **旅行笔记**（`notes.html`）：Markdown 笔记
- 📷 **照片库与相册**（`album.html`）：`照片 / 相册 / 导入` 三视图——照片是独立资产、相册只是合集（删相册不删照片、一图可进多相册），上传压缩（可选保留原图）与 EXIF 定位读取、固定图片 URL 实时权限鉴权、私密/团队/公开三态默认私有、批量挂到点位与封面联动、标星精选、30 天回收站、照片地图模式、按日期与城市一键生成相册草稿、手势大图查看器；NAS 不参与网站运行（只做异地备份目的地）
- 🤖 **行程计划**（`plan.html`）：规则引擎离线生成 / AI 生成，生成后逐日编辑（加点位、排序、改期、撤销），数据存在本机 IndexedDB，可导出 JSON 备份与 Markdown
- 📍 **今日执行**（`today.html`）：行中看当前/下一项、缓冲倒计时、完成/跳过/到达打卡、核验清单、变更日志与离线包导出，飞行模式可用
- 💬 **心得与笔记**（`notes.html`）：伙伴发布点位心得与 Markdown 笔记（支持插入照片库照片永久链接）；可见性三态 `private`（默认，仅本人含管理员不可读他人）/`team`（登录成员）/`public`（游客也能看）
- 👤 **我的与成员**（`account.html`）：登录、改昵称/改密、本机自定义 AI 设置；管理员可开通/停用/重置密码/删除小团队成员

## 技术栈

- 前端：原生 ES Module + Leaflet，PWA（Service Worker 离线缓存），无框架
- 后端：Node 22 LTS + Fastify + 内置 `node:sqlite`（`/api/v1/`，systemd `niuma-api` 服务；密码 scrypt、token 只存 sha256）。旧 `api/` PHP 已冻结在服务器旧目录，仅供回滚旧版时过渡兜底，不进新站点 `public/`
- 数据：`data/*.json` 是唯一事实来源，"数据即代码"——每次改动必须过校验器
- 部署：腾讯云 VPS（nginx + systemd Node 后端；`npm run publish` 经 SSH 直推 VPS bare 仓触发 post-receive，单软链原子切换前后端并双健康自检，失败自动回滚）+ GitHub 镜像备份

## 仓库结构速览

```
src/*.html 构建出的 9 个根 HTML   index/map/list/notes/album/plan/today/account/s 页面（构建产物，源头在 src/，禁止手改根 HTML）
src/               页面源码（pages/ 组装根、client/ 客户端模块、shared/ 浏览器与共享组件、domain/ 前后端共用纯函数与契约、entries/ 显式入口）
server/            Node 22 + Fastify 后端源码（/api/v1，依赖 fastify + zod + @fastify/multipart 全纯 JS；node:sqlite 驱动）
assets/            前端 JS/CSS（hash 命名的构建产物，禁止手改）
data/              points/routes/ratings 等 JSON 数据（654 点位）与国界合规三文件（china-boundary/china-land-mask/china-border-lines）
tools/             test-manifest + run-tests 并行测试执行器 / 真实路由测试 / check-data / deploy-check 等
docs 三件套：      README(本文件) → 给人看；AGENTS.md / MAINTENANCE.md → 给 AI 助手看
REMOTE-DEV.md      NAS/隧道远程开发接入指南
```

## 本地开发

```bash
npm ci
npm run dev        # Vite dev server（root=src/）
```

`vite.config.js` 里的 `devRepoAssets` 插件会把仓库根的 `data/`、`content/`、`photos/` 与白名单根文件映射到站点根，所以页面里的 `./data/points.json` 在开发态可用；`npm test` 由 `tools/test-manifest.mjs` 单一清单驱动并行执行。要连本地 Node `/api/v1` 后端（需 Node ≥22.13）：

```bash
npm install --prefix server          # 首次安装后端纯 JS 依赖（fastify、zod）
APP_DB_PATH=/tmp/niuma-dev.db ADMIN_INITIAL_PASSWORD=DevAdmin12345 node server/index.js   # 监听 127.0.0.1:8787
# 另开一个终端：
DEV_API=http://127.0.0.1:8787 npm run dev
```

本地 `npm run dev` 与 `python -m http.server` 都**看不到天地图底图**（`/tdt/` 是服务器上的 nginx 反代），属预期行为。

## 质量门

```bash
npm test           # manifest 全部质量门（含后端真实路由测试、Trip/规则引擎、SW 策略、文档与 CI 一致性）
npm run report     # 只读报告项（证据覆盖率、审计快照）
node tools/check-data.mjs ./data
node tools/mutation-test.mjs     # 校验器变异测试（40 个变异须全捕获）
node tools/check-doc-facts.mjs   # README/AGENTS 里的数字是否与代码一致
```

## 参与开发（3 分钟上手）

```bash
git clone https://github.com/silveryunna/russia-map.git
cd russia-map
git config core.hooksPath .githooks        # 提交前校验（必做，一次即可）

# 改了数据后：
node tools/check-data.mjs ./data           # 必须全绿
node tools/deploy-check.mjs data/          # 提交/部署前防覆盖检查
```

本地预览：`npm run dev`（推荐），或任意静态服务器，如 `npx serve .`。

**必读红线**（摘自 AGENTS.md）：

- 坐标一律 WGS84；国内图商 GCJ-02 必须转换
- 根目录 HTML 与 `assets/` 是构建产物，禁止手改；改 `src/` 后 `npm run publish` 一键发布（产物回写 + commit + push）
- 密钥绝不入库：天地图 Key 为服务端类型，只写在服务器 nginx 的 `/www/server/panel/vhost/nginx/julyyunna.art.conf`（`/tdt/` 段），由 nginx 追加到上游请求；前端代码里不允许出现任何 Key 明文
- 注意：本地静态预览**看不到天地图底图**（`/tdt/` 是服务器上的 nginx 反代，本地没有），这是预期行为，不是 bug
- 打开 PR / 提交前跑一遍 `npm test` 与 `node tools/mutation-test.mjs`（CI 也会跑）

## 文档地图

| 文档 | 读者 | 内容 |
|---|---|---|
| `README.md`（本文） | 人类 | 项目介绍与上手 |
| `ROADMAP.md` | 人类 | v4 执行基线（已完成项与阶段定义） |
| `docs/archive/PLATFORM-STRATEGY-2026-11.md` | 人类 | 战略层：市场调研、六仓对标、路线图 v5 |
| `docs/archive/AUDIT-2026-11-01.md` | 人类 | 第二轮深度审计的证据与结论 |
| `AGENTS.md` | AI 助手 | 硬性规则与数据契约 |
| `MAINTENANCE.md` | AI 助手/维护者 | 完整维护知识与踩坑记录 |
| `REMOTE-DEV.md` | 远程开发者 | NAS · frp 隧道 · SSH 跳板接入 |

## 许可

自 2026-11-01 起采用分层许可（此前为"保留所有权利"）：

| 范围 | 许可证 | 说明 |
|---|---|---|
| 代码（`src/` `server/` `tools/` 等，不含 `data/`、`content/`） | [MIT](LICENSE) | 可自由使用、修改、分发，保留版权声明 |
| 数据（`data/`：点位 / 动线 / 评分 / 交通矩阵 / 事实） | [CC BY-NC-SA 4.0](LICENSE-DATA) | 署名 + 非商业 + 相同方式共享；商业使用需单独授权 |
| 文字内容（`content/`：笔记与手册） | [CC BY 4.0](LICENSE-CONTENT) | 署名即可转载，含商业用途 |
| 照片（`photos/`） | 归上传者所有 | 未经上传者同意不得转载；侵权可联系下架 |
| 第三方参考仓库 | 见 [THIRD-PARTY.md](THIRD-PARTY.md) | 仅作架构参考，未复制代码 |

数据是长期人工核验的成果：欢迎非商业引用（请署名并标注核验日期），商业使用（含 API、训练、二次分发）请先联系授权。
