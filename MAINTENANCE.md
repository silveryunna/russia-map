# 俄罗斯打卡地图 · 维护手册

> ⚠️ **2026-12-28 Phase 1–2 架构更新提示（优先于下文旧章节）**：后端已切换为 Node 22/Fastify/`node:sqlite`（`/api/v1/`），前端行程/打卡已上云同步（按 `userId` 分区的 IndexedDB + Outbox 离线队列）；相册已改为服务端 `albums`/`media` + 网页上传/Immich 导入。以下旧内容**均已删除或退役**：PHP 投稿审核链、`content/notes`、`data/field.json`、假后台 `admin.html`、朋友投稿页 `friend.html`（已并入 `notes.html`）、`src/modules/checkin.js`、`src/pages/plan/store.js`、`tools/api-smoke.mjs`、`tools/publish-content.mjs`、PHP `ai_settings`/sodium 个人 Key 加密。下文 §6「管理后台」、§投稿审核/采纳/`publish-content`/`api-smoke`、PHP 端点说明等均为**历史踩坑存档，禁止照旧执行或恢复这些脚本/轨道**；现行规则与部署方式以 `AGENTS.md` 和 `tools/deploy/README.md` 为准。

> 本文档梳理 2025-09 批次（会话：地铁巡礼/文学巡礼专项）的全部改动、数据结构与维护要点，供后续维护者快速接手。
> 起始：2025-09-22 · 对应提交 `c864492` ｜ 勘误更新：2026-10-26（数字/工具链对齐现状，§7 踩坑记录保持原样——全部经 2026-10 实测仍有效）

---

## 1. 项目现状

> ⚠️ **本节 2026-11-03 重写**：下面的 7 条是现行事实；§2 及之后的历史章节保持原样（382/626 时代的数字是历史快照，勿据其操作）。

- **架构**：多页面 PWA（Vite 构建），`src/` 是源码唯一事实来源，根目录 HTML 与 `assets/` 是构建产物（禁手改，改源码走 `npm run publish`）
- **点位数据**：`data/points.json`（当前点位数见 `node tools/audit-snapshot.mjs`，不要手填数字）
- **动线数据**：`data/routes.json`（28 条动线，数量以 audit-snapshot 为准）
- **评分快照**：`data/ratings.json`（61 点位多来源评分；`data/dianping-manual.json` 人工采集 + 携程问道 API 构建期抓取，规则见 check-data.mjs）
- **部署**：**GitHub 即部署源**——push 到 main 后腾讯云 webroot（git 工作区）cron ≤2 分钟 `git reset --hard origin/main` 自动上线；**禁止 scp 热修**（会被覆盖，确需临时改先注释 cron）。Pages 备节点已放弃维护
- **部署密钥**：两台电脑两把 key 并存于服务器 `authorized_keys`——①原机 `~/.ssh/julyyunna_ed25519`（控制台绑定名 julyyunna / lhkp-dx1mnoy4）；②2026-10-26 新增本机 `~/.ssh/julyyunna_thispc_ed25519`，指纹 `SHA256:MzwpKhOa7IVVHC/E/SdRXYY5fo8wW7fj6gfg3HquJDQ`（注释 thispc-2026-10）。轮换/吊销时按指纹区分，勿解绑错 key
- **源码与构建**：改数据（`data/*.json`）= check-data → commit → push 即上线，无需构建；改源码（`src/`、`tools/`、sw.js 模板）= `npm run publish`（体检 → 构建 → 产物回写 → commit → push）。发布脚本拒绝脏工作区

### 周期任务（新维护者按此巡检）

| 频率 | 任务 | 命令 |
|---|---|---|
| 每次部署前 | 数据门 + 文档事实门 | `node tools/check-data.mjs ./data && node tools/check-doc-facts.mjs` |
| 每周 | 事实账本过期/覆盖报告 | `node tools/evidence-coverage.mjs ./data`（退出码 1 = 有数据缺口） |
| 每月 | 监控探针本地复跑 | `node tools/site-monitor.mjs` |
| 每季度 | 国内点位坐标全量复核（缓存命中≈0 成本） | `node tools/audit-baidu.mjs --all`（结果在 tools/.cache，四源结论人工裁决后才改坐标） |
| 每次主线变更 | 留一页决策记录 | `docs/decisions/ADR-NNN-*.md`：推翻了什么、为什么、废止哪段旧文 |

### 页面结构

| 页面 | 入口 | 说明 |
|---|---|---|
| 首页 | `index.html` | 落地页（`main-*.js`） |
| 地图 | `map.html` | 主地图（hash 产物，见 assets/） |
| 清单 | `list.html` | 打卡清单（Visit repository 投影） |
| 相册 | `album.html` | |
| 笔记 | `notes.html` | Markdown 内容在 `content/notes/` |
| **管理后台** | `admin.html` | 点位录入助手（localStorage + 导出 JSON，见 §6） |

---

## 2. 本次变更总览（按提交序）

| 提交 | 内容 |
|---|---|
| `5f9127f` | 老架构：地图层 CartoDB 替换高德（排查中间态） |
| `4e066bc` | 老架构：新增 Yandex 实验图层（后因偏移过大移除） |
| `831bbf4`/`050bfe7` | 老架构：回滚排查（白屏事故，见 §7.1） |
| `121c571` | 老架构：CartoDB 单独替换验证 |
| `872dc10` | 老架构：Yandex 层重加（`$e` 插值 bug 修复） |
| `d5de437` | **地图层定稿**：中文概览=Esri World Topo Map；English=Esri World Street Map；OSM 保留；Yandex/CartoDB 移除 |
| `cc035c0` | 圣彼得堡 3 个城市登高点（斯莫尔尼/市政厅塔楼/弗拉基米尔教堂） |
| `cdb3004` | ZIL 文化宫坐标修正（Vostochnaya 4k1） |
| `36c0f2a` | 火车站图标函数改名 `me`→`__stationIconFn__`（§7.2） |
| `acfe382` | 两个火车站坐标校正为 Yandex railway_station 锚点 |
| `859e6d5` | **全量 336 点位新增 `name_en` 英文字段**（§4） |
| `6798399` | popup 显示英文名 + 一键复制按钮（§5.2） |
| `f7dc4be` | 18 个地铁站英文名修正为精确站名（§4.2） |
| `f8c8ee6` | 地铁站/水上巴士独立图标 + `#地铁站`/`#水上巴士` 标签（§5.1） |
| `73c157b` | 莫斯科地铁巡礼 +17 站（p337-353）+ 动线 m-metro |
| `8992b65` | 文学巡礼 +14 点位（p354-368）+ 4 条动线 m-lit1/m-lit2/s-lit1/s-lit2 |
| `c864492` | 圣彼得堡地铁巡礼 +10 站 + 5 CityWalk（p368-382）+ 动线 s-metro/s-walk |

### 当前点位统计

- 总数 **382**（id 从 p001 到 p382，连续无断号）
- 城市分布：莫斯科约 210 / 圣彼得堡约 60 / 其他城市约 50 / 近郊 5
- 专题点位群：⑨ 莫斯科地铁巡礼（26 站）、㉗ 圣彼得堡地铁巡礼（11 站）、④ 文学故居群、⑥ 文学纪念地组合、城市登高点、独立点位等 40+ 群
- 动线 21 条：m-d1~d4（莫斯科日线）、m-sub、m-metro、m-lit1/m-lit2、s-d1~d4、s-vyborg、s-lit1/s-lit2、s-metro、s-walk、o-*（周边游）

