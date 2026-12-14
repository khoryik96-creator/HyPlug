package app_test

// Undoing a merge (1.192.0): for 30 days a merge can be undone, putting the
// duplicate back with their own notes, CV, salary, jobs and folders, and
// emptying what the merge filled in on the candidate kept; it is refused, and
// nothing changes, when something has changed since; after 30 days the
// upkeep deletes the duplicate for good (audited, ids only).

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// merged is a candidate kept and the duplicate merged into them, with the
// duplicate's records: a CV, a salary, a note, a folder and two jobs, one
// the kept candidate is on too (the duplicate further along on it).
type merged struct {
	keep, dup     api.Candidate
	shared, other api.JobOrder
	folder        api.Folder
	note          api.Note
	mergeID       string
	phone         string // the duplicate's, filled in on the candidate kept
}

// n tells apart the Farids of one company (their emails and numbers).
func (a *testApp) mergeFarid(token string, n int) merged {
	a.t.Helper()
	t := a.t
	m := merged{phone: fmt.Sprintf("012-345 67%02d", n)}
	m.keep = a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan", "currentTitle": "Accountant"})
	m.dup = a.createCandidate(token, map[string]any{
		"firstName": "Farid", "lastName": "Hasan", "email": fmt.Sprintf("farid.hasan%d@example.com", n), "phone": m.phone, "currentTitle": "Clerk", "location": "Shah Alam",
	})
	require.Equal(t, http.StatusCreated, a.upload("/v1/candidates/"+m.dup.Id+"/documents", token, "original", "cv.pdf", minimalPDF).Status)
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/candidates/"+m.dup.Id+"/compensation", token, map[string]any{
		"expectedVersion": 0, "currentSalary": map[string]any{"amount": "6000", "currency": "MYR", "period": "month"}, "expectedSalary": nil,
	}).Status)
	res := a.request(http.MethodPost, "/v1/notes", token, map[string]any{"subjectType": "candidate", "subjectId": m.dup.Id, "body": "Called him about the audit role."})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	res.JSON(&m.note)
	m.folder = a.folder(http.MethodPost, "/v1/folders", token, map[string]any{"kind": "candidate", "name": "Finance"}, http.StatusCreated)
	a.folder(http.MethodPost, "/v1/folders/"+m.folder.Id+"/items", token, map[string]any{"itemIds": []string{m.dup.Id}}, http.StatusOK)
	company := a.createCompany(token, map[string]any{"name": fmt.Sprintf("Maju Foods %d Bhd", n)})
	m.shared = a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	m.other = a.createJob(token, map[string]any{"companyId": company.Id, "title": "Auditor"})
	a.addToJob(token, m.shared.Id, m.keep.Id)
	require.Equal(t, http.StatusOK, a.move(token, a.addToJob(token, m.shared.Id, m.dup.Id), map[string]any{"stage": "interview"}).Status)
	a.addToJob(token, m.other.Id, m.dup.Id)

	res = a.request(http.MethodPost, "/v1/candidates/"+m.keep.Id+"/merge", token, map[string]any{"duplicateId": m.dup.Id, "version": m.keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	merges := a.merges(token, m.keep.Id)
	require.Len(t, merges, 1)
	m.mergeID = merges[0].Id
	return m
}

// merges are the merges into keptID that can still be undone ("" for all).
func (a *testApp) merges(token, keptID string) []api.CandidateMergeRecord {
	a.t.Helper()
	path := "/v1/candidate-merges"
	if keptID != "" {
		path += "?candidateId=" + keptID
	}
	res := a.request(http.MethodGet, path, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.CandidateMergeList
	res.JSON(&list)
	return list.Items
}

func (a *testApp) undoMerge(token, mergeID string) *response {
	a.t.Helper()
	return a.request(http.MethodPost, "/v1/candidate-merges/"+mergeID+"/undo", token, nil)
}

// records counts a candidate's CVs and files, notes and jobs (by stage).
func (a *testApp) records(token, id string) (docs, notes int, jobs map[string]api.Stage) {
	a.t.Helper()
	var d api.DocumentList
	a.request(http.MethodGet, "/v1/candidates/"+id+"/documents", token, nil).JSON(&d)
	var n api.NoteList
	a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+id, token, nil).JSON(&n)
	var apps api.ApplicationList
	a.request(http.MethodGet, "/v1/candidates/"+id+"/applications", token, nil).JSON(&apps)
	jobs = map[string]api.Stage{}
	for _, ap := range apps.Items {
		jobs[ap.JobTitle] = ap.Stage
	}
	return len(d.Items), len(n.Items), jobs
}

func TestUndoingAMergeWithin30DaysPutsTheDuplicateBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	token, sourcer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	m := a.mergeFarid(token, 1)

	all := a.merges(token, "")
	require.Len(t, all, 1, "the admin list")
	assert.Equal(t, "Farid Hassan", all[0].KeptName)
	assert.Equal(t, "Farid Hasan", all[0].DuplicateName)
	assert.Equal(t, m.dup.Id, all[0].DuplicateId)
	assert.NotEqual(t, "HyPlug", all[0].MergedByName, "who merged them")
	assert.WithinDuration(t, time.Now().Add(30*24*time.Hour), all[0].UndoUntil, time.Minute, "30 days to undo it")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/candidates/"+m.dup.Id, token, nil).Status, "the duplicate is hidden meanwhile")
	docs, notes, jobs := a.records(token, m.keep.Id)
	require.Equal(t, 1, docs)
	require.Equal(t, 1, notes)
	require.Len(t, jobs, 2)

	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/candidate-merges", sourcer, nil).Status, "only those who may merge")
	assert.Equal(t, http.StatusForbidden, a.undoMerge(sourcer, m.mergeID).Status)

	res := a.undoMerge(token, m.mergeID)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var undone api.CandidateMergeUndone
	res.JSON(&undone)
	assert.Equal(t, api.CandidateMergeUndone{KeptId: m.keep.Id, DuplicateId: m.dup.Id}, undone)

	var dup, keep api.Candidate
	res = a.request(http.MethodGet, "/v1/candidates/"+m.dup.Id, token, nil)
	require.Equal(t, http.StatusOK, res.Status, "the duplicate is back")
	res.JSON(&dup)
	assert.Equal(t, "farid.hasan1@example.com", string(dup.Email.MustGet()))
	assert.Equal(t, "Clerk", dup.CurrentTitle.MustGet())
	comp, err := dup.Compensation.Get()
	require.NoError(t, err, "their salary is back with them")
	assert.Equal(t, "6000.00", comp.CurrentSalary.MustGet().Amount)
	a.request(http.MethodGet, "/v1/candidates/"+m.keep.Id, token, nil).JSON(&keep)
	assert.True(t, keep.Email.IsNull(), "what the merge filled in is emptied")
	assert.True(t, keep.Phone.IsNull())
	assert.True(t, keep.Location.IsNull())
	assert.Equal(t, "Accountant", keep.CurrentTitle.MustGet(), "the kept candidate's own values stay")
	assert.True(t, keep.Compensation.IsNull(), "the salary went back")

	docs, notes, jobs = a.records(token, m.dup.Id)
	assert.Equal(t, 1, docs, "their CV")
	assert.Equal(t, 1, notes, "their note")
	assert.Equal(t, map[string]api.Stage{"Finance Manager": api.StageInterview, "Auditor": api.StageApplied}, jobs, "their jobs, at their stages")
	docs, notes, jobs = a.records(token, m.keep.Id)
	assert.Equal(t, 0, docs)
	assert.Equal(t, 0, notes)
	assert.Equal(t, map[string]api.Stage{"Finance Manager": api.StageApplied}, jobs, "the kept candidate's own job is back as it was")
	var inFolder api.CandidatePage
	a.request(http.MethodGet, "/v1/candidates?folder="+m.folder.Id, token, nil).JSON(&inFolder)
	assert.Equal(t, []string{m.dup.Id}, candidateIDs(inFolder.Items), "back in their folder")

	assert.Empty(t, a.merges(token, ""), "nothing left to undo")
	assert.Equal(t, http.StatusNotFound, a.undoMerge(token, m.mergeID).Status, "undone once")
	undoneAudit := auditChanges(t, m.keep.Id, "candidate.merge_undone")
	require.Len(t, undoneAudit, 1)
	assert.Equal(t, m.dup.Id, undoneAudit[0]["duplicateId"])
	assert.Equal(t, m.mergeID, undoneAudit[0]["mergeId"])
	assert.NotContains(t, undoneAudit[0], "salary", "ids only")
	assert.Len(t, auditChanges(t, m.dup.Id, "candidate.unmerged"), 1)
	assert.Contains(t, a.duplicatePairs(token), pairOf(m.keep.Id, m.dup.Id), "the pair can be looked at again")
}

