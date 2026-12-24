// SPDX-License-Identifier: GPL-2.0-or-later
// Go adaptation of OpenAppFilter 7.0.2 oaf/src/fwx_main.c, 2026-12-25.
// Copyright(c) 2026 destan19(TT) <www.fanchmwrt.com>. See web/OAF-NOTICE.txt.
package main

import (
	"bytes"
	"encoding/binary"
	"regexp"
	"strconv"
	"strings"
)

type portRange struct {
	lo, hi  int
	exclude bool
}
type signature struct {
	name, category, proto, domain, uri, search string
	id, classID, source                        int
	ignore, exclusions                         bool
	ports                                      []portRange
	pattern, request                           *regexp.Regexp
	dict                                       []octet
}
type octet struct {
	pos   int
	value byte
}

func parseSignature(spec string) (s signature, ok bool) {
	if len(spec) > 512 {
		return s, false
	}
	f := strings.Split(strings.TrimSpace(spec), ";")
	if len(f) < 5 || len(f) > 8 || f[0] != "tcp" && f[0] != "udp" {
		return s, false
	}
	s.proto = f[0]
	if f[1] != "" {
		n, e := strconv.ParseUint(strings.TrimSpace(f[1]), 10, 16)
		if e != nil {
			return s, false
		}
		s.source = int(n)
	}
	if f[2] != "" {
		for part := range strings.SplitSeq(f[2], "|") {
			part, neg := strings.CutPrefix(strings.TrimSpace(part), "!")
			l, h, both := strings.Cut(part, "-")
			if !both {
				h = l
			}
			lo, e := strconv.ParseUint(strings.TrimSpace(l), 10, 16)
			hi, err := strconv.ParseUint(strings.TrimSpace(h), 10, 16)
			if err != nil || e != nil || lo > hi || len(s.ports) >= 32 {
				return s, false
			}
			s.exclusions = s.exclusions || neg
			s.ports = append(s.ports, portRange{int(lo), int(hi), neg})
		}
	}
	s.domain = strings.ToLower(f[3])
	s.uri = f[4]
	if strings.ContainsAny(s.domain+s.uri, "{}") || len(s.domain) > 253 || len(s.uri) > 256 {
		return s, false
	}
	if strings.ContainsAny(s.domain, `*^$+?[]\`) {
		// Old v3 exports also use a leading wildcard without a dot.
		expr := s.domain
		if strings.HasPrefix(expr, "*.") {
			expr = ".*" + expr[1:]
		}
		var e error
		s.pattern, e = regexp.Compile(expr)
		if e != nil || s.pattern.MatchString("") {
			return s, false
		}
	}
	if s.uri != "" {
		var e error
		s.request, e = regexp.Compile(s.uri)
		if e != nil || s.request.MatchString("") {
			return s, false
		}
	}
	if len(f) > 5 && f[5] != "" {
		// v3 contains compact offset:value:offset:value sequences as well.
		dict := f[5]
		if !strings.Contains(dict, "|") && strings.Count(dict, ":") > 1 {
			pairs := strings.Split(dict, ":")
			if len(pairs)%2 != 0 || len(pairs) > 64 {
				return s, false
			}
			var b strings.Builder
			for i := 0; i < len(pairs); i += 2 {
				if i != 0 {
					b.WriteByte('|')
				}
				b.WriteString(pairs[i])
				b.WriteByte(':')
				b.WriteString(pairs[i+1])
			}
			dict = b.String()
		}
		for pair := range strings.SplitSeq(dict, "|") {
			k, v, _ := strings.Cut(pair, ":")
			pos, e := strconv.Atoi(k)
			n, err := strconv.ParseUint(v, 16, 8)
			if e != nil || err != nil || pos < -4096 || pos > 4096 || len(s.dict) >= 32 {
				return s, false
			}
			s.dict = append(s.dict, octet{pos, byte(n)})
		}
	}
	if len(f) > 6 {
		s.search = f[6]
	}
	if len(f) > 7 {
		switch f[7] {
		case "", "0":
		case "1":
			s.ignore = true
		default:
			return s, false
		}
	}
	return s, s.domain != "" || s.uri != "" || len(s.dict) > 0 || s.search != "" || s.source > 0 || len(s.ports) > 0
}

func (s *signature) accepts(proto string, src, dst int) bool {
	if proto != s.proto || s.source != 0 && src != s.source {
		return false
	}
	// af_match_port: a list containing an exclusion is a deny list.
	for _, p := range s.ports {
		if p.exclude == s.exclusions && dst >= p.lo && dst <= p.hi {
			return !p.exclude
		}
	}
	return s.exclusions || len(s.ports) == 0
}
func (s *signature) payloadMatches(data []byte) bool {
	for _, p := range s.dict {
		pos := p.pos
		if pos < 0 {
			pos += len(data)
		}
		if pos < 0 || pos >= len(data) || data[pos] != p.value {
			return false
		}
	}
	return s.search == "" || bytes.Contains(data, []byte(s.search))
}

// Sparse Aho-Corasick trie. Index zero is the root. Terminal lists preserve
// file order. Searching failure links handles overlapping suffixes without
// copying all suffix outputs into every node.
type acNode struct {
	first, next, fail, out int32
	ch                     byte
}
type domainIndex struct {
	nodes    []acNode
	root     [256]int32
	nextRule []int32
}

func (a *domainIndex) child(i int32, c byte) int32 {
	if i == 0 {
		return a.root[c]
	}
	for j := a.nodes[i].first; j != 0; j = a.nodes[j].next {
		if a.nodes[j].ch == c {
			return j
		}
	}
	return 0
}
func (a *domainIndex) step(i int32, c byte) int32 {
	for {
		j := a.child(i, c)
		if j != 0 || i == 0 {
			return j
		}
		i = a.nodes[i].fail
	}
}
func (l *Library) buildIndex() error {
	a := &l.index
	a.nodes = []acNode{{}}
	a.nextRule = make([]int32, len(l.Rules)+1)
	l.other = make(map[string][]int)
	for j := len(l.Rules) - 1; j >= 0; j-- {
		s := &l.Rules[j]
		if s.domain == "" || s.pattern != nil {
			continue
		}
		var i int32
		for k := 0; k < len(s.domain); k++ {
			c := s.domain[k]
			n := a.child(i, c)
			if n == 0 {
				if len(a.nodes) >= 131072 {
					return badLibrary
				}
				n = int32(len(a.nodes))
				a.nodes = append(a.nodes, acNode{next: a.nodes[i].first, ch: c})
				a.nodes[i].first = n
				if i == 0 {
					a.root[c] = n
				}
			}
			i = n
		}
		a.nextRule[j+1] = a.nodes[i].out
		a.nodes[i].out = int32(j + 1)
	}
	q := make([]int32, 1, len(a.nodes))
	for len(q) > 0 {
		i := q[0]
		q = q[1:]
		for j := a.nodes[i].first; j != 0; j = a.nodes[j].next {
			if i != 0 {
				a.nodes[j].fail = a.step(a.nodes[i].fail, a.nodes[j].ch)
			}
			q = append(q, j)
		}
	}
	for j := range l.Rules {
		s := &l.Rules[j]
		if s.domain == "" || s.pattern != nil || s.request != nil {
			l.other[s.proto] = append(l.other[s.proto], j)
		}
		if s.pattern != nil {
			l.regex = append(l.regex, j)
		}
	}
	l.States = len(a.nodes)
	return nil
}

func (l *Library) domainRule(host string, key flowKey, dns bool) *signature {
	if host == "" {
		return nil
	}
	var i int32
	a := &l.index
	for k := 0; k < len(host); k++ {
		i = a.step(i, host[k])
		for n := i; n != 0; n = a.nodes[n].fail {
			for r := a.nodes[n].out; r != 0; r = a.nextRule[r] {
				s := &l.Rules[r-1]
				if dns || s.accepts(key.proto, key.localPort, key.port) {
					return s
				}
			}
		}
	}
	for _, j := range l.regex {
		s := &l.Rules[j]
		if (dns || s.accepts(key.proto, key.localPort, key.port)) && s.pattern.MatchString(host) {
			return s
		}
	}
	return nil
}

type verdict struct {
	app, category, source, confidence string
	id, classID                       int
	ignored                           bool
}

func (s *signature) verdict(source, confidence string) verdict {
	return verdict{s.name, s.category, source, confidence, s.id, s.classID, s.ignore}
}

func isQUIC(dst int, p []byte) bool {
	if len(p) < 8 || p[0]&0x80 == 0 {
		return false
	}
	version := binary.BigEndian.Uint32(p[1:])
	return version == 1 || version == 0 || version == 0x6b3343cf || version >= 0xff000000 || dst == 443
}
func (l *Library) classify(key flowKey, host, path string, p []byte) verdict {
	if key.proto == "udp" && isQUIC(key.port, p) {
		return verdict{app: "QUIC", category: "网络协议", source: "QUIC", confidence: "低", id: 10}
	}
	if s := l.domainRule(host, key, false); s != nil {
		confidence := "中"
		// A keyword, partial host or loose pattern can match unrelated domains.
		if s.pattern == nil && strings.Contains(s.domain, ".") && (host == s.domain || strings.HasSuffix(host, "."+s.domain)) {
			confidence = "高"
		}
		source := "TLS SNI"
		if path != "" {
			source = "HTTP Host"
		}
		return s.verdict(source, confidence)
	}
	var weak verdict
	for _, i := range l.other[key.proto] {
		s := &l.Rules[i]
		if !s.accepts(key.proto, key.localPort, key.port) {
			continue
		}
		if s.domain != "" || s.uri != "" {
			if path != "" && s.request != nil && s.request.MatchString(path) {
				return s.verdict("HTTP URI", "中")
			}
			continue
		}
		if len(s.dict) == 0 && s.search == "" {
			if weak.app == "" {
				weak = s.verdict("端口", "低")
			}
			continue
		}
		if s.payloadMatches(p) {
			confidence := "中"
			if len(s.dict) >= 4 || len(s.search) >= 8 && len(s.dict) > 0 {
				confidence = "高"
			}
			return s.verdict("载荷特征", confidence)
		}
	}
	return weak
}
