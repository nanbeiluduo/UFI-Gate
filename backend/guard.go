package main

import (
	"crypto/rand"
	"errors"
	"math/big"
	"net/http"
	"strings"
	"time"
)

// Rules and metering are keyed by subject, never by browser-provided identity.
type Plan struct {
	Name, Category                                       string
	Minutes, MiB, Start, End, Up, Down                   int
	Count, RewardMinutes, RewardMiB, WrongMinutes, Extra int
}
type Binding struct {
	Plan     string
	Paused   bool
	Up, Down int
}
type Budget struct {
	Day, Window                              string
	Seconds, Bytes, BonusSeconds, BonusBytes uint64
}
type Task struct {
	Key, ID, Token string
	Done, Extra    int
}
type Question struct {
	ID, Category, Kind, Text, Answer string
	Options                          []string
}
type Protection struct {
	Enabled    bool
	MaxMinutes int
	Plans      map[string]Plan
	Bindings   map[string]Binding
	Logins     map[string]string
	Usage      map[string]Budget
	Until      map[string]int64
	Tasks      map[string]Task
	Bank       []Question
	Monitor    Monitor
}

func initMap[K comparable, T any](m *map[K]T) {
	if *m == nil {
		*m = make(map[K]T)
	}
}
func (s *Protection) init() {
	initMap(&s.Plans)
	initMap(&s.Bindings)
	initMap(&s.Logins)
	initMap(&s.Usage)
	initMap(&s.Until)
	initMap(&s.Tasks)
	if s.MaxMinutes == 0 {
		s.MaxMinutes = 60
	}
}
func (s *Protection) keys(mac string) []string {
	keys := []string{"d:" + mac}
	if a := s.Logins[mac]; a != "" {
		keys = append(keys, "a:"+a)
	}
	return keys
}
func (s *Protection) active(key string) (Plan, bool) {
	b := s.Bindings[key]
	p, ok := s.Plans[b.Plan]
	return p, ok && !b.Paused
}
func (s *Protection) forget(key string) {
	delete(s.Bindings, key)
	delete(s.Usage, key)
	delete(s.Until, key)
	for mac, name := range s.Logins {
		if key == "d:"+mac || key == "a:"+name {
			delete(s.Logins, mac)
		}
	}
	s.Tasks = nil
	for id, r := range s.Monitor.Rules {
		if r.Subject == key {
			delete(s.Monitor.Rules, id)
		}
	}
}
func (p Plan) valid() bool {
	return strings.TrimSpace(p.Name) != "" && len(p.Name) <= 100 && len(p.Category) <= 90 &&
		p.Minutes >= 0 && p.Minutes <= 1440 && p.MiB >= 0 && p.MiB <= 10000000 && p.Start >= 0 && p.Start < 1440 && p.End >= 0 && p.End <= 1440 &&
		validRates(p.Up, p.Down) && p.Count >= 0 && p.Count <= 100 && p.Extra >= 0 && p.Extra <= 100 && p.WrongMinutes >= 0 && p.WrongMinutes <= 10080 &&
		p.RewardMinutes >= 0 && p.RewardMinutes <= 1440 && p.RewardMiB >= 0 && p.RewardMiB <= 1000000 &&
		(p.Count == 0 || ((p.Minutes == 0 || p.RewardMinutes > 0) && (p.MiB == 0 || p.RewardMiB > 0)))
}
func validRates(u, d int) bool { return u >= 0 && u <= 100000 && d >= 0 && d <= 100000 }
func tighter(a, b int) int {
	if a == 0 || b > 0 && b < a {
		return b
	}
	return a
}
func (g *Gate) directionalRate(d *Device, up bool) int {
	rate := g.effectiveRate(d)
	s := &g.db.Guard
	if !s.Enabled || !g.allowed(d) {
		return rate
	}
	for _, key := range s.keys(d.MAC) {
		if p, ok := s.active(key); ok {
			b := s.Bindings[key]
			if up {
				rate = tighter(rate, tighter(p.Up, b.Up))
			} else {
				rate = tighter(rate, tighter(p.Down, b.Down))
			}
		}
	}
	return rate
}

type Balance struct {
	Budget
	TimeLimit, ByteLimit, SecondsLeft, BytesLeft uint64
	InWindow, Exhausted                          bool
}

