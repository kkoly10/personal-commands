#!/bin/sh
set -eu
: "${PC_OPENAI_TUNNEL_KEY:?Tunnel runtime credential is not configured}"
: "${PC_OPENAI_TUNNEL_ID:?Tunnel ID is not configured}"
: "${PC_OWNER_TOKEN:?Connection credential is not configured}"
: "${PC_PUBLIC_URL:?Connection URL is not configured}"
printf '{"event":"connector_start","runtime":"0.0.16","instance":"%s","backend":"shared-cloud"}\n' "${HOSTNAME:-unknown}"
# Only connector transport credentials reach the official runtime binary.
# Rental database and provisioning credentials are not part of its environment.
exec env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/tmp \
 SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt \
 CONTROL_PLANE_BASE_URL=https://api.openai.com \
 CONTROL_PLANE_API_KEY="$PC_OPENAI_TUNNEL_KEY" \
 CONTROL_PLANE_TUNNEL_ID="$PC_OPENAI_TUNNEL_ID" \
 MCP_SERVER_URL="$PC_PUBLIC_URL/mcp" \
 PERSONAL_COMMANDS_MCP_AUTH="Bearer $PC_OWNER_TOKEN" \
 MCP_EXTRA_HEADERS='Authorization: env:PERSONAL_COMMANDS_MCP_AUTH' \
 MCP_DISCOVERY_EXTRA_HEADERS='Authorization: env:PERSONAL_COMMANDS_MCP_AUTH' \
 TUNNEL_CLIENT_CODEX_APP_SERVER_CMD=/bin/false \
 HEALTH_LISTEN_ADDR=127.0.0.1:8080 HEALTH_URL_FILE=/tmp/relay-health.url \
 LOG_HTTP_RAW_UNSAFE=false ALLOW_REMOTE_UI=false LOG_LEVEL=warn LOG_FORMAT=json \
 /usr/local/bin/tunnel-client-runtime run
