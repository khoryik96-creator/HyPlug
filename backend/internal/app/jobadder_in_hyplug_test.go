package app_test

// Who JobAdder archive people are in HyPlug before anyone brings them in
// (1.205.0): the archive's list says "Already in HyPlug" by the one
// duplicate check's rules (the same email or LinkedIn profile, unless the name
// is clearly another, or the same phone and a name that agrees) or "Possible
// match" (one of them with another name; jobadder_bring_who_test.go), with a
// filter; JobAdder's own duplicates (two ids, one person) show
// as one group and come in as one candidate; and bulk Bring into HyPlug
// brings many at once on the job queue, as the user, refusing only what
// their role may not do. Made-up data only.

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) archiveList(token, query string) api.JobadderPersonList {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/jobadder/people?"+query, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobadderPersonList
	res.JSON(&out)
	return out
}

func archiveNames(l api.JobadderPersonList) []string {
	out := []string{}
	for _, p := range l.Items {
		out = append(out, p.FullName)
	}
	return out
}

// someAlreadyHere is the synthetic archive with Farid (a LinkedIn profile)
// and Siti (a mobile) besides Aina, Ben and Chua.
func someAlreadyHere() *jobaddertest.Export {
	e := syntheticJobAdder()
	e.Candidate("10", `{"candidateId":10,"firstName":"Farid","lastName":"Ismail","social":{"linkedin":"my.linkedin.com/in/Farid-Ismail-123/"},"updatedAt":"2023-01-01T00:00:00Z"}`)
	e.Candidate("11", `{"candidateId":11,"firstName":"Siti","lastName":"Nurhaliza","mobile":"+60 19-876 5432","updatedAt":"2022-01-01T00:00:00Z"}`)
	return e
}

func TestTheArchiveListSaysWhoIsInHyPlugAlready(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	recruiter, viewer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleViewer].Token
	nurul := a.createCandidate(recruiter, map[string]any{"firstName": "Nurul Aina", "lastName": "Rahman", "email": "aina.rahman@example.test"})
	ahmad := a.createCandidate(recruiter, map[string]any{"firstName": "Ahmad", "lastName": "Fauzi", "phone": "+60322223388"})
	farid := a.createCandidate(recruiter, map[string]any{"firstName": "Farid", "lastName": "I.", "linkedinUrl": "https://www.linkedin.com/in/farid-ismail-123"})
	siti := a.createCandidate(recruiter, map[string]any{"firstName": "Siti", "lastName": "Nurhaliza", "phone": "019-876 5432"})
	_, err := a.importJobAdder(tenant.ID, someAlreadyHere(), false)
	require.NoError(t, err)

	all := a.archiveList(viewer, "")
	require.Equal(t, []string{"Aina Rahman", "Farid Ismail", "Siti Nurhaliza", "Ben Lim", "Chua Mei Ling"}, archiveNames(all), "everyone, the most recently active first")
	assert.False(t, all.More)
	assert.True(t, all.Next.IsNull() || !all.Next.IsSpecified())
	seen := map[string]api.JobadderMatch{}
	for _, p := range all.Items {
		if p.InHyplug.IsSpecified() && !p.InHyplug.IsNull() {
			seen[p.FullName] = p.InHyplug.MustGet()
		}
	}
	assert.Equal(t, api.JobadderMatch{CandidateId: nurul.Id, CandidateName: "Nurul Aina Rahman", By: "email"}, seen["Aina Rahman"], "the same email, any case, and a name that does not differ")
	assert.Equal(t, api.JobadderMatch{CandidateId: farid.Id, CandidateName: "Farid I.", By: "linkedin"}, seen["Farid Ismail"], "the same profile, however written")
	assert.Equal(t, api.JobadderMatch{CandidateId: siti.Id, CandidateName: "Siti Nurhaliza", By: "phone"}, seen["Siti Nurhaliza"], "the same phone and name")
	assert.Equal(t, api.JobadderMatch{CandidateId: ahmad.Id, CandidateName: "Ahmad Fauzi", By: "phone", Possible: true}, seen["Ben Lim"],
		"the same phone, another name: only a possible match")
	assert.NotContains(t, seen, "Chua Mei Ling")

	assert.Equal(t, []string{"Aina Rahman", "Farid Ismail", "Siti Nurhaliza"}, archiveNames(a.archiveList(viewer, "show=in_hyplug")))
	assert.Equal(t, []string{"Ben Lim"}, archiveNames(a.archiveList(viewer, "show=possible")))
	assert.Equal(t, []string{"Chua Mei Ling"}, archiveNames(a.archiveList(viewer, "show=new")))
	assert.Equal(t, []string{"Ben Lim"}, archiveNames(a.archiveList(viewer, "q="+url.QueryEscape("03 2222 3388")+"&show=possible")), "a search and a filter")

	// A page at a time, the filter going on where the last page stopped.
	page := a.archiveList(viewer, "show=in_hyplug&limit=2")
	assert.Equal(t, []string{"Aina Rahman", "Farid Ismail"}, archiveNames(page))
	require.True(t, page.More)
	page = a.archiveList(viewer, "show=in_hyplug&limit=2&after="+strconv.Itoa(page.Next.MustGet()))
	assert.Equal(t, []string{"Siti Nurhaliza"}, archiveNames(page))
	assert.False(t, page.More)
	// Past the end: none; a number no archive reaches is refused, not a server error (before 1.206.2).
	assert.Empty(t, a.archiveList(viewer, "after=1000000").Items)
	res := a.request(http.MethodGet, "/v1/jobadder/people?after=3000000000", viewer, nil)
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)

	// The archive person's page says it too, until they are brought in.
	ainaID := archivePerson(t, tenant.ID, "7")
	p, _ := a.archivePage(viewer, ainaID)
	assert.Equal(t, nurul.Id, p.InHyplug.MustGet().CandidateId)
	a.bringIn(recruiter, ainaID)
	p, _ = a.archivePage(viewer, ainaID)
	assert.True(t, p.InHyplug.IsNull(), "brought in: the page opens the candidate instead")
}

