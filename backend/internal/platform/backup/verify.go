package backup

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// Verified is what a backup was found to hold.
type Verified struct {
	Files  int // uploaded files
	Tables int // tables with data in the database copy
}

// Verify checks that a backup can be put back, without putting it back
// (the server keeps running): every part is there; the database copy has
// the checksum and size its manifest recorded, and reads to its end
// (pg_restore reads every block of it into nothing, not only its table of
// contents); the uploaded files are all there, as many and as large as its
// manifest lists. A backup made, then damaged or cut short on its disk or
// on its way off the server, is found now, not on the day it is needed.
// A backup made before checksums were recorded is checked without them.
func Verify(ctx context.Context, o Options, name string) (Verified, error) {
	var out Verified
	if !nameRe.MatchString(name) {
		return out, fmt.Errorf("%q is not a backup name (hiringplug-YYYYMMDD-HHMMSS)", name)
	}
	dir := filepath.Join(o.Dir, name)
	raw, err := os.ReadFile(filepath.Join(dir, "manifest.json")) //nolint:gosec // a named backup's own file
	if err != nil {
		return out, fmt.Errorf("backup %s has no manifest: %w", name, err)
	}
	var manifest struct {
		Files          *int    `json:"files"`
		FilesBytes     *int64  `json:"filesBytes"`
		DatabaseSHA256 *string `json:"databaseSha256"`
		DatabaseBytes  *int64  `json:"databaseBytes"`
	}
	if err := json.Unmarshal(raw, &manifest); err != nil {
		return out, fmt.Errorf("backup %s: its manifest cannot be read: %w", name, err)
	}
	var filesBytes int64
	if out.Files, filesBytes, err = countFiles(dir); err != nil {
		return out, fmt.Errorf("backup %s: its files cannot be read: %w", name, err)
	}
	if manifest.Files != nil && out.Files != *manifest.Files {
		return out, fmt.Errorf("backup %s lists %d files but holds %d", name, *manifest.Files, out.Files)
	}
	if manifest.FilesBytes != nil && filesBytes != *manifest.FilesBytes {
		return out, fmt.Errorf("backup %s: its files take %d bytes, not the %d its manifest lists", name, filesBytes, *manifest.FilesBytes)
	}
	dump := filepath.Join(dir, "database.dump")
	if err := checkSum(dump, manifest.DatabaseSHA256, manifest.DatabaseBytes); err != nil {
		return out, fmt.Errorf("backup %s: its database copy cannot be read: %w", name, err)
	}
	major, err := serverMajor(ctx, o.AdminURL)
	if err != nil {
		return out, err
	}
	pgRestore, err := o.tools().tool("pg_restore", major)
	if err != nil {
		return out, err
	}
	readErr := func(err error) error {
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			err = fmt.Errorf("%w: %s", err, strings.TrimSpace(clip(string(exit.Stderr), 1000)))
		}
		return fmt.Errorf("backup %s: its database copy cannot be read: %w", name, err)
	}
	list, err := exec.CommandContext(ctx, pgRestore, "--list", dump).Output() //nolint:gosec // a PostgreSQL tool on a named backup's own file
	if err != nil {
		return out, readErr(err)
	}
	for line := range strings.SplitSeq(string(list), "\n") {
		if strings.Contains(line, " TABLE DATA ") {
			out.Tables++
		}
	}
	if out.Tables == 0 {
		return out, fmt.Errorf("backup %s: its database copy holds no tables", name)
	}
	// --list reads only the table of contents: this reads every data block
	// (each one's compression is checked), writing the SQL nowhere.
	if _, err := exec.CommandContext(ctx, pgRestore, "--file", os.DevNull, dump).Output(); err != nil { //nolint:gosec // as above
		return out, readErr(err)
	}
	return out, nil
}

// checkSum checks a file against the SHA-256 and size it was made with
// (nil: a backup made before they were recorded).
func checkSum(path string, want *string, wantBytes *int64) error {
	if want == nil {
		return nil
	}
	sum, size, err := fileSum(path)
	if err != nil {
		return err
	}
	if wantBytes != nil && size != *wantBytes {
		return fmt.Errorf("%d bytes, not the %d it was made with", size, *wantBytes)
	}
	if sum != *want {
		return errors.New("it changed since it was made (its checksum differs)")
	}
	return nil
}

// fileSum is a file's SHA-256 (hex) and size, read to its end.
func fileSum(path string) (string, int64, error) {
	f, err := os.Open(path) //nolint:gosec // a backup's own file
	if err != nil {
		return "", 0, err
	}
	defer func() { _ = f.Close() }()
	h := sha256.New()
	n, err := io.Copy(h, f)
	if err != nil {
		return "", n, err
	}
	return hex.EncodeToString(h.Sum(nil)), n, nil
}

// countFiles counts a backup's uploaded files and their bytes: its files
// folder, or the files.tar.gz of a backup made before folders, read to its
// end.
func countFiles(dir string) (int, int64, error) {
	folder := filepath.Join(dir, filesFolder)
	if info, err := os.Stat(folder); err == nil && info.IsDir() {
		n, size := 0, int64(0)
		err := filepath.WalkDir(folder, func(_ string, d fs.DirEntry, err error) error {
			if err != nil || !d.Type().IsRegular() {
				return err
			}
			info, err := d.Info()
			if err == nil {
				n, size = n+1, size+info.Size()
			}
			return err
		})
		return n, size, err
	}
	f, err := os.Open(filepath.Join(dir, "files.tar.gz")) //nolint:gosec // a backup's own file
	if err != nil {
		return 0, 0, err
	}
	defer func() { _ = f.Close() }()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return 0, 0, err
	}
	r, n, size := tar.NewReader(gz), 0, int64(0)
	for {
		h, err := r.Next()
		if errors.Is(err, io.EOF) {
			return n, size, nil
		}
		if err != nil {
			return n, size, err
		}
		if h.Typeflag == tar.TypeReg {
			n, size = n+1, size+h.Size
		}
		if _, err := io.Copy(io.Discard, r); err != nil { //nolint:gosec // read to check it, not kept
			return n, size, err
		}
	}
}
