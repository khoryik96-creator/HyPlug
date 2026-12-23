package app_test

// An update call with a candidate takes the notice period and the salary as a
// screening call does (1.257.0), and only what was said on it: each part on
// its own, and a part left empty leaves the profile as it is.

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) sendCall(token, candidateID, kind string, body map[string]any) *response {
	a.t.Helper()
	sent := map[string]any{"kind": kind}
	for k, v := range body {
		sent[k] = v
	}
	return a.request(http.MethodPost, "/v1/candidates/"+candidateID+"/screening-calls", token, sent)
}

func (a *testApp) keptCall(res *response) api.ScreeningCallResult {
	a.t.Helper()
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.ScreeningCallResult
	res.JSON(&out)
	return out
}

// monthlyPay is a current salary per month; hopedPay an expected one.
func monthlyPay(amount string) map[string]any {
	return map[string]any{"amount": amount, "currency": "MYR", "period": "month"}
}

func hopedPay(from string) map[string]any {
	return map[string]any{"min": from, "currency": "MYR", "period": "month"}
}

// pay is a call's salary; a part that is nil was not said.
func pay(version int, current, expected map[string]any) map[string]any {
	out := map[string]any{"expectedVersion": version, "currentSalary": nil, "expectedSalary": nil}
	if current != nil {
		out["currentSalary"] = current
	}
	if expected != nil {
		out["expectedSalary"] = expected
	}
	return out
}

// screened is a candidate after a screening call: a month's notice, RM 9,137
// now (with how it is made up), RM 11,243 expected, and salary notes.
func (a *testApp) screened(token, firstName string) api.Candidate {
	a.t.Helper()
	c := a.createCandidate(token, map[string]any{"firstName": firstName, "lastName": "Lim"})
	salary := pay(0, monthlyPay("9137"), hopedPay("11243"))
	salary["currentSalary"].(map[string]any)["description"] = "8637 basic, 500 allowance"
	salary["salaryNotes"] = "13th month paid"
	return a.keptCall(a.sendCall(token, c.Id, "screening", map[string]any{"version": c.Version, "notes": "RFL: no growth",
		"noticePeriod": map[string]any{"value": 1, "unit": "month"}, "compensation": salary})).Candidate
}

func (a *testApp) noteOf(token, candidateID string, call api.ScreeningCallResult) api.Note {
	a.t.Helper()
	for _, n := range a.candidateNotes(token, candidateID).Items {
		if n.Id == call.NoteId.MustGet() {
			return n
		}
	}
	a.t.Fatalf("no note %s", call.NoteId.MustGet())
	return api.Note{}
}

