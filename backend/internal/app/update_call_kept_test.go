package app_test

// An update call that takes the notice period and the salary (1.257.0) is
// kept once, and as an update call everywhere: the list of a candidate's
// calls, the reports, a deleted note, a merge and the audit log.

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// listOfCalls is a candidate's calls as they are answered.
func (a *testApp) listOfCalls(token, candidateID, query string) string {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/candidates/"+candidateID+"/screening-calls"+query, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	return string(res.Body)
}

func (a *testApp) callsOf(token, candidateID, query string) []api.ScreeningCallSummary {
	a.t.Helper()
	var out api.ScreeningCallList
	a.request(http.MethodGet, "/v1/candidates/"+candidateID+"/screening-calls"+query, token, nil).JSON(&out)
	return out.Items
}

func TestAnUpdateCallSentAgainIsKeptOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	dana := a.screened(token, "Dana")
	version := dana.Compensation.MustGet().Version
	call := func(changed map[string]any) map[string]any {
		body := map[string]any{"version": dana.Version, "transcript": "Hello Dana", "saveKey": oneCall,
			"noticePeriod": map[string]any{"value": 2, "unit": "month"}, "compensation": pay(version, monthlyPay("9871"), nil)}
		for k, v := range changed {
			if body[k] = v; v == nil {
				delete(body, k)
			}
		}
		return body
	}
	send := func(changed map[string]any) *response {
		return a.sendCall(token, dana.Id, "update_call", call(changed))
	}

	var first api.ScreeningCallResult
	for _, res := range atOnce(func() *response { return send(nil) }) {
		out := a.keptCall(res)
		if first.Call.Id == "" {
			first = out
		}
		assert.Equal(t, first, out, "each is answered as the first was")
	}
	assert.True(t, first.SalaryApplied)
	// Brought back after a reload, over the candidate as the first save left them: nothing changed on it, and still that call.
	assert.Equal(t, first, a.keptCall(send(map[string]any{"version": first.Candidate.Version, "noticePeriod": nil, "compensation": nil})))
	// Or with a part as the profile has it now.
	now := pay(version+1, monthlyPay("9871"), hopedPay("11243"))
	assert.Equal(t, first, a.keptCall(send(map[string]any{"compensation": now})))

	otherNotes := pay(version, monthlyPay("9871"), nil)
	otherNotes["salaryNotes"] = "Bonus due in March"
	for name, changed := range map[string]map[string]any{
		"its words":           {"notes": "Can start in April"},
		"the notice period":   {"noticePeriod": map[string]any{"value": 3, "unit": "month"}},
		"the current salary":  {"compensation": pay(version, monthlyPay("9900"), nil)},
		"the expected salary": {"compensation": pay(version, monthlyPay("9871"), hopedPay("12391"))},
		"the salary notes":    {"compensation": otherNotes},
	} {
		res := send(changed)
		require.Equal(t, http.StatusConflict, res.Status, "%s: %s", name, res.Body)
		assert.Equal(t, api.ErrorCodeCALLSAVEDALREADY, res.Error().Error.Code, name)
	}
	res := a.sendCall(token, dana.Id, "screening", call(nil))
	assert.Equal(t, api.ErrorCodeCALLSAVEDALREADY, res.Error().Error.Code, "another kind of call")
	assert.Equal(t, first.Candidate, a.candidateNow(token, dana.Id))
	require.Len(t, a.callsOf(token, dana.Id, "?includeUpdateCalls=true"), 2)
	assert.Len(t, a.candidateNotes(token, dana.Id).Items, 3, "the screening call's note, and this call's with its recording")

	// One that changed no salary, and one whose salary a later call kept from the profile, are known by it too.
	words := map[string]any{"version": 1, "notes": "Still interested", "saveKey": "a-second-call-0001", "compensation": pay(1, monthlyPay("9871"), nil)}
	kept := a.keptCall(a.sendCall(token, dana.Id, "update_call", words))
	assert.Equal(t, kept, a.keptCall(a.sendCall(token, dana.Id, "update_call", words)))
	assert.True(t, kept.SalaryApplied)
	older := map[string]any{"version": 1, "saveKey": "a-third-call-00001", "calledOn": time.Now().UTC().AddDate(0, 0, -3).Format(time.DateOnly), "compensation": pay(1, monthlyPay("9001"), nil)}
	kept = a.keptCall(a.sendCall(token, dana.Id, "update_call", older))
	assert.False(t, kept.SalaryApplied)
	assert.Equal(t, kept, a.keptCall(a.sendCall(token, dana.Id, "update_call", older)))

	// Kept as a note alone by a page from before, and sent here by a newer one: not a second time.
	asNote := map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "update_call", "body": "Still interested", "saveKey": "a-fourth-call-0001"}
	require.Equal(t, http.StatusCreated, a.request(http.MethodPost, "/v1/notes", token, asNote).Status)
	res = a.sendCall(token, dana.Id, "update_call", map[string]any{"version": 1, "notes": "Still interested", "saveKey": "a-fourth-call-0001"})
	assert.Equal(t, api.ErrorCodeCALLSAVEDALREADY, res.Error().Error.Code)
}

