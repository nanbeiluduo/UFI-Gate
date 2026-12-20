package main

import (
	"errors"
	"net/http"
	"regexp"
	"time"
)

// Allow every block its own photo, logo and escaped text. Bound malformed input
// independently of the normal request limit, including chunked transfers.
const (
	themeBlocks       = 80
	photoBytes        = 256 << 10
	themeRequestLimit = (themeBlocks + 1) * ((photoBytes+32768)*4/3 + 64<<10)
	themeStoreLimit   = 3*themeRequestLimit + 4096
)

func themeImage(s string) error {
	if s == "" {
		return nil
	}
	_, _, err := decodeInlineImage(s, photoBytes, 1920, "图片须为不超过 256 KiB、1920 × 1920 的 PNG、JPEG 或 GIF")
	return err
}
func oneOf(s string, options ...string) bool {
	for _, option := range options {
		if s == option {
			return true
		}
	}
	return false
}

type NoticeRule struct {
	ID       string `json:"id"`
	Mode     string `json:"mode"`
	Disabled bool   `json:"disabled,omitempty"`
	Daily    int    `json:"daily,omitempty"`
	Seconds  int    `json:"seconds,omitempty"`
	Button   string `json:"button,omitempty"`
	Start    string `json:"start,omitempty"`
	End      string `json:"end,omitempty"`
	From     string `json:"from,omitempty"`
	To       string `json:"to,omitempty"`
	Days     []int  `json:"days,omitempty"`
}

var noticeID = regexp.MustCompile("^[a-zA-Z0-9_-]{1,64}$")

const minuteLayout = "2006-01-02T15:04"

func (n *NoticeRule) valid() bool {
	if !noticeID.MatchString(n.ID) || !oneOf(n.Mode, "popup", "banner") || n.Seconds < 0 || n.Seconds > 300 || n.Daily < 0 || n.Daily > 100 || len(n.Button) > 128 {
		return false
	}
	for _, s := range []string{n.Start, n.End} {
		if s != "" {
			if t, e := time.Parse(minuteLayout, s); e != nil || t.Format(minuteLayout) != s {
				return false
			}
		}
	}
	if n.Start != "" && n.End != "" && n.Start >= n.End {
		return false
	}
	if n.From != "" || n.To != "" {
		for _, s := range []string{n.From, n.To} {
			if t, e := time.Parse("15:04", s); e != nil || t.Format("15:04") != s {
				return false
			}
		}
		if n.From == n.To {
			return false
		}
	}
	var seen [7]bool
	for _, v := range n.Days {
		if v < 0 || v > 6 || seen[v] {
			return false
		}
		seen[v] = true
	}
	return true
}

// Ranges are half-open. Overnight windows belong to their starting weekday.
func (n *NoticeRule) active(now time.Time) bool {
	date := now.Format(minuteLayout)
	if n.Disabled || date < n.Start || (n.End != "" && date >= n.End) {
		return false
	}
	clock := now.Format("15:04")
	if n.From != "" {
		if n.From < n.To {
			if clock < n.From || clock >= n.To {
				return false
			}
		} else if clock < n.From {
			if clock >= n.To {
				return false
			}
			now = now.AddDate(0, 0, -1)
		}
	}
	for _, day := range n.Days {
		if int(now.Weekday()) == day {
			return true
		}
	}
	return len(n.Days) == 0
}

func (t *PortalTheme) hideInactive(now time.Time) {
	visible := func(list []ThemeBlock) []ThemeBlock {
		out := make([]ThemeBlock, 0, len(list))
		for _, b := range list {
			if b.Notice == nil || b.Notice.active(now) {
				out = append(out, b)
			}
		}
		return out
	}
	for key, page := range t.Pages {
		page.Before = visible(page.Before)
		page.After = visible(page.After)
		t.Pages[key] = page
	}
	t.Shared = visible(t.Shared)
}

// Charge one impression on this device before displaying a limited popup.
// The browser cannot supply a MAC, a quota, a clock or an unpublished rule.
func (g *Gate) claimNotice(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" || !sameOrigin(r) {
		http.Error(w, "forbidden", 403)
		return
	}
	var req struct {
		ID   string
		Page string
	}
	if err := body(w, r, &req); err != nil || !noticeID.MatchString(req.ID) {
		fail(w, errors.New("公告参数无效"))
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	deny := func() { reply(w, 200, false) }
	mac, err := g.peerMAC(r)
	if err != nil {
		deny()
		return
	}
	t := g.currentTheme()
	if t == nil {
		deny()
		return
	}
	p, ok := t.Pages[req.Page]
	if !ok {
		deny()
		return
	}
	for _, list := range [][]ThemeBlock{p.Before, p.After, t.Shared} {
		for _, b := range list {
			n := b.Notice
			if n == nil || n.ID != req.ID || n.Mode != "popup" || !n.active(time.Now().In(zone)) {
				continue
			}
			if n.Daily > 0 {
				d := g.device(mac)
				if d.NoticeViews[n.ID] >= n.Daily {
					deny()
					return
				}
				if d.NoticeViews == nil {
					d.NoticeViews = map[string]int{}
				}
				if len(d.NoticeViews) >= themeBlocks {
					keep := map[string]bool{}
					mark := func(list []ThemeBlock) {
						for _, x := range list {
							if x.Notice != nil {
								keep[x.Notice.ID] = true
							}
						}
					}
					for _, page := range t.Pages {
						mark(page.Before)
						mark(page.After)
					}
					mark(t.Shared)
					for id := range d.NoticeViews {
						if !keep[id] {
							delete(d.NoticeViews, id)
						}
					}
				}
				d.NoticeViews[n.ID]++
				if err := g.save(); err != nil {
					d.NoticeViews[n.ID]--
					fail(w, err)
					return
				}
			}
			reply(w, 200, true)
			return
		}
	}
	deny()
}