func TestUndoingAMergeIsRefusedWhenSomethingChangedSince(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	token, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token

	t.Run("a record that moved was deleted", func(t *testing.T) {
		m := a.mergeFarid(token, 2)
		require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+m.note.Id, token, nil).Status)
		res := a.undoMerge(token, m.mergeID)
		require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeCANDIDATEMERGECHANGED, res.Error().Error.Code)
		assert.Contains(t, res.Error().Error.Message, "a note that moved was deleted")
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/candidates/"+m.dup.Id, token, nil).Status, "nothing was changed")
		docs, _, jobs := a.records(token, m.keep.Id)
		assert.Equal(t, 1, docs)
		assert.Len(t, jobs, 2)
		assert.Len(t, a.merges(token, m.keep.Id), 1, "still on the list")
	})

	t.Run("a value the merge filled in was changed", func(t *testing.T) {
		m := a.mergeFarid(token, 3)
		keep := a.candidateNow(token, m.keep.Id)
		res := a.request(http.MethodPatch, "/v1/candidates/"+m.keep.Id, token, map[string]any{"version": keep.Version, "phone": "+60 19-876 5432"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res = a.undoMerge(token, m.mergeID)
		require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeCANDIDATEMERGECHANGED, res.Error().Error.Code)
		assert.Contains(t, res.Error().Error.Message, "phone")
		_, notes, _ := a.records(token, m.keep.Id)
		assert.Equal(t, 1, notes, "nothing was changed")

		// Set back as the merge left it, it can be undone.
		keep = a.candidateNow(token, m.keep.Id)
		res = a.request(http.MethodPatch, "/v1/candidates/"+m.keep.Id, token, map[string]any{"version": keep.Version, "phone": m.phone})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		assert.Equal(t, http.StatusOK, a.undoMerge(token, m.mergeID).Status)
	})

	t.Run("the kept candidate went to the Bin", func(t *testing.T) {
		m := a.mergeFarid(token, 4)
		res := a.bin(admin, map[string]any{"kind": "candidate", "id": m.keep.Id})
		require.Less(t, res.Status, 300, "%s", res.Body)
		res = a.undoMerge(token, m.mergeID)
		assert.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
		assert.Contains(t, res.Error().Error.Message, "the candidate kept was put in the Bin")
	})
}

