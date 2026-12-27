package app_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// withCV is someone with a CV of that name, not read yet.
func (a *testApp) withCV(t *testing.T, token, first, name string) (id, doc string) {
	t.Helper()
	id = a.createCandidate(token, map[string]any{"firstName": first, "lastName": "Lim"}).Id
	return id, a.givenCV(t, token, id, name)
}

func (a *testApp) givenCV(t *testing.T, token, id, name string) (doc string) {
	t.Helper()
	require.Equal(t, http.StatusCreated, a.upload("/v1/candidates/"+id+"/documents", token, "original", name, pdfWith(name)).Status)
	return cvNamed(t, id, name)
}

func textOn(t *testing.T, conn *pgx.Conn, query string, args ...any) (text string) {
	t.Helper()
	require.NoError(t, conn.QueryRow(context.Background(), query, args...).Scan(&text))
	return text
}

func (a *testApp) onlyJob(t *testing.T, token, id string) string {
	t.Helper()
	c := getCandidate(t, a, token, id)
	require.Len(t, c.Experience, 1)
	assert.Equal(t, given(c.CurrentTitle), given(c.Experience[0].Title), "the title and the history say the same")
	return given(c.Experience[0].Title)
}

// A duplicate's CV without any details when the merge is undone (its reading
// ended while it was in the Bin, say) is read then.
func TestACVNeverReadIsReadOnceTheMergeIsUndone(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	dup := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	id := a.mergeAway(owner, kept, dup)
	resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-05-01")
	require.Equal(t, 1, a.later(tenant.ID, e).CVs)
	doc := cvNamed(t, kept, "Arif 2025.pdf")
	conn := aiConnFor(t)
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc), api.JobKindDocumentTextExtracted, extractedText(doc, "Kuala Lumpur\nAccountant | ABC Berhad | 2025-03 - Present\nIFRS\n"))
	require.Equal(t, "true", textOn(t, conn, `SELECT job_complete($1, 'python-test')::text`, claimAIJobFor(t, conn, doc).ID), "its result was dropped")

	a.undone(owner, id)
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc), api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{
		DocumentId: doc, ErrorMessage: nullable.NewNullNullable[string](),
		Profile: nullable.NewNullableWithValue(cvProfile("Kuala Lumpur", cvJob("Accountant", "ABC Berhad", "2025-03 - Present", "2025-03", true)))})
	assert.Equal(t, "Accountant", a.onlyJob(t, owner, dup))
}

// Details that count later give the industry its name of that day, not the one
// it had when the CV was read.
func TestACVCountsWithTheIndustriesOfToday(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	c := industryCatalogue(t, a, owner)
	id, doc := a.withCV(t, owner, "Dana", "cv.pdf")
	back := a.intoBin(owner, id)
	a.readSaying(t, doc, "SAP Consultant", "Maybank Berhad", "2024-01")
	r := a.request(http.MethodPatch, "/v1/industries/"+industryNamed(t, c, "Financial Services").Id, owner,
		map[string]any{"catalogueVersion": c.Version, "label": "Finance renamed", "aliases": []string{}, "retired": false})
	require.Equal(t, http.StatusOK, r.Status, "%s", r.Body)
	back()
	a.countsNow(t, doc)
	assert.Equal(t, "Finance renamed", given(getCandidate(t, a, owner, id).Industry))
}

// A CV read in the Bin counts once its candidate is back also while it is being
// read again: that reading may never end well.
func TestACVReadInTheBinCountsWhileItIsReadAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id, doc := a.withCV(t, owner, "Dana", "cv.pdf")
	back := a.intoBin(owner, id)
	a.readSaying(t, doc, "Accountant", "ABC Berhad", "2020-01")
	adminText(t, `SELECT job_enqueue($1, 'ai', 'document.parse_cv', jsonb_build_object('documentId', $2::text), NULL)::text`, tenant.ID, doc)
	back()
	a.countsNow(t, doc)
	assert.Equal(t, "Accountant", a.onlyJob(t, owner, id))
}

