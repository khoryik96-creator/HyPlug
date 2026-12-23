package app_test

// Who the people of the JobAdder archive are, as they are brought in
// (1.261.0): two people who share an address stay two, someone kept three
// times in JobAdder is one, and nobody the company deleted comes back
// unseen. Made-up people only.

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// people is an export of these records, in JobAdder's words, ids from 1; the
// first is the most recently active.
func people(records ...string) *jobaddertest.Export {
	e := jobaddertest.New()
	for i, r := range records {
		e.Candidate(fmt.Sprint(i+1), fmt.Sprintf(`{"candidateId":%d,"updatedAt":"%d-01-01T00:00:00Z",%s}`, i+1, 2025-i, r))
	}
	return e
}

// given is a nullable's value, the zero one for none: a test that finds none
// fails, and the others go on (MustGet's panic ends them all).
func given[T any](n nullable.Nullable[T]) T {
	v, _ := n.Get()
	return v
}

func (a *testApp) bringEveryone(tenantID, token string) api.JobadderBringRun {
	a.t.Helper()
	a.startBringAll(token)
	runCoreJobsUntilIdle(a.t, a, tenantID)
	run := a.bringAllNow(token)
	require.Equal(a.t, api.JobadderBringRunStatus("done"), run.Status, "%v", run.PausedMessage)
	return run
}

func (a *testApp) candidate(token, id string) api.Candidate {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/candidates/"+id, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var c api.Candidate
	res.JSON(&c)
	return c
}

// broughtAs is the candidate an archive person became.
func broughtAs(t *testing.T, tenantID, jobadderID string) string {
	t.Helper()
	return adminText(t, `SELECT coalesce(candidate_id, 'none') FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = $2`, tenantID, jobadderID)
}

func TestPeopleWhoShareAnEmailAreBroughtInAsTwo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(100)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	mei := a.createCandidate(owner, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "family@example.test", "currentTitle": "Nurse"})
	ben := a.createCandidate(owner, map[string]any{"firstName": "Benjamin", "lastName": "Ong", "email": "ben.ong@example.test"})
	const nobody = `,"email":"noemail@northwind.example"`
	e := people(
		`"firstName":"Dana","lastName":"Lim"`+nobody, `"firstName":"Arif","lastName":"Osman"`+nobody,
		`"firstName":"Farah","lastName":"Aziz"`+nobody, `"firstName":"Ravi","lastName":"Kumar"`+nobody,
		`"firstName":"Siti","lastName":"Hajar"`+nobody, `"firstName":"Wei Jie","lastName":"Goh"`+nobody,
		`"firstName":"Kamal","lastName":"Idris"`+nobody,
		`"firstName":"Arif","lastName":"Rahman","email":"family@example.test","mobile":"012-300 0088"`,
		`"firstName":"Ben","lastName":"Ong","email":"Ben.Ong@example.test"`) // a short form of the same name: himself
	e.CandidateFile("8", "80", "Arif CV.pdf", "application/pdf", minimalPDF, `{"attachmentId":80,"fileName":"Arif CV.pdf","type":"Resume"}`)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)

	// The archive says so before: only a possible match, and none of the seven is another's second record.
	seen := map[string]api.JobadderPersonFound{}
	for _, p := range a.archiveList(owner, "").Items {
		seen[p.FullName] = p
		assert.Zero(t, p.AlsoInJobadder, p.FullName)
	}
	assert.Equal(t, api.JobadderMatch{CandidateId: mei.Id, CandidateName: "Mei Tan", By: "email", Possible: true}, given(seen["Arif Rahman"].InHyplug))
	assert.Equal(t, api.JobadderMatch{CandidateId: ben.Id, CandidateName: "Benjamin Ong", By: "email"}, given(seen["Ben Ong"].InHyplug))

	run := a.bringEveryone(tenant.ID, owner)
	assert.Equal(t, [3]int{8, 1, 0}, [3]int{run.Made, run.Joined, run.Refused}, "one candidate each; only Ben joins himself")
	assert.Equal(t, 6, run.ToReview, "Arif with Mei, and five of the six who share the made-up address: more says nothing new")
	a.bringAllAgrees(tenant.ID, run)
	assert.Equal(t, ben.Id, broughtAs(t, tenant.ID, "9"))

	// Mei keeps what is hers, and her email; Arif is himself, without it.
	arif := broughtAs(t, tenant.ID, "8")
	now := a.candidate(owner, arif)
	assert.Equal(t, "Arif Rahman", now.FullName)
	assert.True(t, now.Email.IsNull(), "one candidate per email")
	assert.Equal(t, "+60123000088", given(now.Phone))
	still := a.candidate(owner, mei.Id)
	assert.Equal(t, [2]string{"Mei Tan", "family@example.test"}, [2]string{still.FullName, string(given(still.Email))})
	assert.True(t, still.Phone.IsNull())
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM document WHERE candidate_id = $1`, mei.Id), "no one else's CV on hers")
	pair, listed := a.duplicatePairs(owner)[pairOf(mei.Id, arif)]
	require.True(t, listed, "on Possible duplicates, side by side")
	assert.Equal(t, []string{"same_email"}, reasonsOf(pair))
	assert.Equal(t, "jobadder", given(pair.Via))
	assert.Equal(t, []map[string]any{{"otherId": mei.Id, "reason": "same_email", "via": "jobadder"}}, auditChanges(t, arif, "candidate.duplicate_flagged"), "ids only")
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1 AND email = 'noemail@northwind.example'`, tenant.ID))
}

