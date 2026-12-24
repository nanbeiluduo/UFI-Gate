package main

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const dpiFixture = `#version local
#format v4.0
#class video 3 视频
3001~Stream:[tcp;;443|80;video.test;;]
3002~News:[tcp;;!8080|!20-30;news.test;;]
3003~Chat:[tcp;5555;443;^chat[0-9]+[.]test$;;]
3004~Asset:[tcp;;80;;^/movie/.*;]
3005~Binary:[udp;5555;1000-2000;;;0:01|1:02|-1:ff;MAGIC;0]
3006~Hidden:[tcp;;;skip.test;;;;1]
3007~Guess:[tcp;;555;;;]
3008~Suffix:[tcp;;443;deo.test;;]
3009~Fallback:[tcp;;8443;video.test;;]
3010~Token:[udp;;1111;;;;hello;0]`

func dpiLib(t testing.TB, body string) *Library {
	t.Helper()
	l, err := parseLibrary([]byte(body))
	if err != nil {
		t.Fatal(err)
	}
	return l
}
func dpiGate(t *testing.T) *Gate {
	g := testGate(t)
	g.db.Config.Enabled = true
	g.db.Guard.Monitor.Enabled = true
	g.tracker.lib = dpiLib(t, dpiFixture)
	g.db.Guard.init()
	g.db.Guard.Monitor.Rules = map[string]Watch{"r": {Kind: "app", Value: "Stream", Action: "device"}}
	return g
}

func TestDPIWithoutBundledLibrary(t *testing.T) {
	g := testGate(t)
	g.db.Config.Enabled = true
	g.db.Guard.init()
	m := &g.db.Guard.Monitor
	m.Enabled = true
	info := g.tracker.info()
	if info.LoadFailed || info.Patterns != 0 || info.Version != "" || info.Apps == nil || len(info.Apps) != 0 {
		t.Fatal(info)
	}
	app := Watch{Kind: "app", Value: "Stream", Action: "device"}
	site := Watch{Kind: "site", Value: "video.test", Action: "notify"}
	if app.valid(g) || !site.valid(g) {
		t.Fatal("wrong feature requirements")
	}
	m.Rules = map[string]Watch{"site": site, "old": app}
	p := dpiPacket(1, 16, 443, dpiTLS("video.test"), false, false)
	if g.observe(p, false, 1) || len(g.db.Notifications) != 1 || len(m.Stats) != 1 {
		t.Fatal("website monitoring must work without a library")
	}
	for _, row := range m.Stats {
		if row.App != "未识别" || row.Up != uint64(len(p)) {
			t.Fatal(row)
		}
	}
	path := filepath.Join(dir, "oaf.bin")
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("unexpected database")
	}
	if err := g.installLibrary([]byte(dpiFixture), dpiLib(t, dpiFixture)); err != nil {
		t.Fatal(err)
	}
	var reloaded tracker
	if !app.valid(g) || reloaded.info().Version != "local" || !g.observe(p, false, 2) {
		t.Fatal("library install/reload")
	}
	if err := os.WriteFile(path, []byte("bad"), 0600); err != nil {
		t.Fatal(err)
	}
	var broken tracker
	if info := broken.info(); !info.LoadFailed || info.Apps == nil || info.Patterns != 0 {
		t.Fatal(info)
	}
}

