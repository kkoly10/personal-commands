#!/bin/sh
# Stage an isolated, disabled, loopback-only MeshCentral service on the existing
# browser Droplet. This deliberately does not alter Caddy or start the service.
set -eu

if test "$#" -ne 1; then echo 'Usage: stage-host.sh <remote-dns-hostname>' >&2; exit 2; fi
if test "$(id -u)" -ne 0; then echo 'Run as root on the intended Linux host.' >&2; exit 2; fi
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
node_bin=$(command -v node)
npm_bin=$(command -v npm)
node "$source_dir/render-config.mjs" "$1" stage config >/dev/null
node_major=$(node -p 'Number(process.versions.node.split(".")[0])')
if test "$node_major" -lt 20; then echo 'MeshCentral 1.3.1 requires Node 20 or newer.' >&2; exit 2; fi
if test -e /etc/systemd/system/pc-meshcentral.service || test -e /opt/personal-commands-meshcentral/current; then
  echo 'An existing Personal Commands MeshCentral stage is present; refusing overwrite.' >&2
  exit 2
fi
if ! systemctl is-active --quiet pc-browser-worker.service || ! systemctl is-active --quiet pc-browser-relay.service || ! systemctl is-active --quiet caddy.service; then
  echo 'The existing browser/relay/Caddy stack must be healthy before staging.' >&2
  exit 2
fi
if ss -ltn '( sport = :8451 )' | sed -n '2p' | grep -q .; then
  echo 'Loopback port 8451 is occupied; refusing to conflict.' >&2
  exit 2
fi

base=/opt/personal-commands-meshcentral
state=/var/lib/personal-commands-meshcentral
lock_prefix=$(sha256sum "$source_dir/package-lock.json" | cut -c1-12)
release="$base/releases/1.3.1-$lock_prefix"
if test -e "$release"; then echo 'Pinned release directory already exists; refusing overwrite.' >&2; exit 2; fi

id pc-meshcentral >/dev/null 2>&1 || useradd --system --create-home --home-dir "$state" --shell /usr/sbin/nologin pc-meshcentral
install -d -m 755 -o root -g root "$base" "$base/releases"
install -d -m 700 -o pc-meshcentral -g pc-meshcentral "$state" "$state/data" "$state/files" "$state/backups"
staging=$(mktemp -d "$base/.staging-1.3.1-XXXXXX")
install -m 644 -o pc-meshcentral -g pc-meshcentral "$source_dir/package.json" "$staging/package.json"
install -m 644 -o pc-meshcentral -g pc-meshcentral "$source_dir/package-lock.json" "$staging/package-lock.json"
chown pc-meshcentral:pc-meshcentral "$staging"
runuser -u pc-meshcentral -- sh -c 'cd "$1" && "$2" ci --omit=dev --ignore-scripts --no-audit --no-fund' sh "$staging" "$npm_bin"
if test "$(node -p "require('$staging/node_modules/meshcentral/package.json').version")" != 1.3.1; then
  echo 'Pinned MeshCentral version mismatch; staged files retained for inspection.' >&2
  exit 1
fi
chown -R root:root "$staging"
chmod -R go-w "$staging"
mv "$staging" "$release"
ln -s "$release" "$base/current"
node "$source_dir/render-config.mjs" "$1" stage config > "$state/data/config.json"
chown pc-meshcentral:pc-meshcentral "$state/data/config.json"
chmod 600 "$state/data/config.json"
cat > /etc/systemd/system/pc-meshcentral.service <<UNIT
[Unit]
Description=Personal Commands isolated MeshCentral research service
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=90
StartLimitBurst=3
[Service]
User=pc-meshcentral
Group=pc-meshcentral
WorkingDirectory=$release
ExecStart=$node_bin $release/node_modules/meshcentral --datapath $state/data --filespath $state/files
Restart=on-failure
RestartSec=5
MemoryHigh=384M
MemoryMax=512M
TasksMax=128
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict
ReadWritePaths=$state
UMask=0077
TimeoutStopSec=30
[Install]
WantedBy=multi-user.target
UNIT
chmod 644 /etc/systemd/system/pc-meshcentral.service
systemctl daemon-reload
systemctl disable pc-meshcentral.service >/dev/null 2>&1 || true
echo "Staged MeshCentral 1.3.1 at $release. Service remains disabled and stopped; Caddy is unchanged."
