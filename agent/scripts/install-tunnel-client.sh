#!/bin/zsh
set -euo pipefail

if command -v tunnel-client >/dev/null 2>&1; then
  tunnel-client --version
  exit 0
fi

command -v brew >/dev/null 2>&1 || {
  print -u2 "Homebrew is required for the supported macOS tunnel-client installation path."
  exit 1
}

brew install openai/tools/tunnel-client
tunnel-client --version
