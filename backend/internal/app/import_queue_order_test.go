package app_test

// Where an import's work goes in the queue (1.254.15): after everything
// else, but never the CV someone waits for.

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const docxType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

// waitingFor is what waits for the AI worker about a candidate's CVs, each
// with its place in the queue (5 people's own work, 9 an import's).
func waitingFor(t *testing.T, candidateID string) string {
	t.Helper()
	return adminText(t, `SELECT coalesce(string_agg(j.kind || ' ' || j.priority, ', ' ORDER BY j.kind), '') FROM job j
		JOIN document d ON d.id = j.payload->>'documentId' WHERE d.candidate_id = $1 AND j.queue = 'ai' AND j.status = 'pending'`, candidateID)
}

// textTaken plays the AI worker taking out the text of a candidate's CV, its
// result as urgent as its job was, and returns the CV.
func textTaken(t *testing.T, a *testApp, tenantID, candidateID string) (documentID string) {
	t.Helper()
	ctx, admin := context.Background(), testutil.Current.Admin
	var id string
	var place int
	require.NoError(t, admin.QueryRow(ctx, `UPDATE job SET status = 'running', attempts = 1, locked_by = 'python-test', locked_until = now() + interval '1 minute'
		WHERE kind = 'document.extract_text' AND status = 'pending' AND payload->>'documentId' IN (SELECT id FROM document WHERE candidate_id = $1)
		RETURNING id, priority, payload->>'documentId'`, candidateID).Scan(&id, &place, &documentID))
	result, err := json.Marshal(extractedText(documentID, meiCV))
	require.NoError(t, err)
	_, err = admin.Exec(ctx, `SELECT job_enqueue($1, 'core', 'document.text_extracted', $2::jsonb, p_priority => $3::smallint), job_complete($4, 'python-test')`,
		tenantID, string(result), place, id)
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenantID)
	return documentID
}

// From the review of 1.254.15: someone brought in on their own waited behind
// the whole archive's CV check, hours. Their CV is read, and its PDF made,
// with people's own work; many brought in at once still wait behind, until
// someone opens one of them or asks for one's CV or PDF.
func TestAnImportedCVSomeoneWaitsForIsNotReadAfterAllTheOthers(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, rec := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	e := jobaddertest.New()
	for id, name := range map[string]string{"71": "Dana", "72": "Arif", "73": "Mei"} {
		e.Candidate(id, `{"candidateId":`+id+`,"firstName":"`+name+`","lastName":"Lim","email":"`+name+`@example.test","updatedAt":"2024-06-01T00:00:00Z"}`)
		e.CandidateFile(id, "1"+id, name+".docx", docxType, simpleDocx(t, name+" Lim"), `{"attachmentId":1`+id+`,"fileName":"`+name+`.docx","type":"Resume"}`)
	}
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	require.Equal(t, 3, a.readArchiveCVs(owner, map[string]any{}).Queued)
	candidate := func(id string) string {
		return adminText(t, `SELECT candidate_id FROM jobadder_person WHERE id = $1`, archivePerson(t, tenant.ID, id))
	}

	dana := a.bringIn(rec, archivePerson(t, tenant.ID, "71")).CandidateId
	assert.Equal(t, "document.extract_text 5, document.render_pdf 5", waitingFor(t, dana))
	doc := textTaken(t, a, tenant.ID, dana)
	assert.Equal(t, "document.parse_cv 5, document.render_pdf 5", waitingFor(t, dana), "and what follows")
	assert.Equal(t, "false", adminText(t, `SELECT payload->>'useAi' FROM job WHERE kind = 'document.parse_cv' AND payload->>'documentId' = $1`, doc), "by the free rules all the same")

	a.bringBatch(rec, map[string]any{"matching": map[string]any{"show": "all"}}, http.StatusAccepted)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	arif, mei := candidate("72"), candidate("73")
	assert.Equal(t, "document.extract_text 9, document.render_pdf 9", waitingFor(t, arif), "many at once: after everything else")
	require.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/candidates/"+arif+"/documents", rec, nil).Status)
	assert.Equal(t, "document.extract_text 5, document.render_pdf 5", waitingFor(t, arif), "someone looks at his")
	textTaken(t, a, tenant.ID, arif)
	assert.Equal(t, "document.parse_cv 5, document.render_pdf 5", waitingFor(t, arif))

	doc = textTaken(t, a, tenant.ID, mei)
	assert.Equal(t, "document.parse_cv 9, document.render_pdf 9", waitingFor(t, mei), "nobody has looked at hers")
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+doc+"/pdf", rec, map[string]any{"again": true}).Status)
	assert.Equal(t, "document.parse_cv 9, document.render_pdf 5", waitingFor(t, mei), "her PDF asked for")
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+doc+"/parse", rec, nil).Status)
	assert.Equal(t, "document.parse_cv 5, document.render_pdf 5", waitingFor(t, mei), "her CV asked for: the reading waiting moves up")
}

