#!/bin/zsh
set -euo pipefail
# Retired experimental transport: never start a duplicate AgentRuntime or proxy.
# Production must use native HTTP to the already-permissioned LaunchAgent.
print -u2 "Experimental stdio tunnel binding is retired. Use scripts/run-openai-tunnel.sh with native MCP_SERVER_URL."
exit 64
