#!/usr/bin/env bash
# Build LifeBar.app into ~/Applications and start it at login.
set -euo pipefail
cd "$(dirname "$0")"
APP="$HOME/Applications/LifeBar.app"
mkdir -p "$APP/Contents/MacOS"
swiftc -O -o "$APP/Contents/MacOS/LifeBar" LifeBar.swift
cat > "$APP/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>LifeBar</string>
  <key>CFBundleIdentifier</key><string>local.lifebar</string>
  <key>CFBundleExecutable</key><string>LifeBar</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSUIElement</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoads</key><true/></dict>
</dict></plist>
PLIST
codesign --force --sign - "$APP" >/dev/null 2>&1 || true

AGENT="$HOME/Library/LaunchAgents/local.lifebar.plist"
cat > "$AGENT" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>local.lifebar</string>
  <key>ProgramArguments</key><array><string>$APP/Contents/MacOS/LifeBar</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
</dict></plist>
PLIST
launchctl bootout "gui/$(id -u)/local.lifebar" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$AGENT"
echo "LifeBar 已安装并启动：$APP（开机自动运行）"
echo "卸载：launchctl bootout gui/\$(id -u)/local.lifebar; rm -rf \"$APP\" \"$AGENT\""
