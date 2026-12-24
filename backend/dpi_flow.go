package main

import (
	"container/list"
	"encoding/binary"
	"net/netip"
	"strconv"
	"time"
)

type flowKey struct {
	mac, proto      string
	remote          uint32
	localPort, port int
	local           uint32
}
type flow struct {
	key                                     flowKey
	account                                 string
	last                                    int64
	packets                                 uint32
	base                                    uint32
	started, done, final, attempted, closed bool
	result                                  verdict
	row                                     *ServiceUsage
	pendingUp, pendingDown, pendingPackets  uint64
	element                                 *list.Element
}
type dpiMetrics struct {
	Frames, QueueDrops, Evictions, PrefixLimit uint64
}
type tracker struct {
	lib        *Library
	status     string
	generation uint64
	flows      map[flowKey]*flow
	recent     list.List
	streams    map[*flow]*tcpPrefix
	dns        map[dnsKey]dnsHint
	metrics    dpiMetrics
	lastClean  int64
}

func (t *tracker) reset() {
	*t = tracker{lib: t.lib, generation: t.generation + 1}
}
func (t *tracker) forget(f *flow) {
	delete(t.flows, f.key)
	delete(t.streams, f)
	t.recent.Remove(f.element)
}
func (t *tracker) sweep(now int64) {
	if now == t.lastClean {
		return
	}
	t.lastClean = now
	for f, p := range t.streams {
		if p.expires <= now {
			delete(t.streams, f)
			f.done = true
		}
	}
	for k, h := range t.dns {
		if h.until <= now {
			delete(t.dns, k)
		}
	}
	for t.recent.Len() > 0 {
		f := t.recent.Back().Value.(*flow)
		if now-f.last <= 180 {
			break
		}
		t.forget(f)
	}
}
func (t *tracker) connection(key flowKey, account string, now int64, syn bool, seq uint32) *flow {
	initMap(&t.flows)
	f := t.flows[key]
	if f != nil && (f.account != account || now-f.last > 180 || syn && (f.closed || !f.started || f.base != seq)) {
		t.forget(f)
		f = nil
	}
	if f == nil {
		if len(t.flows) >= maxFlows {
			t.forget(t.recent.Back().Value.(*flow))
			t.metrics.Evictions++
		}
		f = &flow{key: key, account: account, started: syn, base: seq}
		f.element = t.recent.PushFront(f)
		t.flows[key] = f
	} else {
		t.recent.MoveToFront(f.element)
	}
	f.last = now
	return f
}

// User-visible usage counts each IP packet once. On identification, move
// earlier bytes from this flow's provisional bucket, including SYN/replies.
// These counters never feed the gateway's authoritative quota accounting.
func (m *Monitor) bucket(f *flow) *ServiceUsage {
	v := f.result
	if v.app == "" {
		v = verdict{app: "未识别", category: "其他", source: "未知"}
	}
	key := f.key.mac + "\x00" + f.account + "\x00" + v.app + "\x00" + v.source + "\x00" + v.confidence + "\x00" + strconv.Itoa(v.id) + ":" + strconv.Itoa(v.classID)
	initMap(&m.Stats)
	if row := m.Stats[key]; row != nil {
		return row
	}
	if len(m.Stats) >= 1024 {
		if m.Stats["overflow"] == nil {
			m.Stats["overflow"] = &ServiceUsage{MAC: "全部", App: "其他汇总", Category: "其他"}
		}
		return m.Stats["overflow"]
	}
	row := &ServiceUsage{MAC: f.key.mac, Account: f.account, App: v.app, Category: v.category, Source: v.source, Confidence: v.confidence, AppID: v.id, CategoryID: v.classID}
	m.Stats[key] = row
	return row
}
func (m *Monitor) account(f *flow, n uint64, down bool, now int64, changed bool) {
	if f.row == nil || changed {
		prev := f.row
		f.row = m.bucket(f)
		if prev != nil && prev != f.row {
			prev.Up -= f.pendingUp
			prev.Down -= f.pendingDown
			prev.Packets -= f.pendingPackets
			f.row.Up += f.pendingUp
			f.row.Down += f.pendingDown
			f.row.Packets += f.pendingPackets
		}
	}
	row := f.row
	row.Last = now
	row.Packets++
	if down {
		row.Down += n
	} else {
		row.Up += n
	}
	if !f.final {
		f.pendingPackets++
		if down {
			f.pendingDown += n
		} else {
			f.pendingUp += n
		}
	}
}

func (g *Gate) observe(p []byte, down bool, now int64) bool {
	return g.observeDevice(p, down, now, nil)
}

