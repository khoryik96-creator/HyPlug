package blob

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"syscall"
)

// Check writes a small file into the storage folder, reads it back and
// removes it, then opens one stored file in each company's folder: the
// server check that the API's user may keep and open files there (after a
// restore, files owned by another user cannot be opened, though a new one
// can be written). Its errors name a company's folder, never a path on the
// server.
func (s *Store) Check() error {
	want := []byte("hiringplug files check")
	f, err := os.CreateTemp(s.dir, ".check-*")
	if err != nil {
		return fmt.Errorf("cannot write a file in the files folder: %s", why(err))
	}
	name := f.Name()
	defer func() { _ = os.Remove(name) }()
	_, werr := f.Write(want)
	if err := errors.Join(werr, f.Close()); err != nil {
		return fmt.Errorf("cannot write a file in the files folder: %s", why(err))
	}
	got, err := os.ReadFile(filepath.Clean(name))
	if err != nil {
		return fmt.Errorf("cannot read back a file written in the files folder: %s", why(err))
	}
	if !bytes.Equal(got, want) {
		return errors.New("a file written in the files folder read back as something else")
	}
	if err := os.Remove(name); err != nil {
		return fmt.Errorf("cannot remove a file written in the files folder: %s", why(err))
	}
	entries, err := os.ReadDir(s.dir)
	if err != nil {
		return fmt.Errorf("cannot list the files folder: %s", why(err))
	}
	for _, e := range entries {
		if !e.IsDir() || strings.HasPrefix(e.Name(), ".") {
			continue
		}
		if err := s.openOne(e.Name()); err != nil {
			return fmt.Errorf("cannot open the stored files of company folder %s: %s", e.Name(), why(err))
		}
	}
	return nil
}

// errFound ends the walk at the first stored file.
var errFound = errors.New("found")

// openOne opens and reads the first stored file found in a company's folder
// (none: nothing to check).
func (s *Store) openOne(company string) error {
	err := filepath.WalkDir(filepath.Join(s.dir, company), func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.Type().IsRegular() || strings.HasPrefix(d.Name(), ".") {
			return nil
		}
		f, err := s.open(path)
		if err != nil {
			return err
		}
		defer func() { _ = f.Close() }()
		if _, err := f.Read(make([]byte, 1)); err != nil && !errors.Is(err, io.EOF) {
			return err
		}
		return errFound
	})
	if errors.Is(err, errFound) {
		return nil
	}
	return err
}

// why is an error without the path it names: the system's own reason.
func why(err error) string {
	var errno syscall.Errno
	if errors.As(err, &errno) {
		return errno.Error()
	}
	var pathErr *fs.PathError
	if errors.As(err, &pathErr) {
		return pathErr.Err.Error()
	}
	return err.Error()
}
