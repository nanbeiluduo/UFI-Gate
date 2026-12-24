package main

import (
	"strings"
	"time"
)

type Watch struct{ Subject, Kind, Value, Action string }

func (r Watch) valid(g *Gate) bool {
	if r.Subject != "" && r.Subject != "minor" && !g.subject(r.Subject) {
		return false
	}
	if !contains([]string{"notify", "device", "account"}, r.Action) {
		return false
	}
	switch r.Kind {
	case "black", "white":
		return r.Value == ""
	case "app":
		return r.Value == "QUIC" || contains(g.tracker.info().Apps, r.Value)
	case "site":
		return hostOK(strings.TrimPrefix(r.Value, "*."))
	}
	return false
}
func hostOK(s string) bool {
	if len(s) == 0 || len(s) > 253 || !strings.Contains(s, ".") {
		return false
	}
	for _, c := range s {
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '.' || c == '-') {
			return false
		}
	}
	return !strings.Contains(s, "..") && s[0] != '.' && s[len(s)-1] != '.'
}

type ServiceUsage struct {
	MAC, Account, App, Category string
	AppID, CategoryID           int
	Source, Confidence          string
	Up, Down, Packets           uint64
	Last                        int64
}
type Monitor struct {
	Enabled bool
	Rules   map[string]Watch
	Stats   map[string]*ServiceUsage
}

func (g *Gate) watchHit(mac, app, host string) bool {
	return g.monitorHit(mac, verdict{app: app, confidence: "高"}, host, "", false)
}
func (g *Gate) monitorHit(mac string, result verdict, host, ip string, inferred bool) bool {
	app := result.app
	if result.ignored {
		return false
	}
	s := &g.db.Guard
	if !s.Monitor.Enabled {
		return false
	}
	changed := false
	for id, r := range s.Monitor.Rules {
		if r.Subject != "" && !contains(s.keys(mac), r.Subject) && !(r.Subject == "minor" && s.minor(mac)) {
			continue
		}
		name := host
		trusted := !inferred
		evidence := "域名"
		if inferred {
			evidence = "DNS 关联"
		}
		switch r.Kind {
		case "app":
			if app != r.Value {
				continue
			}
			if result.confidence == "低" && app != "QUIC" {
				continue
			}
			name = app
			evidence = result.source
			trusted = result.confidence == "高"
		case "site":
			if ip != "" && ip == r.Value {
				name = ip
				trusted = true
				evidence = "目标 IP"
			} else if !matches(host, []string{r.Value}) {
				continue
			}
		case "black":
			if ip != "" && matches(ip, g.db.Config.Black) {
				name = ip
				trusted = true
				evidence = "目标 IP"
			} else if host == "" || !matches(host, g.db.Config.Black) {
				continue
			}
		case "white":
			if ip != "" && matches(ip, g.db.Config.White) {
				name = ip
				trusted = true
				evidence = "目标 IP"
			} else if host == "" || !matches(host, g.db.Config.White) {
				continue
			}
		default:
			continue
		}
		action := "已通知"
		target := ""
		if trusted && r.Action == "device" {
			target = "d:" + mac
			action = "已封禁设备"
		}
		if trusted && r.Action == "account" {
			if a := s.Logins[mac]; a != "" {
				target = "a:" + a
				action = "已封禁账号 " + a
			} else {
				action = "没有关联账号，仅通知"
			}
		}
		if target != "" && s.Until[target] != -1 {
			initMap(&s.Until)
			s.Until[target] = -1
			changed = true
		}
		if !trusted && r.Action != "notify" {
			action = "证据不足，仅通知"
		}
		if evidence != "" {
			name += "（" + evidence + "）"
		}
		dedup := "monitor:" + id + ":" + mac + ":" + target
		g.notify("monitor", mac+" 命中 "+name+"，"+action, "monitor", dedup, true)
	}
	return changed
}

func (g *Gate) captureLoop() {
	for {
		select {
		case <-g.ctx.Done():
			return
		case <-time.After(2 * time.Second):
		}
		g.mu.Lock()
		enabled := g.db.Config.Enabled && g.db.Guard.Monitor.Enabled
		lan := g.db.Config.LAN
		if !enabled {
			if g.tracker.flows != nil || g.tracker.dns != nil {
				g.tracker.reset()
			}
			g.tracker.status = "未采集"
		} else if demo {
			g.tracker.status = "演示模式 · 不采集网络报文"
		}
		g.mu.Unlock()
		if enabled && !demo {
			err := g.capture(lan)
			if err != nil {
				g.mu.Lock()
				g.tracker.status = "采集不可用 · " + err.Error()
				g.mu.Unlock()
			}
		}
	}
}
