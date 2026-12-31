<div align="center">

# UFI-Gate

WiFi Captive Portal · 设备准入 · 流量配额

![banner](https://github.com/nanbeiluduo/UFI-Gate/raw/main/images/banner.png)

</div>


为 [UFI-TOOLS](https://github.com/kanoqwq/UFI-TOOLS/tree/http-server-version) 随身 WiFi 提供网页认证、设备准入与流量配额管理。

开放热点连接后，访客先完成认证，再获得上网许可。管理后台独立运行，采用 HeroUI v3，支持跟随系统、浅色和深色模式，适配手机、平板和电脑。访客门户也提供这三种模式，默认跟随系统，在 Logo 右侧切换并独立记忆选择。

**当前版本：`2.2.0`。** ARM 与 OpenWrt 同步新增未成年守护、答题解锁和独立流量监控，支持按设备或账号管理上网时间、流量和网速。

官网与在线演示：<https://nanbeiluduo.github.io/UFI-Gate/> 。可以在浏览器里试用认证门户和管理后台，无需设备。

## OpenWrt 正式版

中兴随身 WiFi 定制 OpenWrt 25.12.5（aarch64_generic）支持独立安装 UFI-Gate。APK 已包含 LuCI 入口。请先准备 USB 恢复通道，阅读 [OpenWrt 安装、首次设置和测试说明](docs/OPENWRT.md)。[最新正式版](https://github.com/nanbeiluduo/UFI-Gate/releases/latest) 提供直连和镜像安装命令。0.0.1 Alpha 用户需手动升级一次。

## 下载与安装

### 安装包架构选择

在 UFI Root Shell 运行 `uname -m`，按当前系统执行架构选择：

| 输出 | 下载文件 |
| --- | --- |
| `armv7l` / `armv8l` | `UFI-Gate-2.2.0-arm32.js` |
| `aarch64` / `arm64` | `UFI-Gate-2.2.0-arm64.js` |

ARM32 使用 `GOARCH=arm GOARM=7,softfloat CGO_ENABLED=0`，不依赖设备的动态链接器或硬浮点支持；要求 ARMv7 或更高的 32 位执行环境。`armv8l` 应选择 ARM32 包，不能通过跳过架构检测运行 ARM64 二进制。其他架构会在写入服务前被拒绝。

只保留一个 UFI-Gate 插件：删除旧插件条目后导入对应的新包，保存并刷新，再检测环境并安装 / 更新服务。若旧服务正在运行，更新会暂时恢复网络并关闭认证，完成后需检查配置并重新开启。已有 `/data/ufi-gate` 状态和流量历史保留；不要删除状态目录。

前往 [Releases](https://github.com/nanbeiluduo/UFI-Gate/releases) 下载与系统匹配的 `arm32.js` 或 `arm64.js` 安装包。本插件包含静态 ARM32 / ARM64 守护服务，安装时无需额外下载运行时。

运行要求：**Rooted ARM32 / ARM64 Android 随身 WiFi、UFI-TOOLS 设备端完整版（`http-server-version`）、可用的 Root Shell，以及所需的 iptables / ip6tables 内核模块。**

1. 登录 UFI-TOOLS，在插件管理中导入 `.js`，保存并刷新。
2. 打开“UFI-Gate 网闸”，检测环境，核对热点接口和网关（中兴设备桥接口为 `br0`，网关 `192.168.0.1`），安装服务。
3. 打开独立后台（默认 `http://192.168.0.1:8081`），初始化管理员账号，配置认证方式、上网账号、配额与推送。
4. 保留 Root Shell 或 ADB 恢复通道，在 UFI-Tools 宿主 WiFi 管理中将热点设为 OPEN/NONE。
5. 用第二台未受信任的设备完成真机验收，再开放给访客。

> 提示：新连入的设备若没自动弹出认证页，多半是系统把该网络记成了“已验证”。在手机上「忽略此网络」后重新连接即可触发门户探测。

安装器建议控制在 5 MiB 内，请勿同时导入两种架构。完整步骤、配置口径和故障处理见 [安装与管理指南](docs/INSTALL.md)。

### 参考文档索引

- [未成年守护、答题与流量监控](docs/GUARD.md) · [Go 流量识别引擎与离线回放](docs/DPI.md)。插件不自带特征库，请从 [OAF 官网](https://www.openappfilter.com/) 下载并在「流量监控」中上传。

按使用场景查阅以下文档；日常安装从「安装与管理指南」开始，接口配置错误优先查看「热点接口与网关修复」。

| 参考文档 | 内容摘要 |
| --- | --- |
| [安装与管理指南](docs/INSTALL.md) | 安装步骤、环境要求、认证方式、设备管理、配额、访问策略、运行边界与故障排查。 |
| [热点接口与网关修复](docs/NETWORK_REPAIR.md) | 检测运行／保存／引导配置，校验热点接口与 IPv4 地址，通过插件修复错配，说明备份、失败恢复与 F50 验收项目。 |
| [管理员恢复指南](docs/ADMIN_RECOVERY.md) | 管理员设备 MAC 变化后的权限恢复、离线恢复密钥下载、忘记密码重置与管理员重新初始化。 |
| [门户页面设计器](docs/PORTAL_DESIGNER.md) | 可视化编辑多页面、组件、公共页脚、主题导入导出与发布恢复。 |
| [自定义 Logo](docs/BRANDING.md) | 网站与认证页 Logo 的上传、图片格式与大小限制、预览、保存和恢复默认。 |
| [服务更新与消息通知](docs/UPDATES.md) | 安装器与服务版本关系、后台更新、签名校验、失败恢复、消息通知及发布签名配置。 |
| [远程审批指南](docs/REMOTE_APPROVAL.md) | 自备 HTTPS 隧道、独立审批入口、推送测试、配置约定及外网审批故障排查。 |
| [历代版本说明](docs/releases/) | 各版本的新增功能、修复、升级要求与验证范围。 |

## 端口占用

| 端口 | 用途 |
| --- | --- |
| `8090` | 访客认证门户（HTTP 探测与跳转落点） |
| `8081` | 管理员后台（仅管理 MAC 可达） |
| `8091` | 可选远程审批入口，仅监听 127.0.0.1，端口可配置 |
| `5354` | 本地 DNS 劫持应答 |
| `67` | DHCP |

认证门户刻意选在 **8090**，避开中兴等设备官方后台占用的 `8080`——若复用 8080，Go 进程抢不到端口会整体退出，连带 8081 管理后台无法访问（`ERR_CONNECTION_REFUSED`）。

## 功能

管理员设备 MAC 变化后，可从认证门户的「管理员登录」入口使用原管理员账号恢复当前设备权限；忘记密码可使用离线恢复密钥。首次注册、重新初始化及密码恢复必须下载 TXT 密钥并确认保存。操作说明见 [管理员恢复指南](docs/ADMIN_RECOVERY.md)。

| 模块 | 能力 |
| --- | --- |
| 管理后台 | 独立管理员登录、设备看板、实时速率与用量排行、日志、浅色与深色主题 |
| 设备管理 | MAC / IP 识别、备注、放行、撤销、封禁、永久信任、管理员解禁 |
| 管理员设备 | 支持多台管理员设备，可在设备管理中添加 / 移除管理权限；仍需账号密码登录，至少保留一台，与联网授权独立 |
| 管理员重置 | 插件菜单二次确认后清除管理员账号、设备权限和后台会话，生成 20 分钟有效的新凭证；不停服，保留已获准设备的联网授权、配额与流量记录，热点内任意设备可凭新凭证重新初始化 |
| 撤销联网授权 | 「清除会话」取消当前会话和永久信任，设备需重新认证；「封禁」阻止联网，需管理员解除。不主动断开 WiFi |
| 流量与配额 | 上下行统计、每日 / 历史累计 / 会话 / 固定周期配额、提前限速、满额限速或断网 |
| 独立设备限速 | 一键设置、修改或取消独立限速，支持 1–102400 KiB/s，分别限制上传和下载；重启保留，与配额限速叠加时取更低速率 |
| 门户认证 | 上网账号密码、本地图形验证码、hCaptcha / Turnstile / 自定义验证接口、管理员审批 |
| 审批推送 | 企业微信、飞书、通用 Webhook、SMTP 邮件；带有效期的审批链接 |
| 网络准入 | 未认证 IPv4 默认拒绝、DNS 门户应答、HTTP 跳转；开启期间阻断热点 IPv6 |
| 客户端隔离 | 认证开启后自动 DROP 热点网段内互访，访客之间、访客与管理设备之间三层隔离，等同 AP 隔离 / VLAN 隔离效果；访问网关后台与外网不受影响，白名单内网服务器仍可达 |
| 门户外观 | 网站 Logo 与认证页 Logo 可在后台上传替换，支持自定义品牌图标 |
| 访问策略 | 域名 / IPv4 黑白名单、白名单免认证、警告页与联系信息定制 |
| 生命周期 | 独立常驻、开机启动、停止 / 卸载 / 崩溃恢复、宿主停用检测 |

## 使用边界

- **HTTPS / HSTS 无法无证书警告地透明跳转。** 未认证的 HTTPS、QUIC 与 APP 外网连接会被阻断；认证页由系统“登录网络”、HTTP 请求或本地入口打开。
- 域名过滤基于 DNS 与 IPv4 地址，属于尽力过滤。已认证设备的加密 DNS、VPN、缓存 IP 与共享 CDN 会影响准确性；本项目不提供应用层审计。
- 厂商硬件 NAT / 加速、随机 MAC、固件内核模块必须在实际设备验证；当前仅支持一套热点接口和 IPv4 上网。
- 客户端隔离基于 iptables FORWARD DROP 实现，不依赖宿主是否暴露 AP 隔离开关；服务停止时规则自动清理，不污染系统。
- 流量每 5 秒采样，包含 IP 开销与重传，可能超过配额一个采样窗口；不是运营商计费账本。限速通过字节型 hashlimit 丢包实现。
- 远程审批需在「消息推送」启用独立入口，并自行配置 HTTPS 隧道到本机审批端口（默认 127.0.0.1:8091）。项目不提供公共穿透服务器；详见 [远程审批指南](docs/REMOTE_APPROVAL.md)。
- 清除会话后，设备可保持 WiFi 连接，但需重新认证才能恢复正常上网。是否自动弹出认证页面由手机系统决定；未弹出时可手动打开认证门户。免认证白名单仍按原有规则生效。
- 停止或恢复后由本插件恢复网络准入规则；热点的 SSID、加密方式由你在 UFI-Tools 宿主 WiFi 管理中维护，插件不再代为改写或回滚。

这些限制及第三方服务配置详见 [安装与管理指南](docs/INSTALL.md#实现与边界)。

## 紧急恢复

在 UFI Root Shell 或 ADB / su 中执行：

```sh
sh /data/ufi-gate/service.sh recover
```

如服务二进制不可执行，可使用仓库内 [emergency-recover.sh](packaging/arm/emergency-recover.sh)。恢复操作只移除本插件的 `UFIG_` 链和接入，不清空全局防火墙。建议首次启用前准备恢复通道。

## 开发与构建

在仓库根目录运行以下命令。需要 Go 1.24 或更新版本和 Python 3，Go 依赖已随仓库提供。仓库已包含编译好的网页资源。修改前端后，请先在 `frontend/` 使用 Node.js 24 执行 `npm ci --ignore-scripts` 和 `npm run build`，再回到根目录构建。

```sh
go test -mod=vendor -race ./...
go vet -mod=vendor ./...
python3 scripts/build.py --arch all --go /path/to/go
```

默认同时构建 ARM32 与 ARM64；可通过 `--arch arm32` 或 `--arch arm64` 单独构建。

输出：单文件 `.js` 安装器、静态 ARM32 / ARM64 二进制、构建信息与 SHA256SUMS。Go 1.24.2 是本次发布使用的工具链。

本地 UI 演示不操作防火墙：

```sh
go build -mod=vendor -buildvcs=false -o ufi-gate-demo ./backend
./ufi-gate-demo --demo --dir ./demo-state
```

浏览器集成测试需安装 Playwright 及 Chromium，并先生成 `ufi-gate-demo`：

```sh
npm install --no-save playwright
npx playwright install chromium
node tests/ui-test.cjs
```

可通过 `CHROME_PATH` 指定已有浏览器，通过 `PLUGIN_PATH` 指定构建的安装器以验证内嵌负载（ARM32 包同时设置 `PLUGIN_ARCH=arm32`）。上述演示及规则执行器测试不能替代真机验收。


## 版本记录

| 版本 | 说明 |
| --- | --- |
| `2.2.0` | ARM 与 OpenWrt 同步新增未成年守护、答题解锁和独立流量监控，支持按设备或账号管理上网时间、流量和网速。[详情](docs/releases/v2.2.0.md) |
| `2.1.1` | ARM 与 OpenWrt 同步修复访客页组件错位，优化门户设计器的属性分组和子模块导航。[详情](docs/releases/v2.1.1.md) |
| `2.1.0` | ARM 和 OpenWrt 同步升级可视化门户设计器，新增拖拽排版、六套模板、图片裁切和定时弹窗公告。[详情](docs/releases/v2.1.0.md) |
| `2.0.0` | UFI-TOOLS 与 OpenWrt 首次同步发布正式版，新增三种显示主题、实时流量图和 OpenWrt 在线更新。[详情](docs/releases/v2.0.0.md) |
| `1.2.3` | 新增门户页面设计器，让管理员可视化美化认证首页、等待审批、认证成功与访问受限页面。本版不包含广告功能。[详情](docs/releases/v1.2.3.md) |
| `1.2.2` | 优化管理后台的页面内确认弹窗与响应式布局，修复小屏、手机和低高度窗口中侧栏菜单及退出登录按钮难以完整访问的问题。[详情](docs/releases/v1.2.2.md) |
| `1.2.1` | 修复旧用户可能依靠历史确认值跳过开启认证引导的问题：每次手动开启认证均需本次勾选服务设置确认项，并保留自动跳转、聚焦与高亮引导；README 新增参考文档索引。[详情](docs/releases/v1.2.1.md) |
| `1.2.0` | 新增热点接口与网关检测、安装前校验及插件配置修复入口，帮助处理接口配置错误导致的管理员初始化失败；开启认证时增加服务设置确认项的跳转与高亮引导。[详情](docs/releases/v1.2.0.md) |
| `1.1.9` | 新增用户自配的远程审批入口与测试消息，支持通过自备 HTTPS 穿透服务在外网审批；修复插件菜单输入框文字不清晰，并增加使用教程按钮。[详情](docs/releases/v1.1.9.md) |
| `1.1.8` | 补全管理后台登录页的「忘记密码」入口，管理员可直接进入已有的恢复密钥重置流程，无需先手动打开认证门户。[详情](docs/releases/v1.1.8.md) |
| `1.1.7` | 新增门户管理员登录与离线恢复密钥。当管理员设备的 MAC 地址变化、被识别为新设备时，可通过认证门户恢复管理权限，避免所有管理员设备都无法访问后台。首次注册、重新初始化和忘记密码流程同步加入恢复密钥 TXT 下载确认。[详情](docs/releases/v1.1.7.md) |
| `1.1.6` | 消息盒子新增清理操作：除原有的「全部已读」外，现在可以一键删除已读消息，或清空全部消息。[详情](docs/releases/v1.1.6.md) |
| `1.1.5` | 管理后台左侧导航新增「关于」页面，集中展示当前版本、系统架构、运行时间、认证状态，并提供 GitHub 仓库、发布历史、问题反馈和 Telegram 联系方式入口。[详情](docs/releases/v1.1.5.md) |
| `1.1.4` | 修复安装器在残留更新进程卡住时无法安装的问题。点击「安装/修复」后，安装器会先强制结束所有残留的 ufi-gate 进程、清理中断的临时目录，再执行安装，不再卡在"另一个安装或更新任务正在运行"。[详情](docs/releases/v1.1.4.md) |
| `1.1.3` | 修复「更新管理」页版本说明区域 Markdown 原文不渲染的问题，引入完整 Markdown 解析器与 HTML 消毒管道，标题、粗体、列表、代码块、表格等格式现在能正确显示。[详情](docs/releases/v1.1.3.md) |
| `1.1.2` | 设备管理新增「删除记录」按钮，用于彻底清除某台设备的连接历史；下次它再接入 WiFi 时，将作为全新访客重新识别。[详情](docs/releases/v1.1.2.md) |
| `1.1.1` | 修复国内网络环境下更新检查失败的问题：新增多个公共 GitHub 加速镜像作为下载回退，按"直连 GitHub → 镜像列表"顺序依次尝试，任一源成功即继续安装。[详情](docs/releases/v1.1.1.md) |
| `1.1.0` | 新增独立后台服务更新、全局悬浮消息盒子及分类推送，安装器增加防降级、健康检查和失败恢复。[详情](docs/releases/v1.1.0.md) |
| `1.0.9` | 联网授权管理调整：移除主动断开 WiFi 的尝试，保留「清除会话」撤销联网授权、要求设备重新认证的功能。[详情](docs/releases/v1.0.9.md) |
| `1.0.8` | WiFi 踢线修复：纠正 hostapd 控制协议，在清除会话或封禁设备时尝试真正断开该设备的 WiFi 连接一次。[详情](docs/releases/v1.0.8.md) |
| `1.0.7` | 后台访问拦截增强：非管理员设备访问管理后台时直接关闭连接，不再加载后台页面或显示权限提示。[详情](docs/releases/v1.0.7.md) |
| `1.0.6` | 默认品牌图标更新：内置蓝色 WiFi 盾牌 Logo，全新安装即可在网站和认证页面显示统一的品牌图片。[详情](docs/releases/v1.0.6.md) |
| `1.0.5` | 管理员管理与设备限速增强：支持不停服重置管理员、多台管理员设备，以及独立于流量配额的自定义限速。[详情](docs/releases/v1.0.5.md) |
| `1.0.4` | 门户外观自定义：新增网站 Logo 与认证页 Logo 设置，可以用自己的图片替换默认图标。[详情](docs/releases/v1.0.4.md) |
| `1.0.3` | 插件安装器移除"热点设为 OPEN / 恢复热点配置"按钮，热点参数统一交回 UFI-Tools 原生 WiFi 管理；按钮分组重排。[详情](docs/releases/v1.0.3.md) |
| `1.0.2` | 认证门户 8080→8090 避开中兴官方后台占用；新增 hostapd DEAUTH 远程踢人。[详情](docs/releases/v1.0.2.md) |
| `1.0.1` | 首版：网页认证、设备准入、流量配额、审批推送。[详情](docs/releases/v1.0.1.md) |

## 目录

| 路径 | 内容 |
| --- | --- |
| [backend/](backend/) | ARM 和 OpenWrt 共用的 Go 服务与单元测试，入口为 [main.go](backend/main.go) |
| [backend/web/](backend/web/) | 随服务嵌入的管理后台、访客门户和安装引导，含编译产物 `ui/` |
| [frontend/](frontend/) | HeroUI 工作台、仪表盘及前端构建配置 |
| [packaging/arm/](packaging/arm/) | UFI-TOOLS 安装器模板、服务守护和紧急恢复脚本 |
| [packaging/openwrt/](packaging/openwrt/) | OpenWrt 安装脚本、procd 服务与 LuCI 入口 |
| [scripts/](scripts/) | [ARM 构建](scripts/build.py)、[OpenWrt 构建](scripts/build_openwrt.py)、源码打包与发布校验 |
| [tests/](tests/) | 浏览器、安装器及官网演示测试 |
| [tools/update-sign/](tools/update-sign/) | 更新清单签名与验签 |
| [.github/workflows/](.github/workflows/) | CI 检查、多平台构建、QEMU 测试与 Release 发布 |
| `docs/` | 安装指南、功能说明、测试记录与版本发布说明 |
| `site/` | 官网与交互演示。运行 `node scripts/pages_preview.cjs` 从 `backend/web/` 生成演示资源，再打开 `site/index.html`。GitHub Pages 部署时自动生成。 |
| `site/stats.html` | 项目统计页可直接在浏览器打开，展示 GitHub 星标、各平台与版本的下载量和开发活动。运行 `node scripts/pages_stats.cjs` 可更新离线快照，Pages 部署时自动执行。 |
| `scripts/pages_traffic.cjs` | Pages 每 6 小时及官网部署时尝试同步 GitHub 仓库流量。首次成功同步前显示等待提示。脚本仅在构建阶段读取 Actions 机密 `GH_TRAFFIC_TOKEN`，网页只读取汇总快照。 |

仓库流量来自 [GitHub 流量接口](https://docs.github.com/zh/rest/metrics/traffic)，统计仓库访问和完整克隆，不含官网访问。维护者可配置仅限本仓库、管理权限只读的细粒度令牌。启用后会公开近 14 天的汇总、来源站点、热门仓库路径及逐日浏览和克隆趋势。独立人数按 GitHub 的 14 天口径显示，历史从首次采集开始积累。构建时合并上次官网快照和 Actions 缓存，单项采集失败时保留已有数据。如果两份历史均丢失，只能重新获取最近 14 天。

GitHub Actions 自动运行 Go 测试、静态与语法检查、浏览器回归、多平台构建、安装器校验及 QEMU 测试。

## 联系

有问题、建议或真机兼容反馈，欢迎通过 Telegram 联系：[@nanbeiluduo](https://t.me/nanbeiluduo)

## 许可与致谢

原创代码按 [MIT License](LICENSE) 提供。包含 [OpenAppFilter](https://github.com/destan19/OpenAppFilter) 改编代码的组合构建按 GPL-2.0-or-later 分发，见[版权与免责声明](backend/web/OAF-NOTICE.txt)和 [GPL v2 全文](backend/web/OAF-LICENSE.txt)。`vendor/` 内的 Go 密码库按其原有许可证分发。感谢 [UFI-TOOLS](https://github.com/kanoqwq/UFI-TOOLS) 提供宿主接口；本项目是独立插件，与上游不存在官方隶属关系。
