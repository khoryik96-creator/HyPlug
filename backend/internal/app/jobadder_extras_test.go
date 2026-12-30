package app_test

// What else a JobAdder record says that HyPlug has a place for (1.284.0): its
// Residential Status, IT Skills and Currency drop-downs, the last with the
// salary it belongs to, go onto the candidate. Made-up people only.

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// devi is a made-up developer with every drop-down filled in, and her pay.
const devi = `"firstName":"Devi","lastName":"Menon","email":"devi.menon@example.test",` +
	`"custom":[{"fieldId":3,"name":"IT Skills","type":"List","value":["Java","React js"]},{"fieldId":4,"name":"Currency","type":"List","value":"Singapore Dollar (SGD)"},` +
	`{"fieldId":5,"name":"Residential Status","type":"List","value":"Expat- No Visa Required"}],` +
	`"employment":{"current":{"position":"Developer","salary":{"rate":7654,"ratePer":"Month"}},"ideal":{"salary":{"rateLow":8001,"rateHigh":9002.5,"ratePer":"Month"}}}`

// salaryText is a candidate's salary in a line, as the database's owner sees it.
func salaryText(t *testing.T, candidateID string) string {
	t.Helper()
	return adminText(t, `SELECT coalesce((SELECT concat_ws(' ', current_amount, current_currency, current_period, '/', expected_min, expected_max, expected_currency, expected_period)
		FROM candidate_compensation WHERE candidate_id = $1), 'none')`, candidateID)
}

const deviSalary = "7654.00 SGD month / 8001.00 9002.50 SGD month"

func TestBringInFillsWorkStatusSkillsAndSalaryFromJobAdder(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, people(devi), false)
	require.NoError(t, err)
	b := a.bringIn(owner, archivePerson(t, tenant.ID, "1"))
	require.False(t, b.Joined)

	c := a.candidate(owner, b.CandidateId)
	assert.Equal(t, []string{"Java", "React js"}, c.Skills)
	wa := given(c.WorkAuthorization)
	assert.Equal(t, api.WorkAuthorizationStatus("expat_eligible"), wa.Status)
	assert.Equal(t, api.WorkAuthorizationBasis("other"), given(wa.Basis))
	assert.Equal(t, "JobAdder: Expat, no visa required", given(wa.Note))
	pay := given(c.Compensation)
	assert.Equal(t, [3]string{"7654.00", "SGD", "month"}, [3]string{given(pay.CurrentSalary).Amount, given(pay.CurrentSalary).Currency, string(given(pay.CurrentSalary).Period)})
	assert.Equal(t, [3]string{"8001.00", "9002.50", "SGD"}, [3]string{given(pay.ExpectedSalary).Min, given(given(pay.ExpectedSalary).Max), given(pay.ExpectedSalary).Currency})

	logged := adminText(t, `SELECT string_agg(changes::text, ' ') FROM audit_log WHERE tenant_id = $1`, tenant.ID)
	for _, amount := range []string{"7654", "8001", "9002"} {
		assert.NotContains(t, logged, amount, "a salary is never in the log")
	}
}

// Most salaries in JobAdder name no currency: ringgit for someone in Malaysia
// or with no country, Singapore dollars in Singapore, and none from elsewhere.
func TestASalaryWithNoCurrencyInJobAdderIsInThatOfWhereTheyLive(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	pay := `,"employment":{"current":{"salary":{"rate":7654,"ratePer":"Month"}}}`
	_, err := a.importJobAdder(tenant.ID, people(dana+pay, arif+pay+`,"address":{"country":"Singapore","countryCode":"SG"}`,
		`"firstName":"Som","lastName":"Chai","email":"som@example.test","address":{"country":"Thailand","countryCode":"TH"}`+pay), false)
	require.NoError(t, err)
	for id, want := range map[string]string{"1": "7654.00 MYR month /", "2": "7654.00 SGD month /", "3": "none"} {
		assert.Equal(t, want, salaryText(t, a.bringIn(owner, archivePerson(t, tenant.ID, id)).CandidateId), id)
	}
}

// Someone here already keeps what they have: a status set in HyPlug stays,
// skills are added to theirs, and any salary here, even half of one, is newer.
func TestBringInKeepsTheStatusAndSalaryTheyHaveInHyPlug(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	set := a.createCandidate(owner, map[string]any{"firstName": "Devi", "lastName": "Menon", "email": "devi.menon@example.test",
		"skills": []string{"java", "Golang"}, "workAuthorization": map[string]any{"status": "local"}})
	res := a.request(http.MethodPut, "/v1/candidates/"+set.Id+"/compensation", owner, map[string]any{"expectedVersion": 0,
		"currentSalary": map[string]any{"amount": "10000", "currency": "MYR", "period": "month"}, "expectedSalary": nil})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	bare := a.createCandidate(owner, map[string]any{"firstName": "Arif", "lastName": "Rahman", "email": "arif.r@example.test"})
	arifToo := `"firstName":"Arif","lastName":"Rahman","email":"arif.r@example.test",` + devi[len(`"firstName":"Devi","lastName":"Menon","email":"devi.menon@example.test",`):]
	_, err := a.importJobAdder(tenant.ID, people(devi, arifToo), false)
	require.NoError(t, err)

	joined := a.bringIn(owner, archivePerson(t, tenant.ID, "1"))
	require.Equal(t, set.Id, joined.CandidateId)
	assert.ElementsMatch(t, []string{"currentTitle", "skills"}, joined.Filled)
	c := a.candidate(owner, set.Id)
	assert.Equal(t, []string{"java", "Golang", "React js"}, c.Skills)
	assert.Equal(t, api.WorkAuthorizationStatus("local"), given(c.WorkAuthorization).Status)
	assert.Equal(t, "10000.00 MYR month /", salaryText(t, set.Id))

	joined = a.bringIn(owner, archivePerson(t, tenant.ID, "2"))
	require.Equal(t, bare.Id, joined.CandidateId)
	assert.ElementsMatch(t, []string{"currentTitle", "workAuthorization", "skills", "salary"}, joined.Filled)
	assert.Equal(t, deviSalary, salaryText(t, bare.Id))
}

