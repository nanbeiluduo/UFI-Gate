package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"
)

func TestGuardBudget(t *testing.T) {
	g := testGate(t)
	g.db.Config.Enabled = true
	d := g.device(g.db.Config.AdminMAC)
	d.Trusted = true
	other := g.device("02:00:00:00:00:04")
	other.IP = "192.168.1.11"
	other.Trusted = true
	s := &g.db.Guard
	s.init()
	s.Enabled = true
	s.Logins[d.MAC] = "child"
	s.Logins[other.MAC] = "child"
	s.Plans["a"] = Plan{Minutes: 1, MiB: 2, Up: 350, Down: 140}
	s.Plans["d"] = Plan{Minutes: 3, Up: 120, Down: 400}
	s.Bindings["a:child"] = Binding{Plan: "a"}
	s.Bindings["d:"+d.MAC] = Binding{Plan: "d"}
	if g.directionalRate(d, true) != 120 || g.directionalRate(d, false) != 140 {
		t.Fatal("strictest directional rates")
	}
	g.wrt.ap = "wlan0"
	rules, e := g.wrtRules(false)
	if e != nil || !strings.Contains(rules, "120 kbytes/second") || !strings.Contains(rules, "140 kbytes/second") {
		t.Fatal(e, rules)
	}
	now := time.Now()
	g.tickGuard(now.Add(-30 * time.Second))
	g.tickGuard(now)
	if s.Usage["a:child"].Seconds != 60 || s.Usage["d:"+d.MAC].Seconds != 30 || g.allowed(d) || g.allowed(other) {
		t.Fatal(s.Usage)
	}
	s.Enabled = false
	if !g.allowed(d) {
		t.Fatal("global toggle")
	}
	s.Enabled = true
	s.Bindings["a:child"] = Binding{Plan: "a", Paused: true}
	if !g.allowed(d) || !s.minor(d.MAC) {
		t.Fatal("device rule lost")
	}
	s.penalty("a:child", 200)
	s.Enabled = false
	if g.allowed(d) || s.Until["a:child"] > now.Unix()+3601 {
		t.Fatal("manual punishment or cap")
	}
	if e = g.save(); e != nil {
		t.Fatal(e)
	}
	reloaded, e := loadGate()
	if e != nil || reloaded.allowed(d) {
		t.Fatal("restart lost penalty", e)
	}
}
func TestGuardWindow(t *testing.T) {
	p := Plan{Start: 22 * 60, End: 6 * 60, MiB: 1, Minutes: 60}
	now := time.Date(2026, 3, 2, 23, 0, 0, 0, zone)
	u := balance(p, Budget{}, now)
	u.Bytes = 1 << 20
	u.Seconds = 50
	b := balance(p, u.Budget, now.Add(2*time.Hour))
	if !b.Exhausted || b.Seconds != 0 || b.BytesLeft != 0 {
		t.Fatal(b)
	}
	if balance(p, b.Budget, now.Add(7*time.Hour)).Exhausted {
		t.Fatal("outside time window")
	}
	b = balance(p, b.Budget, now.Add(24*time.Hour))
	if b.Exhausted || b.BytesLeft != 1<<20 {
		t.Fatal(b)
	}
}
func TestGuardQuiz(t *testing.T) {
	g := testGate(t)
	g.db.Config.Enabled = true
	d := g.device(g.db.Config.AdminMAC)
	d.Trusted = true
	s := &g.db.Guard
	s.init()
	s.Enabled = true
	g.db.Config.AdminHash = "initialized"
	key := "a:student"
	s.Plans["1"] = Plan{Minutes: 1, MiB: 1, Count: 1, RewardMinutes: 5, RewardMiB: 1, Extra: 1, WrongMinutes: 1}
	s.Bindings[key] = Binding{Plan: "1"}
	s.Bank = []Question{{ID: "q", Kind: "fill", Text: "test", Answer: "answer-secret"}}
	g.db.Accounts["student"] = Account{Name: "student", Hash: passwordHash("StudyPass123")}
	h := g.portalHandler()
	auth := call(h, "/api/auth", "POST", map[string]string{"Method": "account", "Username": "student", "Password": "StudyPass123"}, false, g)
	if auth.Code != 200 || s.Logins[d.MAC] != "student" {
		t.Fatal(auth.Body)
	}
	s.meter(d.MAC, 61, 3<<20, time.Now())
	if g.allowed(d) {
		t.Fatal("not blocked")
	}
	get := func() Quiz {
		resp := call(h, "/api/status", "GET", nil, false, g)
		var data struct{ Quiz Quiz }
		if resp.Code != 200 || json.Unmarshal(resp.Body.Bytes(), &data) != nil {
			t.Fatalf("status returned HTTP %d", resp.Code)
		}
		if strings.Contains(resp.Body.String(), "answer-secret") {
			t.Fatal("quiz disclosure")
		}
		return data.Quiz
	}
	answer := func(token, v string) int {
		return call(h, "/api/answer", "POST", map[string]string{"Token": token, "Answer": v}, false, g).Code
	}
	q := get()
	if q.Token == "" || answer(q.Token, "wrong") != 200 || get().Token != "" || call(h, "/api/challenge", "GET", nil, false, g).Code == 200 {
		t.Fatal("penalty bypass")
	}
	s.Until[key] = time.Now().Unix() - 1
	q = get()
	if q.Total != 2 || answer(q.Token, "answer-secret") != 200 || answer(q.Token, "answer-secret") == 200 || g.allowed(d) {
		t.Fatal("token or progress")
	}
	q = get()
	if q.Done != 1 || answer(q.Token, "answer-secret") != 200 || !g.allowed(d) {
		t.Fatal("reward")
	}
	b := balance(s.Plans["1"], s.Usage[key], time.Now())
	if b.SecondsLeft != 300 || b.BytesLeft != 1<<20 {
		t.Fatal(b)
	}
}
func TestGuardWorkbook(t *testing.T) {
	g := testGate(t)
	var x bytes.Buffer
	questionTemplate(&x)
	bank, e := readQuestions(x.Bytes())
	if e != nil || len(bank) != 2 || bank[1].Answer != "36" {
		t.Fatal(bank, e)
	}
	if err := g.db.Guard.replaceBank(bank); err != nil {
		t.Fatal(err)
	}
	if err := g.save(); err != nil {
		t.Fatal(err)
	}
	fresh, err := loadGate()
	if err != nil || len(fresh.db.Guard.Bank) != 2 {
		t.Fatal("lost workbook", err)
	}
	if _, e := readQuestions(x.Bytes()[:40]); e == nil {
		t.Fatal("corrupt zip")
	}
}
func TestGuardMonitor(t *testing.T) {
	g := testGate(t)
	g.db.Config.Enabled = true
	g.tracker.lib = dpiLib(t, dpiFixture)
	d := g.device(g.db.Config.AdminMAC)
	d.Trusted = true
	s := &g.db.Guard
	s.init()
	s.Logins[d.MAC] = "child"
	s.Monitor.Rules = map[string]Watch{"id": {Subject: "a:child", Kind: "app", Value: "Stream", Action: "account"}}
	pkt := make([]byte, 40)
	pkt[0] = 0x45
	pkt[9] = 6
	pkt[32] = 0x50
	copy(pkt[12:], []byte{127, 0, 0, 1, 192, 0, 2, 1})
	binary.BigEndian.PutUint16(pkt[22:], 80)
	pkt = append(pkt, []byte("GET / HTTP/1.1\r\nHost: www.video.test\r\n\r\n")...)
	binary.BigEndian.PutUint16(pkt[2:], uint16(len(pkt)))
	if g.observe(pkt, false, 1) || len(s.Monitor.Stats) > 0 {
		t.Fatal("disabled")
	}
	s.Monitor.Enabled = true
	if !g.observe(pkt, false, 1) || g.allowed(d) || len(g.db.Notifications) != 1 {
		t.Fatal("account ban")
	}
	if g.observe(pkt, false, 2) || len(g.db.Notifications) != 1 {
		t.Fatal("dedup")
	}
	for _, x := range s.Monitor.Stats {
		if x.App != "Stream" || x.Up != uint64(2*len(pkt)) {
			t.Fatal(x)
		}
	}
	pkt[21] = 1
	g.observe(pkt[:40], false, 3)
	if len(s.Monitor.Stats) != 2 {
		t.Fatal("missing unknown")
	}
	for i := 0; i < len(pkt); i++ {
		g.observe(pkt[:i], false, 4)
		requestHost(pkt[:i])
	}
}
func TestGuardLibrary(t *testing.T) {
	for _, key := range []string{"OAF_ZIP", "OAF_BIN"} {
		path := os.Getenv(key)
		if path == "" {
			continue
		}
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		lib, err := parseLibrary(data)
		if err != nil {
			t.Fatal(err)
		}
		t.Log(key, lib.Format, lib.Version, len(lib.Apps), lib.Patterns, lib.Skipped)
		if len(lib.Apps) < 10 {
			t.Fatal("incomplete import")
		}
		if key == "OAF_BIN" {
			data[len(data)-1] ^= 1
			if _, err = parseLibrary(data); err == nil {
				t.Fatal("CRC")
			}
		}
	}
	if _, err := parseLibrary([]byte("invalid")); err == nil {
		t.Fatal("bad input")
	}
}

