#!/bin/bash
set -euo pipefail
version=$1
sdk=openwrt-sdk-25.12.5-armsr-armv8_gcc-14.3.0_musl.Linux-x86_64
work=$(mktemp -d)
curl -fsSL --retry 3 "https://downloads.openwrt.org/releases/25.12.5/targets/armsr/armv8/$sdk.tar.zst" -o "$work/sdk.tar.zst"
echo "1b0316604a3e820b2b008a1baff3f9dac6716af942bef800930e58c7de98c98b  $work/sdk.tar.zst" | sha256sum -c -
tar --zstd -xf "$work/sdk.tar.zst" -C "$work" "$sdk/staging_dir/host"
sudo apt-get update -qq
sudo apt-get install -y fakeroot nftables
python3 scripts/build_openwrt.py --version "$version" --apk "$work/$sdk/staging_dir/host/bin/apk"
unset UPDATE_SIGNING_KEY
(cd dist/openwrt && sha256sum -c SHA256SUMS-openwrt)
node --check backend/web/install.js
node --check packaging/openwrt/root/www/luci-static/resources/view/ufi-gate.js
for f in packaging/openwrt/{post-install,pre-deinstall,install.sh,root/etc/init.d/ufi-gate,root/usr/sbin/ufi-gate-recover}; do
    sh -n "$f"
done
go test -mod=vendor -tags openwrt ./...
go vet -mod=vendor -tags openwrt ./...
go build -mod=vendor -tags openwrt -o "$work/wrt-demo" ./backend
node tests/openwrt-install.cjs "$work/wrt-demo"
go test -mod=vendor -tags openwrt -c -o "$work/wrt-tests" ./backend
sudo env UFIG_NETNS_TEST=1 unshare --net "$work/wrt-tests" -test.run '^TestWrtKernel$' -test.v
