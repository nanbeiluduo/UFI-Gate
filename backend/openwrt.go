package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// OpenWrt uses the same Linux GOOS as UFI-TOOLS. The openwrt build tag
// selects the service, never the architecture or presence of an executable.
type wrtRuntime struct {
	ap      string
	setup   bool
	saved   time.Time
	checked time.Time
	trial   time.Time
}

func (g *Gate) redirectSetup(w http.ResponseWriter, r *http.Request) bool {
	if r.Method != "GET" && r.Method != "HEAD" {
		return false
	}
	g.mu.Lock()
	pending, gateway := g.db.Config.AdminHash == "", g.db.Config.Gateway
	g.mu.Unlock()
	if !pending {
		return false
	}
	http.Redirect(w, r, "http://"+net.JoinHostPort(gateway, "8081")+"/install", http.StatusFound)
	return true
}

func (g *Gate) installRoutes(m *http.ServeMux) {
	m.HandleFunc("/install", func(w http.ResponseWriter, r *http.Request) {
		g.mu.Lock()
		installed := g.db.Config.AdminHash != ""
		g.mu.Unlock()
		if installed {
			http.Redirect(w, r, "/", http.StatusSeeOther)
			return
		}
		staticFile(w, r, "install.html")
	})
	for _, name := range []string{"install.css", "install.js"} {
		m.HandleFunc("/"+name, func(w http.ResponseWriter, r *http.Request) { staticFile(w, r, name) })
	}
}

func wrtNetwork() (string, string, error) {
	raw, err := realRun("ubus", "call", "network.interface.lan", "status")
	if err != nil {
		return "", "", err
	}
	var s struct {
		Up     bool
		Device string                     `json:"l3_device"`
		V4     []struct{ Address string } `json:"ipv4-address"`
	}
	if json.Unmarshal([]byte(raw), &s) != nil || !s.Up || len(s.V4) == 0 || !ifaceRE.MatchString(s.Device) {
		return "", "", errors.New("等待 OpenWrt lan 就绪")
	}
	ip := s.V4[0].Address
	if v := validateNetwork(inspectNetwork(), s.Device, ip); v.Status != "valid" {
		return "", "", errors.New(v.Message)
	}
	return s.Device, ip, nil
}

func (g *Gate) wrtInit() error {
	lan, ip, err := wrtNetwork()
	if err != nil {
		return err
	}
	ap := os.Getenv("UFIG_AP")
	if ap == "" {
		ap = "wlan0"
	}
	if !ifaceRE.MatchString(ap) || !strings.HasPrefix(ap, "wlan") && !strings.HasPrefix(ap, "phy") {
		return errors.New("请指定 WiFi AP 接口，禁止选择 USB 或整个网桥")
	}
	g.wrt.ap = ap
	c := &g.db.Config
	if c.LAN != lan || c.Gateway != ip || c.AdminHash == "" {
		c.Enabled = false
	}
	c.LAN, c.Gateway = lan, ip
	// Clear only owned tables left after a crash, before opening the listeners.
	return g.fw.cleanup()
}

func (g *Gate) wrtCheckAP() error {
	c := g.db.Config
	if _, err := os.Stat(filepath.Join("/sys/class/net", c.LAN, "brif", g.wrt.ap)); err != nil {
		return fmt.Errorf("无线接口 %s 未加入 %s，未接管网络", g.wrt.ap, c.LAN)
	}
	return nil
}

func (g *Gate) wrtPreflight() error {
	if os.Geteuid() != 0 {
		return errors.New("需要 root 权限")
	}
	lan, ip, e := wrtNetwork()
	if e != nil {
		return e
	}
	if lan != g.db.Config.LAN || ip != g.db.Config.Gateway {
		return errors.New("LAN 地址发生变化，请重启服务")
	}
	if e = g.wrtCheckAP(); e != nil {
		return e
	}
	return wrtCheckOffload()
}

func wrtCheckOffload() error {
	for _, opt := range []string{"flow_offloading", "flow_offloading_hw"} {
		out, _ := realRun("uci", "-q", "get", "firewall.@defaults[0]."+opt)
		switch strings.TrimSpace(out) {
		case "1", "true", "yes", "on":
			return errors.New("请在 OpenWrt 防火墙关闭软硬件流量分载并应用设置")
		}
	}
	out, e := realRun("nft", "list", "table", "inet", "fw4")
	if e != nil {
		return e
	}
	if strings.Contains(out, "flowtable ") || strings.Contains(out, "flow add ") || strings.Contains(out, "flow offload ") {
		return errors.New("fw4 仍存在流量分载，请关闭后重试")
	}
	return nil
}