func TestGuardTLSAndLists(t *testing.T) {
	host := "video.example.org"
	hello := make([]byte, 61)
	hello[0] = 22
	hello[5] = 1
	hello[46] = 1
	put := binary.BigEndian.PutUint16
	put(hello[48:], uint16(9+len(host)))
	put(hello[52:], uint16(5+len(host)))
	put(hello[54:], uint16(3+len(host)))
	put(hello[57:], uint16(len(host)))
	hello = append(hello[:59], []byte(host)...)
	if requestHost(hello) != host {
		t.Fatal("missing SNI")
	}
	for i := 0; i < len(hello); i++ {
		if requestHost(hello[:i]) != "" {
			t.Fatal("partial SNI")
		}
	}
	g := testGate(t)
	s := &g.db.Guard
	s.init()
	g.db.Config.Black = []string{"*.example.org"}
	mac := g.db.Config.AdminMAC
	s.Monitor.Enabled = true
	s.Monitor.Rules = map[string]Watch{"black": {Kind: "black", Subject: "minor", Action: "device"}}
	if g.watchHit(mac, "", host) {
		t.Fatal("unrelated device")
	}
	s.Plans["p"] = Plan{Name: "p"}
	s.Bindings["d:"+mac] = Binding{Plan: "p"}
	if !g.watchHit(mac, "", host) || !s.restriction(mac, time.Now()).Permanent {
		t.Fatal("missed list")
	}
	if g.guardChange(guardCommand{Action: "release", Key: "d:" + mac}) == nil {
		t.Fatal("release missing confirmation")
	}
	if g.guardChange(guardCommand{Action: "release", Key: "d:" + mac, Confirm: true}) != nil || s.restriction(mac, time.Now()).blocked() {
		t.Fatal("release")
	}
}
func TestGuardPermissionsAndPersistence(t *testing.T) {
	g := testGate(t)
	h := g.adminHandler()
	for _, path := range []string{"/admin-api/guard", "/admin-api/guard/template", "/admin-api/guard/features", "/admin-api/guard/import"} {
		if r := call(h, path, "GET", nil, false, g); r.Code == 200 {
			t.Fatal("guest read", path)
		}
		if r := call(h, path, "POST", map[string]string{"Action": "guard"}, false, g); r.Code == 200 {
			t.Fatal("guest write", path)
		}
	}
	s := &g.db.Guard
	if err := g.guardChange(guardCommand{Action: "plan", Plan: Plan{Name: "day", Minutes: 60}}); err != nil {
		t.Fatal(err)
	}
	for k := range s.Plans {
		key := "d:" + g.db.Config.AdminMAC
		if err := g.guardChange(guardCommand{Action: "bind", Key: key, Binding: Binding{Plan: k}}); err != nil {
			t.Fatal(err)
		}
		if err := g.guardChange(guardCommand{Action: "deletePlan", ID: k, Confirm: true}); err == nil {
			t.Fatal("removed bound plan")
		}
	}
	if err := g.save(); err != nil {
		t.Fatal(err)
	}
	g2, err := loadGate()
	if err != nil || !g2.db.Guard.minor(g.db.Config.AdminMAC) {
		t.Fatal("plan not persisted", err)
	}
}
