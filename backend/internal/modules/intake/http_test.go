package intake

import (
	"context"
	"mime/multipart"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// The linkedinUrl part of an upload: why it is refused, said as what it is.
func TestAddCvImportFileSaysWhyTheLinkedinURLIsRefused(t *testing.T) {
	part := func(value string, closed bool) *multipart.Reader {
		body := "--b\r\nContent-Disposition: form-data; name=\"linkedinUrl\"\r\n\r\n" + value
		if closed {
			body += "\r\n--b--\r\n"
		}
		return multipart.NewReader(strings.NewReader(body), "b")
	}
	refused := func(body *multipart.Reader) apperr.FieldErrors {
		_, err := (&HTTP{maxUploadBytes: 1 << 20}).AddCvImportFile(context.Background(), api.AddCvImportFileRequestObject{Body: body})
		var e *apperr.Error
		require.ErrorAs(t, err, &e)
		assert.Equal(t, api.ErrorCodeVALIDATIONFAILED, e.Code)
		fields, ok := e.Details["fields"].(apperr.FieldErrors)
		require.True(t, ok)
		return fields
	}
	// A body cut off inside the part: it could not be read (not "too long").
	assert.Equal(t, apperr.FieldErrors{{Field: "linkedinUrl", Message: "could not be read"}},
		refused(part("https://www.linkedin.com/in/siti-example", false)))
	assert.Equal(t, apperr.FieldErrors{{Field: "linkedinUrl", Message: "must be at most 500 characters"}},
		refused(part("https://www.linkedin.com/in/"+strings.Repeat("x", 500), true)))
}