// The candidate's calls: screening calls alone unless the update calls are
// asked for, each with the salary given on it for roles that see salaries.
func TestUpdateCallsAreListedOnlyWhenAskedFor(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sameSalaryDay()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleViewer)
	owner, recruiter, viewer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleViewer].Token
	dana := a.screened(recruiter.Token, "Dana")
	made := a.keptCall(a.sendCall(recruiter.Token, dana.Id, "update_call", map[string]any{"version": dana.Version,
		"compensation": pay(dana.Compensation.MustGet().Version, nil, hopedPay("12391"))}))
	assert.Equal(t, 1, a.seen(owner, recruiter.ID)["candidate:"+dana.Id].Count, "its answer shows the current salary, not typed in on it")

	kinds := func(calls []api.ScreeningCallSummary) (out []api.CandidateCallKind) {
		for _, c := range calls {
			out = append(out, c.Kind)
		}
		return out
	}
	assert.Equal(t, []api.CandidateCallKind{"screening"}, kinds(a.callsOf(recruiter.Token, dana.Id, "")))
	both := a.callsOf(recruiter.Token, dana.Id, "?includeUpdateCalls=true")
	require.Equal(t, []api.CandidateCallKind{"update_call", "screening"}, kinds(both), "latest first")
	require.Equal(t, made.Call, both[0], "with the salary given on it")
	assert.Equal(t, made.NoteId.MustGet(), both[0].NoteId.MustGet())
	assert.Equal(t, 2, a.seen(owner, recruiter.ID)["screening:"+dana.Id].Count, "each list is counted once")

	seen := a.listOfCalls(viewer, dana.Id, "?includeUpdateCalls=true")
	assert.Contains(t, seen, `"update_call"`)
	assert.NotContains(t, seen, "salarySnapshot")
	assertNoAmount(t, seen, "12,391")
}

