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

// readAgainSaying is a person's "Read again", which finds the same as before.
func (a *testApp) readAgainSaying(t *testing.T, token, doc, title, company, since string) {
	t.Helper()
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+doc+"/parse", token, nil).Status)
	a.readSaying(t, doc, title, company, since)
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

// A CV that counted for someone merged into another has not counted for the one
// kept: read again, it gives them its history as well as its title.
func TestACVThatCountedForTheDuplicateCountsForTheOneKept(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	kept, own := a.withCV(t, owner, "Dana", "dana.pdf")
	a.readSaying(t, own, "Accountant", "ABC Berhad", "2020-01")
	dup, doc := a.withCV(t, owner, "Arif", "arif.pdf")
	a.readSaying(t, doc, "Finance Manager", "XYZ Berhad", "2025-02")

	a.mergeAway(owner, kept, dup)
	require.Equal(t, "Accountant", a.onlyJob(t, owner, kept))
	a.readAgainSaying(t, owner, doc, "Finance Manager", "XYZ Berhad", "2025-02")
	assert.Equal(t, "Finance Manager", a.onlyJob(t, owner, kept))
}

// Nor does it count as the last one once another CV of theirs did.
func TestACVCountsAgainAfterAnotherDid(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id, right := a.withCV(t, owner, "Dana", "right.pdf")
	a.readSaying(t, right, "Accountant", "ABC Berhad", "2025-03")
	wrong := a.givenCV(t, owner, id, "someone else's.pdf")
	a.readSaying(t, wrong, "Chef", "Contoh Foods", "2025-03")
	require.Equal(t, "Chef", a.onlyJob(t, owner, id))

	res := a.bin(owner, map[string]any{"kind": "document", "id": wrong})
	require.Less(t, res.Status, 300, "%s", res.Body)
	a.readAgainSaying(t, owner, right, "Accountant", "ABC Berhad", "2025-03")
	assert.Equal(t, "Accountant", a.onlyJob(t, owner, id))
}

// A history shorter than the profile's is not taken, and has not counted: read
// again once the profile's is shorter, it is.
func TestAHistoryNotTakenYetIsTakenLater(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id, doc := a.withCV(t, owner, "Dana", "cv.pdf")
	a.jobsOf(owner, getCandidate(t, a, owner, id), job("Chef", "Contoh Foods", "2024-01", nil, true), job("Cook", "Contoh Foods", "2021", nil, false))
	a.readSaying(t, doc, "Accountant", "ABC Berhad", "2025-03")
	require.Len(t, getCandidate(t, a, owner, id).Experience, 2, "longer than the CV's")

	a.jobsOf(owner, getCandidate(t, a, owner, id), job("Chef", "Contoh Foods", "2024-01", nil, true))
	a.readAgainSaying(t, owner, doc, "Accountant", "ABC Berhad", "2025-03")
	assert.Equal(t, "Accountant", a.onlyJob(t, owner, id))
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
	require.NoError(t, saving.Commit(ctx))
	<-done
	assert.Equal(t, "Accountant", a.onlyJob(t, owner, id))
	assert.Equal(t, "Lim Abdullah", getCandidate(t, a, owner, id).LastName)
}

// The CVs that brought a profile up to date before the update to 1.280.1 are
// known from the log: the last one named for each candidate.
func TestTheUpdateKnowsWhichCVsCounted(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id, first := a.withCV(t, owner, "Dana", "first.pdf")
	a.readSaying(t, first, "Accountant", "ABC Berhad", "2020-01")
	last := a.givenCV(t, owner, id, "last.pdf")
	a.readSaying(t, last, "Finance Manager", "XYZ Berhad", "2025-02")
	const counted = `SELECT string_agg(document_id || ' ' || counted_for || ' ' || counted_sha256, ',') FROM document_reading WHERE tenant_id = $1 AND 'work' = ANY(counted)`
	want := adminText(t, counted, tenant.ID)
	require.Contains(t, want, last+" "+id)
	require.NotContains(t, want, first)

	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE document_reading SET counted = '{}', counted_for = NULL, counted_sha256 = NULL WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, migrationStatement(t, "00372_cv_reading_counted.sql", "UPDATE document_reading")+` AND r.tenant_id = '`+tenant.ID+`'`)
	require.NoError(t, err)
	assert.Equal(t, want, adminText(t, counted, tenant.ID))
}
