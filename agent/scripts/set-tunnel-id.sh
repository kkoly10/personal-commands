#!/bin/zsh
set -euo pipefail

STATE="$HOME/.komlan-agent"
ID="${1:-}"
[[ "$ID" =~ '^tunnel_([a-z0-9]{32}|[a-z0-9]{4}_[a-z0-9]{32})$' ]] || {
  print -u2 "Usage: $0 tunnel_<id>"
  print -u2 "Pass the exact tunnel_id created in OpenAI Platform tunnel settings."
  exit 1
}

mkdir -p "$STATE"
chmod 700 "$STATE"
umask 077
printf '%s\n' "$ID" > "$STATE/openai-tunnel-id"
chmod 600 "$STATE/openai-tunnel-id"

print "Stored tunnel ID in protected local state."
