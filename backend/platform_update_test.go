package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

type releaseRoundTrip func(*http.Request) (*http.Response, error)

func (rt releaseRoundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return rt(r) }

func TestUpdatePlatformIsolationAndMirror(t *testing.T) {
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	key := base64.StdEncoding.EncodeToString(pub)
	sign := func(raw []byte) []byte { return []byte(base64.StdEncoding.EncodeToString(ed25519.Sign(priv, raw))) }
	payload := []byte("signed release package")
	sum := sha256.Sum256(payload)
	hash := hex.EncodeToString(sum[:])
	m := UpdateManifest{Version: "2.0.1", Protocol: 1, MinVersion: "2.0.0"}
	for _, arch := range []string{wrtArch, wrtArch + "-offline"} {
		m.Assets = append(m.Assets, UpdateAsset{arch, "UFI-Gate-2.0.1-" + wrtArch + packageExtension(arch), hash, int64(len(payload))})
	}
	raw, _ := json.Marshal(m)
	if _, err := verifyManifest(raw, sign(raw), key); err == nil {
		t.Fatal("OpenWrt manifest accepted as Android")
	}
	arm, sig, armKey := signedFixture(t)
	if _, err := verifyPlatformManifest(arm, sig, armKey, true); err == nil {
		t.Fatal("Android accepted as OpenWrt")
	}
	if _, err := verifyPlatformManifest(raw, sign(arm), key, true); err == nil {
		t.Fatal("invalid signature accepted")
	}
	if _, err := verifyPlatformManifest(raw, sign(raw), key, true); err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	fake := releaseRoundTrip(func(r *http.Request) (*http.Response, error) {
		seen[r.URL.Host] = true
		body := []byte("wrong content")
		if r.URL.Host == "gh-proxy.com" {
			switch {
			case strings.HasSuffix(r.URL.Path, "update-openwrt.json"):
				body = raw
			case strings.HasSuffix(r.URL.Path, "update-openwrt.json.sig"):
				body = sign(raw)
			case strings.HasSuffix(r.URL.Path, ".apk"):
				body = payload
			default:
				t.Fatal(r.URL)
			}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(body))}, nil
	})
	client := &http.Client{Transport: fake}
	ctx := context.Background()
	if _, err := signedRelease(ctx, client, "2.0.0", key, true); err == nil {
		t.Fatal("wrong version accepted")
	}
	if _, err := signedRelease(ctx, client, "2.0.1", key, true); err != nil {
		t.Fatal(err)
	}
	if _, err := verifiedDownload(ctx, client, m.Version, m.Assets[0]); err != nil {
		t.Fatal(err)
	}
	if !seen["github.com"] || !seen["gh-proxy.com"] {
		t.Fatal(seen)
	}
	bad := m.Assets[0]
	bad.SHA256 = strings.Repeat("0", 64)
	if _, err := verifiedDownload(ctx, client, m.Version, bad); err == nil {
		t.Fatal("corrupt download accepted")
	}
	if openWrt {
		old := updatePublicKey
		defer func() { updatePublicKey = old }()
		updatePublicKey = key
		g := &Gate{ctx: ctx, httpClient: client}
		info := g.checkRelease()
		if info.Error != "" || info.Version != "2.0.1" || info.Manifest == nil {
			t.Fatal(info)
		}
	}
}

func TestOpenWrtUpgradeHealthAndRollback(t *testing.T) {
	oldDir := dir
	defer func() { dir = oldDir }()
	for _, tc := range []struct {
		installFail, healthFail, rollbackFail bool
		want                                  string
	}{
		{false, false, false, "success"}, {true, false, false, "rolled_back"},
		{false, true, false, "rolled_back"}, {false, true, true, "rollback_failed"},
	} {
		dir = t.TempDir()
		steps := ""
		install := func(kind string) error {
			steps += kind
			if kind == "new" && tc.installFail || kind == "old" && tc.rollbackFail {
				return errors.New("install failure")
			}
			return nil
		}
		health := func(v string) error {
			if tc.healthFail && v == "9.0.0" {
				return errors.New("health failure")
			}
			return nil
		}
		err := runWrtTransaction(UpdateStatus{Version: "9.0.0"}, install, health)
		status := readUpdateStatus()
		if status.Phase != tc.want || (err == nil) != (tc.want == "success") || (steps == "newold") != (tc.want != "success") {
			t.Fatal(status, steps, err)
		}
	}
}
