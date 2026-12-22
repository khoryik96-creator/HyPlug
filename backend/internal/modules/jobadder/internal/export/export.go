// Package export reads MigratorX's export of a JobAdder account (the
// "hiringplug-source-extraction-v1" format): a manifest ZIP with the
// extraction's indexes as JSON lines (tasks, fetches, records,
// relationships), and object ZIP parts holding every saved response and
// native file byte for byte (objects/<blob-id>.bin), each part listing its
// objects with their SHA-256 and length (objects.json).
//
// It is written for HyPlug from MigratorX's documented format
// (khoryik96-creator/MigratorX: source/extraction_export.go and blob.go);
// no MigratorX code is copied. It checks an export the way MigratorX's own
// reader checks its objects: every part the manifest lists is given once and
// no other, each part holds exactly the objects its list says (ordinals in
// the part's range, its file count and bytes), and every object's bytes have
// the listed length and SHA-256 before anything of it is used. ZIP members
// are read as streams, never whole: an export of 80,000 candidates is read
// in constant memory (one object at a time).
package export

import (
	"archive/zip"
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"time"
)

// Format is the export format this package reads.
const Format = "hiringplug-source-extraction-v1"

// maxManifestBytes bounds manifest.json (its coverage report is a few
// hundred kilobytes for a whole account).
const maxManifestBytes = 64 << 20

// maxLineBytes bounds one index line (an encrypted metadata object decoded:
// headers and original names).
const maxLineBytes = 16 << 20

// Part is one object ZIP as the manifest lists it: the ordinals of the
// objects it holds (first to last), how many and their bytes.
type Part struct {
	First int64 `json:"first"`
	Last  int64 `json:"last"`
	Files int64 `json:"files"`
	Bytes int64 `json:"bytes"`
	// Digest is ObjectsDigest of its objects list (MigratorX 2026.12 on;
	// empty in older exports): what Send to HyPlug knows a part by.
	Digest string `json:"digest,omitempty"`
}

// Manifest is an export's manifest ZIP, open.
type Manifest struct {
	Format    string    `json:"format"`
	Demo      bool      `json:"demo"`
	Snapshot  string    `json:"snapshot"`
	CreatedAt time.Time `json:"createdAt"`
	Parts     []Part    `json:"parts"`
	Report    struct {
		Summary struct {
			Source string `json:"sourceFingerprint"`
		} `json:"summary"`
	} `json:"report"`

	zip *zip.ReadCloser
}

// The index members every manifest has.
const (
	Tasks         = "tasks.jsonl"
	Fetches       = "fetches.jsonl"
	Records       = "records.jsonl"
	Relationships = "relationships.jsonl"
)

// OpenManifest opens and checks a manifest ZIP: its format, its parts list
// and that every index is there. Close it when done.
func OpenManifest(path string) (*Manifest, error) {
	z, err := zip.OpenReader(path)
	if err != nil {
		return nil, fmt.Errorf("the manifest is not a ZIP that can be read: %w", err)
	}
	m := &Manifest{zip: z}
	fail := func(err error) (*Manifest, error) {
		_ = z.Close()
		return nil, err
	}
	raw, err := m.read("manifest.json", maxManifestBytes)
	if err != nil {
		return fail(err)
	}
	if err := json.Unmarshal(raw, m); err != nil {
		return fail(fmt.Errorf("manifest.json is not valid: %w", err))
	}
	if m.Format != Format {
		return fail(fmt.Errorf("this is not a MigratorX extraction export (format %q, expected %q)", m.Format, Format))
	}
	for _, name := range []string{Tasks, Fetches, Records, Relationships} {
		if _, err := m.member(name); err != nil {
			return fail(err)
		}
	}
	var last int64
	for i, p := range m.Parts {
		if p.First <= last || p.Last < p.First || p.Files < 1 || p.Files > p.Last-p.First+1 || p.Bytes < 0 {
			return fail(fmt.Errorf("manifest.json lists part %d out of order or impossible", i+1))
		}
		last = p.Last
	}
	return m, nil
}

// Close closes the manifest ZIP.
func (m *Manifest) Close() error { return m.zip.Close() }

