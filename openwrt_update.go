package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const wrtArch = "openwrt-aarch64_generic"

func updateArch() string {
	if !openWrt {
		return buildArch()
	}
	if _, err := os.Stat(filepath.Join(dir, "offline-install")); err == nil {
		return wrtArch + "-offline"
	}
	return wrtArch
}

func wrtAsset(m UpdateManifest, arch string) (UpdateAsset, error) {
	for _, a := range m.Assets {
		if a.Arch == arch {
			return a, nil
		}
	}
	return UpdateAsset{}, errors.New("没有匹配安装方式的 OpenWrt 更新包")
}

// Stage both the new package and the signed current package before stopping
// procd. Do not replace apk-owned files with a standalone tar installation.
func (g *Gate) prepareWrtUpdate(m UpdateManifest, job UpdateStatus, lock *os.File) error {
	arch := updateArch()
	raw, err := os.ReadFile("/etc/apk/arch")
	if err != nil || strings.TrimSpace(string(raw)) != "aarch64_generic" {
		return errors.New("不支持此 OpenWrt 软件包架构")
	}
	if arch == wrtArch {
		if err := exec.Command("apk", "info", "--installed", "ufi-gate").Run(); err != nil {
			return errors.New("未找到已安装的 ufi-gate APK")
		}
	}
	ctx, cancel := context.WithTimeout(g.ctx, 8*time.Minute)
	defer cancel()
	client := g.updateClient()
	old, err := signedRelease(ctx, client, currentVersion(), updatePublicKey, true)
	if err != nil {
		return fmt.Errorf("无法验证当前版本的回退包，未停服：%w", err)
	}
	stage := filepath.Join(dir, "update-stage-"+job.ID)
	if err = os.Mkdir(stage, 0700); err != nil {
		return err
	}
	launched := false
	defer func() {
		if !launched {
			os.RemoveAll(stage)
		}
	}()
	for _, item := range []struct {
		name     string
		manifest UpdateManifest
	}{{"old", old}, {"new", m}} {
		a, e := wrtAsset(item.manifest, arch)
		if e != nil {
			return e
		}
		data, e := verifiedDownload(ctx, client, item.manifest.Version, a)
		if e != nil {
			return e
		}
		if e = os.WriteFile(filepath.Join(stage, item.name+packageExtension(arch)), data, 0600); e != nil {
			return e
		}
	}
	if err = updateCheckSpace(stage); err != nil {
		return err
	}
	job.Phase = "verified"
	job.Message = "更新包和回退包均已通过校验，即将重启服务"
	if err = saveUpdateStatus(job); err != nil {
		return err
	}
	if err = launchUpdater(stage, job, lock); err != nil {
		return err
	}
	launched = true
	return nil
}

func packageExtension(arch string) string {
	if arch == wrtArch {
		return ".apk"
	}
	return ".tar.gz"
}

func wrtRun(bin string, args ...string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("%s 执行失败：%w", bin, err)
	}
	return nil
}

func installWrtPackage(stage, name, arch string) error {
	pkg := filepath.Join(stage, name+packageExtension(arch))
	init := "/etc/init.d/ufi-gate"
	if err := wrtRun(init, "stop"); err != nil {
		return err
	}
	for i := 0; i < 25; i++ {
		if _, err := os.Stat(filepath.Join(dir, "control.sock")); os.IsNotExist(err) {
			break
		}
		if i == 24 {
			return errors.New("服务停止超时")
		}
		time.Sleep(time.Second)
	}
	if arch == wrtArch {
		// apk owns the installed files. post-upgrade starts the new procd service.
		if err := wrtRun("apk", "add", "--no-network", "--allow-untrusted", pkg); err != nil {
			return err
		}
	} else {
		dest := filepath.Join(stage, name)
		if err := os.Mkdir(dest, 0700); err != nil {
			return err
		}
		if err := wrtRun("tar", "-xzf", pkg, "-C", dest); err != nil {
			return err
		}
		if err := wrtRun("/bin/sh", filepath.Join(dest, "ufi-gate-openwrt", "install.sh"), "--upgrade"); err != nil {
			return err
		}
	}
	if exec.Command(init, "running").Run() != nil {
		return wrtRun(init, "start")
	}
	return nil
}

func runWrtTransaction(job UpdateStatus, install func(string) error, health func(string) error) error {
	job.Phase = "installing"
	job.Message = "正在安装 OpenWrt 软件包"
	if err := saveUpdateStatus(job); err != nil {
		return err
	}
	err := install("new")
	if err == nil {
		job.Phase = "starting"
		job.Message = "正在检查新服务"
		_ = saveUpdateStatus(job)
		err = health(job.Version)
	}
	if err == nil {
		job.Phase = "success"
		job.Message = "已更新至 " + job.Version + "，请重新登录并检查认证设置"
		return saveUpdateStatus(job)
	}
	job.Phase = "rolling_back"
	job.Message = err.Error()
	_ = saveUpdateStatus(job)
	rollback := install("old")
	if rollback == nil {
		rollback = health(currentVersion())
	}
	if rollback != nil {
		job.Phase = "rollback_failed"
		job.Message = fmt.Sprintf("更新失败，自动恢复也失败，请通过 USB 管理端恢复：%v", rollback)
	} else {
		job.Phase = "rolled_back"
		job.Message = "已恢复至 " + currentVersion() + "。" + err.Error()
	}
	_ = saveUpdateStatus(job)
	return err
}

func applyWrtUpdate(stage, target, id string) error {
	lock := os.NewFile(3, "update-lock")
	if lock == nil {
		return errors.New("缺少更新锁")
	}
	defer lock.Close()
	if _, err := lock.Stat(); err != nil {
		return err
	}
	job := readUpdateStatus()
	cmp, err := compareVersions(target, currentVersion())
	if err != nil || cmp <= 0 || demo || os.Geteuid() != 0 || dir != defaultDir || job.ID != id || job.Phase != "verified" || job.Version != target || len(id) != 16 || stage != filepath.Join(dir, "update-stage-"+id) || filepath.Base(stage) != "update-stage-"+id {
		return errors.New("无效的 OpenWrt 更新任务")
	}
	arch := updateArch()
	err = runWrtTransaction(job, func(name string) error { return installWrtPackage(stage, name, arch) }, waitHealth)
	if readUpdateStatus().Phase != "rollback_failed" {
		os.RemoveAll(stage)
	}
	return err
}
