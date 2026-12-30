#!/usr/bin/env bash
# 每日完整备份（版本受控母本：tools/deploy/backup-app-db.sh → 服务器 /srv/niuma/bin/backup-app-db.sh，由 post-receive 自动同步）
# 覆盖全部不可重建资产（N1/V2 照片库起改为硬链接每日快照，彻底消除「14 份全量 tar 把 VPS 磁盘撑满」风险）：
#   1) SQLite 一致性快照 app.db（sqlite3 .backup 在线热备，绝不直接 cp WAL 文件）——同时保留一份 /srv/niuma/backups/app-YYYYMMDD.db 便于快取
#   2) 照片目录 media-files/、轨迹压缩块目录 track-files/：用 cp -al 硬链接进每日快照目录（未变化文件 14 份快照只占总量的 1 份磁盘空间）
# 产物：
#   /srv/niuma/backups/snapshots/YYYYMMDD/   （app.db + media-files/ + track-files/ + BACKUP-INFO.txt，保留 14 天快照目录）
#   /srv/niuma/backups/app-YYYYMMDD.db       （单 DB 快照，保留 14 天）
# 说明：照片为 sha 内容寻址不可变文件，硬链接快照永不原地改写；删除旧日期快照目录只减少硬链接计数，不影响其它日期快照。
# 异地备份：由 NAS 主动定时拉取（tools/deploy/nas-pull-backup.sh，只增不删），VPS 本机脚本不做外网推送。
set -euo pipefail

DATA=/srv/niuma/data
BK=/srv/niuma/backups
DB=$DATA/app.db
STAMP=$(date +%Y%m%d)
SNAP_ROOT="$BK/snapshots"
SNAP="$SNAP_ROOT/$STAMP"
mkdir -p "$SNAP_ROOT" "$BK"
chmod 700 "$BK" "$SNAP_ROOT"

WORK=$(mktemp -d "$BK/.backup-tmp-XXXXXXXX")
trap 'rm -rf "$WORK"' EXIT

[ -f "$DB" ] || { echo "[$(date '+%F %T')] ERROR: 数据库不存在 $DB" >&2; exit 1; }

# 1) 一致性 DB 快照（先落临时目录再原子 mv）
sqlite3 "$DB" ".backup '$WORK/app.db'"
cp "$WORK/app.db" "$BK/app-$STAMP.db.tmp"
chmod 600 "$BK/app-$STAMP.db.tmp"
mv -f "$BK/app-$STAMP.db.tmp" "$BK/app-$STAMP.db"
chmod 600 "$BK/app-$STAMP.db"

# 2) 硬链接快照：rm 当天旧快照目录后重建 cp -al（硬链接共享 inode，不占额外数据块）
rm -rf "$SNAP"
mkdir -p "$SNAP"
chmod 700 "$SNAP"
cp "$WORK/app.db" "$SNAP/app.db"
if [ -d "$DATA/media-files" ]; then cp -al "$DATA/media-files" "$SNAP/media-files"; fi
if [ -d "$DATA/track-files" ]; then cp -al "$DATA/track-files" "$SNAP/track-files"; fi

{
  echo "backedUpAt=$(date -Is)"
  echo "currentRelease=$(readlink -f /srv/niuma/current || true)"
  echo "gitSha=$(git --git-dir=/srv/niuma/git/russia-map.git rev-parse main 2>/dev/null || true)"
  echo "appDbBytes=$(stat -c %s "$SNAP/app.db")"
} > "$SNAP/BACKUP-INFO.txt"
chmod 600 "$SNAP/app.db" "$SNAP/BACKUP-INFO.txt"

# 3) 保留 14 天快照目录与 14 天单 DB 快照；顺手清理旧版遗留的 tar.gz 全量包（超 14 天自然淘汰，新版不再产生 tar）
find "$SNAP_ROOT" -mindepth 1 -maxdepth 1 -type d -name '20*' -mtime +14 -exec rm -rf {} + 2>/dev/null || true
find "$BK" -maxdepth 1 -name 'app-*.db' -mtime +14 -delete 2>/dev/null || true
if [ -d "$BK/full" ]; then
  find "$BK/full" -maxdepth 1 -name 'niuma-full-*.tar.gz' -mtime +14 -delete 2>/dev/null || true
fi

echo "[$(date '+%F %T')] hardlink snapshot ok: $SNAP (db $(stat -c %s "$SNAP/app.db") bytes)"
