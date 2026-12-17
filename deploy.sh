#!/usr/bin/env bash
# Deploy code files to the server, keeping all server-side data.
# Usage: ./deploy.sh user@23.100.105.54 [-i ~/.ssh/key]
set -euo pipefail
TARGET="${1:?usage: ./deploy.sh user@host [ssh options]}"; shift
SSH_OPTS=("$@")
REMOTE=/opt/life-dashboard
STAMP=$(date +%Y%m%d-%H%M%S)
cd "$(dirname "$0")"

FILES=(server.py store.py ai.py wechat.py backup.py invest.py notes.py assistant.py static/app.html static/practice.js static/guitar.js static/invest.js static/year.js static/games.js static/ask.js static/manifest.json)

echo "==> 备份服务器代码和数据到 $REMOTE/backups/$STAMP"
ssh "${SSH_OPTS[@]}" "$TARGET" "set -e; cd $REMOTE; sudo mkdir -p backups/$STAMP/static;
  for f in server.py static/manifest.json checklist-state.json quick-notes.json calendar-data.json; do [ -e \$f ] && sudo cp -a \$f backups/$STAMP/\$f || true; done;
  [ -d data ] && sudo cp -a data backups/$STAMP/data || true; echo ok"

echo "==> 上传 ${FILES[*]}"
TMP=/tmp/life-dashboard-deploy-$STAMP
ssh "${SSH_OPTS[@]}" "$TARGET" "mkdir -p $TMP/static"
for f in "${FILES[@]}"; do scp -q "${SSH_OPTS[@]}" "$f" "$TARGET:$TMP/$f"; done
ssh "${SSH_OPTS[@]}" "$TARGET" "set -e; owner=\$(stat -c %u:%g $REMOTE/server.py);
  for f in ${FILES[*]}; do sudo install -o \${owner%:*} -g \${owner#*:} -m 644 $TMP/\$f $REMOTE/\$f; done; rm -rf $TMP"

echo "==> 重启服务"
ssh "${SSH_OPTS[@]}" "$TARGET" "sudo systemctl restart life-dashboard && sleep 2 && systemctl is-active life-dashboard && echo \"health HTTP \$(curl -s -o /dev/null -w '%{http_code}' localhost:8787/health)\" && sudo journalctl -u life-dashboard -n 15 --no-pager"
echo "==> 完成。回滚：把 $REMOTE/backups/$STAMP 里的文件拷回去，删除 store.py 和 static/app.html 后重启。"
