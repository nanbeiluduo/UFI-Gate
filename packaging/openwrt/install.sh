#!/bin/sh
# Run from the extracted offline bundle. Leave all prior data intact.
set -eu
cd "$(dirname "$0")"
[ "$(id -u)" = 0 ] && [ "$(uname -m)" = aarch64 ] && [ -f /etc/openwrt_release ] || {
    echo "Requires root on OpenWrt aarch64"; exit 1;
}
for tool in ubus uci ip nft sha256sum; do command -v "$tool" >/dev/null || exit 1; done
sha256sum -c FILES.sha256
if [ -e /usr/sbin/ufi-gate ] || [ -e /etc/init.d/ufi-gate ]; then
    echo 'Existing installation found. Back up /etc/ufi-gate first. Use the same install method to upgrade.'
    exit 1
fi
for file in $(find root -type f); do
    dest=${file#root}
    if [ -e "$dest" ] && [ "$dest" != /etc/config/ufi_gate ]; then echo "Conflict: $dest"; exit 1; fi
done
for file in $(find root -type f); do
    dest=${file#root}
    [ ! -e "$dest" ] || continue
    mkdir -p "$(dirname "$dest")"
    cp "$file" "$dest"
done
chmod 755 /usr/sbin/ufi-gate /usr/sbin/ufi-gate-recover /etc/init.d/ufi-gate
sh post-install
for i in $(seq 1 15); do
    if [ -s /etc/ufi-gate/setup.token ]; then
        echo 'Setup token (valid for 20 minutes):'
        cat /etc/ufi-gate/setup.token
        echo
        break
    fi
    sleep 1
done
/usr/sbin/ufi-gate --health
