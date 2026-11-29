package blob

import (
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTheFilesFolderCheckLeavesNothingBehind(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	s, err := New(dir, []byte("secret"), "http://x")
	require.NoError(t, err)
	require.NoError(t, s.Check())
	left, err := os.ReadDir(dir)
	require.NoError(t, err)
	assert.Empty(t, left)
}

func TestTheFilesFolderCheckSaysWhyItFailed(t *testing.T) {
	t.Parallel()
	dir := filepath.Join(t.TempDir(), "files")
	s, err := New(dir, []byte("secret"), "http://x")
	require.NoError(t, err)
	require.NoError(t, os.Remove(dir)) // gone: a volume not mounted, say
	err = s.Check()
	require.Error(t, err)
	assert.Contains(t, err.Error(), "cannot write")
	assert.NotContains(t, err.Error(), dir, "no path on the server")
}

// From the review of 1.62.0: the check wrote a new file in the top folder
// only, so files restored under another owner (which the API cannot open)
// passed it. It opens one stored file in each company's folder too, and
// says which folder, without the server's paths.
func TestTheFilesFolderCheckOpensAStoredFileOfEachCompany(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	s, err := New(dir, []byte("secret"), "http://x")
	require.NoError(t, err)
	require.NoError(t, s.Put("tnt_a/doc_1", []byte("cv")))
	require.NoError(t, s.Put("tnt_b/doc_2", []byte("cv")))
	require.NoError(t, s.Check())

	s.open = func(path string) (*os.File, error) {
		if strings.Contains(path, "tnt_b") {
			return nil, &os.PathError{Op: "open", Path: path, Err: syscall.EACCES}
		}
		return os.Open(path) //nolint:gosec // a test's own file
	}
	err = s.Check()
	require.Error(t, err)
	assert.Equal(t, "cannot open the stored files of company folder tnt_b: permission denied", err.Error())
	assert.NotContains(t, err.Error(), dir, "no path on the server")
}
