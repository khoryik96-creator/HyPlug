package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Every name, email and number here is invented.
const twoPhonesCV = "FARID HASSAN\nfarid@example.com\nHome: +60 3-2123 4567 | Mobile: +60 12-345 6789\nKuala Lumpur\n" +
	"Accounts Executive | Maju Foods Bhd | 2019 - Present\nIFRS\n"

// twoPhonesProfile is the CV as read: the rules took the home phone, the AI the mobile (read two ways).
func twoPhonesProfile() api.ParsedProfile {
	p := cvProfile("Kuala Lumpur", cvJob("Accounts Executive", "Maju Foods Bhd", "2019 - Present", "2019", true))
	p.FullName = sourced("Farid Hassan", "FARID HASSAN")
	p.Email = sourced("farid@example.com", "farid@example.com")
	p.Phone = sourced("+60 3-2123 4567", "+60 3-2123 4567")
	p.ReadTwoWays = &[]api.TwoWayReading{{Field: api.TwoWayFieldPhone, Other: api.SourcedText{Value: "+60 12-345 6789", Quote: "+60 12-345 6789"}}}
	return p
}

func getDocument(t *testing.T, a *testApp, token, id string) api.Document {
	t.Helper()
	res := a.request(http.MethodGet, "/v1/documents/"+id, token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	return doc
}

// readTwoPhonesCV uploads twoPhonesCV for a new candidate and plays the AI
// worker reading it: the candidate (named Farid only) and the CV.
func readTwoPhonesCV(t *testing.T, a *testApp, token string) (api.Candidate, api.Document) {
	t.Helper()
	c := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan"})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "farid-cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	readNewCV(t, a, aiConnFor(t), doc.Id, twoPhonesCV, twoPhonesProfile())
	return getCandidate(t, a, token, c.Id), doc
}

// The AI read the phone differently from the rules: both are in the CV, so
// the rules' reading stays and the AI's is kept beside it ("Read two ways:
// check" in Review details). One the CV does not have is never kept.
func TestAFieldTheAIReadDifferentlyIsKeptBesideTheRulesReading(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c, doc := readTwoPhonesCV(t, a, token)
	assert.Equal(t, "+60321234567", c.Phone.MustGet(), "the rules' reading fills the empty phone")
	read := getDocument(t, a, token, doc.Id).ParsedProfile.MustGet()
	assert.Equal(t, "+60 3-2123 4567", read.Phone.MustGet().Value)
	require.NotNil(t, read.ReadTwoWays)
	assert.Equal(t, []api.TwoWayReading{{Field: api.TwoWayFieldPhone, Other: api.SourcedText{Value: "+60 12-345 6789", Quote: "+60 12-345 6789"}}}, *read.ReadTwoWays)

	invented := twoPhonesProfile()
	(*invented.ReadTwoWays)[0].Other = api.SourcedText{Value: "+60 19-999 0000", Quote: "+60 19-999 0000"}
	readAgain(t, a, token, doc.Id, twoPhonesCV, invented)
	read = getDocument(t, a, token, doc.Id).ParsedProfile.MustGet()
	assert.Nil(t, read.ReadTwoWays, "the AI's reading is not in the CV: not offered")
	assert.Equal(t, "+60 3-2123 4567", read.Phone.MustGet().Value)
}

// A CV the AI read (its reader carries +ai-history, +ai-contacts) is read by
// this server's rules: reviewing its details does not read it again first.
// Only older rules make a reading outdated.
func TestACVTheAIReadIsNotOutdated(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan"})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "farid-cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	read := twoPhonesProfile()
	read.Parser = documents.CVReader + "+ai-history+ai-contacts"
	readNewCV(t, a, aiConnFor(t), doc.Id, twoPhonesCV, read)
	got := getDocument(t, a, token, doc.Id)
	assert.False(t, got.ReadOutdated != nil && *got.ReadOutdated, "read by this server's rules, with the AI")
	require.NotNil(t, got.ParsedProfile.MustGet().ReadTwoWays, "the AI's reading kept beside the rules'")

	older := "rules@1+ai-history+ai-contacts"
	assert.True(t, documents.ReadByOlderRules(&older))
	assert.True(t, documents.ReadByOlderRules(nil), "no reader: read before readers were named")
}

// recordTwoPhonesCorrections plays a recruiter correcting the CV's reading:
// the AI's phone put in, the title and the location changed on the profile,
// the email unticked in Review details and the CV flagged as read wrong.
func recordTwoPhonesCorrections(t *testing.T, a *testApp, token string) (api.Candidate, api.Document) {
	t.Helper()
	c, doc := readTwoPhonesCV(t, a, token)
	require.Equal(t, "Accounts Executive", c.CurrentTitle.MustGet(), "the CV filled the title")
	res := a.request(http.MethodPatch, "/v1/candidates/"+c.Id, token, map[string]any{
		"version": c.Version, "phone": "+60 12-345 6789", "currentTitle": "Finance Manager", "location": "Shah Alam",
	})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.request(http.MethodPost, "/v1/documents/"+doc.Id+"/reading-feedback", token, map[string]any{"unticked": []string{"email"}, "readWrong": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var flagged api.Document
	res.JSON(&flagged)
	require.NotNil(t, flagged.ReadWrong)
	assert.True(t, *flagged.ReadWrong)
	return getCandidate(t, a, token, c.Id), doc
}

// Each correction of a CV reading is kept (field, CV, candidate, reader,
// who, when; never the value) and owners and admins see them counted per
// field and per reader in Settings › System, each with its CV.
func TestCorrectionsOfACVReadingAreKeptAndCounted(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	c, doc := recordTwoPhonesCorrections(t, a, recruiter)

	res := a.request(http.MethodGet, "/v1/cv-reading-corrections", recruiter, nil)
	assert.Equal(t, http.StatusForbidden, res.Status, "owners and admins only")
	res = a.request(http.MethodGet, "/v1/cv-reading-corrections", owner, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.CvReadingCorrections
	res.JSON(&got)
	assert.Equal(t, 5, got.Total)
	assert.Equal(t, []api.CvReadingFieldCount{
		{Field: api.CvReadFieldEmail, Unticked: 1},
		{Field: api.CvReadFieldPhone, OtherReading: 1},
		{Field: api.CvReadFieldLocation, Corrected: 1},
		{Field: api.CvReadFieldCurrentTitle, Corrected: 1},
	}, got.ByField, "the AI's phone picked over the rules', the title and location changed, the email unticked")
	assert.Equal(t, []api.CvReadingReaderCount{{Reader: "rules@1", Corrected: 4, ReadWrong: 1, Cvs: 1}}, got.ByReader)
	require.Len(t, got.Items, 5)
	kinds := map[string]int{}
	for _, it := range got.Items {
		kinds[string(it.Kind)]++
		assert.Equal(t, doc.Id, it.DocumentId, "each links to its CV")
		assert.Equal(t, c.Id, it.CandidateId)
		assert.Equal(t, "Farid Hassan", it.CandidateName.MustGet())
		assert.Equal(t, "farid-cv.pdf", it.FileName)
		assert.NotEmpty(t, it.ByName.MustGet(), "who")
	}
	assert.Equal(t, map[string]int{"other_reading": 1, "corrected": 2, "unticked": 1, "read_wrong": 1}, kinds)

	// Never the values: not in the table, not in the audit log.
	var leaked int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE tenant_id = $1
		AND action IN ('document.reading_corrected', 'document.reading_feedback')
		AND (changes::text LIKE '%Finance Manager%' OR changes::text LIKE '%Accounts%' OR changes::text LIKE '%12-345 6789%' OR changes::text LIKE '%123456789%')`, tenant.ID).Scan(&leaked))
	assert.Zero(t, leaked)
	var audited int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE tenant_id = $1
		AND action IN ('document.reading_corrected', 'document.reading_feedback')`, tenant.ID).Scan(&audited))
	assert.Equal(t, 2, audited)

	// The flag taken off; a CV never read has nothing to correct.
	res = a.request(http.MethodPost, "/v1/documents/"+doc.Id+"/reading-feedback", recruiter, map[string]any{"readWrong": false})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.False(t, *getDocument(t, a, recruiter, doc.Id).ReadWrong)
	res = a.request(http.MethodPost, "/v1/documents/"+doc.Id+"/reading-feedback", recruiter, map[string]any{"unticked": []string{"salary"}})
	assert.Equal(t, http.StatusBadRequest, res.Status, "only the details Review details offers")
}

// A person changing a value no CV read (none: no CV) records nothing.
func TestChangingAValueNoCVReadIsNoCorrection(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	c := a.createCandidate(tenant.Users[api.RoleRecruiter].Token, map[string]any{"firstName": "Nurul", "lastName": "Huda", "location": "Ipoh"})
	res := a.request(http.MethodPatch, "/v1/candidates/"+c.Id, tenant.Users[api.RoleRecruiter].Token, map[string]any{"version": c.Version, "location": "Penang"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.request(http.MethodGet, "/v1/cv-reading-corrections", tenant.Users[api.RoleOwner].Token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.CvReadingCorrections
	res.JSON(&got)
	assert.Zero(t, got.Total)
}

func recheckedProfile() api.ParsedProfile {
	p := twoPhonesProfile()
	p.Parser = "rules@99"
	p.Phone = sourced("+60 12-345 6789", "+60 12-345 6789") // the new rules take the mobile: what the recruiter set
	p.Location = sourced("Selangor", "Selangor")            // not in the CV: dropped
	p.ReadTwoWays = nil
	return p
}

// hp cv-recheck: the corrected CVs read again on the server with the
// current rules; per field, how many now match what the recruiter set and
// how many changed. The CV's own reading is untouched.
func TestCVRecheckCountsWhatTheCurrentRulesReadNow(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	_, doc := recordTwoPhonesCorrections(t, a, token)
	// An earlier run's reading, older than 30 days: forgotten by the next run.
	_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO document_recheck (batch_id, document_id, tenant_id, created_at)
		VALUES ('OldBatch01', $1, $2, now() - interval '31 days')`, doc.Id, tenant.ID)
	require.NoError(t, err)

	batch, queued, err := app.QueueCVRecheck(ctx, testutil.Current.Admin, tenant.ID)
	require.NoError(t, err)
	require.Equal(t, 1, queued)
	conn := aiConnFor(t)
	claimed := claimAIJobWhere(t, conn, "batchId", batch)
	require.Equal(t, string(api.JobKindDocumentRecheckCv), claimed.Kind)
	answerAIJob(t, a, conn, claimed, api.JobKindDocumentCvRechecked, api.DocumentCvRecheckedJob{
		DocumentId: doc.Id, BatchId: batch, Profile: nullable.NewNullableWithValue(recheckedProfile()),
	})
	read, err := app.CVRecheckRead(ctx, testutil.Current.Admin, tenant.ID, batch)
	require.NoError(t, err)
	require.Equal(t, 1, read)
	old, err := app.CVRecheckRead(ctx, testutil.Current.Admin, tenant.ID, "OldBatch01")
	require.NoError(t, err)
	assert.Zero(t, old, "an earlier run's readings are kept 30 days")

	report, err := app.CVRecheck(ctx, testutil.Current.Admin, tenant.ID, batch)
	require.NoError(t, err)
	assert.Equal(t, 1, report.Read)
	assert.Equal(t, []string{"rules@99"}, report.Readers)
	assert.Equal(t, []documents.RecheckField{
		{Field: "email", Corrected: 1, NowMatch: 1, Changed: 0},        // unticked, though the profile has it: as before
		{Field: "phone", Corrected: 1, NowMatch: 1, Changed: 1},        // now read as the recruiter set it
		{Field: "location", Corrected: 1, NowMatch: 0, Changed: 1},     // dropped: still not the recruiter's
		{Field: "currentTitle", Corrected: 1, NowMatch: 0, Changed: 0}, // read as before
	}, report.Fields)
	assert.Equal(t, 1, report.ReadWrong)
	assert.Equal(t, 1, report.WrongNowNew)
	assert.Equal(t, map[string][]string{"location": {doc.Id}, "currentTitle": {doc.Id}}, report.StillOff)

	kept := getDocument(t, a, token, doc.Id).ParsedProfile.MustGet()
	assert.Equal(t, "+60 3-2123 4567", kept.Phone.MustGet().Value, "the CV's own reading is untouched")
}