// The same LinkedIn profile with a clearly different name is two people too,
// and the same phone (1.205.0) still is.
func TestPeopleWhoShareAProfileOrAPhoneAreBroughtInAsTwo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(100)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	mei := a.createCandidate(owner, map[string]any{"firstName": "Mei", "lastName": "Tan", "linkedinUrl": "https://www.linkedin.com/in/bluewater-logistics"})
	farah := a.createCandidate(owner, map[string]any{"firstName": "Farah", "lastName": "Aziz", "phone": "012-300 0099"})
	_, err := a.importJobAdder(tenant.ID, people(
		`"firstName":"Arif","lastName":"Rahman","social":{"linkedin":"linkedin.com/in/bluewater-logistics"}`,
		`"firstName":"Dana","lastName":"Lim","mobile":"+60 12-300 0099"`,
		`"firstName":"Farah","lastName":"binti Aziz","phone":"0123000099","employment":{"current":{"position":"Clerk"}}`), false)
	require.NoError(t, err)
	run := a.bringEveryone(tenant.ID, owner)
	assert.Equal(t, [3]int{2, 1, 1}, [3]int{run.Made, run.Joined, run.ToReview}, "Arif and Dana are new, Farah is herself; Dana is on the list to review")
	assert.NotEqual(t, mei.Id, broughtAs(t, tenant.ID, "1"))
	assert.Equal(t, map[string]string{farah.Id: "jobadder"}, reviewPairs(t, broughtAs(t, tenant.ID, "2")))
	assert.Equal(t, farah.Id, broughtAs(t, tenant.ID, "3"))
	pairs := a.duplicatePairs(owner)
	assert.Equal(t, []string{"same_linkedin"}, reasonsOf(pairs[pairOf(mei.Id, broughtAs(t, tenant.ID, "1"))]), "the two with one profile are listed as they are")
}