func TestDPISelection(t *testing.T) {
	l := dpiLib(t, dpiFixture)
	if l.Skipped != 0 || l.States <= 1 {
		t.Fatal(l.FeatureInfo)
	}
	for _, v := range []struct {
		proto                 string
		src, dst              int
		host, path, data, app string
	}{
		{"tcp", 5555, 443, "cdn.video.test", "", "", "Stream"},
		{"tcp", 5555, 8443, "cdn.video.test", "", "", "Fallback"},
		{"tcp", 5555, 443, "chat25.test", "", "", "Chat"},
		{"tcp", 5554, 443, "chat25.test", "", "", ""},
		{"tcp", 5555, 8080, "news.test", "", "", ""},
		{"tcp", 5555, 21, "news.test", "", "", ""},
		{"tcp", 5555, 80, "news.test", "", "", "News"},
		{"tcp", 5555, 80, "other.test", "/movie/123", "", "Asset"},
		{"udp", 5555, 1001, "", "", "\x01\x02MAGIC\xff", "Binary"},
		{"udp", 5555, 1001, "", "", "\x01\x02MAGIC\x0f", ""},
		{"udp", 5555, 1001, "", "", "\x01\x02\xff", ""},
		{"udp", 5555, 1111, "", "", "hello", "Token"},
		{"tcp", 5555, 555, "", "", "", "Guess"},
		{"udp", 1234, 443, "", "", "\xc0\x00\x00\x00\x01xyz", "QUIC"},
		{"udp", 1234, 443, "", "", "\x40\x00\x00\x00\x01xyz", ""},
		{"udp", 1234, 9090, "", "", "\xc0\x6b\x33\x43\xcfabc", "QUIC"},
	} {
		got := l.classify(flowKey{proto: v.proto, localPort: v.src, port: v.dst}, v.host, v.path, []byte(v.data))
		if got.app != v.app {
			t.Errorf("%+v -> %+v", v, got)
		}
		if got.app == "Stream" && (got.id != 3001 || got.classID != 3 || got.confidence != "高") {
			t.Fatal(got)
		}
	}
	for _, spec := range []string{"tcp;;65536;;;", "tcp;;!bad;;;", "udp;;500-200;;;", "tcp;abc;80;;;", "tcp;;;[;;", "tcp;;;;;:00", "tcp;;;example.test;;;;7"} {
		if _, ok := parseSignature(spec); ok {
			t.Errorf("accepted %q", spec)
		}
	}
}