---

## 3. 数据结构

### 3.1 points.json 点位

```json
{
  "id": "p335",              // 递增，当前最大 p382
  "name": "列宁格勒火车站（Ленинградский вокзал）",
  "name_en": "Leningradsky Railway Station",   // 可为空字符串
  "city": "莫斯科",           // 值域见 data/meta.json 的 cities（2026-11-03 起「其他城市」已拆分）
  "cluster": "独立点位",       // 分组名，决定侧边栏分组
  "type": "火车站",           // 决定图标分流（见 §5.1）
  "highlight": "…",           // 卡片主文案（一行亮点）
  "note": "…",               // 实用信息（票价/开放时间/地址）
  "lat": 55.776451,
  "lon": 37.655221,
  "confidence": 100,          // 坐标置信度：100=名称精确匹配核实；75=模糊匹配待复核；无坐标时置 pending:true
  "tags": ["地铁站"]          // 可选；出现在标签筛选器
}
```

**坐标系（2026-10 重要）**：全部坐标统一 **WGS84**。腾讯/飞猪等国内图商返回 GCJ-02（火星坐标），直接用会整体偏移 100~500m（三亚曾因此"掉海里"）。转换用 src/pages/map/coords.js 的 gcj2wgs(lat, lon)；腾讯 Key 走环境变量 QQ_LBS_KEY。

**排版程字段（可选；样板城市由门槛强制）**：

```json
{
  "name_local": "Красная площадь",       // 当地语言原名（问路/导航用）
  "estimatedDuration": 45,               // 停留时长（分钟），1–720 整数
  "durationBasis": "estimate",           // estimate=估算 / measured=实测
  "openCalendar": "unknown",             // 或 { "days": "Mo-Su", "open": "10:00", "close": "18:00", "lastEntry": "17:00", "closed": ["Mo"] }
  "ticket": "unknown",                   // 票价/预约说明；未知也写 "unknown"，不许留空
  "sources": [{ "type": "curated", "note": "…", "collectedAt": "2026-10-29", "reviewAfter": "2027-04-29" }]
}
```

- `node tools/check-sample-data.mjs ./data [城市]` 是样板数据质量门：检查动线覆盖点位的上述字段、坐标置信度、城市时区，并打印已知开放日历/票价的覆盖率；`unknown` 允许，但必须显式
- `node tools/check-route-contract.mjs ./data` 是动线契约棘轮（2026-11-04 审计 P1-6）：把 `routes.json` 覆盖的全部点位按 `pointId|field` 记账到 `tools/fixtures/route-contract-baseline.json`，新增缺口立即失败，补上的跑 `--tighten` 收紧（不准放宽）；当前基线 255 条（莫斯科 0，圣彼得堡 116 / 三亚 83 / 伊宁 21 / 其他城市 20 / 莫斯科州 15）
- 现有 42 个莫斯科动线点位已按此契约补齐：`estimatedDuration` 为**类型估算**（待实测修正），开放日历与票价全部显式 `unknown`

**文件格式**：UTF-8 + **LF 行尾**（历史为 CRLF，已统一 LF；diff 全文件标红先查行尾）。

### 3.2 routes.json 动线

```json
{
  "id": "m-metro", "city": "莫斯科", "day": "专题",
  "name": "…", "summary": "…", "transport": "…", "duration": "…", "tip": "…",
  "steps": [
    { "point": "点位name（展示快照）", "pointId": "p001", "label": "步骤标题", "note": "说明" }
  ]
}
```

⚠️ `steps[].pointId` 是事实来源（点位 `pNNN` id），`point` 只是展示用名称快照；两者由 `check-data` 强校验：缺 pointId、pointId 不存在、或与名称不一致都会报错。

- 新增/改名点位后跑 `node tools/migrate-routes-pointid.mjs` 补全（幂等，只补缺失的；解析不出或有歧义则拒绝写盘）
- `node tools/migrate-routes-pointid.mjs --check` 只校验不写盘
- 引擎与地图解析顺序：`pointId` → 名称兜底（旧数据或 id 失联时不丢步骤）
- 纯串场步骤（只有 `label` 没有 `point`）不参与点位索引，不需要 pointId

---

## 4. name_en 英文字段（检索用）

### 4.1 生成方法论（2025-09-22 批）

1. **有俄文原名**（name/highlight/note 含西里尔字母，224 个）：提取俄文 → Yandex Geocoder 正查 → 取英文
2. **已有拉丁字母**（27 个）：直接提取（如 `Zhibek Zholy`）
3. **纯中文**（85 个）：Yandex **坐标反查**（geocode=`经度,纬度`）取街道/门牌英文名
4. **著名景点**（~16 个）：人工映射标准英文名（Red Square / Winter Palace…）

### 4.2 地铁站精确名的坑（重要）

Yandex Geocoder 的 `kind=metro` 结果有 bug：`name` 字段返回"Russian Federation"，**站名在 `text` 字段**：

```jsonc
// 错误路径：GeoObject.name → "Russian Federation"
// 正确路径：GeoObject.metaDataProperty.GeocoderMetaData.text
//  → "Russian Federation, Moscow, Zamoskvoretskaya Line, Mayakovskaya metro station"
// 取 text 逗号分隔末段，去 "metro station" 后缀，拼 "Mayakovskaya Metro Station"
```

地铁站统一命名格式：`"<TransliteratedName> Metro Station"`（与既有 p061 `Prospekt Mira Metro Station` 一致）。注意基辅站 Yandex 拼写为 **Kiyevskaya**（非莫斯科官方的 Kievskaya），跟随 Yandex 便于检索。

---

## 5. 图标系统（map-D2GUsbT3.js）

### 5.1 分流逻辑（点位渲染处唯一调用点）

```
type==="火车站"         → __stationIconFn__   🚉 深灰方块
tags 含 "地铁站"         → __metroIconFn__     红底白字 M 方块
tags 含 "水上巴士"        → __boatIconFn__      蓝底 🚤 方块
tags 含 "餐厅/咖啡"       → __cafeIconFn__      棕底 ☕ 方块
tags 含 "酒店/旅馆"       → __hotelIconFn__     青绿底 🏨 方块
tags 含 "机场"           → __airportIconFn__   橙底 ✈ 方块
tags 含 "地堡"           → __bunkerIconFn__    灰底 ☢ 方块
其他                    → ge()                彩色圆点（按城市色）
```

**新增图标类型方法**：
1. `data/points.json` 目标点位加对应 `tags` 值（标签筛选器自动生成）
2. `assets/map-D2GUsbT3.js` 中 `function ge(` 前插入 `__xxxIconFn__(e,t)` 函数（e=已打卡置灰，t=选中放大）
3. 分流分支处插入 `:(t.tags||[]).includes("标签")?__xxxIconFn__(M.checked.has(t.id),M.selected===t.id)`

### 5.3 地图覆盖层（data/overlays.json，2026-09 新增）

虚线路线覆盖层与点位分离存储，渲染函数 `de(e,t)` 数据驱动（读取 `window.__overlaysData__`）：

