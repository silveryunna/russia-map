# 部署与回滚手册（2026-12-28 Phase 0 起）

## 架构一句话

`npm run publish` → 本地构建并把产物同步进仓库根 → `git push origin main`（`origin` 为腾讯云 VPS bare 仓，走 SSH 直推，不经 GitHub）→ 服务器 `post-receive` 钩子同步装配白名单 `public/` → 原子切换软链 `/srv/niuma/current` → 本机自检（`version.json` 匹配 sha 且 API 正常）→ 失败自动切回上一版。

## 服务器目录布局

| 路径 | 作用 |
|---|---|
| `/srv/niuma/git/russia-map.git` | 生产 bare 仓库（钩子装于 `hooks/post-receive`，母本为 `tools/deploy/post-receive`） |
| `/srv/niuma/releases/<sha>/public/` | 单次发布的静态目录（白名单：HTML、`assets/`、`sw.js`、`data/`、`content/`、`photos/`、`api/`、图标与 `manifest.json`、`version.json`；**不含任何 `.md`/`src`/`docs`/`tools`**） |
| `/srv/niuma/current` | 当前生效 release 的软链（nginx `root` 指向 `/srv/niuma/current/public`） |
| `/www/wwwroot/julyyunna.art` | 历史工作区目录（已不作 webroot，仅保留给 ACME 证书续期与紧急回退参考） |
| `/www/wwwroot/julyyunna-art-data/` | PHP API 的配置、SQLite 库、加密主密钥目录（**绝对路径硬编码在 `api/index.php`，各 release 共用，切版本不动数据**） |

## Git 远端约定

- `origin`：`ssh://root@124.221.104.242/srv/niuma/git/russia-map.git`（唯一上线主通道）
- `github`：`https://github.com/silveryunna/russia-map.git`（镜像备份；本机代理开启时可执行 `git push github main`）
- 新机器首次配置：
  1. `git config core.sshCommand "ssh -i <你的 VPS 私钥路径>"`（仓库级配置，不动全局 SSH）
  2. 确保 remote `origin` 指向 VPS bare 仓

## 发布命令

```bash
npm run publish              # 全量：体检/测试门关键项/构建/产物门/提交/推送/线上 sha 核验
git push origin main         # 纯文档/工具提交（无产物变更）也可直接推送，钩子同样会生成新 release
```

发布成功后 30 秒内部署钩子已完成并验证。站点本机探针每 10 分钟校验线上 sha 与仓库 `main` 一致，结果写 `/var/log/niuma-health.log`；不一致时产生标记文件 `/srv/niuma/.health-alert`。

## 手动回滚（30 秒内）

在服务器上执行（列出最近 release 选一个切换）：

```bash
ls -1dt /srv/niuma/releases/*/
ln -s /srv/niuma/releases/<要回退的完整sha> /srv/niuma/.current-tmp && mv -Tf /srv/niuma/.current-tmp /srv/niuma/current
curl -s https://julyyunna.art/version.json
```

## 紧急恢复旧 GitHub 工作区（仅兜底）

nginx 备份配置位于 `/root/julyyunna.art.conf.pre-phase0-*`。恢复备份 → `nginx -t && nginx -s reload` 即可回到旧工作区静态托管（旧 PHP 配置绝对路径不变，不受影响）。
