#!/bin/zsh
set -euo pipefail
LABEL="com.komlan.computer-agent"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
launchctl bootout "gui/$UID/$LABEL" >/dev/null 2>&1 || true
rm -f "$PLIST"
echo "Removed $LABEL LaunchAgent. Agent state/audit files were left intact in ~/.komlan-agent."