```json
{ "id": "wbus-1", "kind": "水上巴士航线", "city": "莫斯科",
  "title": "…", "color": "#7B1FA2", "weight": 4, "opacity": 0.85, "dash": "2 8",
  "popup": "<b>…</b>（点击折线的弹窗 HTML）",
  "pts": [[lat,lon], …],           // 折线轨迹，≥2 点
  "stops": [{ "label": "码头名", "lat": …, "lon": … }] }  // 可选，圆点+悬停tooltip
```

- 加载器与 points/routes/meta 并行 fetch；文件缺失或空数组时容错不渲染
- `tools/check-data.mjs` 已含覆盖层校验（id 唯一/color 格式/pts 坐标/stops 格式）
- 当前内容：水上巴士①-④号线 + 构成主义一日打卡顺序（由早期硬编码迁移）

### 5.2 popup 英文名 + 复制

- 模板函数 `j(e)`（popup HTML 生成）中，`${k(e.name)}</div>` 后插入 name_en 行 + 复制按钮
- 复制函数：`window.__copyEn__`（全局挂载，供内联 onclick 调用）
- 兼容 https（`navigator.clipboard`）与 http IP 访问（降级 `execCommand`）

---

## 6. 管理后台（admin.html）

- 纯前端：录入 → localStorage → **导出 JSON** → 人工合并进 `data/points.json` → push
- 支持地图点选坐标、MD 预览
- 后台表单目前**没有 name_en 输入框**，新点位会缺该字段——合并时手工补，或后续在源码加字段

### 新点位入库流程

```
admin 后台录入 → 导出 JSON → 分配 id（从当前最大 id+1 起，可用 tools/check-data.mjs 或 node 查最大 id）
→ 补 name_en（Yandex 反查/正查，§4）→ 补 confidence/tags
→ 追加到 points.json（保持 CRLF）→ 校验 JSON（见 §8）
→ commit → push → GitHub Pages 1-2 分钟自动部署
```

---

## 7. 踩坑记录（必读）

### 7.1 老架构白屏事故（已随架构升级消失，引以为戒）

- 直接改打包后单文件 `index-Hm9RS00E.js` 时，Perl `s///` 替换字符串中的 **`$e` 被 Perl 当变量插值为空**，生成 `y=.tileLayer(...)` 语法错误 → 整站白屏
- **教训**：改打包产物时，新函数/变量名用 `__xxxFn__` 双下划线格式；脚本用 `q~...~` 定界避免插值；改后必须验证文件头尾完整 + 括号平衡
- 该文件已在新架构中删除，此坑不再存在，但同样原则适用于现在的 `assets/map-*.js`

### 7.2 函数名冲突（真实发生）

打包 JS 中插入了 `function me(...)`，与文件内已有的 `me=function(e,t,n){...}`（geocoder 模块）重复声明 → `SyntaxError: Identifier 'me' has already been declared` → 全站白屏。修复：改名 `__stationIconFn__`。
**教训：打包产物里绝不能用短函数名，一律 `__双下划线唯一名__`。**

### 7.3 Yandex Geocoder 坐标顺序

反查用 `geocode=经度,纬度`（**lon,lat**，非 lat,lon）。搞反会返回伊朗地名（真实踩过）。

### 7.4 rebase 冲突处理（2025-09-22）

远程 main 被并行会话重构（数据抽离）导致本地 `git push` 被拒。正确处理：
1. `git pull --rebase origin main`
2. 冲突显示 `deleted by us: assets/index-Hm9RS00E.js` → 该文件远程已删、本地有改 → `git rm -f` 接受删除，**把有价值的改动重放到新架构**（本次即把火车站点位改为写入 points.json）
3. `git rebase --continue`
4. 远程 main 有 CI 校验（`.github/workflows/check.yml` + `tools/check-data.mjs`），push 前确保 JSON 合法

### 7.5 文本插入类脚本注意事项

- points.json 结尾当前为 `  }\r\n]`（无尾空行）；历史上曾被脚本写出空行，锚点匹配前先 `tail -c` 看实际字节
- Perl 子程序 `my ($x) = @_` 是**拷贝**，内部修改不影响外部变量；要么返回新值，要么内联处理
- 对象定位用 `rindex($s, "  {", $idpos)` + `index($s, "\r\n  }", $idpos)`，但判断"字段已存在"时要精确到值（`"type": "地铁站"` 会误判含此值的检查），用 `"tags":\s*\[[^\]]*"标签"` 模式

### 7.6 往打包 JS 里插入函数：小心 `var` 链拼接（2025-10-10 真实踩坑）

压缩产物里常见 `var O=...,he=class extends E{...}` 这种一条 var 声明串多个变量。若把 `var O=\`x\`` 整段替换成 `var O=\`x\`;function __f__(){}`，后面残留的 `,he=class...` 就变成 `function __f__(){},he=class{...}` —— **非法语法，浏览器整包拒绝解析，页面卡在"加载中…"**。

- 修法：替换时把尾部的 `,` 改成 `;` 并补回 `var`（例：`__f__()};var he=class extends E{...}`）
- **`node --check` 对含 `import` 的打包文件不可靠（会返回 0 但语法其实是错的）**，必须用 ESM 严格解析校验：
  ```bash
  node --experimental-vm-modules -e "
  const vm=require('vm'),fs=require('fs');
  new vm.SourceTextModule(fs.readFileSync('assets/map-D2GUsbT3.js','utf8'));
  console.log('PARSE-OK');"
  ```
- 另一个坑：用 Edit 工具往 CRLF 行插入换行时，`\r` 写法可能落成字面量；在模板字符串里无害（会渲染成 CR），但要注意别破坏结构

### 7.7 静态缓存：js/css/html/json 必须 no-cache（2025-10-10 真实踩坑）

宝塔默认给 `.js/.css` 发 `expires 12h`，浏览器直接用本地缓存**不再回源**（SW 的 network-first 也会拿到陈旧副本）——新版本怎么发都刷不出来，表现是"页面功能没变/数据是旧的"。宝塔默认 vhost 的规则：

```nginx
location ~* \.(js|css|html|json)$ {
    expires -1; add_header Cache-Control "no-cache";
    error_log /dev/null; access_log /dev/null;
}
```

- `no-cache` 每次回源校验，未变返回 304（成本可忽略），变了立刻生效
- 数据文件（`data/*.json`）同理：不加会导致用户看到旧点位/旧动线
- 改完必须 `nginx -t && nginx -s reload`；配置备份在 `/www/server/panel/vhost/nginx/*.conf.bak*`
- 兜底手段（2026-10-28 P4 前）：HTML 里给资源加版本查询串手动 +1。**P4 起已废除**：HTML 引用全部是构建期哈希文件名，`sw.js` VERSION 自动注入 git sha

### 7.8 自动同步脚本：chown 绝不能碰 .git（2026-10-28 真实事故）

> **【已退役历史教训，禁止照此恢复】** 旧自动同步脚本（原 `tools/deploy/update-site.sh`，仓库内早已删除）与每 2 分钟 cron 拉取已于 2026-12-28 Phase 0 退役停用；现行部署为本地 `npm run publish` 直推 VPS bare 仓。本节仅保留当年 chown 改坏 `.git` 属主的历史教训。

