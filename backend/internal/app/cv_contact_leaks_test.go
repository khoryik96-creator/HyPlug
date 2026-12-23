package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// leakedCV is what a CV formatted before 1.254.5 says: its line of contact
// details read as the first job, and in the box at the top (all invented).
func leakedCV() map[string]any {
	cv := studioContent("Accountant with **audit** experience since 2016-2019.")
	cv["candidate"] = map[string]any{"name": "DANA LIM", "email": "dana.lim@example.com", "phone": "+60 12-345 6789",
		"current_position": "Malaysia | LinkedIn: linkedin.com/in/dana-lim-", "current_company": "dana.lim@example.com"}
	cv["work_experiences"] = append([]any{map[string]any{"date_range": "+60 12 to 345 6789", "company": "dana.lim@example.com", "roles": []any{
		map[string]any{"title": "Malaysia | LinkedIn: linkedin.com/in/dana-lim-", "bullets": []any{}},
	}}}, cv["work_experiences"].([]any)...)
	return cv
}

const leakedText = "DANA LIM | +60 12 to 345 6789 | dana.lim@example.com | LinkedIn: linkedin.com/in/dana-lim-"

// afterTheUpdate runs what the update does for a company: the migration's own
// statements, and its look through the formatted CVs.
func (a *testApp) afterTheUpdate(tenantID string) {
	a.t.Helper()
	raw, err := os.ReadFile("../../db/migrations/00342_cv_contact_leak.sql")
	require.NoError(a.t, err)
	up, _, _ := strings.Cut(string(raw), "-- +goose Down")
	ran := 0
	for _, stmt := range strings.Split(up, ";\n") {
		if strings.Contains(stmt, "INSERT INTO") {
			require.Contains(a.t, stmt, "WHERE d.source = 'formatted'")
			_, err := testutil.Current.Admin.Exec(context.Background(), strings.Replace(stmt, "WHERE d.source", "WHERE d.tenant_id = '"+tenantID+"' AND d.source", 1))
			require.NoError(a.t, err)
			ran++
		}
	}
	require.Equal(a.t, 2, ran)
	a.checkGoesOn(tenantID)
}

