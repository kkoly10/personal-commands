#!/bin/zsh
set -euo pipefail
ROOT="${0:A:h:h}"
cd "$ROOT"
if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This bootstrap script is for macOS." >&2
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20+ is required." >&2
  exit 1
fi
MAJOR=$(node -p 'Number(process.versions.node.split(".")[0])')
if (( MAJOR < 20 )); then
  echo "Node.js 20+ is required; found $(node -v)." >&2
  exit 1
fi
if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "Created .env. Review ACCESS_SCOPE and capability flags before starting the server."
fi
if [[ -f package-lock.json ]]; then npm ci --ignore-scripts; else npm install --ignore-scripts; fi
node scripts/provision-mcp-auth.mjs
npm run build:native
npm test
npm run check
npm run self-test
mkdir -p "$HOME/.komlan-agent"
chmod 700 "$HOME/.komlan-agent"
echo
printf '%s\n' "Bootstrap complete." "1) Review $ROOT/.env (ACCESS_SCOPE=home is the recommended personal default)." "2) Grant Screen Recording/Accessibility/Automation permissions for enabled capabilities." "3) Run: npm run mcp:http"
