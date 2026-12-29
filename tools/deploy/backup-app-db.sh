#!/usr/bin/env bash
# 每日完整备份（版本受控母本：tools/deploy/backup-app-db.sh → 服务器 /srv/niuma/bin/backup-app-db.sh）
# 覆盖全部不可重建资产：
#   1) SQLite 一致性快照 app.db（sqlite3 .backup 在线热备，绝不直接 cp WAL 文件）
#   2) 相册图片目录 media-files/、轨迹压缩块目录 track-files/（磁盘文件，不在 DB 内）
#   3) 解密密钥与签名密钥：.immich-crypto-key、.media-sign-secret、immich-config.json（存在才打）
# 产物：
#   /srv/niuma/backups/full/niuma-full-YYYYMMDD.tar.gz（完整包，保留 14 天）
#   /srv/niuma/backups/app-YYYYMMDD.db（单独 DB 快照，便于快速恢复，保留 14 天）
# 注意：本机磁盘备份只防误删/软件损坏，防 VPS 整机丢失需异地（NAS/本机）定期拉取（用户已拍板异地暂不做）。
set -euo pipefail

DATA=/srv/niuma/data
BK=/srv/niuma/backups
DB=$DATA/app.db
STAMP=$(date +%Y%m%d)
FULL_DIR=$BK/full
mkdir -p "$FULL_DIR"
chmod 700 "$BK" "$FULL_DIR"

WORK=$(mktemp -d "$BK/.backup-tmp-XXXXXXXX")
trap 'rm -rf "$WORK"' EXIT

[ -f "$DB" ] || { echo "[$(date '+%F %T')] ERROR: 数据库不存在 $DB" >&2; exit 1; }

# 1) 一致性 DB 快照
sqlite3 "$DB" ".backup '$WORK/app.db'"
cp "$WORK/app.db" "$BK/app-$STAMP.db.tmp"
chmod 600 "$BK/app-$STAMP.db.tmp"
mv -f "$BK/app-$STAMP.db.tmp" "$BK/app-$STAMP.db"
chmod 600 "$BK/app-$STAMP.db"

# 2) 媒体与轨迹文件目录（保持结构）
if [ -d "$DATA/media-files" ]; then cp -a "$DATA/media-files" "$WORK/media-files"; fi
if [ -d "$DATA/track-files" ]; then cp -a "$DATA/track-files" "$WORK/track-files"; fi

# 3) 密钥与 Immich 配置（600 权限）
for f in .immich-crypto-key .media-sign-secret immich-config.json; do
  if [ -f "$DATA/$f" ]; then cp -p "$DATA/$f" "$WORK/$f"; chmod 600 "$WORK/$f"; fi
done

# 元信息清单（供恢复核对）
{
  echo "backedUpAt=$(date -Is)"
  echo "currentRelease=$(readlink -f /srv/niuma/current || true)"
  echo "gitSha=$(git --git-dir=/srv/niuma/git/russia-map.git rev-parse main 2>/dev/null || true)"
  echo "appDbBytes=$(stat -c %s "$WORK/app.db")"
} > "$WORK/BACKUP-INFO.txt"
chmod 600 "$WORK/BACKUP-INFO.txt"

DEST="$FULL_DIR/niuma-full-$STAMP.tar.gz"
tar -czf "$DEST.tmp" -C "$WORK" .
chmod 600 "$DEST.tmp"
mv -f "$DEST.tmp" "$DEST"

# 保留 14 天
find "$BK" -maxdepth 1 -name 'app-*.db' -mtime +14 -delete
find "$FULL_DIR" -maxdepth 1 -name 'niuma-full-*.tar.gz' -mtime +14 -delete

echo "[$(date '+%F %T')] full backup ok: $DEST ($(stat -c %s "$DEST") bytes) + $BK/app-$STAMP.db"