// Someone JobAdder holds three times, each known by another of their
// details: one candidate, with what any of the records knows.
func TestSomeoneKeptThreeTimesInJobAdderIsOneCandidateWithAllOfTheirDetails(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(100)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, people(
		`"firstName":"Mei","lastName":"Tan","email":"mei.tan@example.test"`,
		`"firstName":"Mei","lastName":"Tan","email":"mei.tan@example.test","phone":"012-300 0012","social":{"linkedin":"https://linkedin.com/in/mei-tan-nurse"},`+
			`"employment":{"current":{"position":"Nurse","employer":"Maju Foods Bhd"}},"address":{"city":"Ipoh"}`,
		`"firstName":"Mei","lastName":"Tan","phone":"012-300 0012"`), false)
	require.NoError(t, err)
	run := a.bringEveryone(tenant.ID, owner)
	assert.Equal(t, [3]int{1, 2, 0}, [3]int{run.Made, run.Joined, run.Refused})
	a.bringAllAgrees(tenant.ID, run)
	mei := broughtAs(t, tenant.ID, "1")
	assert.Equal(t, [2]string{mei, mei}, [2]string{broughtAs(t, tenant.ID, "2"), broughtAs(t, tenant.ID, "3")})
	c := a.candidate(owner, mei)
	assert.Equal(t, "+60123000012", given(c.Phone))
	assert.Equal(t, "https://www.linkedin.com/in/mei-tan-nurse", given(c.LinkedinUrl))
	assert.Equal(t, [3]string{"Nurse", "Maju Foods Bhd", "Ipoh"}, [3]string{given(c.CurrentTitle), given(c.CurrentCompany), given(c.Location)})
}

func TestSomeoneInTheBinIsNotBroughtInBesideThemselves(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(100)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	dana := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana.lim@example.test", "phone": "012-300 0021"})
	arif := a.createCandidate(owner, map[string]any{"firstName": "Arif", "lastName": "Rahman", "phone": "012-300 0022"})
	keep := a.createCandidate(owner, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "mei.tan@example.test", "altEmail": "mei@example.test"})
	twin := a.createCandidate(owner, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "mei.old@example.test"})
	res := a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", owner, map[string]any{"duplicateId": twin.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.bin(owner, map[string]any{"kind": "candidate", "id": dana.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var binned api.BinEntry
	res.JSON(&binned)
	require.Equal(t, http.StatusCreated, a.bin(owner, map[string]any{"kind": "candidate", "id": arif.Id}).Status)
	_, err := a.importJobAdder(tenant.ID, people(
		`"firstName":"Dana","lastName":"Lim","email":"dana.lim@example.test"`,
		`"firstName":"Arif","lastName":"Rahman","mobile":"012-300 0022"`,                                    // by his phone and name
		`"firstName":"Farah","lastName":"Aziz","email":"dana.lim@example.test"`,                             // someone else at that address
		`"firstName":"Kamal","lastName":"Idris","mobile":"012-300 0022"`,                                    // and with that phone
		`"firstName":"Mei","lastName":"Tan","email":"mei.old@example.test","mobile":"012-300 0023"`), false) // merged, not deleted
	require.NoError(t, err)

	run := a.bringEveryone(tenant.ID, owner)
	assert.Equal(t, [2]int{3, 2}, [2]int{run.Made, run.Refused}, "Farah, Kamal and Mei; Dana and Arif were deleted")
	refused := a.refusedBy(owner, run.Id)
	require.Len(t, refused, 2, "listed, with why")
	for i, name := range []string{"Dana Lim", "Arif Rahman"} {
		assert.Equal(t, name, refused[i].FullName)
		assert.Equal(t, "CANDIDATE_IN_BIN", refused[i].Code)
		assert.Contains(t, refused[i].Message, "still in the Bin")
		assert.False(t, refused[i].Failed)
	}
	one := a.request(http.MethodPost, "/v1/jobadder/people/"+archivePerson(t, tenant.ID, "1")+"/bring", owner, nil)
	require.Equal(t, http.StatusConflict, one.Status, "one press says the same: %s", one.Body)
	assert.Equal(t, api.ErrorCodeCANDIDATEINBIN, one.Error().Error.Code)

	// She can be restored (whoever has her email now gives it up first, as
	// always), and is then brought in as herself.
	farah := a.candidate(owner, broughtAs(t, tenant.ID, "3"))
	res = a.request(http.MethodPatch, "/v1/candidates/"+farah.Id, owner, map[string]any{"version": farah.Version, "email": nil})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.request(http.MethodPost, "/v1/bin/"+binned.Id+"/restore", owner, nil)
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	run = a.bringEveryone(tenant.ID, owner)
	assert.Equal(t, [3]int{0, 1, 1}, [3]int{run.Made, run.Joined, run.Refused})
	assert.Equal(t, dana.Id, broughtAs(t, tenant.ID, "1"))
}

