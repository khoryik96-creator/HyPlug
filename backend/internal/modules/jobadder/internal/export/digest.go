package export

import (
	"archive/zip"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
)

// ObjectsDigest is what a part is known by (its manifest entry's digest):
// the SHA-256 of its objects list, one line per object ("ordinal id sha256
// bytes\n"), as MigratorX works it out. Two parts with the same objects
// have the same digest; a part that grew (the last one of an export, run
// on since) has another.
func ObjectsDigest(objects []Object) string {
	h := sha256.New()
	for _, o := range objects {
		_, _ = fmt.Fprintf(h, "%d %s %s %d\n", o.Ordinal, o.ID, o.SHA256, o.Bytes)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// CheckPart checks one object part on its own, before it is known which
// manifest lists it (Send to HyPlug, as the part arrives): its objects list
// read and every object in the ZIP of the listed length and SHA-256, in
// order, nothing else in it. It returns the part as a manifest would list
// it, with its digest.
func CheckPart(path string) (Part, error) {
	z, err := zip.OpenReader(path)
	if err != nil {
		return Part{}, integrity("it is not a ZIP that can be read: %v", err)
	}
	defer func() { _ = z.Close() }()
	objects, err := readObjectsList(&z.Reader)
	if err != nil {
		return Part{}, integrity("%v", err)
	}
	if len(objects) == 0 {
		return Part{}, integrity("its objects list is empty")
	}
	part := Part{First: objects[0].Ordinal, Last: objects[len(objects)-1].Ordinal, Files: int64(len(objects)), Digest: ObjectsDigest(objects)}
	for _, o := range objects {
		part.Bytes += o.Bytes
	}
	if part.First < 1 {
		return Part{}, integrity("its first object's ordinal is %d", part.First)
	}
	if err := verifyPart(&z.Reader, part, objects, func(Object) error { return nil }); err != nil {
		return Part{}, err
	}
	return part, nil
}
