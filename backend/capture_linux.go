package main

import (
	"net"
	"sync/atomic"
	"syscall"
	"time"
)

// Both deployment targets are little-endian ARM. SOCK_DGRAM strips Ethernet
// headers. Bind ETH_P_ALL to include outbound replies, then filter IPv4.
func (g *Gate) capture(lan string) error {
	iface, e := net.InterfaceByName(lan)
	if e != nil {
		return e
	}
	fd, e := syscall.Socket(syscall.AF_PACKET, syscall.SOCK_DGRAM|syscall.SOCK_CLOEXEC, 0)
	if e != nil {
		return e
	}
	defer syscall.Close(fd)
	if e = syscall.Bind(fd, &syscall.SockaddrLinklayer{Protocol: 0x0300, Ifindex: iface.Index}); e != nil {
		return e
	}
	if e = syscall.SetsockoptTimeval(fd, syscall.SOL_SOCKET, syscall.SO_RCVTIMEO, &syscall.Timeval{Sec: 1}); e != nil {
		return e
	}
	g.mu.Lock()
	generation := g.tracker.generation
	g.tracker.status = "正在采集 · " + lan
	g.mu.Unlock()

	// One socket reader, one ordered consumer. Never let a slow classifier
	// stall the socket or create unbounded goroutines on low-memory targets.
	ready := make(chan *packetBatch, 8)
	free := make(chan *packetBatch, 10)
	for i := 0; i < cap(free); i++ {
		free <- new(packetBatch)
	}
	stop := make(chan struct{})
	done := make(chan struct{})
	var readErr error
	var drops atomic.Uint64
	go func() {
		defer close(done)
		defer close(ready)
		readErr = readBatches(fd, free, ready, stop, &drops)
	}()
	defer func() { close(stop); <-done }()
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	for {
		var b *packetBatch
		select {
		case <-g.ctx.Done():
			return nil
		case <-tick.C:
		case batch, ok := <-ready:
			if !ok {
				return readErr
			}
			b = batch
		}
		g.mu.Lock()
		if !g.db.Guard.Monitor.Enabled || !g.db.Config.Enabled || lan != g.db.Config.LAN || generation != g.tracker.generation {
			g.mu.Unlock()
			return nil
		}
		g.tracker.metrics.QueueDrops += drops.Swap(0)
		if b == nil {
			g.tracker.sweep(time.Now().Unix())
		} else {
			block := false
			for i := 0; i < b.n; i++ {
				p := &b.frames[i]
				var mac *[6]byte
				if !p.down {
					mac = &p.mac
				}
				if g.observeDevice(p.data[:p.n], p.down, b.now, mac) {
					block = true
				}
			}
			if block {
				if err := g.reconcile(); err != nil {
					g.event("error", "监控封禁规则更新失败："+err.Error())
				}
			}
		}
		g.mu.Unlock()
		if b != nil {
			b.clear()
			free <- b
		}
	}
}

type capturePacket struct {
	data [2048]byte
	mac  [6]byte
	down bool
	n    int
}
type packetBatch struct {
	frames [16]capturePacket
	n      int
	now    int64
}

func (b *packetBatch) clear() {
	for i := 0; i < b.n; i++ {
		p := &b.frames[i]
		clear(p.data[:p.n])
	}
	b.n = 0
}

func readBatches(fd int, free, ready chan *packetBatch, stop <-chan struct{}, drops *atomic.Uint64) error {
	for {
		select {
		case <-stop:
			return nil
		default:
		}
		b := <-free
		for i := 0; i < len(b.frames); i++ {
			p := &b.frames[b.n]
			flags := 0
			if i != 0 {
				flags = syscall.MSG_DONTWAIT
			}
			n, from, err := syscall.Recvfrom(fd, p.data[:], flags)
			if err == syscall.EAGAIN || err == syscall.EINTR {
				break
			}
			if err != nil {
				return err
			}
			addr, ok := from.(*syscall.SockaddrLinklayer)
			if !ok || addr.Protocol != 0x0008 || n < 20 || addr.Halen != 6 {
				clear(p.data[:n])
				continue
			}
			p.down = addr.Pkttype == syscall.PACKET_OUTGOING
			copy(p.mac[:], addr.Addr[:6])
			p.n = n
			b.n++
		}
		b.now = time.Now().Unix()
		if b.n > 0 {
			select {
			case ready <- b:
				continue
			default:
				drops.Add(uint64(b.n))
				b.clear()
			}
		}
		free <- b
	}
}