var nftApply = func(batch string) error {
	for _, args := range [][]string{{"-c", "-f", "-"}, {"-f", "-"}} {
		ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
		cmd := exec.CommandContext(ctx, "nft", args...)
		cmd.Stdin = strings.NewReader(batch)
		out, err := cmd.CombinedOutput()
		cancel()
		if err != nil {
			return fmt.Errorf("nft %w %s", err, strings.TrimSpace(string(out)))
		}
	}
	return nil
}

// add (without 'create') is idempotent. Delete and replacement are one
// transaction. Neither fw4 nor the firmware's mu300_ttl tables are touched.
const wrtRemove = "add table bridge ufi_gate\ndelete table bridge ufi_gate\nadd table inet ufi_gate\ndelete table inet ufi_gate\n"

func (f *Firewall) wrtCleanup() error {
	if err := nftApply(wrtRemove); err != nil {
		return err
	}
	f.installed = false
	return nil
}

// Mark only traffic received over the selected wireless bridge port. The
// private packet mark bit is consumed before the packet enters fw4/routing.
func (g *Gate) wrtRules(setup bool) (string, error) {
	c := g.db.Config
	ap := g.wrt.ap
	if !ifaceRE.MatchString(c.LAN) || !ifaceRE.MatchString(ap) || !ipv4(c.Gateway) || ap == c.LAN || !(strings.HasPrefix(ap, "wlan") || strings.HasPrefix(ap, "phy")) {
		return "", errors.New("无效的无线接口或网关")
	}
	var b strings.Builder
	b.WriteString(wrtRemove)
	line := func(s string, a ...any) { fmt.Fprintf(&b, s+"\n", a...) }
	line("table bridge ufi_gate {")
	line(" chain ingress_wifi { type filter hook prerouting priority -300; policy accept;")
	line("  iifname %q counter meta mark set meta mark | 0x40000000", ap)
	line(" }")
	line("}")
	line("table inet ufi_gate {")
	start := func(name, typ, hook string, priority int) {
		line(" chain %s { type %s hook %s priority %d; policy accept;", name, typ, hook, priority)
		line("  iifname != %q return", c.LAN)
		line("  meta mark & 0x40000000 == 0 return")
	}
	devices := sortedDevices(g)
	start("portal", "nat", "prerouting", -105)
	line("  meta nfproto != ipv4 return")
	if !setup {
		line("  meta l4proto { udp, tcp } th dport 53 redirect to :5354")
		for _, ip := range g.destinationIPs(false) {
			line("  ip daddr %s tcp dport 80 redirect to :8090", ip)
		}
		for _, d := range devices {
			if g.state(d) == "quota" || d.Banned {
				line("  ether saddr %s tcp dport 80 redirect to :8090", d.MAC)
			}
			if g.allowed(d) {
				line("  ether saddr %s ip saddr %s return", d.MAC, d.IP)
			}
		}
		for _, ip := range g.destinationIPs(true) {
			line("  ip daddr %s return", ip)
		}
	} else {
		line("  ip daddr %s return", c.Gateway)
	}
	line("  tcp dport 80 redirect to :8090")
	line(" }")
	if !setup {
		start("local_access", "filter", "input", -10)
		line("  meta mark set meta mark & 0xbfffffff")
		line("  meta nfproto ipv6 drop")
		line("  udp dport { 67, 5354 } return")
		line("  tcp dport { 5354, 8090 } return")
		if c.AdminHash == "" {
			line("  tcp dport 8081 return")
		}
		for _, mac := range adminDeviceMACs(c) {
			if !validMAC(mac) {
				return "", errors.New("管理员 MAC 无效")
			}
			line("  ether saddr %s return", mac)
		}
		line("  counter drop")
		line(" }")
		start("access", "filter", "forward", -10)
		line("  meta mark set meta mark & 0xbfffffff")
		line("  meta nfproto ipv6 drop")
		line("  ct mark set ct mark | 0x40000000")
		for _, d := range devices {
			if d.Banned || g.state(d) == "quota" {
				line("  ether saddr %s drop", d.MAC)
			}
		}
		for _, ip := range g.destinationIPs(false) {
			line("  ip daddr %s drop", ip)
		}
		for _, d := range devices {
			if rate := g.directionalRate(d, true); rate > 0 {
				line("  ether saddr %s ip saddr %s limit rate over %d kbytes/second drop", d.MAC, d.IP, rate)
			}
		}
		for _, ip := range g.destinationIPs(true) {
			line("  ip daddr %s tcp dport { 80, 443 } return", ip)
		}
		line("  ip daddr { 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 224.0.0.0/4, 240.0.0.0/4 } drop")
		for _, d := range devices {
			if g.allowed(d) {
				line("  ether saddr %s ip saddr %s return", d.MAC, d.IP)
			}
		}
		line("  counter drop")
		line(" }")
		line(" chain replies { type filter hook forward priority -9; policy accept;")
		line("  oifname != %q return", c.LAN)
		line("  ct mark & 0x40000000 == 0 return")
		for _, ip := range g.destinationIPs(false) {
			line("  ip saddr %s drop", ip)
		}
		for _, d := range devices {
			if d.Banned || g.state(d) == "quota" {
				line("  ip daddr %s drop", d.IP)
			}
			if rate := g.directionalRate(d, false); rate > 0 {
				line("  ip daddr %s limit rate over %d kbytes/second drop", d.IP, rate)
			}
		}
		for _, ip := range g.destinationIPs(true) {
			line("  ip saddr %s ct state established return", ip)
		}
		for _, d := range devices {
			if !g.allowed(d) {
				line("  ip daddr %s drop", d.IP)
			}
		}
		line(" }")
		line(" chain usage { type filter hook postrouting priority 90; policy accept;")
		line("  ct mark & 0x40000000 == 0 return")
		for _, d := range devices {
			line("  ip saddr %s counter comment %q", d.IP, "ug:"+d.MAC+":u")
			line("  oifname %q ip daddr %s ip saddr != %s counter comment %q", c.LAN, d.IP, c.Gateway, "ug:"+d.MAC+":d")
		}
		line(" }")
	} else {
		line(" chain clear_setup_mark { type filter hook prerouting priority -99; policy accept;")
		line("  iifname %q meta mark & 0x40000000 != 0 meta mark set meta mark & 0xbfffffff", c.LAN)
		line(" }")
	}
	line("}")
	return b.String(), nil
}

