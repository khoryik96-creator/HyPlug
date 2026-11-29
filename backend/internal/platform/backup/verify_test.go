package backup_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/backup"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// From the owner's post-migration report (P1): a backup is checked as it is
// made, and on request (hp backup verify), without restoring it: one whose
// database copy is cut short, or which lost a file, is found now, not on the
// day it is needed.
func TestABackupIsCheckedToReadBack(t *testing.T) {
	requireTools(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	files, dir := t.TempDir(), t.TempDir()
	require.NoError(t, os.MkdirAll(filepath.Join(files, tenant.ID), 0o700))
	require.NoError(t, os.WriteFile(filepath.Join(files, tenant.ID, "doc_1"), []byte("%PDF-1.7 cv"), 0o600))
	clock := time.Date(2026, 11, 8, 2, 0, 0, 0, time.UTC)
	o := backup.Options{AdminURL: testutil.Current.AdminURL, FilesDir: files, Dir: dir, Keep: 5, Now: func() time.Time { return clock }}
	made, err := backup.Run(ctx, testutil.Current.Admin, o)
	require.NoError(t, err, "checked as it is made")
	name := filepath.Base(made)

	got, err := backup.Verify(ctx, o, name)
	require.NoError(t, err)
	assert.Equal(t, 1, got.Files)
	assert.Greater(t, got.Tables, 10, "every table with data is in the copy")

	// Cut short on its way off the server, or on a failing disk.
	dump := filepath.Join(made, "database.dump")
	info, err := os.Stat(dump)
	require.NoError(t, err)
	require.NoError(t, os.Truncate(dump, info.Size()/2))
	_, err = backup.Verify(ctx, o, name)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "its database copy cannot be read")

	// A file lost.
	clock = clock.Add(24 * time.Hour)
	second, err := backup.Run(ctx, testutil.Current.Admin, o)
	require.NoError(t, err)
	require.NoError(t, os.Remove(filepath.Join(second, "files", tenant.ID, "doc_1")))
	_, err = backup.Verify(ctx, o, filepath.Base(second))
	require.Error(t, err)
	assert.Contains(t, err.Error(), "lists 1 files but holds 0")

	_, err = backup.Verify(ctx, o, "not-a-backup")
	require.Error(t, err)
}

// From the review of 1.62.0: pg_restore --list reads only a dump's table of
// contents, so a dump cut at 90%, or with bytes overwritten in its rows,
// passed. The check now reads every data block, and holds the dump to the
// checksum it was made with.
func TestABackupWhoseRowsAreDamagedDoesNotPass(t *testing.T) {
	requireTools(t)
	ctx := context.Background()
	testutil.Current.NewTenant(t)
	files, dir := t.TempDir(), t.TempDir()
	clock := time.Date(2026, 11, 9, 2, 0, 0, 0, time.UTC)
	o := backup.Options{AdminURL: testutil.Current.AdminURL, FilesDir: files, Dir: dir, Keep: 5, Now: func() time.Time { return clock }}
	made, err := backup.Run(ctx, testutil.Current.Admin, o)
	require.NoError(t, err)
	dump := filepath.Join(made, "database.dump")
	good, err := os.ReadFile(dump)
	require.NoError(t, err)
	manifest, err := os.ReadFile(filepath.Join(made, "manifest.json"))
	require.NoError(t, err)

	damages := map[string]func([]byte) []byte{
		"cut at 90%": func(b []byte) []byte { return b[:len(b)*9/10] },
		// The table of contents (every table's definition) comes first, the
		// rows (compressed, a block per table) after it: the tail is rows.
		"8 bytes overwritten in its rows": func(b []byte) []byte {
			b = append([]byte(nil), b...)
			copy(b[len(b)-500:], "XXXXXXXX")
			return b
		},
	}
	for what, damage := range damages {
		require.NoError(t, os.WriteFile(dump, damage(good), 0o600))
		_, err := backup.Verify(ctx, o, filepath.Base(made))
		require.Error(t, err, what)
		assert.Contains(t, err.Error(), "its database copy cannot be read", what)

		// A backup made before checksums were kept: pg_restore reads every block.
		var m map[string]any
		require.NoError(t, json.Unmarshal(manifest, &m))
		delete(m, "databaseSha256")
		delete(m, "databaseBytes")
		old, err := json.Marshal(m)
		require.NoError(t, err)
		require.NoError(t, os.WriteFile(filepath.Join(made, "manifest.json"), old, 0o600))
		_, err = backup.Verify(ctx, o, filepath.Base(made))
		require.Error(t, err, what+", read to its end")
		assert.Contains(t, err.Error(), "its database copy cannot be read", what)
		require.NoError(t, os.WriteFile(filepath.Join(made, "manifest.json"), manifest, 0o600))
	}
	require.NoError(t, os.WriteFile(dump, good, 0o600))
	_, err = backup.Verify(ctx, o, filepath.Base(made))
	require.NoError(t, err, "put back as made, it passes")
}

// From the review of 1.62.0: a backup that failed its check stayed under a
// backup's name, so it counted towards Keep (an older good one was deleted
// for it) and restore offered it. It is set aside as .failed-<name>.
func TestABackupThatFailsItsCheckIsSetAside(t *testing.T) {
	requireTools(t)
	ctx := context.Background()
	testutil.Current.NewTenant(t)
	files, dir := t.TempDir(), t.TempDir()
	clock := time.Date(2026, 11, 10, 2, 0, 0, 0, time.UTC)
	o := backup.Options{AdminURL: testutil.Current.AdminURL, FilesDir: files, Dir: dir, Keep: 1, Now: func() time.Time { return clock }}
	good, err := backup.Run(ctx, testutil.Current.Admin, o)
	require.NoError(t, err)

	backup.AfterWrite(t, func(made string) {
		dump := filepath.Join(made, "database.dump")
		info, err := os.Stat(dump)
		require.NoError(t, err)
		require.NoError(t, os.Truncate(dump, info.Size()/2))
	})
	for range 2 {
		clock = clock.Add(time.Hour)
		_, err = backup.Run(ctx, testutil.Current.Admin, o)
		require.Error(t, err)
		assert.Contains(t, err.Error(), "does not read back")
	}

	list, err := backup.List(dir)
	require.NoError(t, err)
	require.Len(t, list, 1, "the good backup is kept: a failed one does not count towards Keep")
	assert.Equal(t, filepath.Base(good), list[0].Name)
	entries, err := os.ReadDir(dir)
	require.NoError(t, err)
	var aside []string
	for _, e := range entries {
		if e.Name() != filepath.Base(good) {
			aside = append(aside, e.Name())
		}
	}
	assert.Equal(t, []string{".failed-hiringplug-20261110-040000"}, aside, "the newest failed one stays for a look, under a name restore refuses")
	assert.Error(t, backup.Restore(ctx, o, aside[0]))
}