// twiceInJobAdder is one person kept three times in JobAdder (by email,
// any case, and by phone with the same name), and someone else with the
// same phone.
func twiceInJobAdder() *jobaddertest.Export {
	e := jobaddertest.New()
	e.Candidate("21", `{"candidateId":21,"firstName":"Nurul Aina","lastName":"Rahman","email":"nurul.aina@example.test","mobile":"+60 12-111 2233","updatedAt":"2024-01-01T00:00:00Z"}`)
	e.Candidate("22", `{"candidateId":22,"firstName":"Nurul Aina","lastName":"Rahman","email":"NURUL.AINA@example.test","updatedAt":"2020-01-01T00:00:00Z"}`)
	e.Candidate("23", `{"candidateId":23,"firstName":"Nurul Aina","lastName":"Rahman","phone":"012-111 2233","updatedAt":"2019-01-01T00:00:00Z"}`)
	e.Candidate("24", `{"candidateId":24,"firstName":"Kamal","lastName":"Hassan","phone":"012-111 2233","updatedAt":"2018-01-01T00:00:00Z"}`)
	e.Note("33333333-0000-4000-8000-00000000000a", `{"noteId":"a","type":"Phone call","text":"Made-up call A.","createdAt":"2023-01-01T00:00:00Z"}`, "21")
	e.Note("33333333-0000-4000-8000-00000000000b", `{"noteId":"b","type":"Email","text":"Made-up email B.","createdAt":"2023-02-01T00:00:00Z"}`, "22")
	e.Note("33333333-0000-4000-8000-00000000000c", `{"noteId":"c","type":"Meeting","text":"Made-up meeting C.","createdAt":"2023-03-01T00:00:00Z"}`, "21", "22")
	e.CandidateFile("22", "91", "Nurul CV.pdf", "application/pdf", minimalPDF, `{"attachmentId":91,"fileName":"Nurul CV.pdf","type":"Resume"}`)
	return e
}

