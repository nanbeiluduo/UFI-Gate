package main

import (
	"bytes"
	"time"
)

type dnsOwner struct {
	mac, account string
	generation   uint64
}
type dnsKey struct {
	owner dnsOwner
	ip    string
}
type dnsHint struct {
	host  string
	until int64
}

func (g *Gate) dnsOwner(d *Device) dnsOwner {
	return dnsOwner{d.MAC, g.db.Guard.Logins[d.MAC], g.tracker.generation}
}

// Learn only answers to the exact forwarded A question. No event, notification
// or block is produced by a DNS request. A shared IP is ambiguous until expiry.
func (g *Gate) learnServices(owner dnsOwner, ip, name string, q, answer []byte) {
	if !hostOK(name) || len(q) < 17 || len(answer) < len(q) || answer[2]&0xfa != 0x80 || answer[3]&15 != 0 ||
		!bytes.Equal(q[:2], answer[:2]) || !bytes.Equal(q[12:], answer[12:len(q)]) {
		return
	}
	now := time.Now().Unix()
	addresses, e := answerIPsAt(answer, now, 0)
	if e != nil || len(addresses) == 0 {
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	s := &g.db.Guard
	d := g.db.Devices[owner.mac]
	if !s.Monitor.Enabled || !g.db.Config.Enabled || d == nil || d.IP != ip || g.dnsOwner(d) != owner {
		return
	}
	t := &g.tracker
	for dst, expiry := range addresses {
		if dst == g.db.Config.Gateway || expiry <= now {
			continue
		}
		t.remember(dnsKey{owner, dst}, name, now, expiry)
	}
}
func (t *tracker) remember(key dnsKey, host string, now, expiry int64) {
	initMap(&t.dns)
	prev, ok := t.dns[key]
	if ok && prev.until > now && prev.host != host {
		host = ""
		expiry = max(expiry, prev.until)
	}
	if !ok && len(t.dns) >= 2048 {
		for k := range t.dns {
			delete(t.dns, k)
			break
		}
	}
	t.dns[key] = dnsHint{host, expiry}
}
func (t *tracker) infer(key dnsKey, now int64) (verdict, string) {
	hint := t.dns[key]
	if hint.host == "" || hint.until <= now {
		return verdict{}, ""
	}
	if sig := t.lib.domainRule(hint.host, flowKey{}, true); sig != nil {
		return sig.verdict("DNS 关联", "中"), hint.host
	}
	return verdict{}, hint.host
}