- **现象**：给脚本加 `chown -R www:www $WEBROOT` 后，下一轮起同步**静默停摆**——日志只有一行
  `❌ /www/wwwroot/julyyunna.art 不是 git 工作区`，站点内容停在旧版本不再更新。
- **根因**：cron 以 **root** 运行，而 chown 把 `.git` 属主改成了 `www`；git ≥ 2.35 的
  `dubious ownership` 保护会拒绝在属主不同的仓库执行任何命令
  （`fatal: detected dubious ownership in repository`）。脚本里 git 调用都带 `2>/dev/null`，
  真错误被吞掉，退化成"不是 git 工作区"的误判。
- **修法**（三件套，缺一不可）：
  1. 止血：`git config --global --add safe.directory /www/wwwroot/julyyunna.art`
  2. 根因：chown 排除 .git
     `find "$WEBROOT" -mindepth 1 -maxdepth 1 ! -name '.git' -exec chown -R www:www {} +`
  3. 脚本每次运行前自查 safe.directory 白名单（防环境重置后再犯）
- **教训**：服务器上凡是 root 跑 git 的自动化脚本，只要动过 webroot 属主就必须同步处理
  safe.directory；这类故障是**静默停摆**而非报错刷屏，可能几天后才发现线上没更新。

体检命令（应看到 `✅ 同步 xxxxxxx → xxxxxxx（自检 5/5 通过）`）：

```bash
ssh -i ~/.ssh/julyyunna_thispc_ed25519 root@124.221.104.242 'tail -3 /var/log/update-russia-map.log'
```

> 附带设计：cron **不等 CI**，坏提交会先上线 2 分钟才被 `check.yml` 报红。故脚本在 reset 后
> 对 `index.html / map.html / sw.js / assets/map-D2GUsbT3.js / data/points.json` 做 200 自检，
> 任一失败（含一次抖动重试）立即回滚上一 commit，并记住失败版本暂停重试（避免反复回滚刷日志）。

### 7.9 点位「画到海里」先查底图坐标系，别急着改数据（2026-10-28 误诊复盘）

**症状**：三亚湾路沿线一批餐饮点位显示在海里。

**第一反应是错的**：以为是 GCJ-02 当 WGS-84 存库了，准备批量 `gcj2wgs` 转换 —— 幸好
dry-run 拦住了。**反证**：`tools/recalibrate-sanyawan.mjs --dry` 用腾讯官方 POI 换算后
与库内坐标**移动 0m**（p545/p540/p544/p547/p553/p608 全为 0m），库里本就是正确的 WGS-84。

**真因**：底图坐标系不匹配，且前端不做转换。

**当前 4 张底图实际是「2 组」，不是 4 种坐标**（2026-10-28 实测）：

| 底图 | URL 特征 | 大地框架 | 投影 | 我们的 WGS 点位 |
|---|---|---|---|---|
| OSM（德） | `tile.openstreetmap.de` | WGS-84 | WebMercator | **正确 ✓** |
| 天地图 | `/tdt/` 反代 → `tianditu.gov.cn` | CGCS2000 | WebMercator(`vec_w`=900913) | **正确 ✓** |
| **高德** | `is.autonavi.com` | **GCJ-02** | WebMercator | **偏移 ~500m** |
| **腾讯** | `map.gtimg.com` | **GCJ-02** | WebMercator | **偏移 ~500m** |

- **天地图 ≈ OSM**：CGCS2000 与 WGS-84 椭球扁率差在 1e-9 量级，同一点位差 < 0.1m，瓦片级不可见。
  用 `vec_w`/`cva_w`（墨卡托）而非 `vec_c`（经纬度），与 Leaflet 默认投影一致。
- **高德 ≈ 腾讯**：同为 GCJ-02，两者之间应当重合；组间与 OSM/天地图差 ~500m。
- **偏移量与方向随地区变化**（实测 wgs→gcj，不是固定值）：

  | 点位 | 偏移 |
  |---|---|
  | 三亚湾椰梦长廊 | 476m **东南** |
  | 哈尔滨中央大街 | 508m **东北** |
  | 北京天安门 | 555m **东北** |
  | 莫斯科（境外） | 0m（GCJ 算法对境外不加密） |

  三亚湾路紧贴海岸线，476m 的东南偏移刚好把整排海景餐厅送进海里。

所以看到「4 张图点位位置不同」时：天地图与 OSM 应**看不出差别**，高德与腾讯应**看不出差别**；
能看出的只有两组之间的 ~500m 落差。若四张真的各不相同，那不是坐标系问题，
需要另查（瓦片源/缩放级别/渲染）。

**排查口诀**：先看右下角切的是哪张底图 → 切到 OSM 或天地图复看 → 若归位就是底图问题，
**不要动坐标**。

**正解（2026-10-28 已完成）**：源码重建后 `src/pages/map/coords.js` 的 `xy()` 是所有渲染的
统一偏移入口，切到 GCJ 底图自动 wgs2gcj + 全量重绘 + 视野锚定（地面不跳变）。

**同日二审又抓出三个深层 bug（已全部修复）**：

1. **变换算法本身就错了**（最隐蔽）：bundle 里的实现把多项式 lat/lon 两组系数写反、
   正弦项加倍，与主流算法（coordtransform）差 ~200m（伊宁 518m/哈尔滨 440m/三亚 329m/
   天安门 188m）——即「补偿了，但补错方向量级」。已重写为标准实现，与 coordtransform
   基准差 0.05m，与本节三城实测差 ≤2m。CI 守护：`node tools/coords-test.mjs`。
2. **手动切图层不触发补偿**：Leaflet 图层控件 label 文本带前导空格，`' 高德' !== '高德'`
   导致 `__amapActive__` 永不置位——手动从天地图切到高德后点位偏 ~500m。已 trim。
3. **定位蓝点不偏移**：leaflet.locatecontrol 直画 GPS 原始坐标，GCJ 底图上偏 ~500m。
   已换自绘控件（marker 过 `xy()`），并支持重复定位刷新。

另两项配套：中国区域判定从矩形 bbox 改为国界多边形（阿拉木图不再误切中国图层）；
图层选择/区域模式持久化到 localStorage（nm-layer-v1）。

**顺带记一个陷阱**：用腾讯重校准时，「大移动量（>1km）」多半是**分店错配**而非坐标错。
例：p539「椰林伯伯」被匹配到迎宾路的另一家分店（1392m），但同一批搜索结果里
p553 琼爷清补凉的地址写着「椰林伯伯百年糟粕醋旁边」——反证它就在原位置。

#### 公开转换方案调研（2026-10-28）

| 库 | 规模 / 语言 | 特点 |
|---|---|---|
| `wandergis/coordtransform` | ⭐ 4,638 / JS | 中文社区最主流；npm 可装；WGS84 / GCJ02 / BD09 互转；MIT |
| `googollee/eviltransform` | 多语言（JS/Go/C/Java/Python/Rust/Swift…） | 两档 API：`gcj2wgs`（1–2m，快 10×）与 `gcj2wgs_exact`（迭代，<0.5m） |
| `giserh/gcoord` | JS | 支持 GeoJSON；网格查表 + 双线性插值，宣称厘米级 |

**关于算法的三条关键认知**（决定了我们怎么用）：

