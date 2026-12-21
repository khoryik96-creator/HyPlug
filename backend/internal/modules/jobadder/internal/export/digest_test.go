package export_test

import (
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/export"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
)

func TestAPartIsCheckedOnItsOwnAndKnownByItsDigest(t *testing.T) {
	dir := t.TempDir()
	e := jobaddertest.New()
	e.Candidate("1", `{"candidateId":1,"firstName":"Synthetic"}`)
	e.Candidate("2", `{"candidateId":2,"firstName":"Sample"}`)
	e.Candidate("3", `{"candidateId":3,"firstName":"Fixture"}`)
	manifest, parts := e.Write(t, dir, 2)
	m, err := export.OpenManifest(manifest)
	require.NoError(t, err)
	defer func() { _ = m.Close() }()

	for i, path := range parts {
		got, err := export.CheckPart(path)
		require.NoError(t, err)
		assert.Equal(t, m.Parts[i], got, "the part as its manifest lists it, digest and all")
		assert.Len(t, got.Digest, 64)
	}

	tampered := filepath.Join(dir, "tampered.zip")
	rewrite(t, parts[0], tampered, func(name string, data []byte) []byte {
		if strings.HasPrefix(name, "objects/") {
			return []byte(strings.Replace(string(data), "Synthetic", "Synthetiq", 1))
		}
		return data
	})
	_, err = export.CheckPart(tampered)
	assert.ErrorIs(t, err, export.ErrIntegrity)
	_, err = export.CheckPart(manifest) // not a part
	assert.ErrorIs(t, err, export.ErrIntegrity)
}

// Another export of the same shape (a workspace started again): its part
// has the same first and last ordinals, but other objects. The manifest
// tells it apart by its digest, before any object is read.
func TestAPartOfTheSameRangeFromAnotherExportIsNotTaken(t *testing.T) {
	write := func(name string) (string, []string) {
		e := jobaddertest.New()
		e.Candidate("1", `{"candidateId":1,"firstName":"`+name+`"}`)
		return e.Write(t, t.TempDir(), 100)
	}
	manifest, parts := write("Synthetic")
	_, other := write("Sample")
	m, err := export.OpenManifest(manifest)
	require.NoError(t, err)
	defer func() { _ = m.Close() }()
	theirs, err := export.CheckPart(other[0])
	require.NoError(t, err)
	require.Equal(t, [2]int64{m.Parts[0].First, m.Parts[0].Last}, [2]int64{theirs.First, theirs.Last})
	require.NotEqual(t, m.Parts[0].Digest, theirs.Digest)

	_, err = export.VerifyParts(m, other, func(int, export.Object) error { return nil })
	assert.ErrorIs(t, err, export.ErrIntegrity)
	assert.Contains(t, err.Error(), "not a part of this export")
	_, err = export.VerifyParts(m, parts, func(int, export.Object) error { return nil })
	require.NoError(t, err)
}
