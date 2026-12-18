# UFI-Gate · OpenWrt 0.0.1 Alpha

适用范围为中兴 MU300、F50 Pro、U30 Pro 的 OpenWrt 25.12.5 定制系统，目标架构为 `aarch64_generic`。已做 ARM64 虚拟机验证，机型真机兼容性仍待测试。本文中的端口和路径均为本版本默认值。

## 安装前

1. 准备一条可靠的 USB 管理连接，并记下 SSH、LuCI 登录方法。使用可信且有密码的测试热点，先不要开放给访客。首次设置通过局域网 HTTP 传输，避免在陌生设备共享的网络里输入密码或下载密钥。
2. 检查可用存储、LAN 网关及桥成员。支持单一逻辑接口 lan、桥接的无线 AP（默认 wlan0）。软件只负责准入，不改写无线、蜂窝、TTL 或系统分载配置。
3. 核对系统含有 procd、ubus、uci、nftables-json、firewall4、ip-full、dnsmasq、luci-base。TCP 8081、8090 以及 TCP/UDP 5354 应可用。使用了数据包或连接标记位 `0x40000000` 的策略路由、加速和代理插件需要先排查冲突。

```sh
cat /etc/openwrt_release
cat /etc/apk/arch
df -h / /tmp
ubus call network.interface.lan status
ls /sys/class/net/br-lan/brif
nft list tables
```

## 安装

推荐使用发布页提供的 GitHub 直连或 gh-proxy.com 镜像命令。两个命令采用相同的 SHA-256，先校验再安装。若是本地测试版，请先将 APK 放到设备的 /tmp 并按随包校验值验证。Alpha 暂无 OpenWrt 软件源签名，`--allow-untrusted` 仅用于本地已核验的这个包。不要修改全局信任配置。若遇到缺少依赖、只读分区或易失根目录提示，先检查固件的包管理方式及持久化能力。

主程序、LuCI 菜单和恢复工具合并为一份 APK。菜单在 **服务 → UFI-Gate 网闸**，刷新 LuCI 页面后可见。也可以在 SSH 终端操作。

```sh
/etc/init.d/ufi-gate status
/usr/sbin/ufi-gate --health
/etc/init.d/ufi-gate token
```

最后一条命令仅在未初始化时生成新的 20 分钟凭证，旧凭证立即失效。切勿分享真实终端输出或恢复密钥。

## 首次使用

- 连接 WiFi 后，用浏览器打开普通外部 HTTP 网页，例如 `http://neverssl.com/`。此阶段仅暂时重定向普通 HTTP，仍可正常访问 LuCI，尚未限制访客上网。
- 系统探测、HTTPS、HSTS、浏览器的 HTTPS 优先设置或缓存都可能影响跳转。可直接打开 `http://192.168.77.1:8081/install`，网关变动时替换 IP。USB 管理端请直接访问该地址。手机内置弹窗不支持下载时请换用完整浏览器。
- 输入凭证，创建管理员，下载恢复密钥 TXT 并核对文件能打开。勾选确认后才保存账号。注册设备的 MAC 将获得后台管理权限。建议在 USB 电脑完成首次初始化。忘记密码时从门户的管理员入口使用离线恢复密钥。
- 一旦完成初始化或凭证过期，程序会撤下首次引导规则。进入后台创建上网账号，按需开启账号认证、验证码、审批。访客与管理员使用不同账号。

## 试运行和验证

1. 在 OpenWrt 防火墙中关闭软件和硬件流量分载并应用。插件检查 UCI 和实际的 fw4 规则，不会自动改写开关。确认分载状态后再手动启用认证。
2. 在管理后台的服务设置核对接口和网关，勾选确认并保存。启用后请从管理端在 90 秒内点击「确认保留认证」。未确认时服务在下一次轮询撤销规则。试运行状态不会作为已启用写入磁盘。该机制依赖服务正常运行及 procd，无法代替独立的 USB 恢复通道。
3. 第二台手机确认未授权 HTTP 跳到 8090 访客门户、HTTPS 不能直接联网、IPv6 无法绕过、USB 管理可达。登录后访问外网，检查设备上行和下行计数，再撤销授权。核对长连接、流量超额阻断以及蜂窝重拨后的状态。
4. 默认仅接管 wlan0。如实际 AP 为其他 wlan 或 phy 开头的桥成员，可用 UCI 设置 `ufi_gate.main.ap`，提交 ufi_gate 后重启服务。不要填写 br-lan、USB 接口或蜂窝上行。检查日志和规则确认入口。

```sh
logread -e ufi-gate
nft list table bridge ufi_gate
nft list table inet ufi_gate
```

**Alpha 限制**。不支持保证计费精度，不保证阻止同网桥设备之间的二层互访。每 5 秒采样，周期保存约 60 秒，掉电或重载可能丢失少量增量。限速是按字节速率丢包。正式准入只支持访客 IPv4，管理网络和蜂窝侧不全局关闭 IPv6。单 AP 之外的无线网络不受控。规则冲突、分载回开或接口异常可能导致系统恢复普通联网，不能作为持续强制隔离方案。实测后再决定是否部署。

## 恢复和卸载

- 临时停止用 `/etc/init.d/ufi-gate stop`。再次启动会加载已保存的设置。
- 紧急恢复用 `/usr/sbin/ufi-gate-recover`。停止服务、关闭自启动，仅清理本插件的两张表。重新启用自启动用 `/etc/init.d/ufi-gate enable`，然后执行 `/etc/init.d/ufi-gate start`。
- APK 卸载用 `apk del ufi-gate`。默认保留 `/etc/ufi-gate` 的业务状态，先备份再升级固件。备份内含私密数据，不要上传至 GitHub。固件 OTA 后侧载 APK 可能需要手工重装。
- 离线 tar.gz 是独立的备用安装形式。在设备私有临时目录解包、校验后执行 `sh ufi-gate-openwrt/install.sh`。它不登记进 apk，不可与 APK 混装。手动卸载前运行恢复工具，再按 `FILES.sha256` 中的 root/ 清单移除对应程序、菜单、服务文件，保留业务状态和用户配置。

## 开发与一键发布

- 共享 Go 与 Web 源码。默认构建维持 UFI-TOOLS，OpenWrt 使用 `-tags openwrt`。完整的 Linux 打包使用 [OpenWrt 25.12.5 SDK](https://downloads.openwrt.org/releases/25.12.5/targets/armsr/armv8/) 的 apk mkpkg。Windows 上可直接使用 `python scripts/build_openwrt.py --version 0.0.1` 构建离线包。默认输出在 `dist/openwrt`。
- 提交源码和对应版本说明。打开 **Actions → Publish release → Run workflow**。默认选择 `openwrt-alpha`、`0.0.1`，沿用 main.go 的 Android 版本，阅读 `docs/releases/openwrt-v0.0.1-alpha.md`。发布为预发布，不改变 latest 和 Android 版本。下一次预发布递增 OpenWrt 版本，并添加同名说明。
- 选 `stable` 时填写 UFI-TOOLS 正式版本和随附的 OpenWrt 版本，准备 `docs/releases/vX.Y.Z.md`。工作流沿用现有仓库的 `UPDATE_SIGNING_KEY` 签名，Android 更新清单始终只含原先两种架构。OpenWrt 不安装 Android 更新。
- 两种渠道都会构建 ARM32/ARM64 JS、OpenWrt ARM64 APK 及备用 tar 包，生成分平台附件表、校验值和两个一键命令。版本标签必须未使用。CI 在独立 Linux 网络命名空间内执行 nft 检查。无需上传 SDK、固件、私钥或本机测试数据。
