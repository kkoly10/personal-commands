#!/bin/sh
# Disposable development host. Execute as root on the approved Ubuntu VM only.
# Chromium runs as pc-browser; its sandbox remains enabled. No provider/owner key.
set -eu
test "$(id -u)" = 0
test "$(uname -m)" = x86_64
. /etc/os-release
test "$ID" = ubuntu
test "$VERSION_ID" = 24.04
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg xz-utils fonts-noto-cjk fonts-noto-color-emoji
curl -fsS https://dl.google.com/linux/linux_signing_key.pub -o /tmp/pc-google-key.asc
gpg --show-keys --with-colons /tmp/pc-google-key.asc | grep -q 'EB4C1BFD4F042F6DDDCCEC917721F63BD38B4796'
gpg --dearmor --yes -o /usr/share/keyrings/pc-google.gpg /tmp/pc-google-key.asc
printf '%s\n' 'deb [arch=amd64 signed-by=/usr/share/keyrings/pc-google.gpg] https://dl.google.com/linux/chrome/deb/ stable main' > /etc/apt/sources.list.d/pc-google-chrome.list
apt-get update -qq
apt-get install -y -qq google-chrome-stable
node_version=24.15.0
node_archive="node-v${node_version}-linux-x64.tar.xz"
mkdir -p /tmp/pc-node
cd /tmp/pc-node
curl -fsS "https://nodejs.org/dist/v${node_version}/${node_archive}" -o "$node_archive"
curl -fsS "https://nodejs.org/dist/v${node_version}/SHASUMS256.txt" -o SHASUMS256.txt
grep " ${node_archive}\$" SHASUMS256.txt | sha256sum -c -
tar -xJf "$node_archive" -C /opt
ln -sf "/opt/node-v${node_version}-linux-x64/bin/node" /usr/local/bin/node
ln -sf "/opt/node-v${node_version}-linux-x64/bin/npm" /usr/local/bin/npm
id pc-browser >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/personal-commands-browser --shell /usr/sbin/nologin pc-browser
install -d -m 700 -o pc-browser -g pc-browser /var/lib/personal-commands-browser/runtime /var/lib/personal-commands-browser/device /var/lib/personal-commands-browser/uploads
install -d -m 755 -o pc-browser -g pc-browser /opt/personal-commands-browser
node --version
google-chrome --version
dpkg-query -W google-chrome-stable
