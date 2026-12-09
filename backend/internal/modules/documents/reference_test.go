package documents

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

// A reference file is checked and read before its transaction
// (PrepareReference needs no database): no transaction is held while it is
// sniffed or parsed, and AddReference only stores what was prepared.
func TestAReferenceFileIsReadBeforeItsTransaction(t *testing.T) {
	m := &Module{}
	ct, read, err := m.PrepareReference("reference.txt", []byte("Tan Mei Ling: would hire Aina again."))
	require.NoError(t, err)
	assert.Equal(t, filekind.TXT, ct)
	require.NotNil(t, read, "a text file is read here, now")
	assert.Equal(t, api.ExtractionStatusExtracted, read.Status)
	assert.Contains(t, read.Text.MustGet(), "would hire Aina again")

	ct, read, err = m.PrepareReference("reference.rtf", []byte(`{\rtf1\ansi Referee: Tan Mei Ling\par Would hire again.\par}`))
	require.NoError(t, err)
	assert.Equal(t, filekind.RTF, ct)
	require.NotNil(t, read)
	assert.Contains(t, read.Text.MustGet(), "Would hire again.")

	ct, read, err = m.PrepareReference("reference.pdf", []byte("%PDF-1.4\n%%EOF\n"))
	require.NoError(t, err)
	assert.Equal(t, filekind.PDF, ct)
	assert.Nil(t, read, "a PDF is read by the AI worker, after it is kept")

	for name, data := range map[string][]byte{"reference.exe": []byte("MZ not a document"), "empty.rtf": []byte(`{\rtf1\ansi }`)} {
		_, _, err = m.PrepareReference(name, data)
		e, ok := apperr.As(err)
		require.True(t, ok, name)
		assert.Equal(t, api.ErrorCodeUNSUPPORTEDMEDIATYPE, e.Code, name)
	}
}