// Reports count an update call once, as an update call, for whoever made it
// on the day it was; with its note deleted, no more.
func TestReportsCountAnUpdateCallOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleAdmin)
	owner, recruiter, colleague := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	yesterday := time.Now().UTC().AddDate(0, 0, -1).Format(time.DateOnly)
	mine := a.keptCall(a.sendCall(recruiter.Token, dana.Id, "update_call", map[string]any{"version": dana.Version, "transcript": "Hello Dana",
		"noticePeriod": map[string]any{"value": 2, "unit": "month"}, "compensation": pay(0, monthlyPay("9137"), nil)}))
	theirs := a.keptCall(a.sendCall(recruiter.Token, dana.Id, "update_call", map[string]any{"version": 1, "notes": "Still interested", "calledBy": colleague.ID, "calledOn": yesterday}))
	res := a.request(http.MethodPost, "/v1/notes", recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "update_call", "body": "A note alone"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	days := "from=" + time.Now().UTC().AddDate(0, 0, -3).Format(time.DateOnly) + "&to=" + time.Now().UTC().AddDate(0, 0, 1).Format(time.DateOnly)
	calls := func(userID string) (int, []api.ActivityItem) {
		t.Helper()
		row := rowOf(t, a.activity(owner, "?"+days), userID)
		items := a.activityItems(owner, "?activity=calls&userId="+userID+"&"+days).Items
		assert.Len(t, items, row.Done.Calls, "the list is the number")
		return row.Done.Calls, items
	}
	n, items := calls(recruiter.ID)
	assert.Equal(t, 2, n, "the call with its note and its recording is one, the note alone another")
	for _, it := range items {
		assert.Equal(t, "update_call", it.Kind.MustGet(), "never a screening call")
		assert.False(t, it.DayOnly, "made and logged the same day: with its time")
		assert.WithinDuration(t, time.Now(), it.At, time.Minute)
	}
	n, items = calls(colleague.ID)
	require.Equal(t, 1, n, "for whoever made the call, not who logged it")
	assert.Equal(t, "update_call", items[0].Kind.MustGet())
	assert.True(t, items[0].DayOnly)
	assert.Equal(t, yesterday, items[0].At.UTC().Format(time.DateOnly))
	perf := a.performance(owner, "?grain=month&"+days)
	total := 0
	for _, r := range perf.Rows {
		total += r.Calls
	}
	assert.Equal(t, 3, total, "the performance report too")

	for _, call := range []api.ScreeningCallResult{mine, theirs} {
		require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+call.NoteId.MustGet(), recruiter.Token, nil).Status)
	}
	n, _ = calls(recruiter.ID)
	assert.Equal(t, 1, n)
	n, _ = calls(colleague.ID)
	assert.Zero(t, n)
	assert.Empty(t, a.callsOf(owner, dana.Id, "?includeUpdateCalls=true"), "nor among the candidate's calls")
	now := a.candidateNow(recruiter.Token, dana.Id)
	assert.Equal(t, mine.Candidate.Compensation, now.Compensation, "what it set on the profile stays")
	assert.Equal(t, 2, now.NoticePeriod.MustGet().Value)
	assert.Equal(t, 2, countRows(t, `SELECT count(*) FROM audit_log WHERE entity_id = $1 AND action = 'candidate.update_call_removed'`, dana.Id))
	assert.Zero(t, countRows(t, `SELECT count(*) FROM audit_log WHERE entity_id = $1 AND action = 'candidate.screening_call_removed'`, dana.Id))
}

// The duplicate's update call moves with a merge, its salary too, and goes
// back with an undo.
func TestAMergeMovesAnUpdateCallAndAnUndoMovesItBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleAdmin).Users[api.RoleAdmin].Token
	keep := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	dup := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "L."})
	call := a.keptCall(a.sendCall(token, dup.Id, "update_call", map[string]any{"version": dup.Version, "compensation": pay(0, monthlyPay("9137"), nil)})).Call
	merge := func() {
		t.Helper()
		res := a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", token, map[string]any{"duplicateId": dup.Id, "version": a.candidateNow(token, keep.Id).Version})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	merge()
	assert.Empty(t, a.callsOf(token, keep.Id, ""), "an update call still")
	assert.Equal(t, []api.ScreeningCallSummary{call}, a.callsOf(token, keep.Id, "?includeUpdateCalls=true"))
	assert.Equal(t, "9137.00", a.candidateNow(token, keep.Id).Compensation.MustGet().CurrentSalary.MustGet().Amount)
	// A later call's salary still follows the dates, the moved call's among them.
	early := a.keptCall(a.sendCall(token, keep.Id, "screening", map[string]any{"version": a.candidateNow(token, keep.Id).Version,
		"calledOn": time.Now().UTC().AddDate(0, 0, -3).Format(time.DateOnly), "notes": "Keen", "compensation": pay(1, monthlyPay("8011"), nil)}))
	assert.False(t, early.SalaryApplied)

	res := a.undoMerge(token, a.merges(token, keep.Id)[0].Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, []api.ScreeningCallSummary{call}, a.callsOf(token, dup.Id, "?includeUpdateCalls=true"))
	assert.Len(t, a.callsOf(token, keep.Id, "?includeUpdateCalls=true"), 1, "the kept candidate's own call stays")

	merge()
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+call.NoteId.MustGet(), token, nil).Status)
	assert.Equal(t, http.StatusConflict, a.undoMerge(token, a.merges(token, keep.Id)[0].Id).Status, "refused once the call's note was deleted since")
}

