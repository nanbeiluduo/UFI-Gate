package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"time"
)

func (s *Protection) minor(mac string) bool {
	for _, k := range s.keys(mac) {
		if _, ok := s.active(k); ok {
			return true
		}
	}
	return false
}

type guardCommand struct {
	Action, ID, Key  string
	Enabled, Confirm bool
	Minutes          int
	Plan             Plan
	Binding          Binding
	Question         Question
	Rule             Watch
}

func (g *Gate) subject(key string) bool {
	if strings.HasPrefix(key, "d:") {
		return g.db.Devices[key[2:]] != nil
	}
	if strings.HasPrefix(key, "a:") {
		_, ok := g.db.Accounts[key[2:]]
		return ok
	}
	return false
}
func (s *Protection) replaceBank(bank []Question) error {
	data, e := json.Marshal(bank)
	if e != nil {
		return e
	}
	if e = atomicWrite(filepath.Join(dir, "questions.json"), data); e != nil {
		return e
	}
	s.Bank = bank
	s.Tasks = nil
	return nil
}
func (g *Gate) guardChange(v guardCommand) error {
	s := &g.db.Guard
	s.init()
	bad := errors.New("参数无效，请检查对象、限额、奖惩设置及操作确认")
	id := v.ID
	if id == "" {
		id = random(10)
	}
	switch v.Action {
	case "guard":
		s.Enabled = v.Enabled
		g.guardClock = nil
	case "monitor":
		s.Monitor.Enabled = v.Enabled
		g.tracker.reset()
	case "cap":
		if v.Minutes < 1 || v.Minutes > 10080 {
			return bad
		}
		s.MaxMinutes = v.Minutes
		limit := time.Now().Unix() + int64(v.Minutes)*60
		for k, n := range s.Until {
			if n > limit {
				s.Until[k] = limit
			}
		}
	case "plan":
		if !v.Plan.valid() {
			return bad
		}
		if _, ok := s.Plans[id]; !ok && (len(s.Plans) >= 100 || v.ID != "") {
			return bad
		}
		s.Plans[id] = v.Plan
		s.Tasks = nil
	case "deletePlan":
		if !v.Confirm {
			return bad
		}
		for _, b := range s.Bindings {
			if b.Plan == id {
				return errors.New("请先解除使用此计划的设备及账号")
			}
		}
		delete(s.Plans, id)
	case "bind", "detach", "punish", "release":
		if !g.subject(v.Key) {
			return bad
		}
		switch v.Action {
		case "bind":
			b := v.Binding
			if b.Plan == "" {
				delete(s.Bindings, v.Key)
			} else {
				if _, ok := s.Plans[b.Plan]; !ok || !validRates(b.Up, b.Down) {
					return bad
				}
				s.Bindings[v.Key] = b
			}
			s.Tasks = nil
		case "detach":
			if !v.Confirm || !strings.HasPrefix(v.Key, "d:") {
				return bad
			}
			delete(s.Logins, v.Key[2:])
			delete(s.Tasks, v.Key[2:])
			g.db.Devices[v.Key[2:]].Until = 0
		case "punish":
			if !v.Confirm || v.Minutes < 1 || v.Minutes > s.MaxMinutes {
				return bad
			}
			s.penalty(v.Key, v.Minutes)
		case "release":
			if !v.Confirm {
				return bad
			}
			delete(s.Until, v.Key)
		}
	case "question", "deleteQuestion":
		bank := append([]Question(nil), s.Bank...)
		if v.Action == "question" && !v.Question.valid() {
			return errors.New("题目或答案无效，选择题答案需填写完整选项文字")
		}
		if v.Action == "deleteQuestion" && !v.Confirm {
			return bad
		}
		if v.ID == "" {
			if len(s.Bank) >= 1000 || v.Action != "question" {
				return bad
			}
			v.Question.ID = id
			bank = append(bank, v.Question)
		} else {
			found := false
			for i, q := range s.Bank {
				if q.ID == id {
					if v.Action == "question" {
						v.Question.ID = id
						bank[i] = v.Question
					} else {
						bank = append(bank[:i], bank[i+1:]...)
					}
					found = true
					break
				}
			}
			if !found {
				return bad
			}
		}
		if err := s.replaceBank(bank); err != nil {
			return err
		}
	case "watch":
		initMap(&s.Monitor.Rules)
		if !v.Rule.valid(g) || len(s.Monitor.Rules) >= 100 && v.ID == "" || v.Rule.Action != "notify" && !v.Confirm {
			return bad
		}
		if _, ok := s.Monitor.Rules[id]; v.ID != "" && !ok {
			return bad
		}
		s.Monitor.Rules[id] = v.Rule
	case "deleteWatch":
		if !v.Confirm {
			return bad
		}
		delete(s.Monitor.Rules, id)
	case "clear":
		if !v.Confirm {
			return bad
		}
		s.Monitor.Stats = nil
		g.tracker.reset()
	default:
		return bad
	}
	g.event("guard", "管理操作 "+v.Action+" "+v.Key)
	return nil
}
func (g *Gate) guardAPI(w http.ResponseWriter, r *http.Request) bool {
	const base = "/admin-api/guard"
	path := r.URL.Path
	if path != base && !strings.HasPrefix(path, base+"/") {
		return false
	}
	s := &g.db.Guard
	if r.Method == "GET" && path == base+"/template" {
		w.Header().Set("Content-Disposition", "attachment; filename=ufi-questions.xlsx")
		w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
		questionTemplate(w)
		return true
	}
	if r.Method == "GET" && path == base {
		balances := map[string]Balance{}
		for key, b := range s.Bindings {
			balances[key] = balance(s.Plans[b.Plan], s.Usage[key], time.Now())
		}
		accounts := []string{}
		for name := range g.db.Accounts {
			accounts = append(accounts, name)
		}
		categories := []string{}
		seen := map[string]bool{}
		for _, q := range s.Bank {
			if !seen[q.Category] {
				categories = append(categories, q.Category)
				seen[q.Category] = true
			}
		}
		settings := *s
		settings.Tasks = nil
		settings.Usage = nil
		if r.URL.Query().Get("summary") == "1" {
			settings.Bank = nil
		}
		reply(w, 200, map[string]any{"categories": categories, "settings": settings, "balances": balances, "accounts": accounts, "capture": g.tracker.status, "features": g.tracker.info(), "engine": g.engineInfo()})
		return true
	}
	if r.Method != "POST" {
		http.NotFound(w, r)
		return true
	}
	var err error
	networkChange := false
	if path == base {
		var v guardCommand
		if err = body(w, r, &v); err == nil {
			networkChange = contains([]string{"guard", "bind", "detach", "punish", "release", "cap", "plan"}, v.Action)
			if networkChange {
				g.sample()
			}
			err = g.guardChange(v)
		}
	} else {
		// Never hold the network lock while receiving or expanding administrator files.
		g.mu.Unlock()
		data, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 8<<20))
		var bank []Question
		var lib *Library
		if e == nil {
			switch path {
			case base + "/import":
				bank, e = readQuestions(data)
			case base + "/features":
				lib, e = parseLibrary(data)
			default:
				e = errors.New("未知上传类型")
			}
		}
		g.mu.Lock()
		mac, macErr := g.peerMAC(r)
		if macErr != nil || !g.isAdminDevice(mac) || !g.admin(w, r) || g.ctx.Err() != nil {
			e = errors.New("会话已结束")
		}
		if e == nil && lib != nil {
			e = g.installLibrary(data, lib)
		}
		if e == nil && len(bank) > 0 {
			if len(s.Bank)+len(bank) > 1000 {
				e = errors.New("题库最多 1000 题")
			} else {
				e = s.replaceBank(append(s.Bank, bank...))
			}
		}
		err = e
	}
	if err == nil {
		if networkChange {
			err = g.reconcile()
		} else {
			err = g.save()
		}
	}
	if err != nil {
		fail(w, err)
	} else {
		reply(w, 200, map[string]bool{"ok": true})
	}
	return true
}
