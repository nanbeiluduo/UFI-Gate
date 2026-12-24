//go:build !linux

package main

import "errors"

func (g *Gate) capture(string) error { return errors.New("仅 Linux 网关支持流量采集") }
