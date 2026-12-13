package export

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
)

// ErrTooLarge is an object larger than the reader was asked to hold.
var ErrTooLarge = errors.New("the object is larger than can be kept")

// openParts is how many part ZIPs Objects keeps open at once.
const openParts = 8

// Objects reads objects from verified parts (VerifyParts' paths), a few
// part ZIPs open at a time. Close it when done.
type Objects struct {
	paths []string
	open  []*openPart // the most recently used last
}

type openPart struct {
	index   int
	zip     *zip.ReadCloser
	members map[string]*zip.File
}

// NewObjects reads from the parts at paths (in the manifest's order).
func NewObjects(paths []string) *Objects { return &Objects{paths: paths} }

// Read returns an object's bytes, checked again against its listed length
// and SHA-256 (the files may have changed since they were verified). An
// object larger than limit is not read (ErrTooLarge).
func (o *Objects) Read(part int, id, sha string, size, limit int64) ([]byte, error) {
	if size > limit {
		return nil, ErrTooLarge
	}
	p, err := o.part(part)
	if err != nil {
		return nil, err
	}
	f := p.members[MemberName(id)]
	if f == nil {
		return nil, integrity("object %s is not in part %d", id, part+1)
	}
	r, err := f.Open()
	if err != nil {
		return nil, integrity("object %s could not be read: %v", id, err)
	}
	defer func() { _ = r.Close() }()
	data, err := io.ReadAll(io.LimitReader(r, size+1))
	if err != nil {
		return nil, integrity("object %s could not be read: %v", id, err)
	}
	sum := sha256.Sum256(data)
	if int64(len(data)) != size || hex.EncodeToString(sum[:]) != sha {
		return nil, integrity("object %s changed since the export was checked", id)
	}
	return data, nil
}

func (o *Objects) part(index int) (*openPart, error) {
	for i, p := range o.open {
		if p.index == index {
			o.open = append(append(o.open[:i:i], o.open[i+1:]...), p)
			return p, nil
		}
	}
	if index < 0 || index >= len(o.paths) {
		return nil, fmt.Errorf("no part %d", index+1)
	}
	z, err := zip.OpenReader(o.paths[index])
	if err != nil {
		return nil, integrity("%s could not be opened again: %v", o.paths[index], err)
	}
	p := &openPart{index: index, zip: z, members: make(map[string]*zip.File, len(z.File))}
	for _, f := range z.File {
		p.members[f.Name] = f
	}
	if len(o.open) >= openParts {
		_ = o.open[0].zip.Close()
		o.open = o.open[1:]
	}
	o.open = append(o.open, p)
	return p, nil
}

// Close closes the parts open.
func (o *Objects) Close() error {
	for _, p := range o.open {
		_ = p.zip.Close()
	}
	o.open = nil
	return nil
}
