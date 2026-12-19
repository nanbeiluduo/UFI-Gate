//go:build openwrt

package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func wrtExample(t *testing.T) *Gate {
	g := testGate(t)
	g.wrt.ap = "wlan0"
	g.db.Config.LAN = "br-lan"
	g.db.Config.Gateway = "192.168.77.1"
	g.db.Config.White = []string{"203.0.113.7"}
	g.db.Config.Black = []string{"203.0.113.8"}
	d := g.device("02:00:00:00:00:04")
	d.IP = "192.168.77.18"
	d.Trusted = true
	d.ManualRateKBps = 123
	d = g.device("02:00:00:00:00:06")
	d.IP = "192.168.77.19"
	d.Banned = true
	return g
}

func TestWrtRules(t *testing.T) {
	g := wrtExample(t)
	for _, setup := range []bool{true, false} {
		rules, err := g.wrtRules(setup)
		if err != nil {
			t.Fatal(err)
		}
		for _, bad := range []string{"flush ruleset", "table inet fw4", "usb0", "rndis0", "443 redirect", "settings", "iptables"} {
			if strings.Contains(rules, bad) {
				t.Fatal(bad)
			}
		}
		for _, s := range []string{`iifname "wlan0"`, "tcp dport 80 redirect to :8090"} {
			if !strings.Contains(rules, s) {
				t.Fatal(s)
			}
		}
		if setup {
			if strings.Contains(rules, "drop") || strings.Contains(rules, "5354") || !strings.Contains(rules, "ip daddr 192.168.77.1 return") {
				t.Fatal(rules)
			}
		} else {
			for _, s := range []string{"ether saddr 02:00:00:00:00:06 drop", "ip saddr 192.168.77.18 return", "ct mark & 0x40000000 == 0 return", "meta nfproto ipv6 drop", "limit rate over 123 kbytes/second", "redirect to :5354"} {
				if !strings.Contains(rules, s) {
					t.Fatal(s)
				}
			}
		}
	}
	for _, bad := range []string{"usb0", "br-lan", "rndis0", "wlan0\";drop"} {
		g.wrt.ap = bad
		if _, err := g.wrtRules(false); err == nil {
			t.Fatal(bad)
		}
	}
}

func TestWrtCounters(t *testing.T) {
	g := wrtExample(t)
	demo = false
	g.fw.installed = true
	realRun = func(bin string, args ...string) (string, error) {
		if bin != "nft" {
			t.Fatal(bin)
		}
		return `{"nftables":[{"rule":{"expr":[{"counter":{"bytes":334}}],"comment":"ug:02:00:00:00:00:04:u"}},{"rule":{"expr":[{"counter":{"bytes":444}}],"comment":"ug:02:00:00:00:00:04:d"}}]}`, nil
	}
	g.sample()
	g.sample()
	d := g.db.Devices["02:00:00:00:00:04"]
	if d.Up != 334 || d.Down != 444 || d.SessionBytes != 778 {
		t.Fatal(d)
	}
}

func TestWrtOffload(t *testing.T) {
	g := testGate(t)
	realRun = func(cmd string, args ...string) (string, error) {
		if cmd == "uci" {
			return "0", nil
		}
		return "flowtable ft {", nil
	}
	if wrtCheckOffload() == nil {
		t.Fatal("runtime flowtable ignored")
	}
	if w := call(g.adminHandler(), "/admin-api/update", "GET", nil, true, g); w.Code != 200 {
		t.Fatal(w.Code)
	}
	if w := call(g.adminHandler(), "/admin-api/update/install", "POST", map[string]string{}, true, g); w.Code != 400 {
		t.Fatal(w.Code)
	}
}

func TestWrtTrial(t *testing.T) {
	g := testGate(t)
	old := nftApply
	defer func() { nftApply = old }()
	removed := false
	nftApply = func(batch string) error { removed = batch == wrtRemove; return nil }
	g.db.Config.Enabled = true
	g.wrt.trial = time.Now().Add(time.Minute)
	if e := g.save(); e != nil {
		t.Fatal(e)
	}
	raw, e := os.ReadFile(filepath.Join(dir, "state.json"))
	var db DB
	if e != nil || json.Unmarshal(raw, &db) != nil || db.Config.Enabled {
		t.Fatal("trial committed before confirmation")
	}
	g.wrt.trial = time.Now().Add(-time.Second)
	demo = false
	g.wrtHealth()
	if !removed || g.db.Config.Enabled {
		t.Fatal("trial not reverted")
	}
}

func TestWrtKernel(t *testing.T) {
	if os.Getenv("UFIG_NETNS_TEST") != "1" {
		t.Skip("requires private Linux network namespace")
	}
	g := wrtExample(t)
	for _, setup := range []bool{true, false, false} {
		rules, e := g.wrtRules(setup)
		if e != nil {
			t.Fatal(e)
		}
		if e = nftApply(rules); e != nil {
			t.Fatal(e)
		}
	}
	if _, e := g.wrtCounters(); e != nil {
		t.Fatal(e)
	}
	if e := nftApply(wrtRemove); e != nil {
		t.Fatal(e)
	}
}
