# UFI-Gate · OpenWrt 2.0.0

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

推荐使用发布页提供的 GitHub 直连或 gh-proxy.com 镜像命令。两个命令采用相同的 SHA-256，先校验再安装。若是本地测试版，请先将 APK 放到设备的 /tmp 并按随包校验值验证。APK 暂未加入系统信任库，`--allow-untrusted` 仅用于本地已核验的这个包。不要修改全局信任配置。若遇到缺少依赖、只读分区或易失根目录提示，先检查固件的包管理方式及持久化能力。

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

**当前限制**。不支持保证计费精度，不保证阻止同网桥设备之间的二层互访。每 5 秒采样，周期保存约 60 秒，掉电或重载可能丢失少量增量。限速是按字节速率丢包。正式准入只支持访客 IPv4，管理网络和蜂窝侧不全局关闭 IPv6。单 AP 之外的无线网络不受控。规则冲突、分载回开或接口异常可能导致系统恢复普通联网，不能作为持续强制隔离方案。实测后再决定是否部署。

## 免密码接入

在可信网络完成初始化并验证准入后，如需测试免密码接入，在 LuCI 的「网络 → 无线 → 编辑 → 无线安全 → 加密」中选择「无加密（开放网络）」（`none`），保存并应用。若终端记住了原来的安全设置，先忘记该网络再连接。

有用户实测，电脑和手机在「OWE（开放网络）」下连接失败，切换到「无加密」后恢复。两项都无需输入 WiFi 密码，[OWE](https://www.rfc-editor.org/rfc/rfc8110.html) 仍会协商无线链路加密。此结果仅适用于该次测试。使用有密码的热点也可以启用 UFI-Gate。

无加密热点缺少无线链路保护，网页认证无法补上这层加密。请保留 USB 管理连接，避免通过开放 WiFi 在 HTTP 页面输入敏感密码或下载恢复密钥。认证关闭或回滚时，附近设备可能直接联网。

## 恢复和卸载

- 临时停止用 `/etc/init.d/ufi-gate stop`。再次启动会加载已保存的设置。
- 紧急恢复用 `/usr/sbin/ufi-gate-recover`。停止服务、关闭自启动，仅清理本插件的两张表。重新启用自启动用 `/etc/init.d/ufi-gate enable`，然后执行 `/etc/init.d/ufi-gate start`。
- APK 卸载用 `apk del ufi-gate`。默认保留 `/etc/ufi-gate` 的业务状态，先备份再升级固件。备份内含私密数据，不要上传至 GitHub。固件 OTA 后侧载 APK 可能需要手工重装。
- 离线 tar.gz 是独立的备用安装形式。在设备私有临时目录解包、校验后执行 `sh ufi-gate-openwrt/install.sh`。它不登记进 apk，不可与 APK 混装。手动卸载前运行恢复工具，再按 `FILES.sha256` 中的 root/ 清单移除对应程序、菜单、服务文件，保留业务状态和用户配置。

## 在线更新

0.0.1 Alpha 需先手动升级到 2.0.0。升级前保留 USB 管理通道并关闭认证，备份 /etc/ufi-gate 与 /etc/config/ufi_gate。已安装 APK 的用户可直接用正式版发布页的安装命令。旧版 tar 用户按上文先移除旧程序，再安装正式版。

正式版支持「更新管理」检查、每日通知和确认安装。APK 用户由 apk 执行升级，离线包用户由已验签的离线包安装脚本执行升级。安装前必须获取当前及目标版本的签名清单与安装包，两次下载都必须通过校验。不要删除已发布的正式附件。失败时会尝试回装原版，断电、磁盘写入故障和回退本身失败时仍需通过 USB 手动恢复。不要在升级中重启或同时使用系统包管理器。

## 开发与一键发布

在 frontend 运行 npm ci 和 npm run build，使用 Node.js 24。在仓库根目录使用 `go build -mod=vendor -tags openwrt -o dist/ufi-gate-openwrt ./backend` 编译 OpenWrt 服务。使用 `python3 scripts/build_openwrt.py` 构建离线包，生成 APK 时通过 `--apk` 指定 SDK 的宿主机 apk 工具。发布说明放在 docs/releases/vX.Y.Z.md，GitHub Actions 的 Publish release 只需输入 vX.Y.Z。两个平台共用 UPDATE_SIGNING_KEY，分别发布 update.json 与 update-openwrt.json 及签名。详见 [更新说明](UPDATES.md)。
