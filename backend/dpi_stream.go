package main

import (
	"bytes"
	"encoding/binary"
	"strings"
)

const (
	maxPrefix  = 8192
	maxStreams = 128
	maxPackets = 256
	maxFlows   = 4096
)

// Only retain the initial bytes while a header is incomplete. The bitmap
// accepts out-of-order ranges, with the first observation winning on overlap.
type tcpPrefix struct {
	data       [maxPrefix]byte
	seen       [maxPrefix / 64]uint64
	contiguous int
	expires    int64
}

func (p *tcpPrefix) add(offset int, data []byte) bool {
	if offset < 0 {
		if -offset >= len(data) {
			return false
		}
		data = data[-offset:]
		offset = 0
	}
	if offset >= maxPrefix {
		return false
	}
	for j, b := range data[:min(len(data), maxPrefix-offset)] {
		i := offset + j
		bit := uint64(1) << (i % 64)
		if p.seen[i/64]&bit == 0 {
			p.data[i] = b
			p.seen[i/64] |= bit
		}
	}
	start := p.contiguous
	for p.contiguous < maxPrefix {
		i := p.contiguous
		if p.seen[i/64]&(uint64(1)<<(i%64)) == 0 {
			break
		}
		p.contiguous++
	}
	return start != p.contiguous
}

var httpMethods = []string{"GET ", "POST ", "HEAD ", "OPTIONS ", "PUT ", "DELETE ", "PATCH ", "CONNECT ", "TRACE "}

func headerCandidate(p []byte) bool {
	if len(p) == 0 || p[0] == 22 {
		return true
	}
	for _, method := range httpMethods {
		n := min(len(method), len(p))
		if string(p[:n]) == method[:n] {
			return true
		}
	}
	return false
}

// Returns host, HTTP request target and whether more bytes are needed.
func readHeader(p []byte) (string, string, bool) {
	if len(p) == 0 {
		return "", "", true
	}
	if p[0] == 22 {
		return readClientHello(p)
	}
	if !headerCandidate(p) {
		return "", "", false
	}
	end := bytes.Index(p, []byte("\r\n\r\n"))
	if end < 0 {
		return "", "", true
	}
	first, headers, _ := bytes.Cut(p[:end], []byte("\r\n"))
	_, rest, ok := bytes.Cut(first, []byte(" "))
	uri, version, complete := bytes.Cut(rest, []byte(" "))
	if !ok || !complete || !bytes.HasPrefix(version, []byte("HTTP/")) || len(uri) == 0 {
		return "", "", false
	}
	var host string
	for line := range bytes.SplitSeq(headers, []byte("\r\n")) {
		if len(line) > 5 && bytes.EqualFold(line[:5], []byte("host:")) {
			if host != "" {
				return "", "", false
			}
			h, _, _ := strings.Cut(strings.ToLower(strings.TrimSpace(string(line[5:]))), ":")
			h = strings.TrimSuffix(h, ".")
			if hostOK(h) {
				host = h
			}
		}
	}
	return host, string(uri[:min(2048, len(uri))]), false
}

// A ClientHello may span both TCP segments and TLS records. Concatenate
// handshake bytes only when a second TLS record is actually present.
func readClientHello(p []byte) (string, string, bool) {
	var msg []byte
	for records := 0; records < 16; records++ {
		if len(p) < 5 {
			return "", "", true
		}
		if p[0] != 22 || p[1] != 3 {
			return "", "", false
		}
		size := int(binary.BigEndian.Uint16(p[3:]))
		if size == 0 || size > maxPrefix {
			return "", "", false
		}
		if size+5 > len(p) {
			return "", "", true
		}
		if records == 0 {
			msg = p[5 : 5+size]
		} else {
			if records == 1 {
				msg = bytes.Clone(msg)
			}
			msg = append(msg, p[5:5+size]...)
		}
		p = p[5+size:]
		if len(msg) < 4 {
			continue
		}
		if msg[0] != 1 {
			return "", "", false
		}
		n := 4 + (int(msg[1]) << 16) + (int(msg[2]) << 8) + int(msg[3])
		if n > maxPrefix {
			return "", "", false
		}
		if len(msg) >= n {
			return helloSNI(msg[:n]), "", false
		}
	}
	return "", "", false
}

func helloSNI(msg []byte) string {
	// Handshake header, version, random, session ID, ciphers, compression.
	if len(msg) < 39 || msg[0] != 1 {
		return ""
	}
	u := binary.BigEndian.Uint16
	i := 39 + int(msg[38])
	if i+2 > len(msg) {
		return ""
	}
	i += 2 + int(u(msg[i:]))
	if i >= len(msg) {
		return ""
	}
	i += 1 + int(msg[i])
	if i+2 > len(msg) {
		return ""
	}
	end := i + 2 + int(u(msg[i:]))
	i += 2
	if end > len(msg) {
		return ""
	}
	for i+4 <= end {
		typ, n := u(msg[i:]), int(u(msg[i+2:]))
		i += 4
		if i+n > end {
			return ""
		}
		if typ == 0 && n >= 5 && msg[i+2] == 0 {
			l := int(u(msg[i+3:]))
			if l+5 > n || int(u(msg[i:]))+2 != n {
				return ""
			}
			h := strings.TrimSuffix(strings.ToLower(string(msg[i+5:i+5+l])), ".")
			if hostOK(h) {
				return h
			}
			return ""
		}
		i += n
	}
	return ""
}

func requestHost(p []byte) string {
	if len(p) > 5 && p[0] == 22 {
		return helloSNI(p[5:])
	}
	host, _, _ := readHeader(p)
	return host
}

func (t *tracker) header(f *flow, seq uint32, p []byte, now int64) (string, string) {
	if !f.started {
		f.base = seq
		f.started = true
	}
	offset := int(int32(seq - f.base))
	if offset < 0 && int64(offset)+int64(len(p)) <= 0 {
		return "", ""
	}
	if f.done {
		return "", ""
	}
	stream := t.streams[f]
	if stream == nil && offset == 0 {
		h, path, need := readHeader(p)
		if !need || len(p) >= maxPrefix {
			if need {
				t.metrics.PrefixLimit++
			}
			f.done = true
			return h, path
		}
	}
	if stream == nil {
		if offset >= maxPrefix || len(t.streams) >= maxStreams {
			f.done = true
			t.metrics.PrefixLimit++
			return "", ""
		}
		initMap(&t.streams)
		stream = &tcpPrefix{expires: now + 10}
		t.streams[f] = stream
	}
	if !stream.add(offset, p) {
		return "", ""
	}
	h, path, need := readHeader(stream.data[:stream.contiguous])
	if !need || stream.contiguous == maxPrefix {
		if need {
			t.metrics.PrefixLimit++
		}
		delete(t.streams, f)
		f.done = true
	}
	return h, path
}
