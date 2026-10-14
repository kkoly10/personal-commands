#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE"
cat komlan-computer-agent-personal-v0.4.zip.b64.part-* > komlan-computer-agent-personal-v0.4.zip.b64
base64 --decode komlan-computer-agent-personal-v0.4.zip.b64 > komlan-computer-agent-personal-v0.4.zip 2>/dev/null || base64 -D komlan-computer-agent-personal-v0.4.zip.b64 > komlan-computer-agent-personal-v0.4.zip
ACTUAL="$(shasum -a 256 komlan-computer-agent-personal-v0.4.zip | awk '{print $1}')"
EXPECTED="c68c0f3287b63a3ee1a281ea9e2fb232a2bfe712ea511c811460d333c50d9530"
if [[ "$ACTUAL" != "$EXPECTED" ]]; then
  echo "Checksum mismatch: $ACTUAL" >&2
  exit 1
fi
rm -rf reconstructed-v0.4
mkdir reconstructed-v0.4
unzip -q komlan-computer-agent-personal-v0.4.zip -d reconstructed-v0.4
echo "Reconstructed and verified at: $HERE/reconstructed-v0.4"
