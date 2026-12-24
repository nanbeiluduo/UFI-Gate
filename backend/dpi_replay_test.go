package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"net/netip"
	"os"
	"testing"
)

// Optional, offline differential replay. The expected app IDs at selected
// frame numbers may come from an independent capture on a reference gateway.
// Never transmit frames or print payloads, account IDs, IPs or hostnames.
type replayCase struct {
	Client   string
	Expected map[int]int
}

func replayPCAP(g *Gate, r io.Reader, c replayCase) (int, error) {
	client, e := netip.ParseAddr(c.Client)
	if e != nil || !client.Is4() || len(c.Expected) == 0 {
		return 0, fmt.Errorf("need one IPv4 client and expected frame labels")
	}
	d := g.db.Devices[g.db.Config.AdminMAC]
	d.IP = c.Client
	g.db.Guard.Monitor.Rules = nil
	var header [24]byte
	if _, e = io.ReadFull(r, header[:]); e != nil {
		return 0, e
	}
	var order binary.ByteOrder
	switch binary.BigEndian.Uint32(header[:]) {
	case 0xa1b2c3d4, 0xa1b23c4d:
		order = binary.BigEndian
	case 0xd4c3b2a1, 0x4d3cb2a1:
		order = binary.LittleEndian
	default:
		return 0, fmt.Errorf("expected classic PCAP")
	}
	link := order.Uint32(header[20:]) & 0xffff
	if link != 1 && link != 101 {
		return 0, fmt.Errorf("use Ethernet or raw IPv4")
	}
	buf := make([]byte, 65535)
	checked := 0
	for frame := 1; ; frame++ {
		if _, e = io.ReadFull(r, header[:16]); e == io.EOF {
			break
		} else if e != nil {
			return checked, e
		}
		size := order.Uint32(header[8:])
		if size > uint32(len(buf)) {
			return checked, fmt.Errorf("frame %d too large", frame)
		}
		p := buf[:size]
		if _, e = io.ReadFull(r, p); e != nil {
			return checked, e
		}
		if link == 1 {
			if len(p) < 14 || binary.BigEndian.Uint16(p[12:]) != 0x800 {
				continue
			}
			p = p[14:]
		}
		if len(p) < 20 || p[0]>>4 != 4 {
			continue
		}
		down := netip.AddrFrom4([4]byte(p[16:])) == client
		if !down && netip.AddrFrom4([4]byte(p[12:])) != client {
			continue
		}
		count := g.tracker.metrics.Frames
		g.observe(p, down, int64(order.Uint32(header[:4])))
		if want, ok := c.Expected[frame]; ok {
			if g.tracker.metrics.Frames == count {
				return checked, fmt.Errorf("untracked frame %d", frame)
			}
			got := g.tracker.recent.Front().Value.(*flow).result.id
			if got != want {
				return checked, fmt.Errorf("frame %d got app ID %d, want %d", frame, got, want)
			}
			checked++
		}
	}
	if checked != len(c.Expected) {
		return checked, fmt.Errorf("only %d of %d labels checked", checked, len(c.Expected))
	}
	return checked, nil
}

func TestDPIReplayPCAP(t *testing.T) {
	g := dpiGate(t)
	if path := os.Getenv("DPI_PCAP"); path != "" {
		file, e := os.Open(path)
		if e != nil {
			t.Fatal(e)
		}
		defer file.Close()
		raw, e := os.ReadFile(os.Getenv("DPI_LIBRARY"))
		if e != nil {
			t.Fatal(e)
		}
		g.tracker.lib = dpiLib(t, string(raw))
		b, e := os.ReadFile(os.Getenv("DPI_LABELS"))
		if e != nil {
			t.Fatal(e)
		}
		var labels replayCase
		if e = json.Unmarshal(b, &labels); e != nil {
			t.Fatal(e)
		}
		n, e := replayPCAP(g, file, labels)
		if e != nil {
			t.Fatal(e)
		}
		t.Logf("reference labels matched: %d", n)
		return
	}
	var trace bytes.Buffer
	put := func(n uint32) { binary.Write(&trace, binary.LittleEndian, n) }
	put(0xa1b2c3d4)
	put(0x00040002)
	put(0)
	put(0)
	put(65535)
	put(1)
	data := dpiTLS("video.test")
	packets := [][]byte{
		dpiPacket(99, 2, 443, nil, false, false),
		dpiPacket(100, 16, 443, data[:22], false, false),
		dpiPacket(122, 16, 443, data[22:], false, false),
		dpiPacket(1, 16, 443, []byte("response"), false, true),
		dpiPacket(1, 0, 443, []byte("\xc0\x00\x00\x00\x01xyz"), true, false),
	}
	for _, p := range packets {
		put(123)
		put(0)
		size := uint32(14 + len(p))
		put(size)
		put(size)
		trace.Write(make([]byte, 12))
		trace.Write([]byte{8, 0})
		trace.Write(p)
	}
	c := replayCase{"127.0.0.1", map[int]int{1: 0, 2: 0, 3: 3001, 4: 3001, 5: 10}}
	b := trace.Bytes()
	if n, e := replayPCAP(g, bytes.NewReader(b), c); e != nil || n != 5 {
		t.Fatal(n, e)
	}
	if _, e := replayPCAP(dpiGate(t), bytes.NewReader(b[:len(b)-1]), c); e == nil {
		t.Fatal("truncated frame accepted")
	}
	c.Expected[4] = 999
	if _, e := replayPCAP(dpiGate(t), bytes.NewReader(b), c); e == nil {
		t.Fatal("label mismatch not reported")
	}
}
