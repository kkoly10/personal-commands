#!/bin/sh
# Install only on the new disposable worker, after bootstrap and private SCP.
set -eu
test "$(id -u)" = 0
test "${1:-}" != ''
relay_host="$1"
case "$relay_host" in *[!a-z0-9.-]*) exit 2;; esac
install -m 600 -o pc-browser -g pc-browser /tmp/connection.private.json /var/lib/personal-commands-browser/device/connection.json
install -m 600 -o pc-browser -g pc-browser /tmp/relay.private.json /var/lib/personal-commands-browser/relay.json
rm /tmp/connection.private.json /tmp/relay.private.json
cat > /etc/systemd/system/pc-browser-relay.service <<'UNIT'
[Unit]
Description=Personal Commands development browser media relay
After=network-online.target
Wants=network-online.target
[Service]
User=pc-browser
Group=pc-browser
WorkingDirectory=/opt/personal-commands-browser
Environment=PC_BROWSER_RELAY_CONFIG=/var/lib/personal-commands-browser/relay.json
ExecStart=/usr/local/bin/node cloud/browser/run-relay.mjs
Restart=on-failure
RestartSec=3
MemoryMax=256M
TasksMax=64
TimeoutStopSec=15
[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/pc-browser-worker.service <<UNIT
[Unit]
Description=Personal Commands development browser-only worker
After=network-online.target pc-browser-relay.service
Wants=network-online.target
StartLimitIntervalSec=90
StartLimitBurst=6
[Service]
User=pc-browser
Group=pc-browser
WorkingDirectory=/opt/personal-commands-browser/agent
Environment=AGENT_STATE_DIR=/var/lib/personal-commands-browser/runtime
Environment=ACCESS_SCOPE=custom
Environment=ALLOWED_ROOTS=/var/lib/personal-commands-browser/uploads
Environment=AGENT_MODE=full
Environment=POLICY_PROFILE=developer
Environment=ENABLE_BROWSER_CONTROL=true
Environment=PC_BROWSER_CONNECTION_FILE=/var/lib/personal-commands-browser/device/connection.json
Environment=PC_BROWSER_RELAY_URL=wss://${relay_host}/browser/v1/media
ExecStart=/usr/local/bin/node scripts/browser-worker.mjs
Restart=on-failure
RestartSec=3
MemoryMax=1400M
TasksMax=512
TimeoutStopSec=30
[Install]
WantedBy=multi-user.target
UNIT
export DEBIAN_FRONTEND=noninteractive
apt-get install -y -qq caddy
cat > /etc/caddy/Caddyfile <<CADDY
${relay_host} {
 handle /browser/v1/media {
  reverse_proxy 127.0.0.1:9081
 }
 handle /healthz {
  reverse_proxy 127.0.0.1:9081
 }
 respond 404
}
CADDY
caddy validate --config /etc/caddy/Caddyfile
caddy fmt --overwrite /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable --now pc-browser-relay.service
systemctl reload caddy
systemctl enable --now pc-browser-worker.service
systemctl is-active pc-browser-relay.service pc-browser-worker.service caddy.service
