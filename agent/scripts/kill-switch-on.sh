#!/bin/zsh
set -euo pipefail
# Obsolete manual filesystem toggle: leave installed owner state untouched.
# Only the local first-party Personal Commands Control UI should activate or
# release the emergency stop. This script is intentionally non-mutating.
print -u2 "Open Personal Commands.app on this Mac and choose Stop AI, automation and remote tools."
exit 2