// A profile saved by someone at the very moment a CV counts for it is brought
// up to date from what it is then.
func TestACVCountsForAProfileSavedMeanwhile(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id, doc := a.withCV(t, owner, "Dana", "cv.pdf")
	back := a.intoBin(owner, id)
	a.readSaying(t, doc, "Accountant", "ABC Berhad", "2020-01")
	back()

	saving, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = saving.Rollback(ctx) }()
	_, err = saving.Exec(ctx, `UPDATE candidate SET version = version + 1, last_name = 'Lim Abdullah' WHERE id = $1`, id)
	require.NoError(t, err)
	done := make(chan struct{})
	go func() { defer close(done); a.countsNow(t, doc) }()
	select {
	case <-done:
		assert.Fail(t, "counted beside the save")
	case <-time.After(700 * time.Millisecond): // it waits
	}
	_, err = saving.Exec(ctx, `SELECT 1 FROM document WHERE id = $1 FOR KEY SHARE`, doc) // a correction of what the CV says names it
	require.NoError(t, err, "nor does the save wait for it in turn")
	require.NoError(t, saving.Commit(ctx))
	<-done
	assert.Equal(t, "Accountant", a.onlyJob(t, owner, id))
	assert.Equal(t, "Lim Abdullah", getCandidate(t, a, owner, id).LastName)
}

// What a person changed in the work history since the CV was read stays, when
// the CV counts only after that.
func TestACVThatCountsLateLeavesAHistoryChangedSince(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id, doc := a.withCV(t, owner, "Dana", "cv.pdf")
	back := a.intoBin(owner, id)
	a.readSaying(t, doc, "Accountant", "ABC Berhad", "2020-01")
	back()
	a.jobsOf(owner, getCandidate(t, a, owner, id), job("Senior Accountant", "ABC Berhad", "2020-01", nil, true))
	a.countsNow(t, doc)
	c := getCandidate(t, a, owner, id)
	require.Len(t, c.Experience, 1)
	assert.Equal(t, "Senior Accountant", given(c.Experience[0].Title))
	assert.Equal(t, "Accountant", given(c.CurrentTitle), "what was empty is filled")
}

// Nor what was changed on someone merged into them since, whose history is now
// theirs; and a CV read again by itself since was still read before the change.
func TestAHistoryChangedBeforeAnotherMergeStays(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	first := a.mergeAway(owner, kept, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId)
	resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-05-01")
	require.Equal(t, 1, a.later(tenant.ID, e).CVs)
	doc := cvNamed(t, kept, "Arif 2025.pdf")
	a.readSaying(t, doc, "Finance Manager", "XYZ Berhad", "2025-02")
	a.jobsOf(owner, getCandidate(t, a, owner, kept), job("Finance Lead", "XYZ Berhad", "2025-02", nil, true))
	_, err = testutil.Current.Admin.Exec(context.Background(), `UPDATE document_reading SET updated_at = now() WHERE document_id = $1`, doc)
	require.NoError(t, err)

	last := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim"}).Id
	a.mergeAway(owner, last, kept)
	a.settled(t, first)
	a.countsNow(t, doc)
	c := getCandidate(t, a, owner, last)
	require.Len(t, c.Experience, 1)
	assert.Equal(t, "Finance Lead", given(c.Experience[0].Title))
}

// One that is no longer their newest by then waits no more: it does not come
// back with a later stay in the Bin.
func TestACVPassedByANewerOneWaitsNoMore(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id, doc := a.withCV(t, owner, "Dana", "cv.pdf")
	back := a.intoBin(owner, id)
	a.readSaying(t, doc, "Accountant", "ABC Berhad", "2020-01")
	back()
	a.givenCV(t, owner, id, "newer.pdf")
	a.countsNow(t, doc)
	assert.Empty(t, getCandidate(t, a, owner, id).Experience)
	assert.Equal(t, "false", adminText(t, `SELECT missed::text FROM document_reading WHERE document_id = $1`, doc))
}
