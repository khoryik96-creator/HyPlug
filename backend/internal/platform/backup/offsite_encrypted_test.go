package backup_test

import (
	"bytes"
	"context"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/backup"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// With a password, nothing readable leaves the server: not a CV, not the
// database, not even a backup's or a file's name. The same password brings a
// backup back whole; another finds nothing it can use.
func TestEncryptedOffsiteCopiesRevealNothing(t *testing.T) {
	requireRclone(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	files, dir, away := t.TempDir(), t.TempDir(), t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(files, tenant.ID), 0o700))
	require.NoError(t, os.WriteFile(filepath.Join(files, tenant.ID, "doc_cv"), []byte("%PDF-1.7 Aisha Rahman CV"), 0o600))

	_, err := backup.Offsite{Remote: away}.Encrypted(ctx, "short")
	require.Error(t, err, "a password too short to protect anything")
	sealed, err := backup.Offsite{Remote: away}.Encrypted(ctx, "0123456789abcdef-offsite")
	require.NoError(t, err)
	o := backup.Options{AdminURL: testutil.Current.AdminURL, FilesDir: files, Dir: dir, Keep: 2,
		Now: func() time.Time { return time.Date(2026, 12, 7, 2, 0, 0, 0, time.UTC) }, Offsite: sealed}
	made, err := backup.Run(ctx, testutil.Current.Admin, o)
	require.NoError(t, err)
	name := filepath.Base(made)

	assert.Equal(t, []string{"encrypted"}, names(t, away), "beside any copies made before, unencrypted")
	seen := 0
	require.NoError(t, filepath.WalkDir(away, func(path string, d fs.DirEntry, err error) error {
		require.NoError(t, err)
		for _, plain := range []string{name, "manifest.json", "database.dump", "files", tenant.ID, "doc_cv"} {
			assert.NotContains(t, filepath.Base(path), plain, "names are sealed too")
		}
		if !d.IsDir() {
			seen++
			data, err := os.ReadFile(path)
			require.NoError(t, err)
			for _, plain := range []string{"Aisha Rahman", "PGDMP", tenant.ID} {
				assert.False(t, bytes.Contains(data, []byte(plain)), "%s holds %q", path, plain)
			}
		}
		return nil
	}))
	assert.GreaterOrEqual(t, seen, 3, "the database, the manifest and the CV went")

	got, err := backup.Fetch(ctx, sealed, t.TempDir(), "latest", "another-server")
	require.NoError(t, err)
	assert.Equal(t, name, got)

	other, err := backup.Offsite{Remote: away}.Encrypted(ctx, "another-password-0123")
	require.NoError(t, err)
	_, err = backup.Fetch(ctx, other, t.TempDir(), "latest", "another-server")
	require.Error(t, err, "another password finds no backup it can read")
}

// Copies made before encryption was turned on are removed like any old
// backup, once as many encrypted ones are kept: none stays readable there for good.
func TestUnencryptedCopiesGoOnceEncryptedOnesReplaceThem(t *testing.T) {
	requireRclone(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	files, dir, away := t.TempDir(), t.TempDir(), t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(files, tenant.ID), 0o700))
	require.NoError(t, os.WriteFile(filepath.Join(files, tenant.ID, "doc_cv"), []byte("%PDF-1.7 Aisha Rahman CV"), 0o600))
	day := 1
	run := func(o backup.Offsite) {
		t.Helper()
		d := day
		day++
		_, err := backup.Run(ctx, testutil.Current.Admin, backup.Options{AdminURL: testutil.Current.AdminURL, FilesDir: files, Dir: dir, Keep: 2,
			Now: func() time.Time { return time.Date(2026, 12, d, 2, 0, 0, 0, time.UTC) }, Offsite: o})
		require.NoError(t, err)
	}
	plain := backup.Offsite{Remote: away}
	run(plain)
	run(plain)
	sealed, err := plain.Encrypted(ctx, "0123456789abcdef-offsite")
	require.NoError(t, err)

	run(sealed)
	assert.Contains(t, names(t, away), "files", "one encrypted copy is not yet enough: the unencrypted ones stay")
	assert.Len(t, names(t, away), 4, "two unencrypted backups, their files and the encrypted folder")
	run(sealed)
	assert.Equal(t, []string{"encrypted"}, names(t, away), "two kept encrypted: the unencrypted ones and their files are gone")
	got, err := backup.Fetch(ctx, sealed, t.TempDir(), "latest", "another-server")
	require.NoError(t, err)
	assert.NotEmpty(t, got)
}
