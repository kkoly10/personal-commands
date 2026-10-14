#!/bin/zsh
set -euo pipefail
mkdir -p "$HOME/.komlan-agent"
touch "$HOME/.komlan-agent/KILL_SWITCH"
chmod 600 "$HOME/.komlan-agent/KILL_SWITCH"
echo "Kill switch ON. Side-effect tools are now blocked."
