#!/usr/bin/env bash
# NAS 定时主动拉取 VPS 备份脚本（N1 模式：NAS 只做异地备份目的地，网站运行不依赖 NAS）
# 原理：由家里/办公室内网 NAS 主动出站连公网 VPS 拉数据（NAS 不需要公网 IP、不需要端口映射/DDNS/内网穿透）。
#   - 方向：NAS 主动连 VPS；NAS 关机/休眠/断网只会推迟下次备份，绝不影响网站运行。
#   - 只增不删铁律：所有 rsync 均【不加 --delete】——照片是 sha 不可变文件，VPS 上误删的照片在 NAS 归档里依然保留！
#   - VPS 的每日一致性 DB 快照 app-YYYYMMDD.db 也拉过来只增不删：NAS 上可长期留存超过 VPS 14 天窗口的历史数据库。
#
# 配置方法（在 NAS 上编辑以下环境变量或直接 export 后执行）：
#   VPS_HOST     VPS 公网 IP 或域名（默认 124.221.104.242）
#   VPS_USER     SSH 用户（默认 root）
#   SSH_PORT     SSH 端口（默认 22）
#   SSH_KEY      NAS 上用于免密登录 VPS 的私钥路径（例如 /volume1/homes/admin/.ssh/niuma_backup_ed25519；请先 ssh-copy-id 或把公钥加到 VPS /root/.ssh/authorized_keys）
#   NAS_DEST     NAS 本地备份根目录（例如群晖 /volume1/backup/niuma-map、威联通 /share/Backup/niuma-map 或通用 /mnt/nas/niuma-map）
#
# 定时任务示例（建议每天 04:30 执行，错开 VPS 03:53 的本地备份生成时间）：
#   30 4 * * * NAS_DEST=/volume1/backup/niuma-map SSH_KEY=/volume1/homes/admin/.ssh/niuma_backup_ed25519 VPS_HOST=124.221.104.242 /bin/bash /path/to/nas-pull-backup.sh >> /var/log/niuma-nas-backup.log 2>&1
#
# 可选：想在 NAS 的 Immich App 时间线里也能浏览这些已备份的照片？
#   在 NAS 的 Immich 中把 $NAS_DEST/media-files（按只读 :ro 挂载进 Immich 容器）添加为官方原生「外部图库 External Library」即可。
#   Immich 会直接扫描索引磁盘上的不可变 sha 图片、不复制不移动原文件，无需网站或脚本调用任何 Immich API。
#   参考：https://docs.immich.app/features/libraries 与 https://docs.immich.app/guides/external-library/

set -euo pipefail

VPS_HOST="${VPS_HOST:-124.221.104.242}"
VPS_USER="${VPS_USER:-root}"
SSH_PORT="${SSH_PORT:-22}"
SSH_KEY="${SSH_KEY:-}"
NAS_DEST="${NAS_DEST:-}"

if [ -z "$NAS_DEST" ]; then
  echo "ERROR: 请设置 NAS_DEST 环境变量指定 NAS 本地备份目录（例如 NAS_DEST=/volume1/backup/niuma-map）" >&2
  exit 2
fi
if ! command -v rsync >/dev/null 2>&1; then
  echo "ERROR: NAS 上未找到 rsync（群晖/威联通可在套件中心或 opkg 安装 rsync）" >&2
  exit 2
fi

SSH_CMD="ssh -p $SSH_PORT -o BatchMode=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new"
if [ -n "$SSH_KEY" ]; then SSH_CMD="$SSH_CMD -i $SSH_KEY"; fi

mkdir -p "$NAS_DEST/media-files" "$NAS_DEST/track-files" "$NAS_DEST/db"
chmod 700 "$NAS_DEST" || true

echo "[$(date '+%F %T')] [nas-pull] 开始从 $VPS_USER@$VPS_HOST 拉取备份到 $NAS_DEST（只增不删）"

# 1) 照片不可变文件（只增不删，绝不用 --delete）
rsync -a --partial --timeout=120 -e "$SSH_CMD" \
  "$VPS_USER@$VPS_HOST:/srv/niuma/data/media-files/" "$NAS_DEST/media-files/"

# 2) 轨迹压缩块（只增不删）
rsync -a --partial --timeout=120 -e "$SSH_CMD" \
  "$VPS_USER@$VPS_HOST:/srv/niuma/data/track-files/" "$NAS_DEST/track-files/"

# 3) VPS 每日 SQLite 一致性 DB 快照（只增不删，NAS 端自然形成长期历史库）
rsync -a --partial --timeout=60 -e "$SSH_CMD" \
  --include='app-*.db' --exclude='*' \
  "$VPS_USER@$VPS_HOST:/srv/niuma/backups/" "$NAS_DEST/db/"

# 记录本次成功心跳
date -Is > "$NAS_DEST/LAST_BACKUP_OK.txt"
echo "[$(date '+%F %T')] [nas-pull] 完成。媒体目录大小：$(du -sh "$NAS_DEST/media-files" 2>/dev/null | awk '{print $1}' || echo '?')"
