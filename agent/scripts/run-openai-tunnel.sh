#!/bin/zsh
set -euo pipefail

ROOT="${0:A:h:h}"
# Do not inherit admin credentials or alternate configuration into the daemon.
unset OPENAI_ADMIN_KEY OPENAI_API_KEY TUNNEL_CLIENT_CONFIG TUNNEL_CLIENT_PROFILE TUNNEL_CLIENT_PROFILE_FILE TUNNEL_CLIENT_PROFILE_DIR
unset CONTROL_PLANE_EXTRA_HEADERS CONTROL_PLANE_URL_PATH CONTROL_PLANE_HTTP_PROXY HTTP_PROXY HTTPS_PROXY ALL_PROXY
unset MCP_SERVER_URL MCP_EXTRA_HEADERS MCP_DISCOVERY_EXTRA_HEADERS CLOUDFLARED_TUNNEL_TOKEN CLOUDFLARED_MANAGED
export CONTROL_PLANE_BASE_URL="https://api.openai.com"
export LOG_HTTP_RAW_UNSAFE=false ALLOW_REMOTE_UI=false
# This headless transport does not need the optional Codex assistant bridge.
# v0.0.16 otherwise auto-starts it with the complete runtime environment.
unset TUNNEL_CLIENT_CODEX_APP_SERVER_COMMAND TUNNEL_CLIENT_CODEX_APP_SERVER_ARGS
export TUNNEL_CLIENT_CODEX_APP_SERVER_CMD=/usr/bin/false
export LOG_LEVEL=warn LOG_FORMAT=json
STATE="$HOME/.komlan-agent"
TUNNEL_KEY_SERVICE="personal-commands-openai-tunnel"
MCP_KEY_SERVICE="komlan-computer-agent-mcp"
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

CONTROL_PLANE_API_KEY="$(/usr/bin/security find-generic-password -s "$TUNNEL_KEY_SERVICE" -a "$ACCOUNT" -w 2>/dev/null)" || {
  print -u2 "Tunnel runtime key is unavailable in Keychain."
  exit 1
}
LOCAL_MCP_TOKEN="$(/usr/bin/security find-generic-password -s "$MCP_KEY_SERVICE" -a "$ACCOUNT" -w 2>/dev/null)" || {
  print -u2 "Personal Commands loopback MCP token is unavailable in Keychain."
  exit 1
}
[[ -n "$CONTROL_PLANE_API_KEY" && -n "$LOCAL_MCP_TOKEN" ]] || {
  print -u2 "Required Keychain credentials are empty."
  exit 1
}

CONTROL_PLANE_TUNNEL_ID="$(<"$TUNNEL_ID_FILE")"

# Use tunnel-client's native Streamable HTTP binding so all computer actions
# execute inside the already-installed LaunchAgent process that owns macOS
# Accessibility and Screen Recording permissions.
MCP_SERVER_URL="http://127.0.0.1:8790/mcp"
PERSONAL_COMMANDS_MCP_AUTH="Bearer $LOCAL_MCP_TOKEN"
MCP_EXTRA_HEADERS="Authorization: env:PERSONAL_COMMANDS_MCP_AUTH"
MCP_DISCOVERY_EXTRA_HEADERS="Authorization: env:PERSONAL_COMMANDS_MCP_AUTH"
HEALTH_LISTEN_ADDR="127.0.0.1:0"

unset MCP_COMMAND OPENAI_API_KEY OPENAI_ADMIN_KEY LOCAL_MCP_TOKEN
export CONTROL_PLANE_API_KEY CONTROL_PLANE_TUNNEL_ID MCP_SERVER_URL
export PERSONAL_COMMANDS_MCP_AUTH MCP_EXTRA_HEADERS MCP_DISCOVERY_EXTRA_HEADERS
export HEALTH_LISTEN_ADDR HEALTH_URL_FILE
export LOG_HTTP_RAW_UNSAFE=false

umask 077

# tunnel-client makes the only Internet-facing connection. The MCP server
# remains bound to 127.0.0.1 and is never exposed as an inbound listener.
exec /usr/bin/python3 "$ROOT/scripts/tunnel-single-instance.py" "$CONTROL_PLANE_TUNNEL_ID" "$(command -v tunnel-client)" "${1:-run}"
