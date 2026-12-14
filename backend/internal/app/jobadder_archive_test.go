package app_test

// The JobAdder archive in HyPlug (1.196.0): archive people found in
// candidate search with when they were last active, their pay hidden
// without candidates.compensation:read (and from the AI worker's role
// altogether), and Bring into HyPlug through the one duplicate check,
// making a candidate or joining one, firing nothing.

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// archivePerson is an archive person's id by their JobAdder id.
func archivePerson(t *testing.T, tenantID, jobadderID string) string {
	return adminText(t, `SELECT id FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = $2`, tenantID, jobadderID)
}

func (a *testApp) searchArchive(token, q string) api.JobadderPersonList {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/jobadder/people?q="+url.QueryEscape(q), token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobadderPersonList
	res.JSON(&out)
	return out
}

func TestJobAdderPeopleAreFoundInSearchWithWhenTheyWereLastActive(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	_, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	viewer := tenant.Users[api.RoleViewer].Token

	found := a.searchArchive(viewer, "aina")
	require.Len(t, found.Items, 1)
	aina := found.Items[0]
	assert.Equal(t, "Aina Rahman", aina.FullName)
	assert.Equal(t, "7", aina.JobadderId)
	assert.Equal(t, 2024, aina.LastActiveAt.MustGet().Year(), "the badge's year: her record's last change in JobAdder")
	assert.Equal(t, "+60 12-345 6701", aina.Phone.MustGet())
	assert.Equal(t, "Finance Manager", aina.CurrentTitle.MustGet())

	assert.Len(t, a.searchArchive(viewer, "MEI ling").Items, 1, "every word, any case")
	assert.Len(t, a.searchArchive(viewer, "012-345 6701").Items, 1, "a phone number however it is written")
	assert.Empty(t, a.searchArchive(viewer, "nobody-here").Items)
	assert.Empty(t, a.searchArchive(viewer, "100%").Items, "% is a character, not a wildcard")
	assert.Empty(t, a.searchArchive(other.Users[api.RoleRecruiter].Token, "aina").Items, "another company's archive is not theirs")

	// Once brought in, she is a candidate: search finds her there instead.
	res := a.request(http.MethodPost, "/v1/jobadder/people/"+aina.Id+"/bring", tenant.Users[api.RoleRecruiter].Token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Empty(t, a.searchArchive(viewer, "aina").Items)
}

func TestJobAdderPayIsHiddenWithoutCompensationReadAndFromTheAIRole(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	_, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	aina := archivePerson(t, tenant.ID, "7")

	var seen api.JobadderPerson
	res := a.request(http.MethodGet, "/v1/jobadder/people/"+aina, tenant.Users[api.RoleRecruiter].Token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&seen)
	assert.False(t, seen.CompensationRestricted)
	pay := seen.Compensation.MustGet()
	assert.Contains(t, pay, api.JobadderField{Path: []string{"employment", "current", "salary", "rateHigh"}, Value: "187654"})
	require.Len(t, seen.Notes, 1)
	assert.Equal(t, "Called about a CFO role.\n  Keep  the spacing; 15/3 follow up.", seen.Notes[0].Body.MustGet())

	res = a.request(http.MethodGet, "/v1/jobadder/people/"+aina, tenant.Users[api.RoleSourcer].Token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var hidden api.JobadderPerson
	res.JSON(&hidden)
	assert.True(t, hidden.CompensationRestricted)
	assert.True(t, hidden.Compensation.IsNull())
	assertNoAmount(t, string(res.Body), "187654", "no pay anywhere in the page: not in its fields, nor in the record")
	assert.Equal(t, "Rahman", fieldValue(hidden.Fields, "lastName"))

	// The database refuses it too: to a transaction without the
	// permission, and to the AI worker's role at all.
	var rows int
	require.NoError(t, pgx.BeginFunc(context.Background(), a.deps.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(context.Background(), `SELECT set_config('app.tenant_id', $1, true), set_config('app.permissions', 'candidates:read', true)`, tenant.ID); err != nil {
			return err
		}
		return tx.QueryRow(context.Background(), `SELECT count(*) FROM jobadder_person_compensation`).Scan(&rows)
	}))
	assert.Zero(t, rows)
	conn, err := pgx.Connect(context.Background(), testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(context.Background()) }()
	for _, table := range []string{"jobadder_person_compensation", "jobadder_person", "jobadder_note", "jobadder_file"} {
		err = conn.QueryRow(context.Background(), "SELECT count(*) FROM "+table).Scan(&rows)
		var pgErr *pgconn.PgError
		require.True(t, errors.As(err, &pgErr), "%s: %v", table, err)
		assert.Equal(t, "42501", pgErr.Code, "the AI role has no grant on %s", table)
	}
}

func TestOpeningArchivePayCountsInTheLogOfWhoWasShownASalary(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sameSalaryDay()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	_, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	aina, ben := archivePerson(t, tenant.ID, "7"), archivePerson(t, tenant.ID, "8")
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	open := func(token, id string) {
		res := a.request(http.MethodGet, "/v1/jobadder/people/"+id, token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	open(recruiter.Token, aina)
	open(recruiter.Token, aina)
	open(recruiter.Token, ben) // no pay kept: nothing shown
	open(sourcer.Token, aina)  // pay hidden from them

	seen := a.seen(owner.Token, recruiter.ID)
	require.Len(t, seen, 1, "%v", seen)
	line := seen["jobadder:"+aina]
	assert.Equal(t, 2, line.Count)
	assert.Equal(t, "Aina Rahman", line.CandidateName.MustGet(), "named as the archive names her")
	assert.Empty(t, a.seen(owner.Token, sourcer.ID))

	res := a.request(http.MethodPost, "/v1/salary-views/export", owner.Token, map[string]any{"format": "csv", "kind": "jobadder"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "JobAdder archive")
	assert.Contains(t, string(res.Body), "Aina Rahman")
	assertNoAmount(t, string(res.Body), "187654", "never an amount")
}

func TestBroughtInJobAdderNotesAreHistoryNotNewWork(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	e := syntheticJobAdder() // her call note of 1 Feb 2023
	recent := time.Now().UTC().AddDate(0, 0, -3).Truncate(time.Second)
	e.Note("11111111-0000-4000-8000-000000000002", `{"noteId":"11111111-0000-4000-8000-000000000002","type":"Phone call",`+
		`"text":"Made-up call three days ago.","createdAt":"`+recent.Format(time.RFC3339)+`","candidates":[{"candidateId":7}]}`, "7")
	e.Note("11111111-0000-4000-8000-000000000003", `{"noteId":"11111111-0000-4000-8000-000000000003","type":"Email",`+
		`"text":"Made-up note JobAdder gave no date.","candidates":[{"candidateId":7}]}`, "7")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)

	// She is already here, with a note written here first; Bring joins her.
	here := a.createCandidate(recruiter, map[string]any{"firstName": "Aina", "lastName": "Rahman", "email": "aina.rahman@example.test"})
	res := a.request(http.MethodPost, "/v1/notes", recruiter, map[string]any{"subjectType": "candidate", "subjectId": here.Id, "body": "Made-up note written here."})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	before := time.Now()
	res = a.request(http.MethodPost, "/v1/jobadder/people/"+archivePerson(t, tenant.ID, "7")+"/bring", recruiter, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	var notes api.NoteList
	a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+here.Id, recruiter, nil).JSON(&notes)
	type line struct {
		text     string
		imported bool
	}
	got := make([]line, len(notes.Items))
	for i, n := range notes.Items {
		got[i] = line{strings.TrimSpace(n.Body[strings.LastIndex(n.Body, "\n")+1:]), n.ImportedFrom != nil} // its last line
		if n.ImportedFrom != nil {
			assert.Equal(t, api.NoteImportedFromJobadder, *n.ImportedFrom)
		}
	}
	assert.Equal(t, []line{
		{"Made-up note JobAdder gave no date.", true}, // dated when it was brought in
		{"Made-up note written here.", false},
		{"Made-up call three days ago.", true},
		{"Keep  the spacing; 15/3 follow up.", true},
	}, got, "newest first, each where it happened")
	require.Len(t, notes.Items, 4)
	assert.False(t, notes.Items[0].CreatedAt.Before(before.Add(-time.Second)), "no date in JobAdder: today")
	assert.True(t, recent.Equal(notes.Items[2].CreatedAt), "%s", notes.Items[2].CreatedAt)
	assert.True(t, time.Date(2023, 2, 1, 3, 0, 0, 0, time.UTC).Equal(notes.Items[3].CreatedAt), "%s", notes.Items[3].CreatedAt)

	// History, not what anyone here did: Catch me up reads only the note
	// written here.
	caught := a.plainCatchUp(recruiter, "candidate", here.Id, http.StatusOK)
	assert.Equal(t, 1, caught.Read.Notes)
	assert.True(t, caught.LastContact.MustGet().At.Before(before), "the last contact is the note written here")
}

func fieldValue(fields []api.JobadderField, path ...string) string {
	for _, f := range fields {
		if len(f.Path) == len(path) && (len(path) == 0 || f.Path[0] == path[0]) {
			match := true
			for i := range path {
				match = match && f.Path[i] == path[i]
			}
			if match {
				return f.Value
			}
		}
	}
	return ""
}

func TestBringIntoHyPlugMakesACandidateWithTheirNotesAndCV(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	aina := archivePerson(t, tenant.ID, "7")
	require.Equal(t, http.StatusForbidden, a.request(http.MethodPost, "/v1/jobadder/people/"+aina+"/bring", tenant.Users[api.RoleViewer].Token, nil).Status)

	res := a.request(http.MethodPost, "/v1/jobadder/people/"+aina+"/bring", recruiter, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var brought api.JobadderBrought
	res.JSON(&brought)
	assert.False(t, brought.Joined)
	assert.True(t, brought.By.IsNull())
	assert.Equal(t, 1, brought.NotesAdded)
	assert.Equal(t, 1, brought.FilesAdded, "her CV")
	assert.Equal(t, 1, brought.FilesLeft, "her cover letter stays on the archive page")

	var c api.Candidate
	got := a.request(http.MethodGet, "/v1/candidates/"+brought.CandidateId, recruiter, nil)
	got.JSON(&c)
	assert.Equal(t, "Aina", c.FirstName)
	assert.Equal(t, "Rahman", c.LastName)
	assert.Equal(t, "aina.rahman@example.test", string(c.Email.MustGet()))
	assert.Equal(t, "+60123456701", c.Phone.MustGet())
	assert.Equal(t, "Contoh Foods Sdn Bhd", c.CurrentCompany.MustGet())
	assertNoAmount(t, string(got.Body), "187654", "pay stays on the archive")

	var notes api.NoteList
	a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+brought.CandidateId, recruiter, nil).JSON(&notes)
	require.Len(t, notes.Items, 1)
	assert.Equal(t, "From JobAdder · Phone call · Siti Example · 1 Feb 2023\n(1 file kept on the JobAdder record)\n\n"+
		"Called about a CFO role.\n  Keep  the spacing; 15/3 follow up.", notes.Items[0].Body)
	var docs api.DocumentList
	a.request(http.MethodGet, "/v1/candidates/"+brought.CandidateId+"/documents", recruiter, nil).JSON(&docs)
	require.Len(t, docs.Items, 1)
	assert.Equal(t, "Aina Rahman CV.pdf", docs.Items[0].FileName)

	var page api.JobadderPerson
	a.request(http.MethodGet, "/v1/jobadder/people/"+aina, recruiter, nil).JSON(&page)
	assert.Equal(t, brought.CandidateId, page.CandidateId.MustGet(), "the archive row links to the live candidate")
	again := a.request(http.MethodPost, "/v1/jobadder/people/"+aina+"/bring", recruiter, nil)
	require.Equal(t, http.StatusConflict, again.Status)
	assert.Equal(t, api.ErrorCodeJOBADDERALREADYBROUGHT, again.Error().Error.Code)

	// Nothing fired: the dates brought in are text in a note. No email,
	// automation, reminder, notification or invoice; only the CV is read.
	ctx := context.Background()
	for query, want := range map[string]int{
		`SELECT count(*) FROM job WHERE tenant_id = $1 AND kind NOT IN ('document.extract_text')`: 0,
		`SELECT count(*) FROM automation_run WHERE tenant_id = $1`:                                0,
		`SELECT count(*) FROM recruiter_task WHERE tenant_id = $1`:                                0,
		`SELECT count(*) FROM note_mention WHERE tenant_id = $1`:                                  0,
		`SELECT count(*) FROM email WHERE tenant_id = $1`:                                         0,
		`SELECT count(*) FROM placement_invoice WHERE tenant_id = $1`:                             0,
	} {
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, query, tenant.ID).Scan(&n))
		assert.Equal(t, want, n, query)
	}
	var audit string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT changes::text FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.brought_in'`, tenant.ID).Scan(&audit))
	assert.Contains(t, audit, brought.CandidateId)
	assertNoAmount(t, audit, "187654")
	assert.NotContains(t, audit, "CFO")
}

func TestBringIntoHyPlugJoinsSomeoneAlreadyHereFillingOnlyEmptyFields(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	a.setRole(tenant.Users[api.RoleOwner].Token, "sourcer", map[string]any{
		"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleSourcer), api.PermissionCandidatesUpdate),
		"candidateScope": "all", "jobCandidates": true,
	}, http.StatusOK)
	ben := a.createCandidate(recruiter, map[string]any{"firstName": "Benjamin", "lastName": "Lim", "email": "ben.lim@example.test",
		"currentTitle": "Senior Accountant"})
	_, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	archived := archivePerson(t, tenant.ID, "8")

	// Someone who may add candidates but not change them is told who it is.
	res := a.request(http.MethodPost, "/v1/jobadder/people/"+archived+"/bring", tenant.Users[api.RoleSourcer].Token, nil)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeCANDIDATEDUPLICATEEMAIL, res.Error().Error.Code)

	res = a.request(http.MethodPost, "/v1/jobadder/people/"+archived+"/bring", recruiter, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var brought api.JobadderBrought
	res.JSON(&brought)
	assert.True(t, brought.Joined)
	assert.Equal(t, ben.Id, brought.CandidateId)
	assert.Equal(t, "email", brought.By.MustGet())
	assert.Equal(t, []string{"phone"}, brought.Filled)

	var c api.Candidate
	a.request(http.MethodGet, "/v1/candidates/"+ben.Id, recruiter, nil).JSON(&c)
	assert.Equal(t, "Benjamin", c.FirstName, "nothing they have is changed")
	assert.Equal(t, "Senior Accountant", c.CurrentTitle.MustGet())
	assert.Equal(t, "+60322223388", c.Phone.MustGet(), "an empty field filled")
	var count int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM candidate WHERE tenant_id = $1`, tenant.ID).Scan(&count))
	assert.Equal(t, 1, count, "joined, not made")
	var via string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT changes->>'via' FROM audit_log WHERE tenant_id = $1 AND action = 'candidate.joined'`, tenant.ID).Scan(&via))
	assert.Equal(t, "jobadder", via)
}