// Whoever may bring people in but not see salaries brings one in all the same:
// it is there for those who may, and they are told no more than before.
func TestSomeoneWhoMayNotSeeSalariesBringsOneInUnseen(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	perms := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesCompensationRead, api.PermissionCandidatesCompensationUpdate,
		api.PermissionPlacementsFeesRead, api.PermissionPlacementsFeesUpdate)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	_, err := a.importJobAdder(tenant.ID, people(devi), false)
	require.NoError(t, err)
	id := a.bringIn(recruiter, archivePerson(t, tenant.ID, "1")).CandidateId

	assert.Equal(t, deviSalary, salaryText(t, id))
	res := a.request(http.MethodGet, "/v1/candidates/"+id, recruiter, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.NotContains(t, withoutIDsAndTimes(string(res.Body)), "7654")
	assert.Equal(t, tenant.Users[api.RoleRecruiter].ID, adminText(t, `SELECT actor_id FROM audit_log WHERE tenant_id = $1 AND action = 'candidate.compensation_updated'`, tenant.ID))
	assert.Equal(t, "7654.00", given(given(a.candidate(owner, id).Compensation).CurrentSalary).Amount)
}

// asBefore puts a candidate back as Bring into HyPlug left them before 1.284.0.
func asBefore(t *testing.T, candidateID string) {
	t.Helper()
	for _, q := range []string{`UPDATE candidate SET skills = '{}', work_authorization = NULL, work_authorization_basis = NULL, work_authorization_note = NULL WHERE id = $1`,
		`DELETE FROM candidate_compensation WHERE candidate_id = $1`, `UPDATE jobadder_person SET extras_at = NULL WHERE candidate_id = $1`} {
		_, err := testutil.Current.Admin.Exec(context.Background(), q, candidateID)
		require.NoError(t, err, q)
	}
}

// Those brought in before this get theirs with the next import, once: what a
// recruiter changes after that stays as they left it.
func TestPeopleBroughtInBeforeGetTheirsOnceWithTheNextImport(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(devi, dana)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	id := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	nothing := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	assert.Zero(t, a.later(tenant.ID, e), "it came with them")
	asBefore(t, id)
	asBefore(t, nothing)

	dry, err := a.importJobAdder(tenant.ID, e, true)
	require.NoError(t, err)
	assert.Equal(t, jobadder.LaterCounts{People: 1, Filled: 1}, dry.Later)
	assert.Equal(t, "none", salaryText(t, id), "a dry run gives nothing")
	assert.Equal(t, jobadder.LaterCounts{People: 1, Filled: 1}, a.later(tenant.ID, e), "Dana's record says nothing more")
	c := a.candidate(owner, id)
	assert.Equal(t, []string{"Java", "React js"}, c.Skills)
	assert.Equal(t, api.WorkAuthorizationStatus("expat_eligible"), given(c.WorkAuthorization).Status)
	assert.Equal(t, deviSalary, salaryText(t, id))

	res := a.request(http.MethodPatch, "/v1/candidates/"+id, owner, map[string]any{"version": c.Version, "skills": []string{"Golang"}, "workAuthorization": nil})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Zero(t, a.later(tenant.ID, e))
	c = a.candidate(owner, id)
	assert.Equal(t, []string{"Golang"}, c.Skills)
	assert.True(t, c.WorkAuthorization.IsNull())
}

// While a merge into them can be undone nothing is filled in, or the undo would
// be refused as changed since; it comes once the merge is over with.
func TestAMergeThatCanBeUndoneIsNotFilledInOver(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(devi)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	id := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	asBefore(t, id)
	other := a.createCandidate(owner, map[string]any{"firstName": "Devi", "lastName": "M", "skills": []string{"Golang"}})
	merge := a.mergeAway(owner, id, other.Id)

	assert.Zero(t, a.later(tenant.ID, e))
	assert.Equal(t, []string{"Golang"}, a.candidate(owner, id).Skills)
	a.undone(owner, merge)
	assert.Equal(t, jobadder.LaterCounts{People: 1, Filled: 1}, a.later(tenant.ID, e))
	assert.Equal(t, []string{"Java", "React js"}, a.candidate(owner, id).Skills)
}

// Their other JobAdder record adds what the first lacks.
func TestBringInTakesWhatTheFirstRecordLacksFromTheirOther(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	first := `"firstName":"Devi","lastName":"Menon","email":"devi.menon@example.test","custom":[{"name":"IT Skills","value":["PHP"]},{"name":"Residential Status","value":"Permanent Resident"}]`
	_, err := a.importJobAdder(tenant.ID, people(first, devi), false)
	require.NoError(t, err)
	b := a.bringIn(owner, archivePerson(t, tenant.ID, "1"))
	require.Equal(t, 1, b.AlsoBrought)
	want := func() {
		c := a.candidate(owner, b.CandidateId)
		assert.Equal(t, []string{"PHP", "Java", "React js"}, c.Skills)
		assert.Equal(t, api.WorkAuthorizationBasis("permanent_resident"), given(given(c.WorkAuthorization).Basis))
		assert.Equal(t, deviSalary, salaryText(t, b.CandidateId))
	}
	want()
	asBefore(t, b.CandidateId)
	assert.Equal(t, jobadder.LaterCounts{People: 1, Filled: 1}, a.later(tenant.ID, people(first, devi)), "one person, both records")
	want()
}
