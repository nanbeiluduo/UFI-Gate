package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"math/rand"
	"testing"
	"time"
)

func TestLargePortalAndNotices(t *testing.T) {
	g := testGate(t)
	theme := sampleTheme()
	theme.Schema = 2
	theme.Pattern = "waves"
	var buf bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 205, 205))
	rand.New(rand.NewSource(21)).Read(img.Pix)
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	photo := "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
	theme.Backdrop = photo
	for i := 0; i < 5; i++ {
		theme.Shared = append(theme.Shared, ThemeBlock{Type: "image", Image: photo})
	}
	theme.Shared = append(theme.Shared, ThemeBlock{Type: "notice", Notice: &NoticeRule{Mode: "popup", ID: "hello", Daily: 2, Seconds: 1}, Children: []ThemeBlock{{Type: "text", Text: "OK"}}})
	data := map[string]any{"action": "publish", "theme": theme}
	raw, _ := json.Marshal(data)
	if len(raw) <= 1<<20 {
		t.Fatal("fixture too small")
	}
	if w := call(g.adminHandler(), "/admin-api/portal-theme", "POST", data, true, g); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String()[:min(180, w.Body.Len())])
	}
	if readThemes().Published == nil || readThemes().Published.Backdrop != photo {
		t.Fatal("lost theme")
	}
	if w := call(g.adminHandler(), "/admin-api/config", "POST", data, true, g); w.Code != 413 {
		t.Fatal(w.Code)
	}
	claim := func(g *Gate) bool {
		w := call(g.portalHandler(), "/api/portal-notice", "POST", map[string]string{"id": "hello", "page": "login"}, false, g)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
		var yes bool
		if err := json.Unmarshal(w.Body.Bytes(), &yes); err != nil {
			t.Fatal(err)
		}
		return yes
	}
	if !claim(g) || !claim(g) || claim(g) {
		t.Fatal("wrong daily limit")
	}
	h, err := loadGate()
	if err != nil {
		t.Fatal(err)
	}
	defer h.cancel()
	if claim(h) {
		t.Fatal("restart lost count")
	}
	h.db.Devices["02:00:00:00:00:02"].Day = "2000-01-01"
	if !claim(h) {
		t.Fatal("new day did not reset count")
	}
}
func TestNoticeSchedule(t *testing.T) {
	n := NoticeRule{ID: "n", Mode: "popup", Start: "2026-12-18T22:00", End: "2026-12-21T08:00", Days: []int{5}, From: "22:00", To: "02:00"}
	if !n.valid() {
		t.Fatal("schedule")
	}
	for s, want := range map[string]bool{"2026-12-18T21:59": false, "2026-12-18T22:00": true, "2026-12-19T01:59": true, "2026-12-19T02:00": false, "2026-12-19T22:30": false, "2026-12-25T23:01": false} {
		now, _ := time.ParseInLocation(minuteLayout, s, zone)
		if n.active(now) != want {
			t.Error(s)
		}
	}
	n.Seconds = 301
	if n.valid() {
		t.Error("invalid countdown")
	}
}

func TestPublishedNoticeFiltering(t *testing.T) {
	g := testGate(t)
	g.db.Config.AdminHash = "initialized"
	theme := sampleTheme()
	theme.Schema = 2
	rule := &NoticeRule{Mode: "banner", ID: "weather", Disabled: true}
	theme.Shared = []ThemeBlock{{Type: "notice", Notice: rule, Text: "private draft"}}
	publish := func(rev int) {
		v := map[string]any{"revision": rev, "theme": theme, "action": "publish"}
		w := call(g.adminHandler(), "/admin-api/portal-theme", "POST", v, true, g)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	public := func() int {
		w := call(g.portalHandler(), "/api/portal-theme", "GET", nil, false, g)
		var v PortalTheme
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &v) != nil {
			t.Fatal(w.Code, w.Body.String())
		}
		return len(v.Shared)
	}
	publish(0)
	if public() != 0 || len(g.currentTheme().Shared) != 1 {
		t.Fatal("inactive announcement leaked or damaged snapshot")
	}
	rule.Disabled = false
	publish(1)
	if public() != 1 {
		t.Fatal("cached theme did not change after publication")
	}
	theme.Shared = append(theme.Shared, theme.Shared[0])
	if validateTheme(theme) == nil {
		t.Fatal("duplicate ID")
	}
}
