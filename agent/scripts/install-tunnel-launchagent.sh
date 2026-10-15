#!/bin/zsh
set -euo pipefail

ROOT="${0:A:h:h}"
STATE="$HOME/.komlan-agent"
LABEL="com.personalcommands.openai-tunnel"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
RUNNER="$ROOT/scripts/run-openai-tunnel.sh"

command -v tunnel-client >/dev/null 2>&1 || {
  print -u2 "Install tunnel-client first: zsh scripts/install-tunnel-client.sh"
  exit 1
}
[[ -f "$STATE/openai-tunnel-id" ]] || {
  print -u2 "Configure tunnel ID first."
  exit 1
}
/usr/bin/security find-generic-password -s "personal-commands-openai-tunnel" -a "$USER" -w >/dev/null 2>&1 || {
  print -u2 "Store a NEW tunnel runtime key first."
  exit 1
}

mkdir -p "$HOME/Library/LaunchAgents" "$STATE"
chmod 700 "$STATE"

/usr/bin/python3 - "$PLIST" "$RUNNER" "$STATE" <<'PY'
import os, plistlib, sys
plist, runner, state = sys.argv[1:]
data = {
    "Label": "com.personalcommands.openai-tunnel",
    "ProgramArguments": ["/bin/zsh", runner],
    "RunAtLoad": True,
    "KeepAlive": True,
    "ThrottleInterval": 10,
    "ProcessType": "Interactive",
    "StandardOutPath": state + "/tunnel.stdout.log",
    "StandardErrorPath": state + "/tunnel.stderr.log",
    "EnvironmentVariables": {
        "PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    }
}
with open(plist, "wb") as f:
    plistlib.dump(data, f)
os.chmod(plist, 0o600)
PY

launchctl bootout "gui/$UID/$LABEL" >/dev/null 2>&1 || true
sleep 0.5
for attempt in 1 2 3 4 5; do
  if launchctl bootstrap "gui/$UID" "$PLIST"; then break; fi
  if (( attempt == 5 )); then exit 1; fi
  sleep 0.5
done
# RunAtLoad already starts it. Killing it immediately introduces a restart delay.
/usr/bin/python3 - "$STATE/openai-tunnel-health.url" <<'PY'
import pathlib, sys, time, urllib.request
p = pathlib.Path(sys.argv[1])
for _ in range(120):
    try:
        base = p.read_text().strip()
        if not base.startswith("http://127.0.0.1:"):
            raise ValueError("Unexpected health address")
        with urllib.request.urlopen(base + "/readyz", timeout=1) as r:
            if r.status == 200:
                break
    except (OSError, ValueError):
        pass
    time.sleep(0.25)
else:
    sys.exit("Tunnel did not become ready; inspect protected logs locally.")
PY

print "Started $LABEL."
print "Health URL file will appear at: $STATE/openai-tunnel-health.url"
