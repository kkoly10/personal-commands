#!/bin/zsh
set -euo pipefail

SERVICE="personal-commands-openai-tunnel"
ACCOUNT="$USER"

print "Store a NEW OpenAI runtime API key for Secure MCP Tunnel."
print "Do not use any key that has been pasted into chat, logs, or source control."
read -r -s "KEY?Paste new key (input hidden): "
print
[[ -n "$KEY" ]] || { print -u2 "No key provided."; exit 1; }

/usr/bin/security add-generic-password -U -a "$ACCOUNT" -s "$SERVICE" -w "$KEY" >/dev/null
KEY=""
unset KEY

print "Stored tunnel runtime key in macOS Keychain service: $SERVICE"