// Someone deleted for good may have asked for it: their JobAdder record goes
// with them, whichever way the candidate had come in.
func TestSomeoneDeletedForGoodIsNotBroughtBackFromTheArchive(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(100)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	dana := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana.lim@example.test", "phone": "012-300 0031"})
	twin := a.createCandidate(owner, map[string]any{"firstName": "Mei", "lastName": "Tan", "email": "mei.old@example.test"})
	kept := a.createCandidate(owner, map[string]any{"firstName": "Mei", "lastName": "Tan", "phone": "012-300 0032"})
	export := func() *jobaddertest.Export {
		e := people(
			`"firstName":"Dana","lastName":"Lim","email":"Dana.Lim@example.test"`,
			`"firstName":"Dana Lim","lastName":"Siew Ling","mobile":"0123000031"`,                       // her second record, by phone
			`"firstName":"Arif","lastName":"Rahman","email":"dana.lim@example.test"`,                    // someone else at her address
			`"firstName":"Mei","lastName":"Tan","email":"mei.old@example.test","mobile":"012-300 0032"`, // still here as another candidate
			`"firstName":"Dana","lastName":"Lim"`)                                                       // hers too: her CV gave the email
		e.CandidateFile("1", "90", "Dana CV.pdf", "application/pdf", minimalPDF, `{"attachmentId":90,"fileName":"Dana CV.pdf","type":"Resume"}`)
		return e
	}
	_, err := a.importJobAdder(tenant.ID, export(), false)
	require.NoError(t, err)
	key := adminText(t, `SELECT storage_key FROM jobadder_file WHERE tenant_id = $1`, tenant.ID)
	seedAdmin(t, `INSERT INTO jobadder_cv_fix (tenant_id, person_id, field, kind, reason, cv_value, state)
		VALUES ($1, $2, 'email', 'fix', 'empty', 'Dana.Lim@example.test', 'accepted')`, tenant.ID, archivePerson(t, tenant.ID, "5"))

	for _, id := range []string{dana.Id, twin.Id} { // the duplicate deleted, the other one kept
		require.Equal(t, http.StatusCreated, a.bin(owner, map[string]any{"kind": "candidate", "id": id}).Status)
	}
	purgeNow(t, a, tenant.ID)
	gone := func() string {
		return adminText(t, `SELECT string_agg(jobadder_id, ',' ORDER BY jobadder_id) FROM jobadder_person WHERE tenant_id = $1 AND erased_at IS NOT NULL
			AND record = '{}' AND first_name || last_name || coalesce(email, '') || coalesce(mobile, '') = ''`, tenant.ID)
	}
	assert.Equal(t, "1,2,5", gone(), "all of hers are emptied, no one else's")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM jobadder_file WHERE tenant_id = $1`, tenant.ID))
	_, err = a.deps.Files.Open(key)
	require.Error(t, err, "her file is off the server")
	assert.Equal(t, "3", adminText(t, `SELECT count(*)::text FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.deleted_for_good'
		AND changes = jsonb_build_object('candidateId', $2::text)`, tenant.ID, dana.Id), "audited, ids only")

	_, err = a.importJobAdder(tenant.ID, export(), false) // nor does the import again bring her back
	require.NoError(t, err)
	assert.Equal(t, "1,2,5", gone())
	run := a.bringEveryone(tenant.ID, owner)
	assert.Equal(t, [3]int{1, 1, 0}, [3]int{run.Made, run.Joined, run.Refused}, "Arif is new, Mei is the one kept")
	assert.Equal(t, kept.Id, broughtAs(t, tenant.ID, "4"))
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1 AND last_name IN ('Lim', 'Siew Ling')`, tenant.ID))
}
