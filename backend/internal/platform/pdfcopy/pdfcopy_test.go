package pdfcopy

import (
	"encoding/base64"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type files map[string][]byte

func (f files) Put(key string, data []byte) error { f[key] = data; return nil }

// A result job run twice at once (its lease ran out) stores two files: the
// late run, finding the copy already saved, deletes only its own.
func TestEachRunStoresItsOwnFile(t *testing.T) {
	store := files{}
	pdf := nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString([]byte("%PDF-1.4 a CV")))
	none := nullable.NewNullNullable[string]()
	first, err := Save(store, "tnt_a", "doc_1", "job_1", pdf, none)
	require.NoError(t, err)
	again, err := Save(store, "tnt_a", "doc_1", "job_1", pdf, none)
	require.NoError(t, err)
	require.Equal(t, Ready, first.Status)
	assert.NotEqual(t, *first.Key, *again.Key)
	assert.Len(t, store, 2)
	assert.Regexp(t, `^tnt_a/doc_1_pdf_job_1_[0-9a-f]{12}$`, *first.Key)

	failed, err := Save(store, "tnt_a", "doc_1", "job_2", nullable.NewNullNullable[string](), nullable.NewNullableWithValue("LibreOffice could not"))
	require.NoError(t, err)
	assert.Equal(t, Failed, failed.Status)
	assert.Nil(t, failed.Key)
}
