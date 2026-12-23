package app_test

// The archive's CV check, run by run: a result of an earlier reading is not
// saved over a later one, a résumé file gone from storage fails alone, and a
// newer JobAdder extraction sorts what was read again, keeping decisions.
// Made-up people and résumés only.

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// runKeyOf is the reading run a queued job belongs to.
func runKeyOf(t *testing.T, payload []byte) string {
	t.Helper()
	var p struct {
		RunKey string `json:"runKey"`
	}
	require.NoError(t, json.Unmarshal(payload, &p))
	require.NotEmpty(t, p.RunKey)
	return p.RunKey
}

func (a *testApp) personCvCheck(token, personID string) api.JobadderPersonCvCheck {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/jobadder/people/"+personID+"/cv-check", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.JobadderPersonCvCheck
	res.JSON(&got)
	return got
}

func TestAnEarlierReadingsLateResultIsNotSavedAndAMissingFileFailsAlone(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	conn := aiConnection(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, archiveWithResumes(), false)
	require.NoError(t, err)
	nurul, tan, priya := archivePerson(t, tenant.ID, "31"), archivePerson(t, tenant.ID, "32"), archivePerson(t, tenant.ID, "33")

	// Tan's résumé is gone from storage: his reading fails, the others are read.
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE jobadder_file SET storage_key = 'jobadder/missing/made-up.txt'
		WHERE tenant_id = $1 AND person_id = $2`, tenant.ID, tan)
	require.NoError(t, err)
	assert.Equal(t, api.JobadderCvReadQueued{Queued: 3, NoResume: 1}, a.readArchiveCVs(owner, map[string]any{}))
	got := a.personCvCheck(owner, tan)
	assert.Equal(t, api.JobadderCvReadingStatusFailed, got.Status)
	assert.Equal(t, "The résumé file could not be opened.", got.Error.MustGet())

	// Priya's first reading was queued two days ago: with a job it only waits
	// (a long queue); once it has none it is stuck, and asked again, a new one starts.
	first := claimAIJobWhere(t, conn, "personId", priya)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE jobadder_cv_reading SET queued_at = now() - interval '2 days' WHERE person_id = ANY ($1)`, []string{priya, nurul})
	require.NoError(t, err)
	assert.Equal(t, api.JobadderCvReadQueued{Queued: 1, AlreadyRead: 2, NoResume: 1}, a.readArchiveCVs(owner, map[string]any{"again": true}),
		"Tan's (failed) again; Priya's is being read and Nurul's waits its turn")
	_, err = testutil.Current.Admin.Exec(ctx, `DELETE FROM job WHERE id = $1`, first.ID)
	require.NoError(t, err)
	assert.Equal(t, api.JobadderCvReadQueued{Queued: 2, AlreadyRead: 1, NoResume: 1}, a.readArchiveCVs(owner, map[string]any{"again": true}),
		"Priya's (stuck) and Tan's (failed) again; Nurul's is being read")
	answerAIJob(t, a, conn, first, api.JobKindJobadderCvExtracted, api.JobadderCvExtractedJob{PersonId: priya, RunKey: runKeyOf(t, first.Payload),
		Status: api.ExtractionStatusExtracted, Text: nullable.NewNullableWithValue("Someone Else\nnot.priya@example.test\n"), Extractor: "test@1",
		ErrorMessage: nullable.NewNullNullable[string]()})
	assert.Equal(t, api.JobadderCvReadingStatusExtracting, a.personCvCheck(owner, priya).Status, "the first reading's text is dropped")
	second := claimAIJobWhere(t, conn, "personId", priya)
	require.Equal(t, string(api.JobKindJobadderCvExtract), second.Kind)
	assert.NotEqual(t, runKeyOf(t, first.Payload), runKeyOf(t, second.Payload))
	answerAIJob(t, a, conn, second, api.JobKindJobadderCvExtracted, api.JobadderCvExtractedJob{PersonId: priya, RunKey: runKeyOf(t, second.Payload),
		Status: api.ExtractionStatusExtracted, Text: nullable.NewNullableWithValue(priyaCV), Extractor: "test@1",
		ErrorMessage: nullable.NewNullNullable[string]()})
	job := answerCVRead(t, a, conn, priya, readProfile("Priya a/p Subramaniam", "priya.s@example.test"), 0)
	assert.Contains(t, job.Text, "Priya a/p Subramaniam")
	assert.NotContains(t, job.Text, "Someone Else")

	// A reading's result from another run is not saved.
	read := claimAIJobWhere(t, conn, "personId", nurul)
	require.Equal(t, string(api.JobKindJobadderCvRead), read.Kind)
	stale := "an-earlier-run"
	answerAIJob(t, a, conn, read, api.JobKindJobadderCvReadDone, api.JobadderCvReadDoneJob{PersonId: nurul,
		Profile:      nullable.NewNullableWithValue(readProfile("Nurul Huda binti Azman", "nurul.huda@example.test")),
		ErrorMessage: nullable.NewNullNullable[string](), RunKey: &stale})
	nurulCheck := a.personCvCheck(owner, nurul)
	assert.Equal(t, api.JobadderCvReadingStatusReading, nurulCheck.Status)
	assert.Empty(t, nurulCheck.Fixes)
	assert.Equal(t, api.JobadderCvReadingStatusRead, a.personCvCheck(owner, priya).Status)
}

