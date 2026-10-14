#!/bin/zsh
set -euo pipefail
ROOT="${0:A:h:h}"
cd "$ROOT"
[[ -f .env ]] || { echo "Missing .env. Run bootstrap-macos.sh first." >&2; exit 1; }
NODE=$(command -v node)
LABEL="com.komlan.computer-agent"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/.komlan-agent"
cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE</string><string>$ROOT/apps/mcp-http/src/index.mjs</string></array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$HOME/.komlan-agent/mcp.stdout.log</string>
  <key>StandardErrorPath</key><string>$HOME/.komlan-agent/mcp.stderr.log</string>
  <key>ProcessType</key><string>Interactive</string>
</dict></plist>
PLIST
chmod 600 "$PLIST"
launchctl bootout "gui/$UID/$LABEL" >/dev/null 2>&1 || true
launchctl bootstrap "gui/$UID" "$PLIST"
launchctl kickstart -k "gui/$UID/$LABEL"
echo "Installed and started $LABEL"
echo "Logs: $HOME/.komlan-agent/mcp.stdout.log and mcp.stderr.log"
