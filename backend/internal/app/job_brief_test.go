package app_test

// Job brief (1.308.0): a call with a client's contact is tagged so, and a job
// of that client uses the ones chosen for it. What matching reads of them:
// job_brief_matching_test.go.

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// briefed is a client with a contact and an open job, and everyone at work on them.
type briefed struct {
	*testing.T
	*testApp
	users   map[api.Role]testutil.User
	tenant  string
	rec     string // the recruiter who writes the calls up
	company api.Company
	mei     api.Contact
	job     api.JobOrder
}

func newBriefed(t *testing.T, settings ...map[string]string) briefed {
	t.Helper()
	a := newTestApp(t, settings...)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer, api.RoleHiringManager, api.RoleViewer)
	rec := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	return briefed{
		T: t, testApp: a, users: tenant.Users, tenant: tenant.ID, rec: rec, company: company,
		mei: a.createContact(rec, map[string]any{"companyId": company.Id, "firstName": "Mei", "lastName": "Tan", "title": "HR Director"}),
		job: a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Finance Manager", "description": "Leads the finance team."}),
	}
}

// call writes a call with a contact up, tagged Job brief.
func (b briefed) call(contactID, kind, body string, more ...map[string]any) api.Note {
	b.Helper()
	draft := map[string]any{"subjectType": "contact", "subjectId": contactID, "kind": kind, "body": body, "jobBrief": true}
	for _, m := range more {
		for k, v := range m {
			draft[k] = v
		}
	}
	return b.mustNote(b.rec, draft)
}

func (b briefed) briefs(token, jobID string) []api.JobBriefCall {
	b.Helper()
	res := b.request(http.MethodGet, "/v1/jobs/"+jobID+"/briefs", token, nil)
	require.Equal(b.T, http.StatusOK, res.Status, "%s", res.Body)
	var list api.JobBriefList
	res.JSON(&list)
	return list.Items
}

// used are the calls a job uses as its brief, as its page shows them.
func (b briefed) used(jobID string) []string {
	b.Helper()
	var out []string
	for _, c := range b.briefs(b.users[api.RoleOwner].Token, jobID) {
		if c.Used {
			out = append(out, c.NoteId)
		}
	}
	return out
}

func (b briefed) use(token, jobID, noteID string) *response {
	b.Helper()
	return b.request(http.MethodPut, "/v1/jobs/"+jobID+"/briefs/"+noteID, token, nil)
}

func (b briefed) mustUse(jobID string, notes ...api.Note) {
	b.Helper()
	for _, n := range notes {
		res := b.use(b.rec, jobID, n.Id)
		require.Equal(b.T, http.StatusNoContent, res.Status, "%s", res.Body)
	}
}

// lastAudited is what the newest entry of this kind says of a record.
func lastAudited(t *testing.T, id, action string) map[string]any {
	t.Helper()
	all := auditChanges(t, id, action)
	require.NotEmpty(t, all, action)
	return all[len(all)-1]
}

func isBrief(n api.Note) bool { return n.JobBrief != nil && *n.JobBrief }