func TestMergesPastThirtyDaysAreDeletedForGood(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	old := a.mergeFarid(token, 5)
	recent := a.mergeFarid(token, 6)
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE candidate_merge SET merged_at = now() - interval '31 days', undo_until = now() - interval '1 day' WHERE id = $1`, old.mergeID)
	require.NoError(t, err)

	assert.Equal(t, []string{recent.mergeID}, mergeIDs(a.merges(token, "")), "a merge past its 30 days is off the list")
	assert.Equal(t, http.StatusNotFound, a.undoMerge(token, old.mergeID).Status, "and cannot be undone")

	_, err = a.modules.Candidates.PurgeExpiredMerges(ctx, 500)
	if err != nil { // other tests' merges may fail on purpose; this one must not
		assert.NotContains(t, err.Error(), old.mergeID)
	}
	var dups, mergesLeft int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM candidate WHERE id = $1`, old.dup.Id).Scan(&dups))
	assert.Zero(t, dups, "the duplicate is deleted for good")
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM candidate_merge WHERE id = $1`, old.mergeID).Scan(&mergesLeft))
	assert.Zero(t, mergesLeft)
	assert.Equal(t, []map[string]any{{"keptId": old.keep.Id, "mergeId": old.mergeID}}, auditChanges(t, old.dup.Id, "candidate.merge_purged"), "audited, ids only")
	docs, notes, jobs := a.records(token, old.keep.Id)
	assert.Equal(t, 1, docs, "what moved stays with the candidate kept")
	assert.Equal(t, 1, notes)
	assert.Len(t, jobs, 2)

	assert.Equal(t, http.StatusOK, a.undoMerge(token, recent.mergeID).Status, "a merge within its 30 days is left alone")
}

func mergeIDs(ms []api.CandidateMergeRecord) []string {
	out := []string{}
	for _, m := range ms {
		out = append(out, m.Id)
	}
	return out
}

// A folder or an email that held both candidates, deleted after the merge, is
// no reason to refuse the undo: the duplicate goes back in what is still there.
func TestUndoingAMergeAfterAFolderOrEmailThatHeldBothWasDeleted(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter]
	keep := a.createCandidate(rec.Token, map[string]any{"firstName": "Nurul", "lastName": "Huda"})
	dup := a.createCandidate(rec.Token, map[string]any{"firstName": "Nurul", "lastName": "Huda", "email": "nurul.huda@example.com"})
	gone := a.folder(http.MethodPost, "/v1/folders", rec.Token, map[string]any{"kind": "candidate", "name": "Payroll"}, http.StatusCreated)
	kept := a.folder(http.MethodPost, "/v1/folders", rec.Token, map[string]any{"kind": "candidate", "name": "Finance"}, http.StatusCreated)
	for _, f := range []string{gone.Id, kept.Id} {
		a.folder(http.MethodPost, "/v1/folders/"+f+"/items", rec.Token, map[string]any{"itemIds": []string{keep.Id, dup.Id}}, http.StatusOK)
	}
	// A shortlist email that named both.
	var email string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `INSERT INTO email (tenant_id, to_addresses, subject, body, sent_by, sender_name, reply_to)
		VALUES ($1, ARRAY['hr@majufoods.test'], 'Shortlist: Finance Manager', 'Two candidates', $2, 'Recruiter', 'r@mail.test') RETURNING id`, tenant.ID, rec.ID).Scan(&email))
	_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO email_candidate (tenant_id, email_id, candidate_id, position) VALUES ($1, $2, $3, 1), ($1, $2, $4, 2)`,
		tenant.ID, email, keep.Id, dup.Id)
	require.NoError(t, err)

	res := a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", rec.Token, map[string]any{"duplicateId": dup.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	merges := a.merges(rec.Token, keep.Id)
	require.Len(t, merges, 1)
	a.folder(http.MethodDelete, "/v1/folders/"+gone.Id, rec.Token, nil, http.StatusNoContent)
	_, err = testutil.Current.Admin.Exec(ctx, `DELETE FROM email WHERE id = $1`, email)
	require.NoError(t, err)

	res = a.undoMerge(rec.Token, merges[0].Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var inFolder api.CandidatePage
	a.request(http.MethodGet, "/v1/candidates?folder="+kept.Id, rec.Token, nil).JSON(&inFolder)
	assert.ElementsMatch(t, []string{keep.Id, dup.Id}, candidateIDs(inFolder.Items), "both in the folder still there")
}