func balance(p Plan, u Budget, t time.Time) Balance {
	t = t.In(zone)
	day := t.Format("2006-01-02")
	min := t.Hour()*60 + t.Minute()
	window := day
	inside := p.Start == p.End || min >= p.Start && min < p.End
	if p.Start > p.End {
		inside = min >= p.Start || min < p.End
		if min < p.End {
			window = t.AddDate(0, 0, -1).Format("2006-01-02")
		}
	}
	if u.Day != day {
		u.Seconds = 0
		u.BonusSeconds = 0
		u.Day = day
	}
	if u.Window != window && inside {
		u.Bytes = 0
		u.BonusBytes = 0
		u.Window = window
	}
	b := Balance{Budget: u, InWindow: inside}
	if p.Minutes > 0 {
		b.TimeLimit = uint64(p.Minutes)*60 + u.BonusSeconds
		b.SecondsLeft = used(b.TimeLimit, u.Seconds)
		b.Exhausted = b.SecondsLeft == 0
	}
	if p.MiB > 0 {
		b.ByteLimit = uint64(p.MiB)<<20 + u.BonusBytes
		b.BytesLeft = used(b.ByteLimit, u.Bytes)
		b.Exhausted = b.Exhausted || inside && b.BytesLeft == 0
	}
	return b
}
func (s *Protection) meter(mac string, seconds, n uint64, t time.Time) {
	if !s.Enabled {
		return
	}
	initMap(&s.Usage)
	for _, key := range s.keys(mac) {
		if p, ok := s.active(key); ok {
			b := balance(p, s.Usage[key], t)
			b.Seconds += seconds
			if b.InWindow {
				b.Bytes += n
			}
			s.Usage[key] = b.Budget
		}
	}
}

// Take a snapshot before charging so simultaneous sessions share the same interval.
func (g *Gate) tickGuard(now time.Time) {
	s := &g.db.Guard
	if !g.db.Config.Enabled || !s.Enabled {
		g.guardClock = nil
		return
	}
	initMap(&g.guardClock)
	var online []string
	for mac, d := range g.db.Devices {
		if ipv4(d.IP) && now.Unix()-d.LastSeen < 120 && g.allowed(d) {
			online = append(online, mac)
		} else {
			delete(g.guardClock, mac)
		}
	}
	for _, mac := range online {
		prev := g.guardClock[mac]
		g.guardClock[mac] = now.Unix()
		if dt := now.Unix() - prev; prev != 0 && dt > 0 && dt <= 120 {
			s.meter(mac, uint64(dt), 0, now)
		}
	}
}

type Restriction struct {
	Until     int64
	Key       string `json:"-"`
	Permanent bool
	Exhausted bool
}

func (s *Protection) restriction(mac string, t time.Time) Restriction {
	var r Restriction
	for _, key := range s.keys(mac) {
		if n := s.Until[key]; n == -1 {
			r.Permanent = true
		} else if n > t.Unix() && n > r.Until {
			r.Until = n
		}
		if p, ok := s.active(key); ok && s.Enabled && r.Key == "" && balance(p, s.Usage[key], t).Exhausted {
			r.Key = key
			r.Exhausted = true
		}
	}
	return r
}
func (r Restriction) punished() bool { return r.Until > 0 || r.Permanent }
func (r Restriction) blocked() bool  { return r.punished() || r.Key != "" }
func (s *Protection) penalty(key string, minutes int) {
	initMap(&s.Until)
	if s.Until[key] == -1 {
		return
	}
	if s.MaxMinutes > 0 && minutes > s.MaxMinutes {
		minutes = s.MaxMinutes
	}
	until := time.Now().Unix() + int64(minutes)*60
	if s.Until[key] < until {
		s.Until[key] = until
	}
}
func (q Question) valid() bool {
	if strings.TrimSpace(q.Text) == "" || len(q.Text) > 1500 || len(q.Category) > 90 || strings.TrimSpace(q.Answer) == "" || len(q.Answer) > 300 {
		return false
	}
	if q.Kind == "fill" {
		return len(q.Options) == 0
	}
	if q.Kind != "choice" || len(q.Options) < 2 || len(q.Options) > 8 || !contains(q.Options, q.Answer) {
		return false
	}
	for i, v := range q.Options {
		if strings.TrimSpace(v) == "" || len(v) > 300 || contains(q.Options[:i], v) {
			return false
		}
	}
	return true
}

