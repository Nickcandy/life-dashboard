#!/usr/bin/env bash
# Install a LaunchAgent that runs backup/pull.sh every day at 10:00
# (if the Mac is asleep then, launchd runs it after wake).
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HOME/Library/Application Support/life-dashboard/pull.sh"
mkdir -p "$(dirname "$SCRIPT")"
cp "$DIR/pull.sh" "$SCRIPT"; chmod +x "$SCRIPT"
cp "$DIR/../invest_sync.py" "$DIR/../notes_sync.py" "$(dirname "$SCRIPT")/"
mkdir -p "$(dirname "$SCRIPT")/cards" && cp "$DIR/../cards/sync_notes.py" "$(dirname "$SCRIPT")/cards/"
AGENT="$HOME/Library/LaunchAgents/local.lifedashboard.backup.plist"
cat > "$AGENT" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>local.lifedashboard.backup</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$SCRIPT</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>10</integer><key>Minute</key><integer>0</integer></dict>
  <key>RunAtLoad</key><true/>
  <key>StandardErrorPath</key><string>/tmp/life-dashboard-backup.err</string>
</dict></plist>
PLIST
launchctl bootout "gui/$(id -u)/local.lifedashboard.backup" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$AGENT"
echo "已安装：每天 10:00 把服务器备份同步到 ~/Documents/life-dashboard-backups，并把投资持仓同步到笔记库"
echo "卸载：launchctl bootout gui/\$(id -u)/local.lifedashboard.backup; rm \"$AGENT\""