1. **正向（WGS→GCJ）是确定性公式**——三角多项式已公开，各库实现一致，可放心使用。
2. **逆向（GCJ→WGS）没有官方逆算法**。加密是非线性的、不可逆，只能迭代逼近：
   先正向算一遍，与目标比对，按差值反复修正，3–12 次收敛。
3. **所有开源实现都是逆向工程近似**，且不存在与真实 GCJ-02 的权威公开基准。
   诚实的表述是「与主流库一致」，而不是「精确」。网上流传的「全国 RMSE 23.7m / 18.2m」
   之类数字未见权威来源，勿采信。

**本项目实测**（同一 GCJ-02 输入，现有单次近似 vs 12 次迭代的差）：

| 城市 | 单次 vs 精确 |
|---|---|
| 三亚湾 | 1.78 m |
| 哈尔滨 | 1.17 m |
| 北京 | 0.07 m |
| 上海陆家嘴 | 2.21 m |
| 乌鲁木齐 | 0.27 m |

（迭代版往返残差 0.0000 m，完全收敛）

**结论：当前不需要升级。** 地图打点的精度需求在瓦片级（10–50m），1–2m 的差异不可见，
换库零收益。若将来做前端 GCJ 底图适配（上文 C 方案），推荐**内联** eviltransform 的
`wgs2gcj` + `gcj2wgs_exact`（MIT，各约 20 行、自包含），而不是引入 npm 依赖——
本项目没有 package.json / node_modules，所有 `tools/*.mjs` 都靠 `node` 直接跑。

### 7.10 /tdt/ 反代 403：不要把浏览器 UA 转发给天地图（2026-10-28）

**现象**：切到天地图底图，瓦片全白，Network 里 `/tdt/DataServer` 全部 403。

**根因**：nginx `proxy_pass` **默认转发客户端请求头**，浏览器 UA（`Mozilla/5.0 ... Chrome/...`）
一路传到天地图，其 WAF 判定为异常访问并拒绝。对照组实测（同一 URL、仅换 UA）：

| 测试 | 结果 |
|---|---|
| 源站·UA 清空 / `curl/8.5.0` / 仅带 Referer | 200 ✓ |
| 源站·`Mozilla/5.0`（哪怕只写简写） | **403** ✗ |
| 反代·浏览器 UA + Referer | **403** ← 浏览器实际场景 |
| 反代·curl UA + Referer | 200 ✓ |
| 反代·无 Referer | 403（防盗链，属预期） |

**修法**：`/www/server/panel/vhost/nginx/julyyunna.art.conf` 的 `/tdt/` 块内补一行

```nginx
proxy_set_header User-Agent "";      # 清空 UA，天地图 WAF 才放行
```

改完 `nginx -t && nginx -s reload`。配置备份：`julyyunna.art.conf.bak.tdtfix.20261028-025147`。

**注意两层机制互相独立，别混为一谈**：
1. `valid_referers server_names` + `if ($invalid_referer) return 403` —— 本站防盗链，
   目的是防外站盗刷配额，**无 Referer 请求一律 403，这是对的**
2. 源站 WAF 的 UA 拦截 —— 才是本次 403 的真凶

**排查法**：`curl -A` 切换 UA 做对照，能立刻区分是防盗链还是源站 WAF。
浏览器端则看 Network 里 `/tdt/` 的状态码：403 且带 Referer → 多半是 UA 问题。

**残留风险**：天地图侧是按 IP 的，若瓦片请求量突增仍可能触发其 WAF（返回 418/403）。
届时先确认不是我们自己的 UA 问题，再考虑加缓存层。

### 7.11 CI 冒烟随机挂：测试脚本自己造了一个空 IndexedDB（2026-10-31）

现象：`smoke` job 的「启动静态服务并冒烟」在 4–5 秒内退出码 1，`check` 全绿；同一批提交有时过（run 201）有时挂（run 199/200/202/203），看起来像环境抖动。

真因在测试脚本，不是产品也不是环境：`tools/smoke-test.mjs` 为了清库执行了不带版本号的
`indexedDB.open('travel-trips')`。若应用自己的 `open(name, 1)` 还没跑完，这句会**凭空创建一版没有任何 object store 的 v1 空库**；随后应用的 upgrade 回调不再触发（版本相同），`trips` store 永远建不起来，`db.transaction('trips')` 直接抛 `NotFoundError`。是否命中取决于页面加载与脚本的竞速，所以表现为「随机失败」。

复现方式（本地一次就中，比读 CI 日志快）：仓库外装 `playwright@1.49.1` + `npx playwright install chromium`，用静态服务起仓库根目录，再 `SMOKE_DEPS=<目录> node tools/smoke-test.mjs`。Windows 上 `python -m http.server` 不可靠，用 Node 静态服务。

修法：脚本只在 `indexedDB.databases()` 里确认库已存在时才打开并清理，且一律带版本号 `open('travel-trips', 1)`；读取行程前先 `objectStoreNames.contains('trips')`，缺 store 就当空列表（断言会明确报「0 份」而不是崩栈）。

**教训**：测试脚本对存储的「清理」动作不能创建状态。凡是 `indexedDB.open` / 建表 / 建目录这类操作，先确认对象存在，否则会掩盖或制造被测系统真实的生命周期问题。

---

## 8. 常用校验命令（Git Bash）

```bash
# JSON 合法性 + 计数
perl -MJSON::PP -e 'open(my $f,"<:raw","data/points.json");my $d=JSON::PP::decode_json(do{local $/;<$f>});print scalar(@$d),"\n"'

# 动线 step 与点位 name 匹配检查
perl -MJSON::PP -e '
open(my $a,"<:raw","data/points.json");my $p=JSON::PP::decode_json(do{local $/;<$a>});
open(my $b,"<:raw","data/routes.json");my $r=JSON::PP::decode_json(do{local $/;<$b>);
my %n=map{$_->{name}=>1}@$p;
for my $rt (@$r){for my $st (@{$rt->{steps}}){print "MISSING [$rt->{id}] $st->{point}\n" if $st->{point} && !$n{$st->{point}}}}'

# 最大 id 查询（新点位从下一个开始）
perl -ne '$m=$1 if /"id":\s*"p(\d+)"/ && $1>$m; END{print "p$m\n"}' data/points.json

# 文件结尾字节检查（锚点前必做）
tail -c 25 data/points.json | od -c
```

> 本机有 node 24 与 python3（服务器上也有 python3）。首选 `node tools/check-data.mjs ./data`（覆盖 JSON 合法性/动线 name 匹配/评分规则/边界断言）；下面 perl 命令为无 node 环境的兜底。

---

## 9. 已知遗留事项

