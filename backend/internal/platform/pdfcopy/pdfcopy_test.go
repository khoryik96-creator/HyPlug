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

// A result job run again (its transaction rolled back, or its lease ran out)
// writes over its own file: none is left behind with nothing pointing to it.
// The late run, finding the copy already saved, keeps that file (it is the
// live one) and deletes any other.
func TestAJobRunAgainWritesOverItsOwnFile(t *testing.T) {
	store := files{}
	pdf := nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString([]byte("%PDF-1.4 a CV")))
	none := nullable.NewNullNullable[string]()
	first, err := Save(store, "tnt_a", "doc_1", "job_1", pdf, none)
	require.NoError(t, err)
	again, err := Save(store, "tnt_a", "doc_1", "job_1", pdf, none)
	require.NoError(t, err)
	require.Equal(t, Ready, first.Status)
	assert.Equal(t, *first.Key, *again.Key)
	assert.Len(t, store, 1, "no file left behind")

	other := "tnt_a/doc_1_pdf_job_2"
	assert.False(t, Superseded(again.Key, first.Key), "the live copy is kept")
	assert.True(t, Superseded(again.Key, &other), "another job's copy is live: this one goes")
	assert.True(t, Superseded(again.Key, nil), "the record is gone")
	assert.False(t, Superseded(nil, first.Key), "nothing was saved")

	failed, err := Save(store, "tnt_a", "doc_1", "job_2", nullable.NewNullNullable[string](), nullable.NewNullableWithValue("LibreOffice could not"))
	require.NoError(t, err)
	assert.Equal(t, Failed, failed.Status)
	assert.Nil(t, failed.Key)
}

// Only a PDF its worker compared with the Word file is marked as such: any
// other is made again later.
func TestAPDFNotComparedWithItsWordFileIsNotMarked(t *testing.T) {
	store := files{}
	pdf := nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString([]byte("%PDF-1.4 a CV")))
	none := nullable.NewNullNullable[string]()
	compared, err := Save(store, "tnt_a", "doc_1", "job_1", pdf, none)
	require.NoError(t, err)
	assert.True(t, Checked(*compared.Key))
	before, err := SaveUnchecked(store, "tnt_a", "doc_1", "job_1", pdf, none)
	require.NoError(t, err)
	assert.Equal(t, Ready, before.Status)
	assert.False(t, Checked(*before.Key))
	assert.Len(t, store, 2)
}
