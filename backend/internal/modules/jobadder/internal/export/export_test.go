package export_test

import (
	"archive/zip"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/export"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
)

// The testdata export is MigratorX's own: its pilot extraction of its
// synthetic demo account (candidate 7, their CV, a note and its file),
// downloaded as a manifest and one object part.
const (
	pilotManifest = "testdata/migratorx-pilot-manifest.zip"
	pilotPart     = "testdata/migratorx-pilot-objects-1-6.zip"
)

func TestMigratorXsPilotExportReads(t *testing.T) {
	m, err := export.OpenManifest(pilotManifest)
	require.NoError(t, err)
	defer func() { _ = m.Close() }()
	assert.True(t, m.Demo)
	assert.Equal(t, "synthetic", m.Report.Summary.Source)
	require.Len(t, m.Parts, 1)

	var tasks []export.Task
	lines, err := m.Lines(export.Tasks)
	require.NoError(t, err)
	for {
		var task export.Task
		ok, err := lines.Next(&task)
		require.NoError(t, err)
		if !ok {
			break
		}
		tasks = append(tasks, task)
	}
	require.NoError(t, lines.Close())
	routes := map[string]string{}
	for _, task := range tasks {
		routes[task.Route] = task.Path
	}
	assert.Equal(t, "/candidates/7", routes["/candidates/{candidateId}"])
	assert.Equal(t, "/candidates/7/attachments/9007199254740993", routes["/candidates/{candidateId}/attachments/{attach}"])

	var fetches []export.Fetch
	lines, err = m.Lines(export.Fetches)
	require.NoError(t, err)
	for {
		var f export.Fetch
		ok, err := lines.Next(&f)
		require.NoError(t, err)
		if !ok {
			break
		}
		fetches = append(fetches, f)
	}
	natives := 0
	for _, f := range fetches {
		if f.Native {
			natives++
			assert.Equal(t, `attachment; filename="synthetic-original.txt"`, f.Metadata.ContentDisposition)
		}
	}
	assert.Equal(t, 2, natives)

	var seen []export.Object
	paths, err := export.VerifyParts(m, []string{pilotPart}, func(part int, o export.Object) error {
		assert.Equal(t, 0, part)
		seen = append(seen, o)
		return nil
	})
	require.NoError(t, err)
	require.Len(t, seen, 6)
	objects := export.NewObjects(paths)
	defer func() { _ = objects.Close() }()
	for _, o := range seen {
		data, err := objects.Read(0, o.ID, o.SHA256, o.Bytes, 1<<20)
		require.NoError(t, err)
		assert.Len(t, data, int(o.Bytes))
	}
	_, err = objects.Read(0, seen[0].ID, seen[0].SHA256, seen[0].Bytes, 10)
	assert.ErrorIs(t, err, export.ErrTooLarge)
}

func TestAnExportMissingAPartOrWithAStrangerIsRefused(t *testing.T) {
	dir := t.TempDir()
	e := jobaddertest.New()
	e.Candidate("1", `{"candidateId":1,"firstName":"Synthetic"}`)
	e.Candidate("2", `{"candidateId":2,"firstName":"Sample"}`)
	e.Candidate("3", `{"candidateId":3,"firstName":"Fixture"}`)
	manifest, parts := e.Write(t, dir, 2)
	require.Len(t, parts, 2)
	m, err := export.OpenManifest(manifest)
	require.NoError(t, err)
	defer func() { _ = m.Close() }()
	none := func(int, export.Object) error { return nil }

	_, err = export.VerifyParts(m, parts[:1], none)
	assert.ErrorIs(t, err, export.ErrIntegrity)
	assert.Contains(t, err.Error(), "not given")

	_, err = export.VerifyParts(m, []string{parts[0], parts[0], parts[1]}, none)
	assert.ErrorIs(t, err, export.ErrIntegrity)
	assert.Contains(t, err.Error(), "twice")

	_, err = export.VerifyParts(m, append(parts, pilotPart), none) // another export's part
	assert.ErrorIs(t, err, export.ErrIntegrity)

	got, err := export.VerifyParts(m, []string{parts[1], parts[0]}, none) // any order
	require.NoError(t, err)
	assert.Equal(t, parts, got)
}

func TestAChangedObjectFailsTheCheck(t *testing.T) {
	dir := t.TempDir()
	e := jobaddertest.New()
	e.Candidate("1", `{"candidateId":1,"firstName":"Synthetic","lastName":"Person"}`)
	manifest, parts := e.Write(t, dir, 10)
	m, err := export.OpenManifest(manifest)
	require.NoError(t, err)
	defer func() { _ = m.Close() }()

	// The same length, one letter changed: only its SHA-256 tells.
	tampered := filepath.Join(dir, "tampered.zip")
	rewrite(t, parts[0], tampered, func(name string, data []byte) []byte {
		if strings.HasPrefix(name, "objects/") {
			return []byte(strings.Replace(string(data), "Synthetic", "Synthetiq", 1))
		}
		return data
	})
	_, err = export.VerifyParts(m, []string{tampered}, func(int, export.Object) error { return nil })
	assert.ErrorIs(t, err, export.ErrIntegrity)
	assert.Contains(t, err.Error(), "SHA-256")

	// An object the list does not name.
	extra := filepath.Join(dir, "extra.zip")
	rewrite(t, parts[0], extra, func(_ string, data []byte) []byte { return data }, "objects/"+strings.Repeat("a", 64)+".bin")
	_, err = export.VerifyParts(m, []string{extra}, func(int, export.Object) error { return nil })
	assert.ErrorIs(t, err, export.ErrIntegrity)
}

func TestNotAMigratorXExportIsRefused(t *testing.T) {
	path := filepath.Join(t.TempDir(), "other.zip")
	f, err := os.Create(path)
	require.NoError(t, err)
	z := zip.NewWriter(f)
	w, err := z.Create("manifest.json")
	require.NoError(t, err)
	_, err = w.Write([]byte(`{"format":"something-else"}`))
	require.NoError(t, err)
	require.NoError(t, z.Close())
	require.NoError(t, f.Close())
	_, err = export.OpenManifest(path)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "not a MigratorX extraction export")
	assert.False(t, errors.Is(err, export.ErrIntegrity))
}

// rewrite copies a ZIP, changing members' bytes, adding empty extra members.
func rewrite(t *testing.T, from, to string, change func(name string, data []byte) []byte, extra ...string) {
	t.Helper()
	r, err := zip.OpenReader(from)
	require.NoError(t, err)
	defer func() { _ = r.Close() }()
	f, err := os.Create(to)
	require.NoError(t, err)
	z := zip.NewWriter(f)
	for _, m := range r.File {
		rc, err := m.Open()
		require.NoError(t, err)
		data, err := io.ReadAll(rc)
		require.NoError(t, err)
		_ = rc.Close()
		w, err := z.CreateHeader(&zip.FileHeader{Name: m.Name, Method: zip.Store})
		require.NoError(t, err)
		_, err = w.Write(change(m.Name, data))
		require.NoError(t, err)
	}
	for _, name := range extra {
		_, err := z.Create(name)
		require.NoError(t, err)
	}
	require.NoError(t, z.Close())
	require.NoError(t, f.Close())
}