func TestANewerJobAdderExtractionSortsWhatWasReadAgainKeepingDecisions(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	conn := aiConnection(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, archiveWithResumes(), false)
	require.NoError(t, err)
	tan := archivePerson(t, tenant.ID, "32")
	a.readArchiveCVs(owner, map[string]any{})
	answerCVRead(t, a, conn, tan, readProfile("Lim Kok Seng", "lim.ks@example.test", api.ParsedJob{
		Title: sourced("Data Analyst", "Data Analyst"), Company: sourced("Contoh Data Sdn Bhd", "Contoh Data Sdn Bhd"),
		Dates: sourced("Jan 2022 - Present", "Jan 2022 - Present"), StartDate: nullable.NewNullableWithValue("2022-01"),
		EndDate: nullable.NewNullNullable[string](), Current: true}), 0)
	_, groups := a.cvCheck(owner)
	assert.Equal(t, 1, groups["name conflict pending"])
	assert.Zero(t, groups["title fix accepted"], "not taken from someone else's CV")
	one := []string{tan}
	assert.Equal(t, 1, a.decideCV(owner, api.JobadderCvDecision{Field: "name", Kind: "conflict", State: "pending", Accept: true, PersonIds: &one}))

	// JobAdder's newer record of Tan: his job changed, his name did not.
	newer := jobaddertest.New()
	newer.Candidate("32", `{"candidateId":32,"firstName":"Tan","lastName":"Wei Ming","email":"tan.weiming@example.test",`+
		`"employment":{"current":{"position":"Senior Analyst","employer":"Syarikat Baru"}},"updatedAt":"2024-01-01T00:00:00Z"}`)
	counts, err := a.importJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	require.Equal(t, 1, counts.People.Updated)

	got := a.personCvCheck(owner, tan)
	assert.Equal(t, api.JobadderCvReadingStatusRead, got.Status, "what was read is kept, not read again")
	require.Len(t, got.Fixes, 1)
	assert.Equal(t, api.JobadderCvField("name"), got.Fixes[0].Field)
	assert.Equal(t, api.JobadderCvStateAccepted, got.Fixes[0].State, "the decision on the same values stays")
	_, groups = a.cvCheck(owner)
	assert.Equal(t, 1, groups["name conflict accepted"])

	// Clearing the archive takes what was read of those it removes with them.
	_, err = a.modules.Jobadder.Clear(context.Background(), jobadder.ClearOptions{Tenant: tenant.ID})
	require.NoError(t, err)
	for _, table := range []string{"jobadder_cv_reading", "jobadder_cv_fix"} {
		assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM `+table+` WHERE tenant_id = $1`, tenant.ID), table)
	}
}