func TestACallWithAClientIsTaggedJobBrief(t *testing.T) {
	t.Parallel()
	b := newBriefed(t)
	for _, kind := range []string{"bd_call", "update_call", "client_meeting"} {
		n := b.call(b.mei.Id, kind, "Hiring needs: "+kind)
		assert.True(t, isBrief(n), kind)
		assert.Contains(t, lastAudited(t, b.mei.Id, "note.created"), "jobBrief", kind)
	}
	for _, n := range b.notesOn(b.rec, "contact", b.mei.Id) {
		assert.True(t, isBrief(n), "%s: shown with the notes", n.Kind)
	}
	plain := b.mustNote(b.rec, map[string]any{"subjectType": "contact", "subjectId": b.mei.Id, "kind": "bd_call", "body": "Said hello"})
	assert.Nil(t, plain.JobBrief, "left out when it is not one")
	assert.NotContains(t, lastAudited(t, b.mei.Id, "note.created"), "jobBrief")

	// Sent again as it was it is that call; with the tag taken off meanwhile, a change nobody loses.
	once := map[string]any{"saveKey": "a-call-of-its-own-0001"}
	kept := b.call(b.mei.Id, "bd_call", "Hiring needs: a buyer", once)
	assert.Equal(t, kept.Id, b.call(b.mei.Id, "bd_call", "Hiring needs: a buyer", once).Id)
	again := b.noteWith(b.rec, map[string]any{"subjectType": "contact", "subjectId": b.mei.Id, "kind": "bd_call", "body": "Hiring needs: a buyer", "saveKey": once["saveKey"]})
	require.Equal(t, http.StatusConflict, again.Status, "%s", again.Body)
	assert.Equal(t, api.ErrorCodeCALLSAVEDALREADY, again.Error().Error.Code)

	// No other note is one, nor an update call with a candidate.
	dana := b.createCandidate(b.rec, map[string]any{"firstName": "Dana"})
	for _, no := range []map[string]any{
		{"subjectType": "contact", "subjectId": b.mei.Id, "kind": "general"},
		{"subjectType": "contact", "subjectId": b.mei.Id, "kind": "call"},
		{"subjectType": "candidate", "subjectId": dana.Id, "kind": "update_call"},
		{"subjectType": "company", "subjectId": b.company.Id, "kind": "general"},
		{"subjectType": "job", "subjectId": b.job.Id, "kind": "general"},
	} {
		no["body"], no["jobBrief"] = "Something", true
		res := b.noteWith(b.rec, no)
		require.Equal(t, http.StatusBadRequest, res.Status, "%v %s", no, res.Body)
		assert.Contains(t, fieldNames(t, res.Error()), "jobBrief", "%v", no)
	}
	note := b.mustNote(b.rec, map[string]any{"subjectType": "contact", "subjectId": b.mei.Id, "kind": "general", "body": "A note"})
	res := b.editNote(b.rec, note.Id, map[string]any{"version": note.Version, "jobBrief": true})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, fieldNames(t, res.Error()), "jobBrief", "nor does a kept note become one")
}

// The tag is put on and taken off a kept call by whoever may edit it; its
// words stay as they are, and its Activity says so without them.
func TestAKeptCallIsTaggedJobBriefLater(t *testing.T) {
	t.Parallel()
	b := newBriefed(t)
	n := b.mustNote(b.rec, map[string]any{"subjectType": "contact", "subjectId": b.mei.Id, "kind": "client_meeting", "body": "Roles discussed: Sulphur analyst"})
	for _, role := range []api.Role{api.RoleSourcer, api.RoleViewer} { // not their call; no notes at all to edit
		res := b.editNote(b.users[role].Token, n.Id, map[string]any{"version": n.Version, "jobBrief": true})
		assert.Equal(t, http.StatusForbidden, res.Status, "%s: %s", role, res.Body)
	}
	on := b.mustEdit(b.rec, n, map[string]any{"jobBrief": true})
	assert.True(t, isBrief(on))
	assert.Equal(t, n.Body, on.Body)
	assert.Nil(t, on.EditedAt, "its words are as they were written")
	assert.Equal(t, map[string]any{"from": false, "to": true}, lastAudited(t, b.mei.Id, "note.updated")["jobBrief"])
	reworded := b.mustEdit(b.rec, on, map[string]any{"body": "Roles discussed: two sulphur analysts"})
	assert.True(t, isBrief(reworded), "an edit that says nothing of it leaves it")
	assert.NotNil(t, reworded.EditedAt)
	again := b.notesOn(b.rec, "contact", b.mei.Id)[0]
	before := again.Version
	same := b.mustEdit(b.rec, again, map[string]any{"jobBrief": true})
	assert.Equal(t, before, same.Version, "tagged already: nothing changes")
	off := b.mustEdit(b.users[api.RoleOwner].Token, same, map[string]any{"jobBrief": false})
	assert.Nil(t, off.JobBrief, "taken off by whoever may edit others' notes")
	assert.Equal(t, reworded.EditedAt, off.EditedAt, "who edited its words last stays")
	assert.Equal(t, reworded.EditedBy, off.EditedBy)
	assert.Equal(t, map[string]any{"from": true, "to": false}, lastAudited(t, b.mei.Id, "note.updated")["jobBrief"])
	both := b.mustEdit(b.users[api.RoleOwner].Token, off, map[string]any{"jobBrief": true, "body": "Roles discussed: three sulphur analysts"})
	assert.NotEqual(t, reworded.EditedBy, both.EditedBy, "edited and tagged at once: edited")
	assert.Zero(t, auditSaying(t, b.tenant, "ulphur"), "never what was said")
}