func TestAnUpdateCallChangesOnlyWhatWasSaidOnIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	twoMonths := map[string]any{"value": 2, "unit": "month"}

	t.Run("the notice period alone", func(t *testing.T) {
		dana := a.screened(token, "Dana")
		out := a.keptCall(a.sendCall(token, dana.Id, "update_call", map[string]any{"version": dana.Version, "noticePeriod": twoMonths}))
		assert.Equal(t, 2, out.Candidate.NoticePeriod.MustGet().Value)
		assert.Equal(t, dana.Version+1, out.Candidate.Version)
		assert.Equal(t, dana.Compensation, out.Candidate.Compensation, "the salary, its notes and its version as they were")
		assert.Equal(t, api.CandidateCallKindUpdateCall, out.Call.Kind)
		assert.False(t, out.Call.SalaryRecorded)
		assert.Nil(t, out.Call.SalarySnapshot, "no salary was said on it")
		n := a.noteOf(token, dana.Id, out)
		assert.Equal(t, api.NoteKindUpdateCall, n.Kind)
		assert.Equal(t, "Updated on the call: notice period.", n.Body, "no words: what it updated, never a value")
	})

	t.Run("the expected salary alone", func(t *testing.T) {
		dana := a.screened(token, "Dana")
		before := dana.Compensation.MustGet()
		out := a.keptCall(a.sendCall(token, dana.Id, "update_call", map[string]any{"version": dana.Version, "notes": "Next steps: call on Monday",
			"compensation": pay(before.Version, nil, hopedPay("12391"))}))
		after := out.Candidate.Compensation.MustGet()
		assert.Equal(t, "12391.00", after.ExpectedSalary.MustGet().Min)
		assert.Equal(t, before.CurrentSalary, after.CurrentSalary, "the current salary, with how it is made up, as it was")
		assert.Equal(t, before.SalaryNotes, after.SalaryNotes)
		assert.Equal(t, dana.Version, out.Candidate.Version, "the profile itself is not touched")
		assert.Equal(t, dana.NoticePeriod, out.Candidate.NoticePeriod)
		assert.True(t, out.SalaryApplied)
		require.NotNil(t, out.Call.SalarySnapshot)
		assert.Equal(t, "12391.00", out.Call.SalarySnapshot.ExpectedSalary.MustGet().Min)
		assert.True(t, out.Call.SalarySnapshot.CurrentSalary.IsNull(), "only what was said on the call is the call's")
		assert.True(t, out.Call.SalarySnapshot.SalaryNotes.IsNull())
		assert.Equal(t, "Next steps: call on Monday", a.noteOf(token, dana.Id, out).Body)
	})

	t.Run("both, and the salary notes", func(t *testing.T) {
		dana := a.screened(token, "Dana")
		salary := pay(dana.Compensation.MustGet().Version, monthlyPay("9871"), nil)
		salary["salaryNotes"] = "Bonus due in March"
		out := a.keptCall(a.sendCall(token, dana.Id, "update_call", map[string]any{"version": dana.Version, "noticePeriod": twoMonths, "compensation": salary,
			"outcome": "interested"}))
		after := out.Candidate.Compensation.MustGet()
		assert.Equal(t, "9871.00", after.CurrentSalary.MustGet().Amount)
		assert.Nil(t, after.CurrentSalary.MustGet().Description, "how the old figure was made up does not explain the new one")
		assert.Equal(t, "11243.00", after.ExpectedSalary.MustGet().Min)
		assert.Equal(t, "Bonus due in March", after.SalaryNotes.MustGet())
		assert.Equal(t, 2, out.Candidate.NoticePeriod.MustGet().Value)
		n := a.noteOf(token, dana.Id, out)
		assert.Equal(t, "Updated on the call: notice period, salary.", n.Body)
		assert.Equal(t, api.CallOutcomeInterested, *n.Outcome, "how the call ended is kept on that note")
	})

	t.Run("the first salary a candidate has", func(t *testing.T) {
		arif := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
		out := a.keptCall(a.sendCall(token, arif.Id, "update_call", map[string]any{"version": arif.Version, "compensation": pay(0, nil, hopedPay("7219"))}))
		after := out.Candidate.Compensation.MustGet()
		assert.Equal(t, "7219.00", after.ExpectedSalary.MustGet().Min)
		assert.True(t, after.CurrentSalary.IsNull())
	})

	t.Run("nothing", func(t *testing.T) {
		dana := a.screened(token, "Dana")
		same := func(out api.ScreeningCallResult, what string) {
			t.Helper()
			assert.Equal(t, dana, out.Candidate, what)
			assert.Equal(t, dana, a.candidateNow(token, dana.Id), what)
			assert.False(t, out.Call.SalaryRecorded, what)
			assert.Nil(t, out.Call.SalarySnapshot, what)
		}
		// An old version is no matter where nothing changes.
		words := a.keptCall(a.sendCall(token, dana.Id, "update_call", map[string]any{"version": 1, "notes": "Still interested"}))
		same(words, "only words")
		empty := pay(1, nil, nil)
		empty["salaryNotes"] = "  "
		same(a.keptCall(a.sendCall(token, dana.Id, "update_call", map[string]any{"version": 1, "notes": "Still interested", "noticePeriod": nil, "compensation": empty})),
			"parts emptied on the call")
		asIs := pay(99, monthlyPay("9137"), hopedPay("11243"))
		asIs["salaryNotes"] = "13th month paid"
		out := a.keptCall(a.sendCall(token, dana.Id, "update_call", map[string]any{"version": 1, "noticePeriod": map[string]any{"value": 1, "unit": "month"}, "compensation": asIs}))
		same(out, "sent as they are")
		assert.True(t, out.SalaryApplied, "the profile has it: no later call kept its own")
		assert.Equal(t, "Still the same on the call: notice period, salary.", a.noteOf(token, dana.Id, out).Body)

		for name, body := range map[string]map[string]any{
			"nothing said":           {"version": dana.Version},
			"only emptied parts":     {"version": dana.Version, "noticePeriod": nil, "compensation": pay(1, nil, nil)},
			"only how it ended":      {"version": dana.Version, "outcome": "no_answer"},
			"only spaces for a note": {"version": dana.Version, "notes": "  "},
		} {
			assert.Equal(t, []string{"notes"}, fieldNames(t, a.sendCall(token, dana.Id, "update_call", body).Error()), name)
		}
		assert.Len(t, a.candidateNotes(token, dana.Id).Items, 4, "nothing of a refused call is kept")
		recorded := a.keptCall(a.sendCall(token, dana.Id, "update_call", map[string]any{"version": 1, "transcript": "Hello Dana"}))
		same(recorded, "only the whole call, recorded")
		assert.Equal(t, "Update call: the whole call is kept as a sensitive note.", a.noteOf(token, dana.Id, recorded).Body)
		assert.False(t, recorded.TranscriptNoteId.IsNull())
	})

	t.Run("nothing, over a profile kept before today's rules", func(t *testing.T) {
		for column, value := range map[string]string{"skills": `ARRAY[repeat('x', 61)]`, "phone": `'+6012100'`, "first_name": `'DANA'`} {
			dana := a.screened(token, "Dana")
			_, err := testutil.Current.Admin.Exec(context.Background(), "UPDATE candidate SET "+column+" = "+value+" WHERE id = $1", dana.Id)
			require.NoError(t, err)
			stored := a.candidateNow(token, dana.Id)
			words := map[string]any{"version": dana.Version, "notes": "Still interested", "saveKey": oneCall + "-" + strings.ReplaceAll(column, "_", "-")}
			out := a.keptCall(a.sendCall(token, dana.Id, "update_call", words))
			assert.Equal(t, stored, out.Candidate, "%s: neither refused nor tidied", column)
			assert.Equal(t, out, a.keptCall(a.sendCall(token, dana.Id, "update_call", words)), "%s: sent again, the same call", column)
		}
	})

	t.Run("the salary changed by someone else meanwhile", func(t *testing.T) {
		dana := a.screened(token, "Dana")
		res := a.sendCall(token, dana.Id, "update_call", map[string]any{"version": dana.Version, "noticePeriod": twoMonths, "compensation": pay(7, nil, hopedPay("12391"))})
		assert.Equal(t, api.ErrorCodeCONFLICTSTALEVERSION, res.Error().Error.Code)
		assert.Equal(t, dana, a.candidateNow(token, dana.Id), "all of a call or nothing")
	})

	t.Run("a screening call still empties what is emptied on it", func(t *testing.T) {
		dana := a.screened(token, "Dana")
		salary := pay(dana.Compensation.MustGet().Version, nil, hopedPay("12391"))
		salary["salaryNotes"] = nil
		out := a.keptCall(a.request(http.MethodPost, "/v1/candidates/"+dana.Id+"/screening-calls", token,
			map[string]any{"version": dana.Version, "noticePeriod": nil, "compensation": salary}))
		assert.Equal(t, api.CandidateCallKindScreening, out.Call.Kind, "the kind left out: a screening call")
		assert.True(t, out.Candidate.NoticePeriod.IsNull())
		after := out.Candidate.Compensation.MustGet()
		assert.True(t, after.CurrentSalary.IsNull())
		assert.True(t, after.SalaryNotes.IsNull())
		assert.True(t, out.NoteId.IsNull(), "no notes: no note")
	})

	t.Run("what only a screening call asks is refused", func(t *testing.T) {
		dana := a.screened(token, "Dana")
		res := a.sendCall(token, dana.Id, "update_call", map[string]any{"version": dana.Version, "notes": "Hello", "nationality": "MY", "availability": "passive",
			"source": "linkedin", "workAuthorization": nil})
		assert.Equal(t, []string{"nationality", "workAuthorization", "availability", "source"}, fieldNames(t, res.Error()))
	})
}