func (g *Gate) wrtRefreshSetup() {
	if g.db.Config.Enabled {
		return
	}
	want := g.db.Config.AdminHash == "" && g.bootToken != "" && time.Now().Unix() <= g.bootExpiry
	if want == g.wrt.setup {
		return
	}
	if want && time.Since(g.wrt.checked) < 30*time.Second {
		return
	}
	g.wrt.checked = time.Now()
	if want {
		if err := g.wrtCheckAP(); err != nil {
			g.event("error", err.Error())
			return
		}
		rules, e := g.wrtRules(true)
		if e == nil {
			e = nftApply(rules)
		}
		if e != nil {
			g.event("error", "首次引导不可用，请直接打开 /install。"+e.Error())
			return
		}
	} else if err := g.fw.cleanup(); err != nil {
		g.event("error", err.Error())
		return
	}
	g.wrt.setup = want
}

func (g *Gate) wrtReconcile() error {
	if g.fw.installed {
		g.sample()
	}
	rules, err := g.wrtRules(false)
	if err != nil {
		return err
	}
	if err = nftApply(rules); err != nil {
		return err
	}
	g.fw.installed = true
	g.wrt.setup = false
	g.counters = map[string]uint64{}
	return g.save()
}

func (g *Gate) wrtHealth() {
	if !g.wrt.trial.IsZero() && !time.Now().Before(g.wrt.trial) {
		g.wrt.trial = time.Time{}
		g.db.Config.Enabled = false
		if err := g.fw.cleanup(); err != nil {
			g.event("error", err.Error())
		}
		g.event("network", "试运行未确认，已关闭认证")
		g.save()
		return
	}
	if !g.db.Config.Enabled || time.Since(g.wrt.checked) < 15*time.Second {
		return
	}
	g.wrt.checked = time.Now()
	e := g.wrtPreflight()
	if e == nil {
		for _, family := range []string{"bridge", "inet"} {
			if _, e = realRun("nft", "list", "table", family, "ufi_gate"); e != nil {
				break
			}
		}
	}
	if e != nil {
		g.db.Config.Enabled = false
		g.event("error", "网络环境变更，认证已停用，请核查。"+e.Error())
		if err := g.fw.cleanup(); err != nil {
			g.event("error", err.Error())
		}
		g.save()
	}
}

func (g *Gate) wrtCounters() (map[string]uint64, error) {
	out, err := realRun("nft", "-j", "list", "chain", "inet", "ufi_gate", "usage")
	if err != nil {
		return nil, err
	}
	var doc struct {
		Items []struct {
			Rule *struct {
				Comment string
				Expr    []struct{ Counter *struct{ Bytes uint64 } }
			}
		} `json:"nftables"`
	}
	if err = json.Unmarshal([]byte(out), &doc); err != nil {
		return nil, err
	}
	counts := map[string]uint64{}
	for _, item := range doc.Items {
		r := item.Rule
		if r == nil || !strings.HasPrefix(r.Comment, "ug:") {
			continue
		}
		for _, exp := range r.Expr {
			if exp.Counter != nil {
				counts[r.Comment] = exp.Counter.Bytes
			}
		}
	}
	return counts, nil
}