func TestAJobUsesTheClientsCallsTaggedJobBrief(t *testing.T) {
	t.Parallel()
	b := newBriefed(t)
	ravi := b.createContact(b.rec, map[string]any{"companyId": b.company.Id, "firstName": "Ravi", "lastName": "Kumar"})
	first := b.call(b.mei.Id, "bd_call", "Hiring needs: Finance Manager", map[string]any{"mentions": []string{b.users[api.RoleOwner].ID}})
	second := b.call(ravi.Id, "client_meeting", "Roles discussed: Finance Manager", map[string]any{"attendees": []string{b.users[api.RoleOwner].ID}})
	b.mustNote(b.rec, map[string]any{"subjectType": "contact", "subjectId": b.mei.Id, "kind": "bd_call", "body": "Not a brief"})
	elsewhere := b.createCompany(b.rec, map[string]any{"name": "Bluewater Logistics"})
	siti := b.createContact(b.rec, map[string]any{"companyId": elsewhere.Id, "firstName": "Siti"})
	theirs := b.call(siti.Id, "update_call", "Roles update: Warehouse Supervisor")

	list := b.briefs(b.rec, b.job.Id)
	require.Len(t, list, 2, "the client's tagged calls, nobody else's")
	newest, older := list[0], list[1]
	assert.Equal(t, []string{second.Id, first.Id}, []string{newest.NoteId, older.NoteId}, "newest first")
	assert.Equal(t, api.JobBriefContact{Id: ravi.Id, Name: "Ravi Kumar"}, newest.Contact)
	title := "HR Director"
	assert.Equal(t, api.JobBriefContact{Id: b.mei.Id, Name: "Mei Tan", Title: &title}, older.Contact)
	assert.Equal(t, api.NoteKind("client_meeting"), newest.Kind)
	assert.Equal(t, second.Body, newest.Body)
	assert.Equal(t, second.AuthorName, newest.AuthorName)
	assert.Len(t, newest.Attendees, 1)
	assert.Len(t, older.Mentions, 1)
	assert.False(t, newest.Used || older.Used || newest.Sensitive)

	forgotten := func() bool { // nobody touched the client for a year
		return todayCount(t, `SELECT count(*) FROM company WHERE id = $1 AND touched_at < now() - interval '1 year'`, b.company.Id) == 1
	}
	const aYearAgo = `UPDATE company SET touched_at = now() - interval '400 days' WHERE id = $1`
	todaySQL(t, aYearAgo, b.company.Id)
	b.mustUse(b.job.Id, first)
	assert.False(t, forgotten(), "someone is at work on them")
	todaySQL(t, aYearAgo, b.company.Id)
	b.mustUse(b.job.Id, first) // twice is once
	assert.True(t, forgotten())
	assert.Equal(t, []string{first.Id}, b.used(b.job.Id))
	assert.Equal(t, []string{second.Id, first.Id}, []string{b.briefs(b.rec, b.job.Id)[0].NoteId, b.briefs(b.rec, b.job.Id)[1].NoteId}, "the order stays")
	assert.Equal(t, []map[string]any{{"noteId": first.Id}}, auditChanges(t, b.job.Id, "job.brief_chosen"), "once, and never what was said")

	drop := func(token, noteID string) int {
		return b.request(http.MethodDelete, "/v1/jobs/"+b.job.Id+"/briefs/"+noteID, token, nil).Status
	}
	assert.Equal(t, http.StatusNoContent, drop(b.rec, second.Id), "not used: nothing to take off")
	assert.True(t, forgotten())
	assert.Equal(t, http.StatusNoContent, drop(b.rec, first.Id))
	assert.False(t, forgotten())
	assert.Empty(t, b.used(b.job.Id))
	assert.Equal(t, []map[string]any{{"noteId": first.Id}}, auditChanges(t, b.job.Id, "job.brief_removed"))

	// What cannot be used says why.
	plain := b.mustNote(b.rec, map[string]any{"subjectType": "contact", "subjectId": b.mei.Id, "kind": "bd_call", "body": "Not a brief"})
	for name, no := range map[string]string{"another client's": theirs.Id, "not tagged": plain.Id, "no such call": "note_00000000000000000000000000"} {
		res := b.use(b.rec, b.job.Id, no)
		require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s: %s", name, res.Body)
		assert.Equal(t, api.ErrorCodeJOBBRIEFNOTUSABLE, res.Error().Error.Code, name)
	}
	assert.Empty(t, b.used(b.job.Id))

	// Who may read a job sees its brief; who may change it chooses it.
	for role, may := range map[api.Role]int{
		api.RoleOwner: http.StatusNoContent, api.RoleSourcer: http.StatusForbidden, api.RoleHiringManager: http.StatusForbidden, api.RoleViewer: http.StatusForbidden,
	} {
		token := b.users[role].Token
		assert.Len(t, b.briefs(token, b.job.Id), 2, role)
		assert.Equal(t, may, b.use(token, b.job.Id, second.Id).Status, role)
		assert.Equal(t, may, drop(token, second.Id), role)
	}
	for i, need := range []api.Permission{api.PermissionNotesRead, api.PermissionContactsRead} { // they are calls, with contacts
		b.setRole(b.users[api.RoleOwner].Token, "recruiter", map[string]any{"version": i, "candidateScope": "all", "jobCandidates": false,
			"permissions": without(authz.PermissionsForRole(api.RoleRecruiter), need)}, http.StatusOK)
		assert.Equal(t, http.StatusForbidden, b.request(http.MethodGet, "/v1/jobs/"+b.job.Id+"/briefs", b.rec, nil).Status, need)
		assert.Equal(t, http.StatusForbidden, b.use(b.rec, b.job.Id, first.Id).Status, need)
		assert.Equal(t, http.StatusForbidden, drop(b.rec, first.Id), need)
	}

	outsider := testutil.Current.NewTenant(t, api.RoleOwner).Users[api.RoleOwner].Token
	assert.Equal(t, http.StatusNotFound, b.request(http.MethodGet, "/v1/jobs/"+b.job.Id+"/briefs", outsider, nil).Status)
	assert.Equal(t, http.StatusNotFound, b.use(outsider, b.job.Id, first.Id).Status)
	assert.Equal(t, http.StatusNotFound, drop(outsider, first.Id))
}

