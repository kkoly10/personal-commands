#!/bin/zsh
set -euo pipefail

ROOT="${0:A:h:h}"
STATE="$HOME/.komlan-agent"
SERVICE="personal-commands-openai-tunnel"
ACCOUNT="$USER"
TUNNEL_ID_FILE="$STATE/openai-tunnel-id"
HEALTH_URL_FILE="$STATE/openai-tunnel-health.url"

command -v tunnel-client >/dev/null 2>&1 || {
  print -u2 "tunnel-client is not installed. Run scripts/install-tunnel-client.sh."
  exit 1
}
[[ -f "$TUNNEL_ID_FILE" ]] || {
  print -u2 "Tunnel ID is not configured. Run scripts/set-tunnel-id.sh tunnel_<id>."
  exit 1
}

CONTROL_PLANE_API_KEY="$(/usr/bin/security find-generic-password -s "$SERVICE" -a "$ACCOUNT" -w 2>/dev/null)" || {
  print -u2 "Tunnel runtime key is unavailable in Keychain. Run scripts/store-tunnel-key.sh."
  exit 1
}
[[ -n "$CONTROL_PLANE_API_KEY" ]] || {
  print -u2 "Tunnel runtime key is empty."
  exit 1
}

CONTROL_PLANE_TUNNEL_ID="$(<"$TUNNEL_ID_FILE")"
MCP_COMMAND="$ROOT/scripts/tunnel-mcp-stdio.sh"
HEALTH_LISTEN_ADDR="127.0.0.1:0"

export CONTROL_PLANE_API_KEY CONTROL_PLANE_TUNNEL_ID MCP_COMMAND HEALTH_LISTEN_ADDR HEALTH_URL_FILE
umask 077
rm -f "$HEALTH_URL_FILE"

# Outbound-only HTTPS control-plane connection. No inbound Mac port is opened.
exec tunnel-client run
