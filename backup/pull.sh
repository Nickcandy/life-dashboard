#!/usr/bin/env bash
# Copy the server's daily database snapshots to this Mac (run daily by launchd).
# Usage: backup/pull.sh [user@host]   — defaults below can be overridden by env.
set -euo pipefail
HOST="${1:-${LIFE_HOST:-lnx@23.100.105.54}}"
KEY="${LIFE_KEY:-$HOME/.ssh/life_dashboard}"
DEST="${LIFE_BACKUP_DIR:-$HOME/Documents/life-dashboard-backups}"
mkdir -p "$DEST"
rsync -a --timeout=60 -e "ssh -i $KEY -o BatchMode=yes -o ConnectTimeout=20" \
  "$HOST:/opt/life-dashboard/backups/daily/" "$DEST/"
# keep ~6 months locally
find "$DEST" -name 'life-*.db.gz' -mtime +180 -delete
latest=$(ls -1 "$DEST"/life-*.db.gz 2>/dev/null | tail -1)
echo "$(date '+%F %T') ok, latest: ${latest##*/}" | tee -a "$DEST/pull.log"
# 投资：工作台 ⇄ 笔记库 (myMD/03-投资) 同步；失败不影响备份
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ -f "$HERE/invest_sync.py" ]; then
  /usr/bin/python3 "$HERE/invest_sync.py" sync >>"$DEST/pull.log" 2>&1 || echo "$(date '+%F %T') invest sync failed" >>"$DEST/pull.log"
fi
# 笔记库全文 → 工作台（助理搜索用；只传改过的）
if [ -f "$HERE/notes_sync.py" ]; then
  /usr/bin/python3 "$HERE/notes_sync.py" >>"$DEST/pull.log" 2>&1 || echo "$(date '+%F %T') notes sync failed" >>"$DEST/pull.log"
fi