func dpiPacket(seq uint32, flags byte, dst uint16, data []byte, udp, down bool) []byte {
	head := 40
	if udp {
		head = 28
	}
	p := make([]byte, head+len(data))
	put := binary.BigEndian.PutUint16
	p[0] = 0x45
	p[9] = 6
	put(p[2:], uint16(len(p)))
	client, server := []byte{127, 0, 0, 1}, []byte{192, 0, 2, 7}
	sport := uint16(5555)
	if down {
		client, server = server, client
		sport, dst = dst, sport
	}
	copy(p[12:], client)
	copy(p[16:], server)
	put(p[20:], sport)
	put(p[22:], dst)
	if udp {
		p[9] = 17
		put(p[24:], uint16(8+len(data)))
	} else {
		binary.BigEndian.PutUint32(p[24:], seq)
		p[32] = 0x50
		p[33] = flags
	}
	copy(p[head:], data)
	return p
}
func dpiTLS(host string) []byte {
	msg := make([]byte, 54)
	msg[0] = 1
	msg[4] = 3
	msg[5] = 3
	msg[41] = 1
	put := binary.BigEndian.PutUint16
	put(msg[43:], uint16(len(host)+9))
	put(msg[47:], uint16(len(host)+5))
	put(msg[49:], uint16(len(host)+3))
	put(msg[52:], uint16(len(host)))
	msg = append(msg, host...)
	put(msg[2:], uint16(len(msg)-4))
	record := func(p []byte) []byte { h := []byte{22, 3, 3, 0, 0}; put(h[3:], uint16(len(p))); return append(h, p...) }
	return append(record(msg[:30]), record(msg[30:])...)
}
func TestDPIReplay(t *testing.T) {
	for _, data := range [][]byte{[]byte("GET /a HTTP/1.1\r\nHost: cdn.video.test:80\r\n\r\n"), dpiTLS("cdn.video.test")} {
		for _, cut := range []int{1, 5, 11, len(data) - 3} {
			g := dpiGate(t)
			seq := uint32(0xfffffff0)
			syn := dpiPacket(seq-1, 2, 443, nil, false, false)
			resp := dpiPacket(100, 18, 443, nil, false, true)
			tail := dpiPacket(seq+uint32(cut), 16, 443, data[cut:], false, false)
			head := dpiPacket(seq, 16, 443, data[:cut], false, false)
			for i, p := range [][]byte{syn, resp, tail, tail, head, head} {
				if hit := g.observe(p, i == 1, 100); hit != (i == 4) {
					t.Fatalf("cut %d index %d hit %v", cut, i, hit)
				}
			}
			if len(g.db.Notifications) != 1 || len(g.tracker.streams) != 0 {
				t.Fatal("duplicate alert or leaked prefix")
			}
			var n, total uint64
			for _, r := range g.db.Guard.Monitor.Stats {
				if r.App != "Stream" && r.Packets != 0 {
					t.Fatal(r)
				}
				n += r.Packets
				total += r.Up + r.Down
			}
			if n != 6 || total != uint64(6*40+2*len(data)) {
				t.Fatal(n, total)
			}
		}
	}
}
func TestDPICaptureIdentity(t *testing.T) {
	g := dpiGate(t)
	p := dpiPacket(1, 16, 443, dpiTLS("video.test"), false, false)
	wrong := [6]byte{2, 0, 0, 0, 0, 3}
	if g.observeDevice(p, false, 2, &wrong) || len(g.tracker.flows) != 0 {
		t.Fatal("accepted stale MAC binding")
	}
	good := [6]byte{2, 0, 0, 0, 0, 2}
	if !g.observeDevice(p, false, 2, &good) {
		t.Fatal("current MAC not accepted")
	}
	g.db.Guard.Monitor.Enabled = false
	g.tracker.reset()
	if g.observeDevice(p, false, 3, &good) || len(g.tracker.flows) != 0 {
		t.Fatal("disabled capture")
	}
}
func TestDPICompactAndIDs(t *testing.T) {
	lib := dpiLib(t, "#version local\n#format v3.0\n#class video 3 视频\n3008 同名:[tcp;;1234;;;00:73:01:00:02:00]\n3009 同名:[tcp;;1235;;;00:73:01:00:02:00]")
	var m Monitor
	for _, port := range []int{1234, 1235} {
		f := &flow{key: flowKey{proto: "tcp", port: port}}
		f.result = lib.classify(f.key, "", "", []byte{0x73, 0, 0})
		if f.result.app != "同名" || f.result.classID != 3 || f.result.confidence == "高" {
			t.Fatal(f.result)
		}
		m.account(f, 30, false, 1, true)
	}
	if len(m.Stats) != 2 {
		t.Fatal("different IDs merged")
	}
}
func TestDPIEvidence(t *testing.T) {
	for _, tc := range []struct {
		app    string
		port   uint16
		udp    bool
		data   string
		notify int
	}{
		{"Stream", 443, false, "GET / HTTP/1.1\r\nHost: video.test.bad.test\r\n\r\n", 1},
		{"Hidden", 443, false, "GET / HTTP/1.1\r\nHost: skip.test\r\n\r\n", 0},
		{"QUIC", 443, true, "\xc0\x00\x00\x00\x01xyz", 1},
		{"Guess", 555, false, "unknown", 0},
	} {
		g := dpiGate(t)
		g.db.Guard.Monitor.Rules["r"] = Watch{Kind: "app", Value: tc.app, Action: "device"}
		if g.observe(dpiPacket(1, 16, tc.port, []byte(tc.data), tc.udp, false), false, 1) || len(g.db.Notifications) != tc.notify {
			t.Fatal(tc)
		}
	}
}
func TestDPIDNSIsolation(t *testing.T) {
	g := dpiGate(t)
	mac := g.db.Config.AdminMAC
	d := g.db.Devices[mac]
	q := []byte{1, 2, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 5, 'v', 'i', 'd', 'e', 'o', 4, 't', 'e', 's', 't', 0, 0, 1, 0, 1}
	a := append(bytes.Clone(q), 192, 12, 0, 1, 0, 1, 0, 0, 0, 3, 0, 4, 192, 0, 2, 7)
	a[2] = 129
	a[7] = 1
	o := g.dnsOwner(d)
	now := time.Now().Unix()
	key := dnsKey{o, "192.0.2.7"}
	g.learnServices(o, d.IP, "video.test", q, a)
	if len(g.db.Notifications) != 0 || g.tracker.dns[key].host != "video.test" {
		t.Fatal("DNS query fired alert or failed to learn")
	}
	packet := dpiPacket(1, 16, 443, []byte("unknown"), false, false)
	if g.observe(packet, false, now) || len(g.db.Notifications) != 1 {
		t.Fatal("DNS should notify only on traffic")
	}
	for _, v := range g.db.Guard.Monitor.Stats {
		if v.Source != "DNS 关联" || v.Confidence != "中" {
			t.Fatal(v)
		}
	}
	if _, name := g.tracker.infer(key, now+5); name != "" {
		t.Fatal("short TTL extended")
	}
	g.db.Guard.Logins[mac] = "second"
	if _, name := g.tracker.infer(dnsKey{g.dnsOwner(d), key.ip}, now); name != "" {
		t.Fatal("account leak")
	}
	if _, name := g.tracker.infer(dnsKey{dnsOwner{mac: "another"}, key.ip}, now); name != "" {
		t.Fatal("device leak")
	}
	g.tracker.remember(key, "other.test", now, now+10)
	if _, name := g.tracker.infer(key, now); name != "" {
		t.Fatal("shared IP guessed")
	}
	g.tracker.reset()
	g.learnServices(o, d.IP, "video.test", q, a)
	if len(g.tracker.dns) != 0 {
		t.Fatal("stale response accepted")
	}
}
func TestDPILimits(t *testing.T) {
	g := dpiGate(t)
	for i := 0; i < maxStreams+5; i++ {
		g.observe(dpiPacket(1, 16, uint16(1000+i), []byte("GET "), false, false), false, 1)
	}
	if len(g.tracker.streams) != maxStreams || g.tracker.metrics.PrefixLimit != 5 {
		t.Fatal("unbounded TCP")
	}
	g.tracker.sweep(15)
	if len(g.tracker.streams) != 0 {
		t.Fatal("expired TCP")
	}
	for i := 0; i < maxFlows+2; i++ {
		g.observe(dpiPacket(0, 2, uint16(i), nil, false, false), false, 20)
	}
	if len(g.tracker.flows) > maxFlows || g.tracker.metrics.Evictions == 0 {
		t.Fatal("flow cache")
	}
	g.tracker.sweep(201)
	if len(g.tracker.flows) != 0 {
		t.Fatal("stale connections")
	}
	for i := 0; i < maxPackets; i++ {
		g.observe(dpiPacket(1, 16, 443, nil, false, false), false, 300)
	}
	if g.observe(dpiPacket(1, 16, 443, dpiTLS("video.test"), false, false), false, 300) {
		t.Fatal("exceeded budget")
	}
}

