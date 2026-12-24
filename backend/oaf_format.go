// SPDX-License-Identifier: GPL-2.0-or-later
// Adapted 2026-12-25 for UFI-Gate from destan19/OpenAppFilter 7.0.2,
// open-app-filter/src/fwx_feature.c. See web/OAF-NOTICE.txt.
package main

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"io"
	"strings"
)

var badLibrary = errors.New("特征库格式或校验无效，请选择 OAF v3/v4 的 cfg、bin 或单库 zip")

func featureData(b []byte, depth int) ([]byte, error) {
	if depth > 3 || len(b) < 8 || len(b) > 8<<20 {
		return nil, badLibrary
	}
	if bytes.HasPrefix(b, []byte("PK")) {
		z, e := zip.NewReader(bytes.NewReader(b), int64(len(b)))
		if e != nil || len(z.File) > 5000 {
			return nil, badLibrary
		}
		var selected *zip.File
		for _, f := range z.File {
			if strings.HasSuffix(f.Name, ".bin") || strings.HasSuffix(f.Name, "feature.cfg") {
				if selected != nil || f.UncompressedSize64 > 8<<20 {
					return nil, badLibrary
				}
				selected = f
			}
		}
		if selected == nil {
			return nil, badLibrary
		}
		r, e := selected.Open()
		if e != nil {
			return nil, badLibrary
		}
		defer r.Close()
		data, e := io.ReadAll(io.LimitReader(r, 8<<20+1))
		if e != nil {
			return nil, badLibrary
		}
		return featureData(data, depth+1)
	}
	if b[0] == 31 && b[1] == 139 {
		gz, e := gzip.NewReader(bytes.NewReader(b))
		if e != nil {
			return nil, badLibrary
		}
		defer gz.Close()
		tr := tar.NewReader(io.LimitReader(gz, 24<<20))
		for i := 0; i < 5000; i++ {
			h, e := tr.Next()
			if e != nil {
				return nil, badLibrary
			}
			name := strings.TrimPrefix(h.Name, "./")
			if h.Typeflag == tar.TypeReg && (name == "feature.cfg" || name == "feature.bin") && h.Size <= 8<<20 {
				data, e := io.ReadAll(tr)
				if e != nil {
					return nil, badLibrary
				}
				return featureData(data, depth+1)
			}
		}
		return nil, badLibrary
	}
	if string(b[:4]) != "FWXB" {
		return b, nil
	}
	le := binary.LittleEndian
	if len(b) < 25 || b[4] != 1 || b[5] != 1 || le.Uint16(b[6:]) != 24 || int(le.Uint32(b[8:])) != len(b)-24 {
		return nil, badLibrary
	}
	// Upstream FWXB v1 reader, including its little-endian block layout and CRC.
	key := [4]uint32{0x8f4c29a1, 0x73b6d502, 0xc14e87f3, 0x2ad95b60}
	ctr := le.Uint64(b[16:])
	data := bytes.Clone(b[24:])
	for i := 0; i < len(data); i += 8 {
		x, y, sum := uint32(ctr), uint32(ctr>>32), uint32(0)
		for round := 0; round < 32; round++ {
			x += (((y << 4) ^ (y >> 5)) + y) ^ (sum + key[sum&3])
			sum += 0x9e3779b9
			y += (((x << 4) ^ (x >> 5)) + x) ^ (sum + key[(sum>>11)&3])
		}
		var block [8]byte
		le.PutUint32(block[:], x)
		le.PutUint32(block[4:], y)
		for j := 0; j < 8 && i+j < len(data); j++ {
			data[i+j] ^= block[j]
		}
		ctr++
	}
	if crc32.ChecksumIEEE(data) != le.Uint32(b[12:]) {
		return nil, badLibrary
	}
	return data, nil
}