// No amount given on a call is in an audit entry or in its note.
func TestAnUpdateCallsSalaryStaysOutOfTheAuditLogAndItsNote(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	dana := a.screened(token, "Dana")
	version := dana.Compensation.MustGet().Version
	salary := pay(version, monthlyPay("9871"), hopedPay("12391"))
	salary["salaryNotes"] = "Counter-offer of 14207 expected"
	changed := a.keptCall(a.sendCall(token, dana.Id, "update_call", map[string]any{"version": dana.Version, "saveKey": oneCall, "compensation": salary}))
	older := a.keptCall(a.sendCall(token, dana.Id, "update_call", map[string]any{"version": dana.Version, "calledOn": time.Now().UTC().AddDate(0, 0, -3).Format(time.DateOnly),
		"noticePeriod": map[string]any{"value": 2, "unit": "month"}, "compensation": pay(1, monthlyPay("8011"), nil)}))
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+older.NoteId.MustGet(), token, nil).Status)

	ctx := context.Background()
	var all string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT string_agg(action || ' ' || changes::text, E'\n') FROM audit_log WHERE entity_id = $1`, dana.Id).Scan(&all))
	note := a.noteOf(token, dana.Id, changed).Body
	for _, amount := range []string{"9,137", "11,243", "9,871", "12,391", "14,207", "8,011"} {
		assertNoAmount(t, all, amount)
		assertNoAmount(t, note, amount)
	}
	rows, err := testutil.Current.Admin.Query(ctx, `SELECT concat_ws(' ', 'salary', changes->>'salary', 'older', changes->>'salarySentButOlder', 'notice', changes->>'noticePeriod', 'note', changes->>'note')
		FROM audit_log WHERE entity_id = $1 AND action = 'candidate.update_call_recorded' ORDER BY id`, dana.Id)
	require.NoError(t, err)
	said, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(t, err)
	assert.Equal(t, []string{"salary true older false notice false note true", "salary false older true notice true note true"}, said, "what was recorded, by name")
	assert.Equal(t, 1, countRows(t, `SELECT count(*) FROM audit_log WHERE entity_id = $1 AND action = 'candidate.screened'`, dana.Id), "the screening call alone")
}

// The update call form's own section on notice goes, as the notice period has
// its buttons there: hidden for a company that saved its own list, unless it
// gave the section another name; gone from the list of one that never did.
func TestTheUpdateHidesTheUpdateCallsNoticeSection(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	section := func(token, list string) *api.FieldOption {
		t.Helper()
		var fields api.FieldSettings
		a.request(http.MethodGet, "/v1/settings/fields", token, nil).JSON(&fields)
		for _, l := range fields.Lists {
			for _, o := range l.Options {
				if string(l.Name) == list && o.Key == "availability" {
					return &o
				}
			}
		}
		return nil
	}
	saved := func(list, label string) (tenantID, token string) {
		t.Helper()
		tenant := testutil.Current.NewTenant(t, api.RoleOwner)
		token = tenant.Users[api.RoleOwner].Token
		res := a.request(http.MethodPut, "/v1/settings/fields/lists/"+list, token, map[string]any{"options": []map[string]any{
			{"key": "interest", "label": "Interest and motivation", "hidden": false}, {"key": "availability", "label": label, "hidden": false}}})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		return tenant.ID, token
	}
	asWas, ownToken := saved("candidate_update_call", "Availability and notice")
	renamed, renamedToken := saved("candidate_update_call", "Availability, notice and leave")
	elsewhere, elsewhereToken := saved("candidate_internal_interview", "Availability and notice")
	never := testutil.Current.NewTenant(t, api.RoleOwner).Users[api.RoleOwner].Token

	ctx := context.Background()
	statement := migrationStatement(t, "00349_update_call_salary.sql", "UPDATE field_option")
	tag, err := testutil.Current.Admin.Exec(ctx, statement+" AND tenant_id IN ('"+asWas+"', '"+renamed+"', '"+elsewhere+"')")
	require.NoError(t, err)
	assert.EqualValues(t, 1, tag.RowsAffected())

	got := section(ownToken, "candidate_update_call")
	require.NotNil(t, got, "kept, hidden: notes written with it still name it")
	assert.True(t, got.Hidden)
	assert.Equal(t, "Availability and notice", got.Label)
	assert.False(t, section(renamedToken, "candidate_update_call").Hidden, "renamed: the company's own")
	assert.False(t, section(elsewhereToken, "candidate_internal_interview").Hidden, "another call's")
	assert.Nil(t, section(never, "candidate_update_call"), "never saved: the built-in list, without it")
}
