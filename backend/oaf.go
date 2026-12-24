// SPDX-License-Identifier: GPL-2.0-or-later
// Port of OpenAppFilter 7.0.2 fwx_config.c and fwx_custom_feature.c,
// Copyright(c) 2026 destan19(TT) <www.fanchmwrt.com>.
// UFI-Gate changes 2026-12-25: v3 headers, bounded userspace matcher.
package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf8"
)

type FeatureInfo struct {
	Version, Format           string
	LoadFailed                bool
	Apps                      []string
	Patterns, Skipped, States int
}
type Library struct {
	FeatureInfo
	Rules []signature
	index domainIndex
	other map[string][]int
	regex []int
}

func parseLibrary(raw []byte) (*Library, error) {
	data, e := featureData(raw, 0)
	if e != nil || len(data) > 2<<20 || !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
		return nil, badLibrary
	}
	lib := new(Library)
	category := "其他"
	classID := 0
	regexBytes := 0
	for line := range strings.Lines(strings.TrimPrefix(string(data), "\ufeff")) {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		f := strings.Fields(line)
		if line[0] == '#' {
			if len(f) > 1 {
				switch f[0] {
				case "#version":
					lib.Version = f[1]
				case "#format":
					lib.Format = f[1]
				case "#class":
					category = f[len(f)-1]
					classID = 0
					if len(f) >= 4 {
						classID, _ = strconv.Atoi(f[2])
					}
				}
			}
			continue
		}
		header, body, ok := strings.Cut(line, ":[")
		if !ok || len(header) > 128 || !strings.HasSuffix(body, "]") {
			lib.Skipped++
			continue
		}
		id, name, ok := strings.Cut(strings.Replace(header, "~", " ", 1), " ")
		n, e := strconv.Atoi(id)
		name = strings.TrimSpace(name)
		if !ok || e != nil || n <= 0 || name == "" || len(category) > 90 {
			lib.Skipped++
			continue
		}
		before := len(lib.Rules)
		for spec := range strings.SplitSeq(strings.TrimSuffix(body, "]"), ",") {
			if len(lib.Rules)+lib.Skipped >= 6000 {
				return nil, badLibrary
			}
			s, ok := parseSignature(spec)
			if !ok {
				lib.Skipped++
				continue
			}
			if s.pattern != nil || s.request != nil {
				regexBytes += len(s.domain) + len(s.uri) + 32
				if regexBytes > 32768 {
					return nil, badLibrary
				}
			}
			s.id = n
			s.classID = classID
			s.name = name
			s.category = category
			lib.Rules = append(lib.Rules, s)
		}
		if len(lib.Rules) > before {
			lib.Apps = append(lib.Apps, name)
		}
	}
	lib.Patterns = len(lib.Rules)
	if len(lib.Version) > 60 || lib.Version == "" || lib.Format != "v3.0" && lib.Format != "v4.0" || lib.Patterns == 0 {
		return nil, badLibrary
	}
	return lib, lib.buildIndex()
}

func (g *Gate) installLibrary(raw []byte, lib *Library) error {
	if err := atomicWrite(filepath.Join(dir, "oaf.bin"), raw); err != nil {
		return err
	}
	g.tracker.lib = lib
	g.tracker.reset()
	g.event("monitor", "特征库已更新 "+lib.Version)
	return nil
}
func (t *tracker) info() FeatureInfo {
	if t.lib != nil {
		return t.lib.FeatureInfo
	}
	// Cache the empty state too. Packet processing must not retry disk reads.
	data, err := os.ReadFile(filepath.Join(dir, "oaf.bin"))
	if err == nil {
		t.lib, err = parseLibrary(data)
	}
	if err != nil {
		t.lib = &Library{FeatureInfo: FeatureInfo{Apps: []string{}, LoadFailed: !os.IsNotExist(err)}}
	}
	return t.lib.FeatureInfo
}