1. **地图层曾评估未采用**：Yandex Tiles（EPSG:3395 投影偏移大，打卡场景不可用）；CartoDB（现需 API key 有水印）。若未来要接 Yandex 正版图，需源码层引入 `leaflet-plugins` 的 `L.yandex()` + Yandex JS API，打包产物改不了。
2. **~10 个非地铁点位的 name_en 是街道级地址**（如阿尔巴特等），非精确 POI 名，但可在 Yandex 定位；后续可按 §4.2 方法优化。
3. **p104 主题列车**的英文名是蹲守站名（Ploshchad Alexandra Nevskogo），非列车本身，属合理取舍。
4. **老动线 m-d2** 有一个无 point 的纯说明步骤（渲染自动跳过），系历史遗留，非 bug。
5. **server 同步（2026-10-28 二次勘误，推翻 2026-10 的说法）**：cron **并未失效，一直在跑**
   ——`/var/spool/cron/root` 第 3 行 `*/2 * * * * /root/update-russia-map.sh >> /var/log/update-russia-map.log 2>&1`，
   脚本内容是 `cd /www/wwwroot/julyyunna.art && git fetch origin main && git reset --hard origin/main`。
   **结论：push 到 main 即部署，≤2 分钟生效**；反之 scp 或手改线上文件会在 2 分钟内被覆盖（实测：scp 传上去后
   下一轮 reset 就把文件还原成旧版本，md5 可验证）。详细部署纪律见 AGENTS.md「部署」节。
   ⚠️ 附带影响：`git reset --hard` 会丢弃服务器上已跟踪文件的任何未提交改动（未跟踪文件不会被删），
   所以不要再在服务器上改数据指望它生效。
6. admin 后台无 name_en 字段（见 §6）。

---

## 10. 协作投稿系统（friend / account / api，2025-10-10）

> **【已退役 · 历史存档】** 本节描述的 `/friend.html`、`api/index.php` PHP 后端与 PHP-FPM `/api/` 反代均已下线（`api/` 目录已于 P1.1 从仓库删除）。当前后端唯一事实源为 `server/`（Node 22 + Fastify + `node:sqlite`，路由前缀 `/api/v1`），笔记/心得走 `src/client/ui/posts-section.js` + `/api/v1/posts`。本节仅供考古，严禁按本节恢复 PHP 或改服务器 php-fpm 配置。

两条入口，网站首页不放链接，直接把地址发给朋友：

| 页面 | 用途 | 账号 |
| --- | --- | --- |
| `/friend.html` | 朋友投稿：传照片（客户端压缩至 1600px）/ 写 Markdown 笔记 / 帮打卡 | 由管理员在 account 页开通 |
| `/account.html` | 管理员：待审核队列（采纳/拒绝）+ 账号管理 | `admin` / 密码在服务器 `config.php` |

- 后端：`api/index.php`（PHP 8 + SQLite，webroot 外配置 `/www/wwwroot/julyyunna-art-data/config.php`，库文件同目录 `friends.db`，上传图在 `api-uploads/`）
- nginx 需 `location ^~ /api/` → php-fpm（socket `/run/php-fpm/www.sock`，php-fpm 的 `listen.acl_users` 必须含 `www`）+ `fastcgi_param HTTP_AUTHORIZATION $http_authorization;`
- 安全：登录限流（同 IP+账号 5 次错锁 15 分钟 + 同 IP 总量 30 次/15 分钟双阈值）、图片 mime 校验、`<script>`/`onerror=` 等注入拦截、投稿幂等键（同 `idem` 只入库一次）、重复账号名返回 409；删除账号会事务性清掉投稿/照片/AI 设置与用量/会话/失败记录（禁止删 `admin`），登录时顺带回收过期会话与已解锁失败记录（2026-11-04 审计 P2-3/P2-4）
- 采纳后的投稿**不会自动并入** `data/*.json`，需要人工/让 Kimi 协助合并
- 冒烟测试：`ADMIN_PASS='...' node tools/api-smoke.mjs`（登录/建号/投稿/审核/幂等/注入/AI 端点 共 35 项）

### 10.1 AI 日程生成（plan.html + TokenHub，2026-10-27）

- **链路**：plan.html → `api/index.php?a=plan`（服务器代理，Key 不出服务器）→ TokenHub `https://tokenhub.tencentmaas.com/v1/chat/completions`（OpenAI 兼容）
- **双通道**：用户在 friend/account 页「我的 AI 接入」存了自定义 endpoint → 个人通道（用户自己的 key，不占站内配额）；否则站内通道（`config.php` 的 `tokenhub_key` / `tokenhub_model`）
- **config.php 新增键**：`tokenhub_key`（网站专用 sk-，腾讯云 TokenHub 控制台/`thcli key create` 建）、`tokenhub_model`（默认 deepseek-v4-pro）
- **策略与台账**（同 friends.db）：`ai_policy`（friend_quota=3 / admin_quota=30 / custom_quota=20 / month_token_cap=2000000 / site_enabled / models_friend / models_admin，admin 在 account 页「AI 设置」改）；`ai_calls`（每次调用记 user/通道/模型/token 数；`ai_test` 测试连接以 `test:` 前缀记 model，不占配额/熔断）；`ai_settings`（个人自定义接入，key 明文永不出接口）
- **端点**：`?a=plan`（生成）/ `ai_settings`（个人接入读写）/ `ai_policy`（GET 调用者视图，admin 附完整策略；POST 仅 admin）/ `ai_usage`（admin：daily/by_model/by_user/month_by_model/items，供可视化）/ `ai_test`（连通性测试，返回延迟+应答预览）
- **预设模型表**：`assets/ai-models-v1.js`（刊例价快照 2026-10-27；用 `thcli models get --id <id>` 更新价格，注意 glm-5.3-flashx 比 glm-5.3-flash 贵 2.5 倍这类同名陷阱）
- **安全**：SSRF 校验（自定义 endpoint 仅 https + 拒私网/回环/CGNAT + 禁跟随重定向）、站点 Key 只发往硬编码 TokenHub 域名、日配额 + 月 token 熔断、同用户 10s 防重入、AI 返回点位名做幻觉过滤（不在点位库的剔除进 plan.note）、AI 接入表单已做 autocomplete 隔离（防浏览器把登录密码填进 Key 框）
- **排程上下文与落库复核（2026-11-04 审计 P1-5）**：`?a=plan` 给模型的不只是名字/类型，还有压缩后的 `duration`/`hours`/`ticket`（服务端仍只放行白名单字段，point 150 个、route 10 条 × 30 步、字段限长，输出 `max_tokens=2000`）；prompt 明确闭馆日/最后入场/09:00–21:00 约束。客户端生成后先跑 `reviewGeneratedTrip()`（`evaluateDay()`），有硬错误就进「待确认」面板，用户点「仍然保存」才落库并把冲突写进当天 `note`（状态保持 `draft`）——AI 不再能把闭馆日方案静默存进行程
- **自定义 Key 静态加密**：主密钥 `ai-at-rest.key` 默认与 `config.php` 同目录（webroot 外，`root:apache 640`），新 key 以 `enc:v1:` 落库；主密钥缺失时保存被 503 拒绝（失败关闭，`ALLOW_PLAINTEXT_AI_KEY=1` 才允许明文）。来源优先级、`AI_KEY_FILE` 在 php-fpm 下的真实行为（`clear_env=yes` + `env[]` 才有效，`export` 无效；生产当前走默认路径）、文件格式陷阱（BOM 会静默换钥匙）与恢复步骤见 `docs/AI-KEY-ENV.md`
- 模型范围改了立即生效；换默认模型改 `config.php` 的 `tokenhub_model` 即可，不用动代码

### 10.2 投稿快照发布管道（2026-11-02 实况层 MVP）

采纳后的投稿不再是 write-only：`node tools/publish-content.mjs` 把服务器 SQLite 里
`status='approved'` 的投稿发布为静态快照（git 管理、双端一致、PWA 离线可读）：