func TestAJobUsesAtMostTenCallsAsItsBrief(t *testing.T) {
	t.Parallel()
	b := newBriefed(t)
	away := b.createContact(b.rec, map[string]any{"companyId": b.company.Id, "firstName": "Ravi"})
	gone := b.call(away.Id, "bd_call", "Hiring needs: before they left")
	b.mustUse(b.job.Id, gone)
	require.Equal(t, http.StatusCreated, b.bin(b.users[api.RoleOwner].Token, map[string]any{"kind": "contact", "id": away.Id}).Status)
	var calls []api.Note
	for i := range 11 {
		calls = append(calls, b.call(b.mei.Id, "bd_call", fmt.Sprintf("Hiring needs: role %d", i)))
	}
	b.mustUse(b.job.Id, calls[:10]...) // one nobody sees takes nobody's place
	res := b.use(b.rec, b.job.Id, calls[10].Id)
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Contains(t, res.Error().Error.Message, "at most 10")
	assert.Equal(t, http.StatusNoContent, b.use(b.rec, b.job.Id, calls[3].Id).Status, "one it uses is no eleventh")
	assert.Len(t, b.used(b.job.Id), 10)
	require.Equal(t, http.StatusNoContent, b.request(http.MethodDelete, "/v1/jobs/"+b.job.Id+"/briefs/"+calls[0].Id, b.rec, nil).Status)
	b.mustUse(b.job.Id, calls[10])
}