// The salary part needs what it needs on a screening call, the notice period
// the right to change candidates; without that, an update call is a note.
func TestWhoMayUpdateTheProfileOnAnUpdateCall(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer, api.RoleHiringManager, api.RoleAdmin)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	manager, admin := tenant.Users[api.RoleHiringManager].Token, tenant.Users[api.RoleAdmin]
	dana := a.screened(recruiter, "Dana")
	version := dana.Compensation.MustGet().Version
	salaryToo := map[string]any{"version": dana.Version, "notes": "Hello", "noticePeriod": map[string]any{"value": 3, "unit": "month"}, "compensation": pay(version, nil, hopedPay("12391"))}

	// No candidates.compensation:update (nor :read): the notice period and words, the salary refused with all of it.
	res := a.sendCall(sourcer, dana.Id, "update_call", salaryToo)
	assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	require.Equal(t, dana, a.candidateNow(recruiter, dana.Id), "nothing of it is saved")
	out := a.keptCall(a.sendCall(sourcer, dana.Id, "update_call", map[string]any{"version": dana.Version, "noticePeriod": map[string]any{"value": 2, "unit": "month"}}))
	assert.Equal(t, 2, out.Candidate.NoticePeriod.MustGet().Value)
	assert.False(t, out.Candidate.Compensation.IsSpecified(), "their role sees no salary in the answer")
	assertNoAmount(t, a.listOfCalls(sourcer, dana.Id, "?includeUpdateCalls=true"), "9,137")

	// Seeing salaries is not changing them; and to change them without seeing them is no way to put a part over the rest.
	for name, missing := range map[string][]api.Permission{
		"Sees salaries only":      {api.PermissionCandidatesCompensationUpdate},
		"Changes salaries unseen": {api.PermissionCandidatesCompensationRead, api.PermissionPlacementsFeesRead},
	} {
		role := a.namedRole(owner, name, "admin", withoutPerms(authz.PermissionsForRole(api.RoleAdmin), missing...))
		res = a.request(http.MethodPatch, "/v1/team/"+admin.ID, owner, map[string]any{"namedRoleId": role.Id})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res = a.sendCall(admin.Token, dana.Id, "update_call", map[string]any{"version": 1, "compensation": pay(version, nil, hopedPay("12391"))})
		assert.Equal(t, http.StatusForbidden, res.Status, "%s: %s", name, res.Body)
		assert.Equal(t, dana.Compensation, a.candidateNow(recruiter, dana.Id).Compensation, name)
		words := a.sendCall(admin.Token, dana.Id, "update_call", map[string]any{"version": 1, "notes": "Hello", "compensation": pay(0, nil, nil)})
		assert.Equal(t, http.StatusOK, words.Status, "%s, and says nothing of it: %s", name, words.Body)
	}

	// No candidates:update: not here, but a note as it always was.
	assert.Equal(t, http.StatusForbidden, a.sendCall(manager, dana.Id, "update_call", map[string]any{"version": 1, "notes": "Hello"}).Status)
	res = a.request(http.MethodPost, "/v1/notes", manager, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "update_call", "body": "Still interested"})
	assert.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	// No notes:create: an update call always leaves a note.
	a.setRole(owner, "sourcer", map[string]any{"version": 0, "permissions": withoutPerms(authz.PermissionsForRole(api.RoleSourcer), api.PermissionNotesCreate),
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	res = a.sendCall(sourcer, dana.Id, "update_call", map[string]any{"version": out.Candidate.Version, "noticePeriod": map[string]any{"value": 3, "unit": "month"}})
	assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)

	// A candidate their role may not see is not found.
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	theirs := a.createCandidate(owner, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	res = a.sendCall(recruiter, theirs.Id, "update_call", map[string]any{"version": theirs.Version, "notes": "Hello", "compensation": pay(0, nil, hopedPay("12391"))})
	assert.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)
	assert.Empty(t, a.candidateNotes(owner, theirs.Id).Items)
	assert.False(t, a.candidateNow(owner, theirs.Id).Compensation.IsSpecified() && !a.candidateNow(owner, theirs.Id).Compensation.IsNull())
}