- **note** → `content/notes/f<id>-<slug>.md`（front matter 带 `author` 化名与 `point_ids`）+ `index.json` 登记
- **checkin / photo** → `data/field.json` 按 `point_id` 挂载 `{timeline, photos}`；照片 scp 回传 `photos/field/`
- **消费端**：地图弹窗「📷 朋友实况」块（时间线 + 照片缩略图 + 相关笔记链接）
- **隐私闸（fail-closed）**：`data/friend-aliases.json` 是 username → 公开化名的唯一映射，缺一即中止
- **挂载规则**：`point_id` 为空或不存在的 photo/checkin 不发布（留 DB 人工处理）；note 可无挂载发布
- **幂等**：`data/content-state.json` 记录已处理 id；`--rebuild` 全量；照片回传失败即中止不留半发布状态
- 发布后照例 `npm run publish` 上线；设计全文见 `D:\KIMI\MAP\ratings-plan-202610\UNIFIED-内容体系统一.md`
- ⚠️ API 目前只收 `photo/note/checkin` 三类（`api/index.php` 类型白名单），朋友**评分**投稿需先扩 API 再入此管道

## 11. 中国国界与底图切换（2026-12-30 里程碑一重构后现行方案）

> ⚠️ **旧方案已作废**：2026-10 版「中国模式把境外整体涂灰 / 非中国模式把中国整体涂灰、两个模式用同一 `china-boundary.json` 互为补集 + `region-mask-pane` + `ECS_RING/SCS_RING` 海湾锚线补丁」已**彻底删除**（`renderMask`、`.region-ctl` 手动三态按钮、`nm-layer-v1` 里的 `mode` 锁均已退役）。**严禁按下文历史教训把「给国外涂灰」或「海湾锚线往内陆推几度」的旧逻辑做回来**。

**现行原则（站主拍板）**：
- **按当前瓦片供应商分流，不按 cn/world 区域模式分流**：国产持证底图（`高德`/`腾讯`/`天地图`）自带审图号与标准国界，**零遮罩零矫正线**；境外源瓦片（`OSM`/Esri，包括中国区域下手动选 OSM）才画矫正层（`layers.js` `boundaryOverlayMode` / `renderBoundaryOverlay`）。
- **境外底图标准线矫正（方案 2A，2026-12-31 站主拍板：只在 WGS84 底图上出现）**：
  1. **不再铺 `china-land-mask.json` 米色色块**：旧方案 `fillOpacity: 0.88` 的陆地罩会把国内 OSM 道路、地名与地形 88% 糊成米色（用户反馈「国外清楚、国内被遮盖」），已退役且 `check-sample-data.mjs` 有静态棘轮禁止回潮；
  2. `data/china-border-lines.json` 里 `kind === 'land-border'` 的要素：画清晰的标准国界/海岸线实线（色值读 `--brand`，weight 2，`fill: false`）；
  3. 同文件里 `kind === 'dash'` 的要素：**恰好 10 段**南海十段线原始 `LineString`，逐段画短实线（官方画法就是 10 段短实线，**不连成闭合圈、不用 `dashArray` 切虚线**）。海水保持底图原本的蓝色、国外不涂灰，国内 OSM 道路地名原样清晰显示。`china-land-mask.json` 文件与 `check-china-boundary.mjs` 几何校验仍保留（数据完整性守护与快照接口），但 UI 不再用它铺色。
- **三个 JSON 的职责不要混淆**：
  - `data/china-boundary.json`：**主权判定多边形**（含渤海/黄海/东海/十段线内海域、台湾、钓鱼岛、藏南、阿克赛钦），供 `pointInChina(lat,lng)` 与 `decideBasemapRegion` 判定是否自动切中国底图。此文件**保持既有字节不动**。
  - `data/china-land-mask.json`：纯陆地多边形（`level: 'land-only'`），不含海域（南海中心 `(113,15)`、渤海中心 `(120.8,39)` 必须在外，台湾本岛/藏南/阿克赛钦/钓鱼岛陆地必须在内）；当前仅作边界数据资产与离线校验保留，前端不画铺色层。**`china-land.json`（旧灰罩实验文件）与此无关且早已删除**。
  - `data/china-border-lines.json`：`land-border` 线段集合 + `dash` 10 段线段。
- **底图与波轮规则**：中国默认 `高德`（GCJ-02），中国组可选 `高德/腾讯/天地图/OSM`，世界组可选原文 OSM / Esri English / Esri 地形。波轮选具体国家 → 锁定 `cn` 或 `world`；波轮「全部」→ 按地图中心点（GCJ 底图下先 `projector.fromMap` 换回 WGS）`pointInChina` 自动判定。切底图时 `anchorView(isGcjBasemap(sel))` 调 `Projector.setMapDatum` 并平移视野保持地面中心不动，所有 marker/折线/边界/轨迹经 `toMap` 重投影；datum 翻转后由统一场景渲染器 `scene-renderer.js` 对存活节点原地 `setLatLng`（普通 `L.marker` 无 markercluster `_childMarkerMoved` 拆树/队列连锁，DOM 复用、增量同步完成，无需 `_ignoreMove`/`refreshClusters` 补丁）。

**构建与离线质量门（不装全局依赖）**：
- 生成脚本：`tools/build_boundary.py`（frykit `config.data_source = 'tianditu'` + shapely）。本机使用**仓库外隔离 venv** `D:\KIMI\MAP\.boundary-venv`（命令 `D:/KIMI/MAP/.boundary-venv/Scripts/python tools/build_boundary.py`；旧 `/tmp/fryenv` 路径作废）。默认只写 `china-land-mask.json` 与 `china-border-lines.json` 两个辅助文件，并先校验既有 `china-boundary.json` 通过 45 项主权断言；只有显式加 `--sovereign` 才允许重算主权文件（日常严禁）。
- 离线质量门：`node tools/check-china-boundary.mjs`（纯 Node 零依赖射线法：45 项主权正反点位 + 11 项纯陆地/不盖海域点位 + 十段线恰 10 段且坐标合法非空 + 线段类型必须 `LineString`）。已同时挂进 `npm test`（`test-manifest.mjs`）与 `tools/check-data.mjs`（pre-commit 改 `data/` 时触发），防止后续任何人手滑改坏边界 JSON。
- 绕数方向仍遵守 `orient(sign=1.0)`（外环 CCW、洞 CW）；改生成逻辑后务必跑 `build_boundary.py` 自带断言与 `check-china-boundary.mjs` 双验证，再开浏览器切 OSM 目视确认「海是蓝的、国外不灰、国界是一条明确实线、十段线 10 段齐全」。

## 12. 静态资源与数据的缓存策略（重要）

改完文件"用户刷新了却没变化"几乎都是缓存问题，三层都要顾：

1. **nginx**：`js|css|html|json` 必须 `Cache-Control: no-cache`（宝塔默认给 js/css 12h 强缓存，已改；配置备份 `/www/server/panel/vhost/nginx/*.conf.bak*`）。
2. **Service Worker**（`sw.js`）：同源请求用 `fetch(req, { cache: 'no-cache' })` 强制回源校验（tn-v30 起）——否则 `data/*.json` 会被浏览器旧的启发式保质期顶住，SW 拿到的是陈旧副本，页面怎么刷都不变。2026-11-04 起外壳预缓存关键数据（点位/城市/动线/交通矩阵/评分/事实账本/笔记索引），激活时保留当前版与上一版缓存（`tn-meta` 记上一版 VERSION，旧标签页懒加载旧哈希 chunk 仍能命中），照片走跨版本 `tn-photos`（上限 300），壳运行时资源上限 400 且裁剪时保护预缓存入口；配额写失败经 `cachePut()` 发 `sw-quota` 给页面提示。
3. **版本号**（2026-10-28 P4 起）：`sw.js` 的 `VERSION` 由 `tools/assemble.mjs` 构建期注入 `tn-v<git sha>`，发布走 `npm run publish`，不再手动 +1；HTML 引用均为哈希文件名，`?v=` 兜底已废除。