type Quiz struct {
	Text, Token string
	Options     []string
	Done, Total int
}

func (s *Protection) quiz(mac, key string) *Quiz {
	p := s.Plans[s.Bindings[key].Plan]
	if p.Count == 0 {
		return nil
	}
	initMap(&s.Tasks)
	a := s.Tasks[mac]
	if a.Key != key {
		a = Task{Key: key}
	}
	pool := []Question{}
	var selected Question
	for _, q := range s.Bank {
		if p.Category != "" && q.Category != p.Category {
			continue
		}
		if q.ID == a.ID && a.Token != "" {
			selected = q
			break
		}
		pool = append(pool, q)
	}
	if selected.ID == "" {
		if len(pool) == 0 {
			return nil
		}
		i, err := rand.Int(rand.Reader, big.NewInt(int64(len(pool))))
		if err != nil {
			return nil
		}
		selected = pool[i.Int64()]
		if selected.ID == a.ID && len(pool) > 1 {
			selected = pool[(i.Int64()+1)%int64(len(pool))]
		}
		a.ID = selected.ID
		a.Token = random(16)
		s.Tasks[mac] = a
	}
	return &Quiz{selected.Text, a.Token, selected.Options, a.Done, p.Count + a.Extra}
}
func (g *Gate) answer(w http.ResponseWriter, r *http.Request, d *Device, lock Restriction) {
	s := &g.db.Guard
	var v struct{ Token, Answer string }
	a := s.Tasks[d.MAC]
	if !g.db.Config.Enabled || r.Method != "POST" || !sameOrigin(r) || body(w, r, &v) != nil || lock.punished() || d.Banned || d.LimitReason != "" || lock.Key == "" || a.Key != lock.Key || a.Token == "" || a.Token != v.Token || len(v.Answer) > 300 || strings.TrimSpace(v.Answer) == "" {
		fail(w, errors.New("答题已失效，请刷新页面"))
		return
	}
	p := s.Plans[s.Bindings[a.Key].Plan]
	var correct, found bool
	for _, q := range s.Bank {
		if q.ID == a.ID {
			found = true
			correct = strings.EqualFold(strings.TrimSpace(v.Answer), strings.TrimSpace(q.Answer))
			break
		}
	}
	if !found {
		delete(s.Tasks, d.MAC)
		fail(w, errors.New("题目已变更，请刷新"))
		return
	}
	a.Token = ""
	if correct {
		a.Done++
	} else {
		if a.Extra < p.Extra {
			a.Extra++
		}
		if p.WrongMinutes > 0 {
			s.penalty(a.Key, p.WrongMinutes)
		}
	}
	s.Tasks[d.MAC] = a
	if a.Done >= p.Count+a.Extra {
		b := balance(p, s.Usage[a.Key], time.Now())
		if b.TimeLimit > 0 && b.SecondsLeft == 0 {
			b.BonusSeconds += used(b.Seconds, b.TimeLimit) + uint64(p.RewardMinutes)*60
		}
		if b.ByteLimit > 0 && b.InWindow && b.BytesLeft == 0 {
			b.BonusBytes += used(b.Bytes, b.ByteLimit) + uint64(p.RewardMiB)<<20
		}
		initMap(&s.Usage)
		s.Usage[a.Key] = b.Budget
		for m, task := range s.Tasks {
			if task.Key == a.Key {
				delete(s.Tasks, m)
			}
		}
		g.event("guard", d.MAC+" 完成答题")
	}
	if err := g.reconcile(); err != nil {
		fail(w, err)
		return
	}
	reply(w, 200, map[string]bool{"correct": correct})
}
func (s *Protection) hasRate(mac string) bool {
	if !s.Enabled {
		return false
	}
	for _, key := range s.keys(mac) {
		if p, ok := s.active(key); ok {
			b := s.Bindings[key]
			if b.Up > 0 || b.Down > 0 || p.Up > 0 || p.Down > 0 {
				return true
			}
		}
	}
	return false
}
