package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

// Themes never contain executable markup or authentication controls.
type ThemeBlock struct {
	Detail   string       `json:"detail,omitempty"`
	Variant  string       `json:"variant,omitempty"`
	Logo     string       `json:"logo,omitempty"`
	Ratio    string       `json:"ratio,omitempty"`
	Width    int          `json:"width,omitempty"`
	Notice   *NoticeRule  `json:"notice,omitempty"`
	Size     int          `json:"size,omitempty"`
	Color    string       `json:"color,omitempty"`
	Type     string       `json:"type"`
	Text     string       `json:"text,omitempty"`
	Image    string       `json:"image,omitempty"`
	URL      string       `json:"url,omitempty"`
	Align    string       `json:"align,omitempty"`
	Children []ThemeBlock `json:"children,omitempty"`
}
type ThemePage struct {
	Before []ThemeBlock `json:"before"`
	After  []ThemeBlock `json:"after"`
}
type PortalTheme struct {
	Pattern    string               `json:"pattern,omitempty"`
	Backdrop   string               `json:"backdrop,omitempty"`
	Schema     int                  `json:"schema"`
	Accent     string               `json:"accent"`
	Background string               `json:"background"`
	Radius     int                  `json:"radius"`
	Pages      map[string]ThemePage `json:"pages"`
	Shared     []ThemeBlock         `json:"shared"`
}
type ThemeStore struct {
	Revision  int          `json:"revision"`
	Draft     *PortalTheme `json:"draft"`
	Published *PortalTheme `json:"published"`
	Previous  *PortalTheme `json:"previous"`
}

var themeColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

func validateTheme(t *PortalTheme) error {
	if t == nil {
		return nil
	}
	bad := errors.New("主题无效，请检查格式、图片和组件数量（最多 80 个）")
	if (t.Schema != 1 && t.Schema != 2) || !themeColor.MatchString(t.Accent) || !themeColor.MatchString(t.Background) || t.Radius < 0 || t.Radius > 32 || len(t.Pages) != 4 {
		return bad
	}
	if !oneOf(t.Pattern, "", "plain", "dots", "grid", "waves", "aurora", "rings", "diagonal") || (t.Schema == 1 && (t.Pattern != "" || t.Backdrop != "")) {
		return bad
	}
	if err := themeImage(t.Backdrop); err != nil {
		return err
	}
	ids := map[string]bool{}
	count := 0
	var blocks func([]ThemeBlock, int) error
	blocks = func(items []ThemeBlock, depth int) error {
		if depth > 2 {
			return bad
		}
		for _, b := range items {
			count++
			if depth > 0 && (b.Type == "container" || b.Notice != nil) {
				return bad
			}
			if (b.Size != 0 && (b.Size < 14 || b.Size > 40)) || (b.Color != "" && !themeColor.MatchString(b.Color)) {
				return bad
			}
			if count > themeBlocks || len(b.Text) > 2000 || (b.Align != "" && b.Align != "left" && b.Align != "center" && b.Align != "right") {
				return bad
			}
			if len(b.Detail) > 2000 || !oneOf(b.Ratio, "", "auto", "1:1", "4:3", "3:2", "16:9", "3:1", "5:2", "9:16") || b.Width < 0 || b.Width > 100 || !oneOf(b.Variant, "", "wave", "glass", "sunset", "forest", "ink", "simple") {
				return bad
			}
			if t.Schema == 1 && (b.Detail != "" || b.Variant != "" || b.Logo != "" || b.Ratio != "" || b.Width != 0 || b.Notice != nil) {
				return bad
			}
			if b.Logo != "" {
				if b.Type != "hero" {
					return bad
				}
				if _, _, err := decodeLogo(b.Logo); err != nil {
					return err
				}
			}
			if b.Notice != nil {
				if b.Type != "notice" || !b.Notice.valid() || ids[b.Notice.ID] {
					return errors.New("公告编号重复或时间、频次、阅读时长无效")
				}
				ids[b.Notice.ID] = true
			}
			switch b.Type {
			case "text", "notice", "button", "divider", "space", "image", "container":
			case "hero", "title", "faq", "tip", "place", "contact", "hours", "pair", "network", "usage", "quota", "status", "expiry", "rate", "address", "date", "badge", "steps", "quote", "info", "warning", "support", "guide", "welcome":
				if t.Schema != 2 {
					return bad
				}
			default:
				return bad
			}
			if b.Image != "" {
				if b.Type != "image" && b.Type != "hero" {
					return bad
				}
				if e := themeImage(b.Image); e != nil {
					return e
				}
			}
			if b.URL != "" {
				u, e := url.Parse(b.URL)
				if b.Type != "button" || e != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" || u.User != nil || len(b.URL) > 2048 {
					return bad
				}
			}
			if len(b.Children) > 0 && b.Type != "container" && b.Notice == nil {
				return bad
			}
			if len(b.Children) > 0 {
				if e := blocks(b.Children, depth+1); e != nil {
					return e
				}
			}
		}
		return nil
	}
	for _, k := range []string{"login", "waiting", "success", "restricted"} {
		p, ok := t.Pages[k]
		if !ok {
			return bad
		}
		if e := blocks(p.Before, 0); e != nil {
			return e
		}
		if e := blocks(p.After, 0); e != nil {
			return e
		}
	}
	return blocks(t.Shared, 0)
}
func readThemes() ThemeStore {
	var s ThemeStore
	b, e := os.ReadFile(filepath.Join(dir, "portal-theme.json"))
	if e != nil || len(b) > themeStoreLimit || json.Unmarshal(b, &s) != nil {
		return ThemeStore{}
	}
	if validateTheme(s.Published) != nil {
		s.Published = nil
	}
	if validateTheme(s.Draft) != nil {
		s.Draft = nil
	}
	if validateTheme(s.Previous) != nil {
		s.Previous = nil
	}
	return s
}

