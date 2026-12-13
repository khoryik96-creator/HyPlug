package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestACVsNationalityAndPassSuggestAWorkAuthorizationUntilOneIsSet(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Arjun"})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()

	text := "ARJUN NAIR\nNationality: Indian\nRP-T holder, based in Kuala Lumpur\nFinance Manager"
	answerAIJob(t, a, aiConn, claimAIJobFor(t, aiConn, doc.Id), api.JobKindDocumentTextExtracted, extractedText(doc.Id, text))
	none := nullable.NewNullNullable[api.SourcedText]()
	profile := api.ParsedProfile{
		Parser: "rules@1", FullName: sourced("Arjun Nair", "ARJUN NAIR"), Email: none, Phone: none, LinkedinUrl: none, Location: none,
		Nationality: sourced("IN", "Indian"), ResidenceCountry: none, Industry: none, NoticePeriod: none,
		Skills: []api.SourcedText{}, Experience: []api.ParsedJob{}, Education: []api.ParsedEducation{},
	}
	answerAIJob(t, a, aiConn, claimAIJobFor(t, aiConn, doc.Id), api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{
		DocumentId: doc.Id, Profile: nullable.NewNullableWithValue(profile), ErrorMessage: nullable.NewNullNullable[string](),
	})

	var got api.Candidate
	a.request(http.MethodGet, "/v1/candidates/"+c.Id, token, nil).JSON(&got)
	s := got.WorkAuthorizationSuggestion.MustGet()
	assert.Equal(t, api.WorkAuthorizationStatusExpatEligible, s.Status)
	assert.Equal(t, api.WorkAuthorizationBasisRpT, s.Basis.MustGet())
	assert.Contains(t, s.Reason, "RP-T")
	assert.True(t, got.WorkAuthorization.IsNull() || !got.WorkAuthorization.IsSpecified(), "a suggestion is never set on its own")
	var audited int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE entity_id = $1 AND action = 'candidate.work_authorization_suggested'`, c.Id).Scan(&audited))
	assert.Equal(t, 1, audited, "recorded")

	res = a.request(http.MethodPatch, "/v1/candidates/"+c.Id, token, map[string]any{"version": got.Version,
		"workAuthorization": map[string]any{"status": "expat_eligible", "basis": "rp_t"}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&got)
	assert.True(t, got.WorkAuthorizationSuggestion.IsNull(), "once set, no suggestion")
}

// Since 1.194.0 the CV reader says which pass is the candidate's own: one
// named only in a duty ("Processed Dependant's Pass renewals") is none of
// theirs, so their nationality alone suggests a visa is needed. A reader
// that did not say (before 1.194.0) leaves the CV's text to be read.
func TestTheReadersPassSuggestsTheWorkAuthorization(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	conn := aiConnFor(t)
	text := "PRIYA MENON\nNationality: Indian\nHR Executive | Maju Foods Bhd | 2020 - Present\nProcessed Dependant's Pass renewals for expatriate staff"
	suggested := func(pass nullable.Nullable[api.SourcedText]) api.WorkAuthorizationSuggestion {
		t.Helper()
		c := a.createCandidate(token, map[string]any{"firstName": "Priya"})
		res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.pdf", minimalPDF)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var doc api.Document
		res.JSON(&doc)
		none := nullable.NewNullNullable[api.SourcedText]()
		profile := api.ParsedProfile{
			Parser: "rules@1", FullName: sourced("Priya Menon", "PRIYA MENON"), Email: none, Phone: none, LinkedinUrl: none, Location: none,
			Nationality: sourced("IN", "Indian"), ResidenceCountry: none, Industry: none, NoticePeriod: none, WorkPass: pass,
			Skills: []api.SourcedText{}, Experience: []api.ParsedJob{}, Education: []api.ParsedEducation{},
		}
		readNewCV(t, a, conn, doc.Id, text, profile)
		return getCandidate(t, a, token, c.Id).WorkAuthorizationSuggestion.MustGet()
	}
	s := suggested(nullable.NewNullNullable[api.SourcedText]())
	assert.Equal(t, api.WorkAuthorizationStatusRequiresVisa, s.Status, "the reader found no pass of theirs")
	s = suggested(nullable.Nullable[api.SourcedText]{})
	assert.Equal(t, api.WorkAuthorizationStatusExpatEligible, s.Status, "a reader that did not say: the text names a pass")
	s = suggested(sourced("spouse_visa", "Dependant's Pass"))
	assert.Equal(t, api.WorkAuthorizationStatusExpatEligible, s.Status)
	assert.Equal(t, api.WorkAuthorizationBasisSpouseVisa, s.Basis.MustGet())
}
