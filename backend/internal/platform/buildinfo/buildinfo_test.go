package buildinfo

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestInDevelopmentTheVersionIsTheCheckoutsVersionFile(t *testing.T) {
	want, err := os.ReadFile("../../../../VERSION")
	require.NoError(t, err)
	assert.Equal(t, strings.TrimSpace(string(want)), Version())
}

// Bootstrap shares the version with the AI worker, which an update leaves
// running when its code did not change: the file is replaced whole.
func TestShareWritesTheVersionForTheAIWorker(t *testing.T) {
	dir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(dir, "VERSION"), []byte("0.0.1\n"), 0o644))
	require.NoError(t, Share(dir))
	got, err := os.ReadFile(filepath.Join(dir, "VERSION"))
	require.NoError(t, err)
	assert.Equal(t, Version()+"\n", string(got))
	entries, err := os.ReadDir(dir)
	require.NoError(t, err)
	assert.Len(t, entries, 1, "nothing left behind")
	info, err := os.Stat(filepath.Join(dir, "VERSION"))
	require.NoError(t, err)
	assert.Equal(t, os.FileMode(0o644), info.Mode().Perm(), "readable by the AI worker's user")
	assert.Error(t, Share(filepath.Join(dir, "missing")))
}
