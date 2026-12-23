//go:build !unix

package jobadder

// freeBytes is the free space where dir is: unknown here (-1).
func freeBytes(string) int64 { return -1 }

// sameDisk reports whether two folders are on one disk: taken to be, here.
func sameDisk(string, string) bool { return true }
