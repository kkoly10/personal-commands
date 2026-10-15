#!/bin/zsh
set -euo pipefail

ROOT="${0:A:h:h}"
cd "$ROOT"

# The tunnel control-plane credential must never enter the MCP proxy process.
unset CONTROL_PLANE_API_KEY OPENAI_API_KEY OPENAI_ADMIN_KEY
for key in ${(k)parameters}; do
  case "$key" in
    CONTROL_PLANE_*|OPENAI_*|CLOUDFLARED_*|MCP_EXTRA_HEADERS|MCP_DISCOVERY_EXTRA_HEADERS) unset "$key" ;;
  esac
done

# Proxy tunnel stdio to the already-installed loopback MCP service. This keeps
# Screen Recording/Accessibility actions in the macOS process context that owns
# those permissions instead of creating a second privileged AgentRuntime.
NODE="$(command -v node)"
exec "$NODE" scripts/mcp-loopback-proxy.mjs
