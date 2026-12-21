package export

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"
)

// Object is one saved response or native file as its part lists it.
type Object struct {
	Ordinal int64  `json:"ordinal"`
	ID      string `json:"id"`
	SHA256  string `json:"sha256"`
	Bytes   int64  `json:"bytes"`
}

var (
	blobID = regexp.MustCompile(`^[0-9a-f]{64}$`)
	digest = regexp.MustCompile(`^[0-9a-f]{64}$`)
)

// maxObjectsList bounds a part's objects.json (MigratorX puts at most 1,000
// objects in a part).
const maxObjectsList = 16 << 20

// ErrIntegrity is an export that fails its checks: a part missing, changed
// or not of this export, or an object whose bytes are not what its part
// lists. Nothing of it should be used.
var ErrIntegrity = errors.New("the export failed its integrity check")

func integrity(format string, args ...any) error {
	return fmt.Errorf("%w: %s", ErrIntegrity, fmt.Sprintf(format, args...))
}

// VerifyParts checks the object parts at paths against the manifest: each
// part it lists given once and no other, each holding exactly the objects
// its objects.json lists (ordinals in the part's range, the manifest's file
// count and bytes, nothing else in the ZIP), and every object's bytes of the
// listed length and SHA-256 (read through once, as a stream). each is told
// of every object checked, with the index of its part in the manifest; the
// paths are returned in the manifest's order, for Objects.
func VerifyParts(m *Manifest, paths []string, each func(part int, o Object) error) ([]string, error) {
	ordered := make([]string, len(m.Parts))
	for _, path := range paths {
		z, err := zip.OpenReader(path)
		if err != nil {
			return nil, integrity("%s is not a ZIP that can be read: %v", path, err)
		}
		objects, err := readObjectsList(&z.Reader)
		if err != nil {
			_ = z.Close()
			return nil, integrity("%s: %v", path, err)
		}
		at := partOf(m.Parts, objects)
		if at < 0 {
			_ = z.Close()
			return nil, integrity("%s is not a part of this export (its objects match none the manifest lists)", path)
		}
		if ordered[at] != "" {
			_ = z.Close()
			return nil, integrity("part %d is given twice (%s and %s)", at+1, ordered[at], path)
		}
		ordered[at] = path
		err = verifyPart(&z.Reader, m.Parts[at], objects, func(o Object) error { return each(at, o) })
		_ = z.Close()
		if err != nil {
			return nil, fmt.Errorf("%s: %w", path, err)
		}
	}
	var missing []string
	for i, p := range ordered {
		if p == "" {
			missing = append(missing, fmt.Sprintf("%d (objects %d to %d)", i+1, m.Parts[i].First, m.Parts[i].Last))
		}
	}
	if len(missing) > 0 {
		return nil, integrity("the manifest lists parts that were not given: %s", strings.Join(missing, ", "))
	}
	return ordered, nil
}

func readObjectsList(z *zip.Reader) ([]Object, error) {
	var list *zip.File
	for _, f := range z.File {
		if f.Name == "objects.json" {
			if list != nil {
				return nil, errors.New("objects.json is there twice")
			}
			list = f
		}
	}
	if list == nil {
		return nil, errors.New("it has no objects.json")
	}
	r, err := list.Open()
	if err != nil {
		return nil, err
	}
	defer func() { _ = r.Close() }()
	raw, err := io.ReadAll(io.LimitReader(r, maxObjectsList+1))
	if err != nil {
		return nil, fmt.Errorf("objects.json could not be read: %w", err)
	}
	if len(raw) > maxObjectsList {
		return nil, errors.New("objects.json is larger than a part's can be")
	}
	var objects []Object
	if err := json.Unmarshal(raw, &objects); err != nil {
		return nil, fmt.Errorf("objects.json is not valid: %w", err)
	}
	return objects, nil
}

// partOf is the index of the manifest's part these objects are, or -1.
func partOf(parts []Part, objects []Object) int {
	if len(objects) == 0 {
		return -1
	}
	first, last := objects[0].Ordinal, objects[len(objects)-1].Ordinal
	sum := ""
	for i, p := range parts {
		if p.First != first || p.Last != last {
			continue
		}
		if p.Digest != "" { // an older export's last part, grown since, has the same first and last
			if sum == "" {
				sum = ObjectsDigest(objects)
			}
			if sum != p.Digest {
				continue
			}
		}
		return i
	}
	return -1
}

func verifyPart(z *zip.Reader, part Part, objects []Object, each func(Object) error) error {
	if int64(len(objects)) != part.Files {
		return integrity("it lists %d objects; the manifest says %d", len(objects), part.Files)
	}
	members := map[string]*zip.File{}
	for _, f := range z.File {
		if f.Name == "objects.json" {
			continue
		}
		if _, twice := members[f.Name]; twice {
			return integrity("%s is there twice", f.Name)
		}
		members[f.Name] = f
	}
	var total int64
	previous := part.First - 1
	for _, o := range objects {
		switch {
		case o.Ordinal <= previous || o.Ordinal > part.Last:
			return integrity("object %d is out of the part's order", o.Ordinal)
		case !blobID.MatchString(o.ID) || !digest.MatchString(o.SHA256) || o.Bytes < 0:
			return integrity("object %d is listed wrongly", o.Ordinal)
		}
		previous = o.Ordinal
		f := members[MemberName(o.ID)]
		if f == nil {
			return integrity("object %s is listed but not in the ZIP", o.ID)
		}
		delete(members, MemberName(o.ID))
		if err := checkObject(f, o); err != nil {
			return err
		}
		total += o.Bytes
		if err := each(o); err != nil {
			return err
		}
	}
	if total != part.Bytes {
		return integrity("its objects hold %d bytes; the manifest says %d", total, part.Bytes)
	}
	for name := range members {
		return integrity("%s is in the ZIP but not in its objects.json", name)
	}
	return nil
}

// MemberName is where an object is in its part.
func MemberName(id string) string { return "objects/" + id + ".bin" }

// checkObject reads an object through and checks its length and SHA-256.
func checkObject(f *zip.File, o Object) error {
	if f.UncompressedSize64 != uint64(o.Bytes) { //nolint:gosec // o.Bytes is checked >= 0
		return integrity("object %s is %d bytes; its part lists %d", o.ID, f.UncompressedSize64, o.Bytes)
	}
	r, err := f.Open()
	if err != nil {
		return integrity("object %s could not be read: %v", o.ID, err)
	}
	defer func() { _ = r.Close() }()
	h := sha256.New()
	n, err := io.Copy(h, io.LimitReader(r, o.Bytes+1)) // one byte over its length is enough to tell
	if err != nil {
		return integrity("object %s could not be read: %v", o.ID, err)
	}
	if n != o.Bytes || hex.EncodeToString(h.Sum(nil)) != o.SHA256 {
		return integrity("object %s is not the file its part lists (length or SHA-256 differs)", o.ID)
	}
	return nil
}
