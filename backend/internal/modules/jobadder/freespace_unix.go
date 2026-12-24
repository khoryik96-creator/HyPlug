//go:build unix

package jobadder

import (
	"os"
	"syscall"
)

// freeBytes is the free space where dir is (-1: unknown).
func freeBytes(dir string) int64 {
	var st syscall.Statfs_t
	if err := syscall.Statfs(dir, &st); err != nil {
		return -1
	}
	return int64(st.Bavail) * int64(st.Bsize) //nolint:gosec,unconvert // block counts fit; Bsize's type differs by system
}

// sameDisk reports whether two folders are on one disk (one that cannot be
// read is taken to be: the more careful answer).
func sameDisk(a, b string) bool {
	x, errA := os.Stat(a)
	y, errB := os.Stat(b)
	if errA != nil || errB != nil {
		return true
	}
	sa, okA := x.Sys().(*syscall.Stat_t)
	sb, okB := y.Sys().(*syscall.Stat_t)
	return !okA || !okB || sa.Dev == sb.Dev
}
