package app_test

import (
	"context"
	"net/http"
	"net/url"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Phone numbers without their country code (1.124.0): one typed without its
// "+" is saved with it; one on a CV is read in the country the CV puts the
// person in, not the agency's.

func TestANumberTypedWithoutItsPlusIsSavedWithIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Ravi", "phone": "919860470944"})
	assert.Equal(t, "+919860470944", c.Phone.MustGet())
	local := a.createCandidate(token, map[string]any{"firstName": "Siti", "phone": "012-345 6789"})
	assert.Equal(t, "+60123456789", local.Phone.MustGet(), "a local number is still the agency country's")
}

// A phone box puts the "+" in when it is left only where the server reads the
// number so: as a local number of the agency's country first, whichever it is.
func TestAPhoneBoxIsToldHowANumberIsReadInTheAgencysCountry(t *testing.T) {
	t.Parallel()
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	read := func(a *testApp, number string) api.PhoneReading {
		t.Helper()
		res := a.request(http.MethodGet, "/v1/candidates/phone-reading?number="+url.QueryEscape(number), token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var got api.PhoneReading
		res.JSON(&got)
		return got
	}
	my := newTestApp(t)
	assert.Equal(t, "+919860470944", read(my, "919860470944").E164.MustGet(), "India's, typed in Malaysia without its +")
	assert.Equal(t, "+60123456789", read(my, "012-345 6789").E164.MustGet())
	assert.True(t, read(my, "12345").E164.IsNull(), "no number")

	id := newTestApp(t, map[string]string{"HP_DEFAULT_PHONE_REGION": "ID"})
	assert.Equal(t, "+6281234567890", read(id, "812 3456 7890").E164.MustGet(), "an Indonesian mobile typed locally, not a number in Japan")
	c := id.createCandidate(token, map[string]any{"firstName": "Dewi", "phone": "812 3456 7890"})
	assert.Equal(t, "+6281234567890", c.Phone.MustGet(), "saved as it was read")
}

func TestACVsNumberWithoutItsCountryCodeIsReadWhereTheCVSaysTheyLive(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	var imp api.CvImport
	a.request(http.MethodPost, "/v1/cv-imports", token, map[string]any{"source": "linkedin"}).JSON(&imp)
	var it api.CvImportItem
	a.upload("/v1/cv-imports/"+imp.Id+"/files", token, "", "Ravi Patil.pdf", pdfWith("Ravi Patil")).JSON(&it)

	text, profile := cvOf("Ravi Patil", "ravi.patil@example.com", "linkedin.com/in/ravipatil")
	text += "\nPune, Maharashtra, India | 9860470944"
	profile.Phone = sourced("9860470944", "9860470944")
	profile.ResidenceCountry = sourced("IN", "India")
	profile.Nationality = sourced("IN", "India")
	readImported(t, a, conn, it.Id, text, profile)

	got := a.cvImport(token, imp.Id).Items[0]
	require.Equal(t, api.CvImportItemStatusCreated, got.Status, "%+v", got)
	var c api.Candidate
	a.request(http.MethodGet, "/v1/candidates/"+got.CandidateId.MustGet(), token, nil).JSON(&c)
	assert.Equal(t, "+919860470944", c.Phone.MustGet(), "an Indian mobile, not refused as no Malaysian number")
	assert.Equal(t, "IN", c.Nationality.MustGet())
}