## 13. tn-v28 新功能速查

- **一键导航**：点位弹窗顶部红色按钮，按平台分流（境内城市→高德唤起 App；iOS→Apple 地图；安卓→`geo:` 深链；其他→Google）
- **动线播放**：每日动线详情页 `▶ 播放动线（镜头跟随）`，按落点顺序自动飞行 + 弹窗 + 高亮；拖动/缩放地图即停止；相关函数 `__playRoute__ / __stopPlay__`
- **打卡升级 v2**：`localStorage['travel-checkin-v2'] = { id: { n: 次数, last: 日期, note: 感想 } }`，旧 `travel-checkin-v1`（id 数组）首次读取自动迁移；共享模块 `assets/checkin-v2.js`（map/list 页是压缩产物，内联了等价实现）
- **笔记页打卡编辑器**：已打卡行右侧 ✎ → 日期 / 第几次 / 一句话感想
- **图片优雅降级**：相册与笔记图片加载失败隐藏并显示占位，不露破图
- **数据校验增强**：`tools/check-data.mjs` 增加 name_en 覆盖率提示 + `url` 必须 http(s)

---

*维护者：如遇数据问题，先跑 §8 校验命令定位，再对照 §7 踩坑记录排查。*

## 14. 前端源码现状与找回决策（2026-10-28 审计结论）

**事实**：本仓库只有 Vite 构建产物，无 `package.json` / `vite.config.*` / `src/` / sourcemap。
已排查位置均无源码：本机工作区、GitHub 全部历史、NAS（`/volume1/dev/projects` 与 `/volume1/dev/repos` 镜像同为产物）。
唯一未排查点：另一台电脑的 `D:\KIMI\MAP`（移交目录，见 AGENTS.md 顶部）。

**决策**：
1. 另一台电脑可用后**第一件事**检查 `D:\KIMI\MAP` 是否有 `src/`+`vite.config.*`——有则整体取回入库（源码仓与部署仓合并，产物加 .gitignore），这是成本最低的正解。
2. 若确认丢失：不做一次性反压缩重建（84 个文件回归风险大），改为**增量源码化**——
   `plan-v1.js / account-v1.js / friend-v1.js / ai-models-v1.js / notes-v2.js / checkin-v2.js` 本来就是可读手写源，
   只有 `map-/main-/list-/admin-/album-/base-` 等 6 个 Vite 压缩包是"手术区"；需要结构性改某个页面时，
   才把那个 bundle 反压缩为 `src/` 模块并建立该页的独立构建。
3. 在此之前继续现行规则：压缩产物手术 + ESM 严格解析 + CI 版本同步门禁（已扩展到全部页面）。

**已知产物级债务**（源码找回后一并处理，勿在压缩包上修）：打卡逻辑三份副本（checkin-v2 正版 + map/list 各内联一份）、
HTML 转义函数 7 份、境内城市列表重复 4 处、约 20 个 `window.__xxx__` 隐式跨页契约。

---

## 15. 天地图 Key：浏览器端 → 服务端（2026-10-28 改造）

**背景**：旧方案把浏览器端 Key 放在 `assets/tdt-key.js`（虽然 gitignore，但**线上可直接下载**），
且实测任意 Referer 都能取到瓦片 → 任何人可白嫖配额。故改为服务端 Key 由 nginx 注入。

**改造后链路**：浏览器请求 `/tdt/DataServer?T=vec_w&x={x}&y={y}&l={z}`（**不带 tk**）
→ nginx `/tdt/` 段重建查询串、追加服务端 `tk=` → 回代 `https://t0.tianditu.gov.cn`。

**服务器侧（唯一改动点）**：`/www/server/panel/vhost/nginx/julyyunna.art.conf` 的 `location ^~ /tdt/`，

```nginx
location ^~ /tdt/ {
    # Key 为【服务端】类型，只存在于本配置（root 600），不下发浏览器
    valid_referers server_names;          # 防盗链：裸 curl / 外站引用一律 403
    if ($invalid_referer) { return 403; }
    # 重建查询串：丢弃客户端带来的任何 tk，只保留必要参数 + 服务端 Key
    rewrite ^/tdt/(.*)$ /$1?T=$arg_T&x=$arg_x&y=$arg_y&l=$arg_l&tk=<服务端Key> break;
    proxy_pass https://t0.tianditu.gov.cn;
    proxy_set_header Host t0.tianditu.gov.cn;
    proxy_ssl_server_name on;
    proxy_set_header Referer "";
    proxy_connect_timeout 5s;
    proxy_read_timeout 15s;
}
```

**前端侧**：`map-D2GUsbT3.js` 两条瓦片 URL 去掉 `&tk=${window.__TDT_KEY__}` 并删掉
`window.__TDT_KEY__=window.__TDT_KEY__||''` 兜底；`map.html` 移除 `<script src="./assets/tdt-key.js">`；
`sw.js` VERSION → `tn-v46`，`map.html ?v=50`。服务器上旧的 `assets/tdt-key.js` 已删除（否则旧 Key 仍可下载）。

**验证四件事**（改完必跑，前 3 条决定了是否真锁住了）：

```bash
U='https://julyyunna.art/tdt/DataServer?T=vec_w&x=26&y=12&l=5'
curl -o /dev/null -w '%{http_code} %{content_type}\n' -e https://julyyunna.art/map.html "$U"  # 期望 200 image/png
curl -o /dev/null -w '%{http_code}\n' "$U"                                                    # 期望 403（无 Referer）
curl -o /dev/null -w '%{http_code}\n' -e https://evil.example.com/ "$U"                       # 期望 403（外站）
grep -c '__TDT_KEY__' assets/map-D2GUsbT3.js                                                   # 期望 0
```

**轮换 Key**：只改上述 nginx 配置的 `tk=`，`nginx -t` 后 `nginx -s reload`，前端无需改动、不用重新构建。

**回滚**：`cp /www/server/panel/vhost/nginx/julyyunna.art.conf.bak.<时间戳> <原名>` + `nginx -s reload`，
同时把前端改回浏览器端方案（见 `assets/tdt-key.example.js` 顶部说明）。本轮备份后缀见服务器同目录。

**遗留提醒**：
1. 天地图控制台建议给该服务端 Key 配 **IP 白名单**（服务器公网 IP），双重保险。
2. `valid_referers` 依赖浏览器发送 Referer；若将来发现**独立 PWA（standalone）取不到瓦片**，
   多半是它没发 Referer，届时把规则放宽为 `valid_referers none server_names;`（代价：裸 curl 可盗刷）。
3. 全站 CSP 的 `img-src` 已移除 `https://*.tianditu.gov.cn`（瓦片走同源，不再需要该域）。