func TestJobAddersOwnDuplicatesComeInAsOneCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, twiceInJobAdder(), false)
	require.NoError(t, err)
	first, second, third, kamal := archivePerson(t, tenant.ID, "21"), archivePerson(t, tenant.ID, "22"), archivePerson(t, tenant.ID, "23"),
		archivePerson(t, tenant.ID, "24")

	p, _ := a.archivePage(recruiter, first)
	require.Len(t, p.AlsoInJobadder, 2)
	by := map[string]string{}
	for _, o := range p.AlsoInJobadder {
		by[o.Id] = string(o.By)
	}
	assert.Equal(t, map[string]string{second: "email", third: "phone"}, by, "Kamal shares the phone, not the name")
	k, _ := a.archivePage(recruiter, kamal)
	assert.Empty(t, k.AlsoInJobadder)
	alike := map[string]int{}
	for _, f := range a.archiveList(recruiter, "").Items {
		alike[f.JobadderId] = f.AlsoInJobadder
	}
	assert.Equal(t, map[string]int{"21": 2, "22": 1, "23": 1, "24": 0}, alike, "22 and 23 are alike only through 21")

	b := a.bringIn(recruiter, first)
	assert.False(t, b.Joined)
	assert.Equal(t, 2, b.AlsoBrought)
	assert.Equal(t, 3, b.NotesAdded, "A, C (about both, once) and B")
	assert.Equal(t, 1, b.FilesAdded, "the second record's CV")
	for _, id := range []string{second, third} {
		o, _ := a.archivePage(recruiter, id)
		assert.Equal(t, b.CandidateId, o.CandidateId.MustGet(), "brought into HyPlug as the same candidate")
	}
	o, _ := a.archivePage(recruiter, kamal)
	assert.True(t, o.CandidateId.IsNull())
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1`, tenant.ID), "one candidate")
	assert.Equal(t, "3", adminText(t, `SELECT count(*)::text FROM note WHERE tenant_id = $1 AND subject_id = $2 AND imported_from = 'jobadder'`,
		tenant.ID, b.CandidateId))
	res := a.request(http.MethodPost, "/v1/jobadder/people/"+second+"/bring", recruiter, nil)
	assert.Equal(t, http.StatusConflict, res.Status, "never brought in twice")
}

func (a *testApp) bringBatch(token string, body map[string]any, want int) api.JobadderBringBatch {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/jobadder/bring-batches", token, body)
	require.Equal(a.t, want, res.Status, "%s", res.Body)
	var b api.JobadderBringBatch
	if want == http.StatusAccepted {
		res.JSON(&b)
	}
	return b
}

func TestBulkBringIntoHyPlugBringsManyAsTheUser(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	a.setRole(tenant.Users[api.RoleOwner].Token, "sourcer", map[string]any{
		"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleSourcer), api.PermissionCandidatesUpdate),
		"candidateScope": "all", "jobCandidates": true,
	}, http.StatusOK)
	ben := a.createCandidate(recruiter, map[string]any{"firstName": "Benjamin", "lastName": "Lim", "email": "ben.lim@example.test"})
	_, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	aina, benID, chua := archivePerson(t, tenant.ID, "7"), archivePerson(t, tenant.ID, "8"), archivePerson(t, tenant.ID, "9")

	a.bringBatch(tenant.Users[api.RoleViewer].Token, map[string]any{"personIds": []string{aina}}, http.StatusForbidden)
	a.bringBatch(sourcer, map[string]any{}, http.StatusBadRequest)

	// Someone who may add candidates but not change them: Ben is refused, with why; the rest go on.
	b := a.bringBatch(sourcer, map[string]any{"personIds": []string{aina, benID, chua, aina}}, http.StatusAccepted)
	assert.Equal(t, api.JobadderBringBatchStatus("queued"), b.Status)
	assert.Equal(t, 3, b.Total, "each once")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var done api.JobadderBringBatch
	res := a.request(http.MethodGet, "/v1/jobadder/bring-batches/"+b.Id, sourcer, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&done)
	assert.Equal(t, api.JobadderBringBatchStatus("done"), done.Status)
	assert.Equal(t, [3]int{2, 0, 1}, [3]int{done.Made, done.Joined, done.Refused})
	require.Len(t, done.Results, 3)
	assert.Equal(t, "Ben Lim", done.Results[1].FullName)
	assert.Equal(t, api.JobadderBringResultOutcome("refused"), done.Results[1].Outcome)
	assert.Equal(t, "Another candidate already has this email.", done.Results[1].Message.MustGet(), "why, as Bring into HyPlug says it")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/jobadder/bring-batches/"+b.Id, recruiter, nil).Status, "only its starter's")

	// All a search and filter find: Ben, already in HyPlug, joins.
	b = a.bringBatch(recruiter, map[string]any{"matching": map[string]any{"show": "in_hyplug"}}, http.StatusAccepted)
	assert.Equal(t, 1, b.Total)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	res = a.request(http.MethodGet, "/v1/jobadder/bring-batches/"+b.Id, recruiter, nil)
	res.JSON(&done)
	assert.Equal(t, [3]int{0, 1, 0}, [3]int{done.Made, done.Joined, done.Refused})
	assert.Equal(t, ben.Id, done.Results[0].CandidateId.MustGet())

	res = a.request(http.MethodPost, "/v1/jobadder/bring-batches", recruiter, map[string]any{"matching": map[string]any{"show": "all"}})
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeJOBADDERNOTHINGTOBRING, res.Error().Error.Code)
	assert.Equal(t, "3", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1`, tenant.ID))
	var started int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.bring_batch_started'`, tenant.ID).Scan(&started))
	assert.Equal(t, 2, started)
}
