#!/bin/zsh
set -euo pipefail

SERVICE="personal-commands-openai-tunnel"
ACCOUNT="$USER"

print "Store a NEW OpenAI runtime API key for Secure MCP Tunnel."
print "Do not use any key that has been pasted into chat, logs, or source control."
read -r -s "KEY?Paste new key (input hidden): "
print
[[ -n "$KEY" ]] || { print -u2 "No key provided."; exit 1; }

print -rn -- "$KEY" | /usr/bin/swift "${0:A:h}/store-tunnel-key.swift" >/dev/null
KEY=""
unset KEY

print "Stored tunnel runtime key in macOS Keychain service: $SERVICE"