func (m *Manifest) member(name string) (*zip.File, error) {
	var found *zip.File
	for _, f := range m.zip.File {
		if f.Name == name {
			if found != nil {
				return nil, fmt.Errorf("the manifest holds %s twice", name)
			}
			found = f
		}
	}
	if found == nil {
		return nil, fmt.Errorf("the manifest has no %s", name)
	}
	return found, nil
}

// read reads a whole small member (its CRC checked by archive/zip).
func (m *Manifest) read(name string, limit int64) ([]byte, error) {
	f, err := m.member(name)
	if err != nil {
		return nil, err
	}
	r, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer func() { _ = r.Close() }()
	raw, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, fmt.Errorf("%s could not be read: %w", name, err)
	}
	if int64(len(raw)) > limit {
		return nil, fmt.Errorf("%s is larger than expected", name)
	}
	return raw, nil
}

// Lines reads an index member line by line. Close it when done.
type Lines struct {
	name string
	r    io.ReadCloser
	br   *bufio.Reader
	n    int
}

// Lines opens an index member (Tasks, Fetches, Records, Relationships).
func (m *Manifest) Lines(name string) (*Lines, error) {
	f, err := m.member(name)
	if err != nil {
		return nil, err
	}
	r, err := f.Open()
	if err != nil {
		return nil, err
	}
	return &Lines{name: name, r: r, br: bufio.NewReaderSize(r, 1<<20)}, nil
}

// Next decodes the next line into v; false at the end. A member that ends
// early or fails its CRC is an error, never a short end.
func (l *Lines) Next(v any) (bool, error) {
	for {
		line, err := l.readLine()
		if errors.Is(err, io.EOF) && len(line) == 0 {
			return false, nil
		}
		if err != nil && !errors.Is(err, io.EOF) {
			return false, fmt.Errorf("%s could not be read: %w", l.name, err)
		}
		l.n++
		line = bytes.TrimSpace(line)
		if len(line) == 0 {
			continue
		}
		d := json.NewDecoder(bytes.NewReader(line))
		d.UseNumber()
		if err := d.Decode(v); err != nil {
			return false, fmt.Errorf("%s line %d is not valid: %w", l.name, l.n, err)
		}
		return true, nil
	}
}

func (l *Lines) readLine() ([]byte, error) {
	var out []byte
	for {
		chunk, err := l.br.ReadSlice('\n')
		out = append(out, chunk...)
		if len(out) > maxLineBytes {
			return nil, fmt.Errorf("line %d is longer than %d bytes", l.n+1, maxLineBytes)
		}
		if !errors.Is(err, bufio.ErrBufferFull) {
			return out, err
		}
	}
}

// Close closes the member.
func (l *Lines) Close() error { return l.r.Close() }

// Task is a line of tasks.jsonl: one request of the extraction.
type Task struct {
	ID     int64   `json:"id"`
	Route  string  `json:"route"`
	Path   string  `json:"path"`
	Status string  `json:"status"`
	BlobID *string `json:"blob_id"`
}

// Fetch is a line of fetches.jsonl: one saved response or native file.
type Fetch struct {
	ID       int64  `json:"id"`
	TaskID   int64  `json:"task_id"`
	BlobID   string `json:"blob_id"`
	Native   Flag   `json:"native"`
	Metadata struct {
		ContentType        string `json:"contentType"`
		ContentDisposition string `json:"contentDisposition"`
	} `json:"metadata"`
}

// Record is a line of records.jsonl: where a record's representation is
// (a JSON pointer into a saved response).
type Record struct {
	Entity   string `json:"entity"`
	SourceID string `json:"source_id"`
	BlobID   string `json:"blob_id"`
	Pointer  string `json:"pointer"`
}

// Edge is a line of relationships.jsonl: two records linked.
type Edge struct {
	FromEntity string `json:"from_entity"`
	FromID     string `json:"from_id"`
	ToEntity   string `json:"to_entity"`
	ToID       string `json:"to_id"`
	Relation   string `json:"relation"`
}

// Flag is SQLite's boolean as exported: 0/1 (or true/false).
type Flag bool

// UnmarshalJSON reads 0, 1, true or false.
func (f *Flag) UnmarshalJSON(b []byte) error {
	switch string(bytes.TrimSpace(b)) {
	case "1", "true":
		*f = true
	case "0", "false", "null":
		*f = false
	default:
		return fmt.Errorf("not a flag: %s", b)
	}
	return nil
}