// checkGoesOn lets the look through the CVs go on now, not when it is next due.
func (a *testApp) checkGoesOn(tenantID string) {
	a.t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind = 'cv.contact_check' AND status = 'pending'`, tenantID)
	require.NoError(a.t, err)
	runCoreJobsUntilIdle(a.t, a, tenantID)
}

func (a *testApp) contactLeaks(token string) []api.CvContactLeak {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/formatted-cvs/contact-leaks", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	for _, detail := range []string{"345 6789", "dana.lim", "dana-lim"} {
		assert.NotContains(a.t, string(res.Body), detail, "never the detail itself")
	}
	var out api.CvContactLeakList
	res.JSON(&out)
	return out.Items
}

// A CV HyPlug kept the words of is laid out again without the details, in the
// old one's place everywhere, and the list says which client had it.
func TestAFormattedCVThatShowedContactDetailsIsCleanedByItself(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer)
	token, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	jobID, dana, app := a.danaOnAJob(token)
	run := formattedSaying(t, a, aiConn, token, dana.Id, false, leakedCV(), leakedText)
	old := run.DocumentId.MustGet()
	fine := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	formattedForEditing(t, a, aiConn, token, fine.Id, false, studioContent("Ran 3 sites, 2019-2021, budget RM 12,500,000."))

	created, link := a.makeShortlist(token, jobID, map[string]any{"candidates": []any{map[string]any{"applicationId": app.Id, "documentId": old}}}, http.StatusCreated)
	a.clientPage(link)                                                                      // the client opens it
	for _, to := range []string{"hr." + tenant.ID + "@client.test", "dana.lim@mail.test"} { // the client, and Dana herself
		res := a.request(http.MethodPost, "/v1/emails", token, map[string]any{"to": []string{to}, "subject": "CV", "body": "As discussed.",
			"candidateId": dana.Id, "cvs": []any{map[string]any{"documentId": old}}})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	}

	a.afterTheUpdate(tenant.ID)
	leaks := a.contactLeaks(token)
	require.Len(t, leaks, 1, "not the CV with real dates and an amount")
	assert.Equal(t, dana.Id, leaks[0].CandidateId)
	assert.Equal(t, "Dana Lim", leaks[0].CandidateName)
	assert.Equal(t, run.FileName.MustGet(), leaks[0].FileName)
	assert.Equal(t, []api.CvContactKind{api.CvContactKindPhone, api.CvContactKindEmail, api.CvContactKindLinkedin}, leaks[0].Shows)
	assert.Equal(t, api.CvContactLeakStatusCleaning, leaks[0].Status)
	require.Len(t, leaks[0].Sent, 2, "not the one to Dana herself")
	assert.Equal(t, api.CvSentOutHow("link"), leaks[0].Sent[0].How)
	assert.Equal(t, "Northwind Trading Sdn Bhd", leaks[0].Sent[0].To)
	assert.False(t, leaks[0].Sent[0].OpenedAt.IsNull(), "the client opened it")
	assert.Equal(t, api.CvSentOutHow("email"), leaks[0].Sent[1].How)
	assert.Equal(t, "hr."+tenant.ID+"@client.test", leaks[0].Sent[1].To, "no company known for it")

	// The worker lays it out as an edit of it is: no AI asked.
	job := claimAIJobWhere(t, aiConn, "studioCvId", run.Id)
	require.Equal(t, string(api.JobKindCvRenderStudio), job.Kind)
	var asked api.CvRenderStudioJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	assert.Len(t, asked.Cv["work_experiences"], 2)
	done, clean := rendered(t, job, simpleDocx(t, "DANA LIM | Senior Accountant | Contoh Berhad"), ""), studioContent("Accountant.")
	done.Cv = nullable.NewNullableWithValue(clean)
	answerAIJob(t, a, aiConn, job, api.JobKindCvStudioRendered, done)

	leaks = a.contactLeaks(owner)
	require.Len(t, leaks, 1)
	assert.Equal(t, api.CvContactLeakStatusCleaned, leaks[0].Status)
	content := a.studioContent(token, run.Id)
	assert.NotEqual(t, old, content.DocumentId, "a new file")
	assert.Len(t, content.Cv["work_experiences"], 1, "and the page shows what it says, without the false job")
	file := a.clientCV(link, created.Shortlist.Candidates[0].Id)
	require.Equal(t, http.StatusOK, file.Status, "the client's link has the clean one")
	assert.NotContains(t, docxText(t, file.Body), "dana.lim")
	page := a.auditLog(owner, "?entityId="+dana.Id)
	entry := auditEntryOf(t, page, "cv.contact_cleaned", dana.Id)
	raw, err := json.Marshal(entry)
	require.NoError(t, err)
	assert.Contains(t, string(raw), "linkedin")
	assert.NotContains(t, string(raw), "dana.lim")
	assert.NotContains(t, auditActions(page), "cv.edited", "no one edited it")

	// Looked through again (the job delivered twice): nothing is done twice.
	a.checkGoesOn(tenant.ID)
	a.aiSays(tenant.ID, api.JobKindCvContactCheck, api.CvContactCheckJob{})
	assert.Equal(t, leaks, a.contactLeaks(owner))

	assert.Empty(t, a.contactLeaks(tenant.Users[api.RoleSourcer].Token), "neither made nor sent by them")
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/formatted-cvs/contact-leaks", tenant.Users[api.RoleViewer].Token, nil).Status)
	assert.Empty(t, a.contactLeaks(testutil.Current.NewTenant(t, api.RoleOwner).Users[api.RoleOwner].Token), "another company's")
	mark := func(token string) {
		t.Helper()
		assert.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/formatted-cvs/contact-leaks/done", token, map[string]any{"documentIds": []string{old}}).Status)
	}
	mark(tenant.Users[api.RoleSourcer].Token)
	assert.Len(t, a.contactLeaks(owner), 1, "only by those who see it")
	mark(token)
	assert.Empty(t, a.contactLeaks(owner), "done for everyone")
	auditEntryOf(t, a.auditLog(owner, "?entityId="+dana.Id), "cv.contact_done", dana.Id)
}

// What HyPlug cannot clean is never changed: listed, for a person to do.
func TestAFormattedCVHyPlugCannotCleanIsLeftForAPerson(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	person := func(first string) api.Candidate {
		return a.createCandidate(token, map[string]any{"firstName": first, "lastName": "Lim", "email": strings.ToLower(first) + "." + tenant.ID + "@mail.test", "phone": "+60 12-345 6789"})
	}
	uploaded, older, editing, refused, asked := person("Mei"), person("Aina"), person("Farah"), person("Arif"), person("Dana")
	up := a.uploadCV(token, tenant.ID, uploaded.Id, "formatted", "Mei formatted.docx", agencyCV(t), "MEI LIM\nMobile: 012-345 6789")
	kept := formattedSaying(t, a, aiConn, token, older.Id, false, nil, leakedText)
	draft := formattedSaying(t, a, aiConn, token, editing.Id, false, leakedCV(), leakedText)
	stays := formattedSaying(t, a, aiConn, token, refused.Id, false, leakedCV(), leakedText)
	a.formatCv(token, asked.Id, map[string]any{"showContact": true}, http.StatusCreated)
	edit := studioContent("Accountant, as Farah's recruiter wrote it.")
	res := a.request(http.MethodPut, "/v1/studio-cvs/"+draft.Id+"/content", token, map[string]any{"version": 1, "cv": edit, "bulletLevels": []any{}})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)

	a.afterTheUpdate(tenant.ID)
	status := func() map[string]api.CvContactLeakStatus {
		out := map[string]api.CvContactLeakStatus{}
		for _, l := range a.contactLeaks(token) {
			out[l.DocumentId] = l.Status
			assert.Empty(t, l.Sent)
		}
		return out
	}
	byHand, cleaning := api.CvContactLeakStatusByHand, api.CvContactLeakStatusCleaning
	assert.Equal(t, map[string]api.CvContactLeakStatus{up: byHand, kept.DocumentId.MustGet(): byHand, draft.DocumentId.MustGet(): byHand, stays.DocumentId.MustGet(): cleaning},
		status(), "not the one whose contact details were asked for")

	// Laid out, and it shows them still (an AI worker not updated): not saved.
	job := claimAIJobWhere(t, aiConn, "studioCvId", stays.Id)
	answerAIJob(t, a, aiConn, job, api.JobKindCvStudioRendered, rendered(t, job, simpleDocx(t, leakedText), ""))
	assert.Equal(t, byHand, status()[stays.DocumentId.MustGet()])
	content := a.studioContent(token, stays.Id)
	assert.Equal(t, 1, content.Version, "as it was")
	assert.Equal(t, stays.DocumentId.MustGet(), content.DocumentId)
	assert.False(t, content.Saving)
	assert.True(t, content.Error.IsNull(), "no message about an edit no one made")

	// The recruiter's own edit, waiting all along, is saved as theirs, and settles it.
	job = claimAIJobWhere(t, aiConn, "studioCvId", draft.Id)
	answerAIJob(t, a, aiConn, job, api.JobKindCvStudioRendered, rendered(t, job, simpleDocx(t, "FARAH LIM | Senior Accountant"), ""))
	assert.Equal(t, []any{"Accountant, as Farah's recruiter wrote it."}, a.studioContent(token, draft.Id).Cv["summary_bullets"])
	assert.Equal(t, api.CvContactLeakStatusCleaned, status()[draft.DocumentId.MustGet()])
	assert.Contains(t, auditActions(a.auditLog(tenant.Users[api.RoleOwner].Token, "?entityId="+editing.Id)), "cv.edited")

	// Deleted since, and no client had it: off the list.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/documents/"+up, token, nil).Status)
	assert.NotContains(t, status(), up)

	var jobs int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = 'cv.contact_check' AND status IN ('pending', 'running')`, tenant.ID).Scan(&jobs))
	assert.Equal(t, 1, jobs, "the check itself, waiting to go on")
	a.checkGoesOn(tenant.ID)
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = 'cv.contact_check' AND status IN ('pending', 'running')`, tenant.ID).Scan(&jobs))
	assert.Zero(t, jobs, "through with them all: it never comes back")
}

// A few at a time: a recruiter's own formatting never waits behind them all.
func TestFormattedCVsAreCleanedAFewAtATime(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	for range 6 {
		c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
		formattedSaying(t, a, aiConn, token, c.Id, false, leakedCV(), leakedText)
	}
	cleaning := func() (n int) {
		for _, l := range a.contactLeaks(token) {
			if l.Status == api.CvContactLeakStatusCleaning {
				n++
			}
		}
		return n
	}
	a.afterTheUpdate(tenant.ID)
	assert.Equal(t, 5, cleaning())
	a.checkGoesOn(tenant.ID)
	assert.Len(t, a.contactLeaks(token), 5, "the sixth waits for them")

	// They never come back (the AI worker is down): a person's to do, and the rest go on.
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE cv_contact_leak SET cleaning_since = cleaning_since - interval '3 hours' WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	a.checkGoesOn(tenant.ID)
	assert.Len(t, a.contactLeaks(token), 6)
	assert.Equal(t, 1, cleaning())
}

// Before a formatted CV goes to a client, the recruiter is told of a number
// or a link on it that HyPlug does not know as the candidate's (1.254.6).
func TestTheRecruiterIsToldOfAnyContactDetailOnACVHyPlugMade(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"}) // no phone, email or link on her profile
	leaked := formattedSaying(t, a, aiConn, token, c.Id, false, leakedCV(), leakedText)
	shows := offeredCv(t, a.clientCvs(token, c.Id), leaked.DocumentId.MustGet()).Shows
	assert.Equal(t, api.ClientCvShows{Name: true, Phone: true, Email: true, LinkedIn: true}, shows)
	fine := formattedSaying(t, a, aiConn, token, c.Id, false, studioContent("x"), "DANA LIM | 2019 to 2021 | Senior Accountant | RM 12,500,000")
	assert.Equal(t, api.ClientCvShows{Name: true}, offeredCv(t, a.clientCvs(token, c.Id), fine.DocumentId.MustGet()).Shows)
}