// The salary follows the latest call by its date, whichever kind of call.
func TestTheSalaryFollowsTheLatestCallOfEitherKind(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	day := func(daysAgo int) string { return time.Now().UTC().AddDate(0, 0, -daysAgo).Format(time.DateOnly) }
	c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	call := func(kind string, daysAgo int, body map[string]any) api.ScreeningCallResult {
		t.Helper()
		now := a.candidateNow(token, c.Id)
		sent := map[string]any{"version": now.Version, "calledOn": day(daysAgo)}
		for k, v := range body {
			sent[k] = v
		}
		if comp, err := now.Compensation.Get(); err == nil {
			sent["compensation"].(map[string]any)["expectedVersion"] = comp.Version
		}
		return a.keptCall(a.sendCall(token, c.Id, kind, sent))
	}
	expected := func() string {
		return a.candidateNow(token, c.Id).Compensation.MustGet().ExpectedSalary.MustGet().Min
	}
	require.True(t, call("screening", 10, map[string]any{"notes": "Keen", "compensation": pay(0, monthlyPay("9137"), hopedPay("11243"))}).SalaryApplied)

	// Made before the screening call, logged only now: it is kept with the call, the profile's stays.
	before := call("update_call", 12, map[string]any{"noticePeriod": map[string]any{"value": 2, "unit": "month"}, "compensation": pay(0, nil, hopedPay("10007"))})
	assert.False(t, before.SalaryApplied)
	assert.Equal(t, "11243.00", expected())
	require.NotNil(t, before.Call.SalarySnapshot)
	assert.Equal(t, "10007", before.Call.SalarySnapshot.ExpectedSalary.MustGet().Min)
	body := a.noteOf(token, c.Id, before).Body
	assert.Contains(t, body, "Call on ", "when it was, when that is not today")
	assert.Contains(t, body, "Updated on the call: notice period.\nGiven on the call, but a later call's stays on the profile: salary.")

	// Made after it: it sets the salary, and a screening call dated before it no longer does.
	assert.True(t, call("update_call", 5, map[string]any{"compensation": pay(0, nil, hopedPay("12391"))}).SalaryApplied)
	assert.Equal(t, "12391.00", expected())
	assert.False(t, call("screening", 7, map[string]any{"compensation": pay(0, monthlyPay("9001"), hopedPay("10999"))}).SalaryApplied)
	assert.Equal(t, "12391.00", expected())
	assert.True(t, call("screening", 5, map[string]any{"compensation": pay(0, monthlyPay("9001"), hopedPay("13007"))}).SalaryApplied, "the same day: the one saved last")
	assert.Equal(t, "13007.00", expected())
}
