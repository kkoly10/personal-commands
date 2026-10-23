#!/bin/zsh
set -euo pipefail
ROOT="${0:A:h:h}"
STATE="$HOME/.komlan-agent"
unset OPENAI_ADMIN_KEY OPENAI_API_KEY TUNNEL_CLIENT_CONFIG TUNNEL_CLIENT_PROFILE TUNNEL_CLIENT_PROFILE_FILE TUNNEL_CLIENT_PROFILE_DIR
unset CONTROL_PLANE_EXTRA_HEADERS CONTROL_PLANE_URL_PATH CONTROL_PLANE_HTTP_PROXY HTTP_PROXY HTTPS_PROXY ALL_PROXY MCP_COMMAND
export CONTROL_PLANE_BASE_URL=https://api.openai.com LOG_HTTP_RAW_UNSAFE=false ALLOW_REMOTE_UI=false
export TUNNEL_CLIENT_CODEX_APP_SERVER_CMD=/usr/bin/false LOG_LEVEL=warn LOG_FORMAT=json
export CONTROL_PLANE_API_KEY="$(/usr/bin/security find-generic-password -s personal-commands-openai-tunnel -a "$USER" -w 2>/dev/null)"
export CONTROL_PLANE_TUNNEL_ID="$(<"$STATE/openai-tunnel-id")"
export MCP_SERVER_URL="$(node -e 'const fs=require("fs"),os=require("os");const c=JSON.parse(fs.readFileSync(os.homedir()+"/.komlan-agent/devices/cloud/owner.json"));if(new URL(c.url).protocol!=="https:")process.exit(1);process.stdout.write(c.url+"/mcp")')"
export PERSONAL_COMMANDS_MCP_AUTH="Bearer $(node -e 'const fs=require("fs"),os=require("os");process.stdout.write(JSON.parse(fs.readFileSync(os.homedir()+"/.komlan-agent/devices/cloud/owner.json")).token)')"
export MCP_EXTRA_HEADERS='Authorization: env:PERSONAL_COMMANDS_MCP_AUTH'
export MCP_DISCOVERY_EXTRA_HEADERS='Authorization: env:PERSONAL_COMMANDS_MCP_AUTH'
export HEALTH_LISTEN_ADDR=127.0.0.1:0 HEALTH_URL_FILE="$STATE/openai-tunnel-health.url"
umask 077
exec /usr/bin/python3 "$ROOT/scripts/tunnel-single-instance.py" "$CONTROL_PLANE_TUNNEL_ID" "$(command -v tunnel-client)" "${1:-run}"