// A candidate deleted for good (the Bin) takes the duplicates merged into
// them, still kept hidden for an undo, with them, and those merged into
// those: nothing of the person stays behind for the rest of the 30 days.
func TestACandidateDeletedForGoodTakesTheDuplicatesMergedIntoThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	keep := a.createCandidate(admin, map[string]any{"firstName": "Nurul", "lastName": "Huda", "phone": "+60 13-222 4444"})
	first := a.createCandidate(admin, map[string]any{"firstName": "Nurul", "lastName": "Huda", "email": "nurul.huda@example.com"})
	second := a.createCandidate(admin, map[string]any{"firstName": "Nurul", "lastName": "Hudaa", "email": "nurul.h@example.com", "location": "Ipoh"})
	salary := func(id string, amount string) {
		res := a.request(http.MethodPut, "/v1/candidates/"+id+"/compensation", admin, map[string]any{
			"expectedVersion": 0, "currentSalary": map[string]any{"amount": amount, "currency": "MYR", "period": "month"}, "expectedSalary": nil,
		})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	salary(keep.Id, "7000")
	salary(first.Id, "6500") // stays with the duplicate: the candidate kept has one
	merge := func(keepID, dupID string) {
		var c api.Candidate
		a.request(http.MethodGet, "/v1/candidates/"+keepID, admin, nil).JSON(&c)
		res := a.request(http.MethodPost, "/v1/candidates/"+keepID+"/merge", admin, map[string]any{"duplicateId": dupID, "version": c.Version})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	merge(first.Id, second.Id)
	merge(keep.Id, first.Id)
	require.Equal(t, http.StatusCreated, a.bin(admin, map[string]any{"kind": "candidate", "id": keep.Id}).Status)

	purgeNow(t, a, tenant.ID)
	var left, merges, salaries int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM candidate WHERE id = ANY($1)`, []string{keep.Id, first.Id, second.Id}).Scan(&left))
	assert.Zero(t, left, "the candidate and both duplicates merged in are deleted for good")
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM candidate_merge WHERE tenant_id = $1`, tenant.ID).Scan(&merges))
	assert.Zero(t, merges)
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM candidate_compensation WHERE candidate_id = ANY($1)`, []string{keep.Id, first.Id}).Scan(&salaries))
	assert.Zero(t, salaries, "no salary of theirs stays")
}
