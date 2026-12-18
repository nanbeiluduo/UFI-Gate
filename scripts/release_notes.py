#!/usr/bin/env python3
"""Generate release notes from the files that will actually be uploaded."""
from pathlib import Path
import argparse
import hashlib
import re

def render(out, repo, tag, android, wrt, notes):
    if not re.fullmatch(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+", repo):
        raise ValueError("Bad repository")
    for version in (android,wrt):
        if not re.fullmatch(r"\d+\.\d+\.\d+",version):
            raise ValueError("Bad version")
    if tag != f"v{android}" or android != wrt:
        raise ValueError("Bad tag")
    prefix = f"UFI-Gate-{wrt}-openwrt-aarch64_generic"
    apk = out / "openwrt" / (prefix + ".apk")
    bundle = apk.with_suffix(".tar.gz")
    assets = [
        ("UFI-TOOLS ARM32", out / f"UFI-Gate-{android}-arm32.js"),
        ("UFI-TOOLS ARM64", out / f"UFI-Gate-{android}-arm64.js"),
        ("OpenWrt 25.12.5 ARM64 · 含 LuCI",apk),
        ("OpenWrt ARM64 · 离线包",bundle),
    ]
    base = f"https://github.com/{repo}/releases/download/{tag}/"
    text = notes.rstrip()+"\n\n## 安装包\n\n| 适用系统 | 文件 |\n| --- | --- |\n"
    for label,path in assets:
        if not path.is_file() or not path.stat().st_size:
            raise FileNotFoundError(path)
        text += f"| {label} | [{path.name}]({base}{path.name}) |\n"
    sha = hashlib.sha256(apk.read_bytes()).hexdigest()
    text += """
## OpenWrt 一键安装

适用于使用 apk 的 aarch64_generic 定制固件。请在可信的 GitHub 发布页复制以下任一命令，在设备 SSH 的 root 终端执行。命令从临时目录安装本地 APK，先校验本页固定的 SHA-256。APK 尚未加入系统信任库，仅对这一次本地安装允许未签名包，安装时不联网解析依赖。不要与离线包混装。
"""
    for title,mirror in [("GitHub 直连",""),("gh-proxy.com 镜像","https://gh-proxy.com/")]:
        cmd = (f'(set -eu; [ "$(uname -m)" = aarch64 ]; [ "$(cat /etc/apk/arch)" = aarch64_generic ]; '
               f'd=$(mktemp -d); cd "$d"; trap \'rm -f "$d/ufi-gate.apk"; rmdir "$d"\' EXIT; curl -fLsS --retry 2 "{mirror}{base}{apk.name}" -o ufi-gate.apk; '
               f'echo "{sha}  ufi-gate.apk" | sha256sum -c -; '
               'apk add --no-network --allow-untrusted ./ufi-gate.apk; '
               'for i in $(seq 1 20); do if /usr/sbin/ufi-gate --health 2>/dev/null; then '
               'if [ -s /etc/ufi-gate/setup.token ]; then /etc/init.d/ufi-gate token; fi; exit 0; fi; sleep 1; done; '
               'echo "UFI-Gate: check logread -e ufi-gate"; exit 1)')
        text += f"\n### {title}\n\n```sh\n{cmd}\n```\n"
    return text+"""
请保存终端显示的初始化凭证，20 分钟内进入 LuCI → 服务 → UFI-Gate 网闸，或在可信网络打开 http://192.168.77.1:8081/install （网关改过请替换地址）。普通外部 HTTP 请求也可触发引导。重新生成凭证使用 `/etc/init.d/ufi-gate token`。

**首次测试请保留 USB 管理连接。** 关闭流量分载后手动启用认证，90 秒内在后台确认。紧急停用并恢复网络使用 `/usr/sbin/ufi-gate-recover`。仅安装 APK 的用户可执行 `apk del ufi-gate` 卸载，用户状态保存在 `/etc/ufi-gate`。
"""

if __name__ == "__main__":
    p=argparse.ArgumentParser()
    for key in ("repo","tag","android","wrt","notes"):
        p.add_argument("--"+key,required=True)
    p.add_argument("--out",type=Path,default=Path("dist"))
    a=p.parse_args()
    result=render(a.out,a.repo,a.tag,a.android,a.wrt,Path(a.notes).read_text(encoding="utf-8"))
    (a.out/"release.md").write_bytes(result.encode())
    sums=a.out/"SHA256SUMS"
    android=[l for l in sums.read_text().splitlines() if "-openwrt-aarch64_generic." not in l]
    wrt=(a.out/"openwrt/SHA256SUMS-openwrt").read_text().splitlines()
    if len(wrt)!=2:
        raise ValueError("Expected native and offline packages")
    for name in ("update-openwrt.json", "update-openwrt.json.sig"):
        wrt.append(hashlib.sha256((a.out/"openwrt"/name).read_bytes()).hexdigest()+"  "+name)
    sums.write_bytes(("\n".join(android+wrt)+"\n").encode())
