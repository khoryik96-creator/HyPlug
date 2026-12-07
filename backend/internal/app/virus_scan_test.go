package app_test

import (
	"net"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/virusscan/virusscantest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// With HP_CLAMAV_ADDR set, every file is checked for viruses before it is
// kept: a CV with a virus is refused and nothing is saved, a clean one is
// kept as before.
func TestAnUploadWithAVirusIsRefused(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_CLAMAV_ADDR": virusscantest.Clamd(t)})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	path := "/v1/candidates/" + c.Id + "/documents"

	res := a.upload(path, token, "original", "CV.pdf", append(append([]byte{}, minimalPDF...), virusscantest.EICAR...))
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	e := res.Error().Error
	assert.Equal(t, api.ErrorCodeFILEINFECTED, e.Code)
	assert.Contains(t, e.Message, "Eicar-Test-Signature")
	var docs api.DocumentList
	res = a.request(http.MethodGet, path, token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&docs)
	assert.Empty(t, docs.Items, "not kept")

	res = a.upload(path, token, "original", "CV.pdf", minimalPDF)
	assert.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
}

// When the scanner is down, files wait rather than go in unchecked.
func TestUploadsWaitWhileTheVirusScannerIsDown(t *testing.T) {
	t.Parallel()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	addr := l.Addr().String()
	require.NoError(t, l.Close())
	a := newTestApp(t, map[string]string{"HP_CLAMAV_ADDR": addr})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Arjun", "lastName": "Menon"})

	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "CV.pdf", minimalPDF)
	require.Equal(t, http.StatusServiceUnavailable, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeSERVICEUNAVAILABLE, res.Error().Error.Code)
}
