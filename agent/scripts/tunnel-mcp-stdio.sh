#!/bin/zsh
set -euo pipefail

ROOT="${0:A:h:h}"
cd "$ROOT"

# The tunnel control-plane credential must never enter the MCP child process.
unset CONTROL_PLANE_API_KEY OPENAI_API_KEY OPENAI_ADMIN_KEY

NODE="$(command -v node)"
exec "$NODE" apps/mcp-stdio/src/index.mjs
