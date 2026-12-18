package app_test

// An email's sender never joins people (1.220.1). JobAdder sends every
// application as "<applicant's name> <applications@jobadder.com>": the name
// agrees with each CV, but the address is JobAdder's. It must never become a
// candidate's email, nor join the next applicant to the first; and an
// address a candidate already has, with a CV under a clearly different name,
// makes a new candidate instead of merging two people.

import (
	"context"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestAJobBoardsAddressNeverJoinsItsApplicants(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	get := func(id string) api.Candidate {
		var c api.Candidate
		a.request(http.MethodGet, "/v1/candidates/"+id, token, nil).JSON(&c)
		return c
	}
	viaJobAdder := func(name string) map[string]string {
		return map[string]string{"senderName": name, "senderEmail": "applications@jobadder.com"}
	}

	text, profile := cvSaying("Dana Lim", "", "", "")
	dana := importRead(t, a, conn, token, "CVDanaLim.pdf", viaJobAdder("Dana Lim"), text, profile)
	assert.Equal(t, api.CvImportItemStatusCreated, dana.Status)
	email := get(dana.CandidateId.MustGet()).Email
	assert.True(t, !email.IsSpecified() || email.IsNull(), "JobAdder's address is not hers: %v", email)

	text, profile = cvSaying("Arif Rahman", "", "", "")
	arif := importRead(t, a, conn, token, "CVArifRahman.pdf", viaJobAdder("Arif Rahman"), text, profile)
	assert.Equal(t, api.CvImportItemStatusCreated, arif.Status, "the next applicant is someone new")
	assert.NotEqual(t, dana.CandidateId.MustGet(), arif.CandidateId.MustGet())

	// A candidate given JobAdder's address before this fix keeps no one else's CVs coming in.
	mei := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "applications@jobadder.com"})
	text, profile = cvSaying("Farah Aziz", "", "", "")
	farah := importRead(t, a, conn, token, "CVFarahAziz.pdf", viaJobAdder("Farah Aziz"), text, profile)
	assert.Equal(t, api.CvImportItemStatusCreated, farah.Status)
	assert.NotEqual(t, mei.Id, farah.CandidateId.MustGet(), "not merged into the one with JobAdder's address")

	// The same address in a CV under a clearly different name: two people, not merged.
	bea := a.createCandidate(token, map[string]any{"firstName": "Bea", "lastName": "Lim", "email": "bea.lim@example.com"})
	text, profile = cvSaying("Cara Tan", "bea.lim@example.com", "", "")
	cara := importRead(t, a, conn, token, "CVCaraTan.pdf", nil, text, profile)
	assert.Equal(t, api.CvImportItemStatusCreated, cara.Status)
	assert.NotEqual(t, bea.Id, cara.CandidateId.MustGet())
	assert.Equal(t, "Bea", get(bea.Id).FirstName)

	// Someone else's address, but their own phone: they join the one with that phone.
	aina := a.createCandidate(token, map[string]any{"firstName": "Aina", "lastName": "Yusof", "phone": "+60 12-345 6789"})
	text, profile = cvSaying("Aina Yusof", "bea.lim@example.com", "012-345 6789", "")
	byPhone := importRead(t, a, conn, token, "CVAinaYusof.pdf", nil, text, profile)
	assert.Equal(t, api.CvImportItemStatusAdded, byPhone.Status, "%+v", byPhone)
	assert.Equal(t, aina.Id, byPhone.CandidateId.MustGet())

	// With a name that agrees, the same address still joins them.
	text, profile = cvSaying("Bea Lim", "bea.lim@example.com", "", "")
	again := importRead(t, a, conn, token, "CVBeaLim.pdf", nil, text, profile)
	assert.Equal(t, api.CvImportItemStatusAdded, again.Status)
	assert.Equal(t, bea.Id, again.CandidateId.MustGet())
}