// Check the socket's source MAC against the current LAN binding. Use stack
// buffers so the hot path needs no address strings allocated on the heap.
func (g *Gate) captureDevice(ip []byte, mac *[6]byte) *Device {
	if mac != nil {
		const hex = "0123456789abcdef"
		var buf [17]byte
		for i, b := range mac {
			if i != 0 {
				buf[3*i-1] = ':'
			}
			buf[3*i] = hex[b>>4]
			buf[3*i+1] = hex[b&15]
		}
		d := g.db.Devices[string(buf[:])]
		if d != nil && d.IP == string(ip) {
			return d
		}
		return nil
	}
	for _, d := range g.db.Devices {
		if d.IP == string(ip) {
			return d
		}
	}
	return nil
}
func (g *Gate) observeDevice(p []byte, down bool, now int64, mac *[6]byte) bool {
	s := &g.db.Guard
	m := &s.Monitor
	if !m.Enabled || !g.db.Config.Enabled || len(p) < 20 || p[0]>>4 != 4 {
		return false
	}
	u := binary.BigEndian.Uint16
	hdr := int(p[0]&15) * 4
	size := int(u(p[2:]))
	if hdr < 20 || size < hdr || hdr > len(p) {
		return false
	}
	p = p[:min(size, len(p))]
	local, remote := p[12:16], p[16:20]
	if down {
		local, remote = remote, local
	}
	var addr [15]byte
	d := g.captureDevice(netip.AddrFrom4([4]byte(local)).AppendTo(addr[:0]), mac)
	if d == nil {
		return false
	}
	dstAddr := netip.AddrFrom4([4]byte(remote))
	gateway := string(dstAddr.AppendTo(addr[:0])) == g.db.Config.Gateway
	proto := "other"
	sport, dport := 0, 0
	data := p[hdr:]
	var seq uint32
	var syn, closeFlow bool
	fragmented := u(p[6:])&0x3fff != 0
	if !fragmented && (p[9] == 6 || p[9] == 17) {
		if len(data) < 8 {
			return false
		}
		sport, dport = int(u(data)), int(u(data[2:]))
		if down {
			sport, dport = dport, sport
		}
		if dport == 53 {
			return false
		}
		if p[9] == 6 {
			proto = "tcp"
			if len(data) < 20 {
				return false
			}
			n := int(data[12]>>4) * 4
			if n < 20 || n > len(data) {
				return false
			}
			seq = binary.BigEndian.Uint32(data[4:])
			syn = !down && data[13]&2 != 0
			if syn {
				seq++
			}
			closeFlow = data[13]&5 != 0
			data = data[n:]
		} else {
			proto = "udp"
			length := int(u(data[4:]))
			if length < 8 || length > size-hdr {
				return false
			}
			data = data[8:min(len(data), length)]
		}
	} else {
		data = nil
	}
	if gateway && (down || proto != "tcp" || dport != 80 && dport != 443) {
		return false
	}
	t := &g.tracker
	t.metrics.Frames++
	t.sweep(now)
	key := flowKey{mac: d.MAC, proto: proto, localPort: sport, port: dport, local: binary.BigEndian.Uint32(local), remote: binary.BigEndian.Uint32(remote)}
	f := t.connection(key, s.Logins[d.MAC], now, syn, seq)
	f.packets++
	if closeFlow {
		f.closed = true
	}
	if f.packets > maxPackets || proto == "other" {
		f.final = true
		delete(t.streams, f)
	}
	var host, path string
	inspect := !down && !f.final && len(data) > 0 && len(p) == size
	if inspect && proto == "tcp" {
		host, path = t.header(f, seq, data, now)
	}
	if gateway {
		if host != "" && matches(host, g.db.Config.Black) {
			f.final = true
			return g.watchHit(d.MAC, "", host)
		}
		return false
	}
	previous := f.result
	block := false
	if inspect {
		dst := ""
		if len(t.dns) > 0 || len(m.Rules) > 0 {
			dst = dstAddr.String()
		}
		if t.lib == nil {
			t.info()
		}
		v := t.lib.classify(key, host, path, data)
		inferred := false
		if (v.app == "" || v.source == "端口") && host == "" && !f.attempted && t.streams[f] == nil {
			hint, name := t.infer(dnsKey{g.dnsOwner(d), dst}, now)
			if name != "" {
				inferred = true
				host = name
				if hint.app != "" {
					v = hint
				}
			}
		}
		if v.ignored {
			f.result = verdict{}
			f.final = true
		} else {
			if !inferred && host != "" && f.result.source == "DNS 关联" {
				f.result = verdict{}
			}
			if v.app != "" && (v.source != "端口" || f.result.app == "") {
				f.result = v
			}
			f.final = v.app != "" && v.source != "端口" && v.source != "DNS 关联"
			if len(m.Rules) > 0 && (!f.attempted || host != "" || f.result != previous) {
				block = g.monitorHit(d.MAC, v, host, dst, inferred)
			}
		}
		if t.streams[f] == nil {
			f.attempted = true
		}
		if f.final {
			delete(t.streams, f)
		}
	}
	if closeFlow {
		delete(t.streams, f)
	}
	m.account(f, uint64(size), down, now, previous != f.result)
	return block
}

func (g *Gate) engineInfo() map[string]any {
	t := &g.tracker
	t.sweep(time.Now().Unix())
	return map[string]any{"flows": len(t.flows), "streams": len(t.streams), "dns": len(t.dns), "metrics": t.metrics}
}