// From the review of 1.254.15: the files a recruiter dropped on Import
// profiles and gave to the free rules (the choice HyPlug recommends) waited
// behind everything the archive had queued, hours. They are read with people's
// own work, as the ones given to the AI are.
func TestFilesDroppedForTheFreeRulesDoNotWaitBehindTheArchive(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, fivePeople(), false)
	require.NoError(t, err)
	a.bringBatch(rec, map[string]any{"matching": map[string]any{"show": "all"}}, http.StatusAccepted)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	res := a.request(http.MethodPost, "/v1/cv-imports", rec, map[string]any{"source": "referral", "freeRules": true})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var imp api.CvImport
	res.JSON(&imp)
	res = a.upload("/v1/cv-imports/"+imp.Id+"/files", rec, "", "mei.docx", simpleDocx(t, "Mei Tan"))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var item api.CvImportItem
	res.JSON(&item)
	mei := item.CandidateId.MustGet()
	assert.Equal(t, "document.extract_text 5, document.render_pdf 5", waitingFor(t, mei))
	assert.Equal(t, "9", adminText(t, `SELECT string_agg(DISTINCT j.priority::text, ',') FROM job j JOIN document d ON d.id = j.payload->>'documentId'
		WHERE j.tenant_id = $1 AND j.queue = 'ai' AND j.status = 'pending' AND d.candidate_id <> $2`, tenant.ID, mei), "the archive's come after")
	doc := textTaken(t, a, tenant.ID, mei)
	assert.Equal(t, "document.parse_cv 5, document.render_pdf 5", waitingFor(t, mei), "and what follows")
	assert.Equal(t, "false", adminText(t, `SELECT payload->>'useAi' FROM job WHERE kind = 'document.parse_cv' AND payload->>'documentId' = $1`, doc), "no paid AI all the same")
}

// From the review of 1.254.15: Review details on an imported CV read by older
// rules has it read again first (automatic), which waited behind the import
// with the details already read hidden.
func TestAnImportedCVReadAgainFromAPageDoesNotWaitBehindTheImport(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, fivePeople(), false)
	require.NoError(t, err)
	a.bringBatch(rec, map[string]any{"matching": map[string]any{"show": "all"}}, http.StatusAccepted)
	ai := newCountingAI(t, a, tenant.ID)
	ai.work()
	dana := adminText(t, `SELECT candidate_id FROM jobadder_person WHERE id = $1`, archivePerson(t, tenant.ID, "61"))
	doc := adminText(t, `SELECT id FROM document WHERE candidate_id = $1`, dana)
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+doc+"/parse?automatic=true", rec, nil).Status)
	assert.Equal(t, "document.extract_text 5", waitingFor(t, dana))
	textTaken(t, a, tenant.ID, dana)
	assert.Equal(t, "document.parse_cv 5", waitingFor(t, dana))
	ai.work()
	assert.Empty(t, ai.paid, "still by the free rules")
}
