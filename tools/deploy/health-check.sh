#!/usr/bin/env bash
# 生产健康检查（版本受控母本：tools/deploy/health-check.sh → 服务器 /srv/niuma/bin/health-check.sh）
# 口径（P0 起）：只检查 Node 后端与前端发布一致性，彻底退出旧 PHP /api/index.php 门禁。
# 腾讯云监控告警可直接用外部 HTTP 可用性监控探测：https://julyyunna.art/api/v1/health （HTTP 200 且含 "ok":true）
BASE=/srv/niuma
GITDIR=$BASE/git/russia-map.git
expect=$(git --git-dir="$GITDIR" rev-parse main 2>/dev/null || echo missing)
live=$(curl -s --max-time 5 https://julyyunna.art/version.json | grep -o '"sha":"[a-f0-9]*"' | cut -d'"' -f4 || true)
health_local=$(curl -s --max-time 5 http://127.0.0.1:8787/api/v1/health || true)
v1_pub=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 'https://julyyunna.art/api/v1/health' || echo 000)
ts=$(date '+%F %T')

ok=1
[ -n "$live" ] && [ "$expect" = "$live" ] || ok=0
echo "$health_local" | grep -q '"ok":true' || ok=0
[ "$v1_pub" = "200" ] || ok=0

if [ "$ok" = "1" ]; then
  echo "[$ts] OK sha=${live:0:7} node_local=ok v1_pub=$v1_pub" >> /var/log/niuma-health.log
  rm -f /srv/niuma/.health-alert
else
  echo "[$ts] FAIL live=${live:0:7} expect=${expect:0:7} node_local=$health_local v1_pub=$v1_pub" >> /var/log/niuma-health.log
  echo "线上 sha=$live 期望=$expect node_local=$health_local v1_pub=$v1_pub 时间=$ts" > /srv/niuma/.health-alert
  chmod 600 /srv/niuma/.health-alert || true
fi
if [ -f /var/log/niuma-health.log ] && [ "$(wc -l < /var/log/niuma-health.log)" -gt 5000 ]; then
  tail -n 2000 /var/log/niuma-health.log > /var/log/niuma-health.log.tmp && mv /var/log/niuma-health.log.tmp /var/log/niuma-health.log
fi
exit 0