// Slow independent reference: earliest end position, longest terminal,
// then input order, with the same transport filter.
func linearDomain(l *Library, host string, key flowKey) *signature {
	var best *signature
	end := len(host) + 1
	for i := range l.Rules {
		s := &l.Rules[i]
		if s.pattern != nil || s.domain == "" || !s.accepts(key.proto, key.localPort, key.port) {
			continue
		}
		start := strings.Index(host, s.domain)
		if start < 0 {
			continue
		}
		stop := start + len(s.domain)
		if stop < end || stop == end && len(s.domain) > len(best.domain) {
			best = s
			end = stop
		}
	}
	if best == nil {
		for _, i := range l.regex {
			s := &l.Rules[i]
			if s.accepts(key.proto, key.localPort, key.port) && s.pattern.MatchString(host) {
				return s
			}
		}
	}
	return best
}
func TestDPIIndexReference(t *testing.T) {
	libs := []*Library{dpiLib(t, dpiFixture)}
	for _, key := range []string{"OAF_ZIP", "OAF_BIN"} {
		if path := os.Getenv(key); path != "" {
			data, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			libs = append(libs, dpiLib(t, string(data)))
		}
	}
	for _, l := range libs {
		checked := 0
		for _, s := range l.Rules {
			if s.domain == "" || s.pattern != nil {
				continue
			}
			for _, port := range []int{80, 443, 8443} {
				key := flowKey{proto: s.proto, localPort: 5555, port: port}
				h := "test." + s.domain
				if got, want := l.domainRule(h, key, false), linearDomain(l, h, key); got != want {
					t.Fatalf("%s got %+v want %+v", h, got, want)
				}
				checked++
			}
		}
		t.Log(l.Version, "states", l.States, "comparisons", checked)
	}
}
func BenchmarkDPIIndex(b *testing.B) {
	var rules strings.Builder
	rules.WriteString("#version bench\n#format v4.0\n")
	for i := 0; i < 1000; i++ {
		fmt.Fprintf(&rules, "%d~app%d:[tcp;;;app%d.example.test;;]\n", 1000+i, i, i)
	}
	lib := dpiLib(b, rules.String())
	key := flowKey{proto: "tcp", port: 443}
	host := "cdn.app999.example.test"
	b.Run("AC", func(b *testing.B) {
		for b.Loop() {
			lib.domainRule(host, key, false)
		}
	})
	b.Run("linear", func(b *testing.B) {
		for b.Loop() {
			linearDomain(lib, host, key)
		}
	})
}
func BenchmarkDPICached(b *testing.B) {
	g := &Gate{}
	g.db.Config.Enabled = true
	g.db.Guard.Monitor.Enabled = true
	g.db.Devices = map[string]*Device{"d": {MAC: "d", IP: "127.0.0.1"}}
	g.tracker.lib = dpiLib(b, dpiFixture)
	p := dpiPacket(0, 16, 443, dpiTLS("video.test"), false, false)
	g.observe(p, false, 1)
	for b.Loop() {
		g.observe(p, false, 1)
	}
}