// A call that is no longer a brief, or is gone, is on no job; one whose
// contact is in the Bin comes back with them.
func TestAJobsBriefGoesWithItsCall(t *testing.T) {
	t.Parallel()
	b := newBriefed(t)
	owner := b.users[api.RoleOwner].Token
	other := b.createJob(b.rec, map[string]any{"companyId": b.company.Id, "title": "Finance Executive"})
	untagged, deleted, kept := b.call(b.mei.Id, "bd_call", "One"), b.call(b.mei.Id, "update_call", "Two"), b.call(b.mei.Id, "client_meeting", "Three")
	b.mustUse(b.job.Id, untagged, deleted, kept)
	b.mustUse(other.Id, untagged)

	b.mustEdit(b.rec, untagged, map[string]any{"jobBrief": false})
	assert.Empty(t, b.used(other.Id), "off every job that used it")
	assert.Equal(t, []map[string]any{{"noteId": untagged.Id}}, auditChanges(t, other.Id, "job.brief_removed"))
	assert.Equal(t, []string{kept.Id, deleted.Id}, b.used(b.job.Id))
	tagged := b.mustEdit(b.rec, b.notesOn(b.rec, "contact", b.mei.Id)[2], map[string]any{"jobBrief": true})
	require.Equal(t, untagged.Id, tagged.Id)
	assert.Equal(t, []string{kept.Id, deleted.Id}, b.used(b.job.Id), "tagged again, it is there to be chosen, no more")

	require.Equal(t, http.StatusNoContent, b.request(http.MethodDelete, "/v1/notes/"+deleted.Id, b.rec, nil).Status)
	assert.Equal(t, []string{kept.Id}, b.used(b.job.Id))
	assert.Len(t, auditChanges(t, b.job.Id, "job.brief_removed"), 2)

	res := b.bin(owner, map[string]any{"kind": "contact", "id": b.mei.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	assert.Empty(t, b.briefs(b.rec, b.job.Id), "their calls are in the Bin with them")
	restored := b.request(http.MethodPost, "/v1/bin/"+b.binEntryOf(owner, b.mei.Id).Id+"/restore", owner, nil)
	require.Equal(t, http.StatusNoContent, restored.Status, "%s", restored.Body)
	assert.Equal(t, []string{kept.Id}, b.used(b.job.Id))

	// They move to another client: what the job uses stays its brief, the rest goes with them.
	elsewhere := b.createCompany(b.rec, map[string]any{"name": "Bluewater Logistics"})
	mei := b.contact(b.rec, b.mei.Id)
	moved := b.request(http.MethodPatch, "/v1/contacts/"+b.mei.Id, b.rec, map[string]any{"version": mei.Version, "companyId": elsewhere.Id})
	require.Equal(t, http.StatusOK, moved.Status, "%s", moved.Body)
	left := b.briefs(b.rec, b.job.Id)
	require.Len(t, left, 1)
	assert.True(t, left[0].NoteId == kept.Id && left[0].Used)
	assert.Equal(t, http.StatusNoContent, b.use(b.rec, b.job.Id, kept.Id).Status, "used already")
	assert.Equal(t, http.StatusUnprocessableEntity, b.use(b.rec, b.job.Id, tagged.Id).Status, "a call with another client's contact now")
}

// A call marked sensitive shows, and can be used, only by those who may read it.
func TestASensitiveCallIsNoBriefForThoseWhoMayNotReadIt(t *testing.T) {
	t.Parallel()
	b := newBriefed(t)
	hidden := b.call(b.mei.Id, "client_meeting", "Roles discussed: a quiet replacement", map[string]any{"sensitive": true})
	b.mustUse(b.job.Id, hidden)
	list := b.briefs(b.rec, b.job.Id)
	require.Len(t, list, 1)
	assert.True(t, list[0].Sensitive && list[0].Used)
	for _, role := range []api.Role{api.RoleSourcer, api.RoleHiringManager, api.RoleViewer} {
		assert.Empty(t, b.briefs(b.users[role].Token, b.job.Id), role)
	}
	b.setRole(b.users[api.RoleOwner].Token, "sourcer", map[string]any{"version": 0, "candidateScope": "all", "jobCandidates": false,
		"permissions": append(authz.PermissionsForRole(api.RoleSourcer), api.PermissionJobsUpdate)}, http.StatusOK)
	res := b.use(b.users[api.RoleSourcer].Token, b.job.Id, hidden.Id)
	assert.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.False(t, strings.Contains(string(res.Body), "quiet"), "%s", res.Body)
}
