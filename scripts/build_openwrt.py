#!/usr/bin/env python3
"""Build an ARM64 offline bundle and optionally an OpenWrt apk-tools v3 package."""
import argparse
import gzip
import hashlib
import json
import io
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = ROOT / "packaging/openwrt"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def stage(base, go, version):
    for path in sorted(PACKAGE.rglob("*")):
        if path.is_file():
            target = base / path.relative_to(PACKAGE)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
            target.chmod(0o755 if target.read_bytes().startswith(b"#!") else 0o644)
    notices = base / "root/usr/share/doc/ufi-gate"
    notices.mkdir(parents=True, exist_ok=True)
    for name in ("OAF-NOTICE.txt", "OAF-LICENSE.txt"):
        (notices / name).write_bytes((ROOT / "backend/web" / name).read_bytes())
    key = ""
    if os.environ.get("UPDATE_SIGNING_KEY"):
        key = subprocess.check_output([go, "run", "-mod=vendor", "./tools/update-sign", "--public"], cwd=ROOT, text=True).strip()
    binary = base / "root/usr/sbin/ufi-gate"
    subprocess.run([go, "build", "-tags", "openwrt", "-trimpath", "-buildvcs=false", "-mod=vendor",
                    f"-ldflags=-s -w -buildid= -X main.releaseVersion={version} -X main.updatePublicKey={key}",
                    "-o", str(binary), "./backend"], cwd=ROOT, check=True,
                   env={**os.environ, "GOOS":"linux", "GOARCH":"arm64", "GOARM64":"v8.0", "CGO_ENABLED":"0"})
    elf = binary.read_bytes()
    if elf[:6] != b"\x7fELF\x02\x01" or elf[18:20] != b"\xb7\x00":
        raise RuntimeError("Expected a Linux ARM64 executable")
    binary.chmod(0o755)
    files = sorted(p for p in base.rglob("*") if p.is_file())
    (base / "FILES.sha256").write_bytes("".join(
        f"{digest(p)}  {p.relative_to(base).as_posix()}\n" for p in files).encode())


def bundle(base, file):
    with file.open("wb") as dest, gzip.GzipFile(filename="", fileobj=dest, mode="wb", mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode="w", format=tarfile.USTAR_FORMAT) as tar:
            for p in sorted(base.rglob("*")):
                if p.is_file():
                    data = p.read_bytes()
                    entry = tarfile.TarInfo("ufi-gate-openwrt/" + p.relative_to(base).as_posix())
                    entry.size = len(data)
                    entry.mode = 0o755 if data.startswith((b"#!", b"\x7fELF")) else 0o644
                    tar.addfile(entry, io.BytesIO(data))
    with tarfile.open(file, "r:gz") as tar:
        for entry in tar:
            p = base / Path(entry.name).relative_to("ufi-gate-openwrt")
            if tar.extractfile(entry).read() != p.read_bytes():
                raise RuntimeError(entry.name)


def apk_command(base, file, apk, version):
    # Use the same host apk mkpkg interface as OpenWrt include/package-pack.mk.
    # fakeroot prevents the Actions runner UID from ending up in the package.
    args = ["fakeroot", str(apk), "mkpkg"]
    for field in ["name:ufi-gate", f"version:{version}-r1", "arch:aarch64_generic",
                  "description:UFI-Gate captive portal with LuCI entry for ZTE mobile WiFi",
                  "license:GPL-2.0-or-later", "origin:ufi-gate", "url:https://github.com/nanbeiluduo/UFI-Gate",
                  "maintainer:nanbeiluduo", "depends:firewall4 nftables-json ip-full luci-base"]:
        args.extend(["--info", field])
    for action, name in [("post-install","post-install"), ("post-upgrade","post-install"),
                         ("pre-deinstall","pre-deinstall")]:
        args.extend(["--script", f"{action}:{base / name}"])
    return [*args, "--files", str(base / "root"), "--output", str(file)]


def apk_package(base, file, apk, version):
    command = apk_command(base, file, apk, version)
    subprocess.run(["fakeroot", "sh", "-ec", 'chown -R 0:0 "$1"; shift; exec "$@"',
                    "package", str(base), *command[1:]], check=True)
    if file.stat().st_size < 1024:
        raise RuntimeError("Empty package")
    metadata = subprocess.check_output([str(apk), "adbdump", "--allow-untrusted", str(file)])
    if b"ufi-gate" not in metadata or b"aarch64_generic" not in metadata:
        raise RuntimeError("Unexpected APK metadata")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--go", default="go")
    parser.add_argument("--version", default="2.2.0")
    parser.add_argument("--out", type=Path, default=ROOT / "dist/openwrt")
    parser.add_argument("--apk", type=Path, help="Path to SDK staging_dir/host/bin/apk (Linux)")
    args = parser.parse_args()
    if not re.fullmatch(r"(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)",args.version):
        parser.error("use X.Y.Z")
    out = args.out.resolve()
    out.mkdir(parents=True,exist_ok=True)
    prefix = f"UFI-Gate-{args.version}-openwrt-aarch64_generic"
    files = [out / (prefix + ".tar.gz")]
    with tempfile.TemporaryDirectory() as temp:
        base = Path(temp)
        stage(base, args.go, args.version)
        bundle(base, files[0])
        if args.apk:
            files.append(out / (prefix + ".apk"))
            apk_package(base, files[-1], args.apk.resolve(), args.version)
    finish(out,args.version,files,args.go)

def finish(out,version,files,go):
    sums = "".join(f"{digest(p)}  {p.name}\n" for p in files)
    (out/"SHA256SUMS-openwrt").write_bytes(sums.encode())
    if any(p.suffix==".apk" for p in files) and os.environ.get("UPDATE_SIGNING_KEY"):
        manifest = out / "update-openwrt.json"
        data = {"version":version, "protocol":1, "min_version":"2.0.0",
                "assets":[{"arch":"openwrt-aarch64_generic" + ("-offline" if p.suffix==".gz" else ""),
                           "name":p.name, "size":p.stat().st_size, "sha256":digest(p)} for p in files]}
        manifest.write_bytes((json.dumps(data,indent=2)+"\n").encode())
        subprocess.run([go, "run", "-mod=vendor", "./tools/update-sign", "--manifest", str(manifest)], cwd=ROOT,check=True)
    print(sums,end="")


if __name__ == "__main__":
    main()