// Called with g.mu held. Cache only the published version, never the draft
// or the rollback images. Every successful write invalidates this snapshot.
func (g *Gate) currentTheme() *PortalTheme {
	if !g.publishedLoaded {
		var snapshot struct{ Published *PortalTheme }
		if raw, err := os.ReadFile(filepath.Join(dir, "portal-theme.json")); err == nil && len(raw) <= themeStoreLimit && json.Unmarshal(raw, &snapshot) == nil && validateTheme(snapshot.Published) == nil {
			g.publishedTheme = snapshot.Published
		}
		g.publishedLoaded = true
	}
	return g.publishedTheme
}
func (g *Gate) publicTheme(w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" {
		http.Error(w, "方法不支持", 405)
		return
	}
	g.mu.Lock()
	theme := g.currentTheme()
	g.mu.Unlock()
	w.Header().Set("Cache-Control", "no-store")
	if theme == nil {
		reply(w, 200, nil)
		return
	}
	// Scheduling must not remove inactive announcements from the snapshot.
	visible := *theme
	visible.Pages = make(map[string]ThemePage, len(theme.Pages))
	for k, p := range theme.Pages {
		visible.Pages[k] = p
	}
	visible.hideInactive(time.Now().In(zone))
	reply(w, 200, &visible)
}

// Called only after the existing administrator device, session and origin checks.
func (g *Gate) themeAPI(w http.ResponseWriter, r *http.Request) bool {
	if r.URL.Path != "/admin-api/portal-theme" {
		return false
	}
	w.Header().Set("Cache-Control", "no-store")
	s := readThemes()
	if r.Method == "GET" {
		reply(w, 200, s)
		return true
	}
	if r.Method != "POST" {
		http.Error(w, "方法不支持", 405)
		return true
	}
	var v struct {
		Action   string       `json:"action"`
		Revision int          `json:"revision"`
		Theme    *PortalTheme `json:"theme"`
	}
	decodeError := func(err error) {
		var large *http.MaxBytesError
		if errors.As(err, &large) {
			reply(w, 413, map[string]string{"error": "主题请求异常过大"})
		} else {
			fail(w, err)
		}
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, themeRequestLimit))
	d.DisallowUnknownFields()
	if e := d.Decode(&v); e != nil {
		decodeError(e)
		return true
	}
	if e := d.Decode(new(any)); e != io.EOF {
		if e == nil {
			e = errors.New("无效 JSON")
		}
		decodeError(e)
		return true
	}
	if v.Revision != s.Revision {
		reply(w, 409, map[string]string{"error": "主题已在其他窗口修改，请重新加载后编辑"})
		return true
	}
	switch v.Action {
	case "save", "publish":
		if v.Theme == nil {
			fail(w, errors.New("缺少主题"))
			return true
		}
		if e := validateTheme(v.Theme); e != nil {
			fail(w, e)
			return true
		}
		s.Draft = v.Theme
		if v.Action == "publish" {
			s.Previous = s.Published
			s.Published = v.Theme
		}
	case "rollback":
		s.Published, s.Previous = s.Previous, s.Published
	case "reset":
		s.Previous = s.Published
		s.Published = nil
	default:
		fail(w, errors.New("未知主题操作"))
		return true
	}
	s.Revision++
	b, e := json.Marshal(s)
	if len(b) > themeStoreLimit {
		e = errors.New("主题历史异常过大")
	}
	if e == nil {
		e = atomicWrite(filepath.Join(dir, "portal-theme.json"), b)
	}
	if e != nil {
		fail(w, e)
	} else {
		g.publishedTheme = nil
		g.publishedLoaded = false
		reply(w, 200, s)
	}
	return true
}
