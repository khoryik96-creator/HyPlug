//go:build !unix

package jobadder

// freeBytes is the free space where dir is: unknown here (-1).
func freeBytes(string) int64 { return -1 }
