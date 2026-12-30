package app_test

import (
	"net/http"
	"sync"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A call is kept once, however often it is sent (1.253.18): its form names it
// (saveKey), so a save whose answer never came, or that was pressed again
// after a reload, is answered with the call kept the first time.

const oneCall = "4f1c8a52-9a70-4b0e-8a4b-0d9d0f6f2b11"

// atOnce sends the same save several times at the same moment.
func atOnce(send func() *response) []*response {
	all := make([]*response, 4)
	var wg sync.WaitGroup
	for i := range all {
		wg.Go(func() { all[i] = send() })
	}
	wg.Wait()
	return all
}

func TestACallNoteSentAgainIsKeptOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	token := tenant.Users[api.RoleRecruiter].Token
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	call := func(changed map[string]any) map[string]any {
		body := map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "update_call", "body": "Call back Monday",
			"transcript": "Hello Dana, can you start in March?", "saveKey": oneCall}
		for k, v := range changed {
			body[k] = v
		}
		return body
	}
	send := func(body map[string]any) *response { return a.request(http.MethodPost, "/v1/notes", token, body) }

	var first api.Note
	for _, res := range atOnce(func() *response { return send(call(nil)) }) {
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var n api.Note
		res.JSON(&n)
		if first.Id == "" {
			first = n
		}
		assert.Equal(t, first.Id, n.Id, "each is answered with the one kept")
	}
	require.Len(t, a.candidateNotes(token, dana.Id).Items, 2, "one note and one full call")

	for name, changed := range map[string]map[string]any{
		"its words":       {"body": "Call back Tuesday"},
		"more recorded":   {"transcript": "Hello Dana, can you start in March? Yes."},
		"made sensitive":  {"sensitive": true},
		"on someone else": {"subjectType": "candidate", "subjectId": a.createCandidate(token, map[string]any{"firstName": "Arif"}).Id},
	} {
		res := send(call(changed))
		require.Equal(t, http.StatusConflict, res.Status, "%s: %s", name, res.Body)
		assert.Equal(t, api.ErrorCodeCALLSAVEDALREADY, res.Error().Error.Code, name)
	}

	// Edited since, or replied to, it is still that call.
	a.mustEdit(token, first, map[string]any{"body": "Call back Monday, after lunch"})
	a.mustReply(tenant.Users[api.RoleAdmin].Token, first.Id, "I will ring her.")
	res := send(call(nil))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var again api.Note
	res.JSON(&again)
	assert.Equal(t, first.Id, again.Id)
	assert.Equal(t, "Call back Monday, after lunch", again.Body)
	require.NotNil(t, again.Replies)
	assert.Equal(t, []string{"Test admin: I will ring her."}, saidIn(*again.Replies))
	assert.Len(t, a.candidateNotes(token, dana.Id).Items, 2)

	// Another call, one with no name, and another person's are their own.
	require.Equal(t, http.StatusCreated, send(call(map[string]any{"saveKey": "a-second-call-0001"})).Status)
	noKey := call(nil)
	delete(noKey, "saveKey")
	require.Equal(t, http.StatusCreated, send(noKey).Status)
	require.Equal(t, http.StatusCreated, a.request(http.MethodPost, "/v1/notes", tenant.Users[api.RoleAdmin].Token, call(nil)).Status)
	assert.Len(t, a.candidateNotes(token, dana.Id).Items, 8)
	assert.Equal(t, http.StatusBadRequest, send(call(map[string]any{"saveKey": "short"})).Status)
}

func TestAScreeningCallSentAgainIsKeptOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	path := "/v1/candidates/" + dana.Id + "/screening-calls"
	salary := func(monthly string) map[string]any {
		return map[string]any{"expectedVersion": 0, "currentSalary": map[string]any{"amount": monthly, "currency": "MYR", "period": "month"},
			"expectedSalary": map[string]any{"min": "9500", "currency": "MYR", "period": "month"}, "salaryNotes": "CS: 13th month"}
	}
	call := func(changed map[string]any) map[string]any {
		body := map[string]any{"version": dana.Version, "notes": "Keen, can start in March", "transcript": "Hello Dana", "nationality": "MY",
			"compensation": salary("9000"), "saveKey": oneCall}
		for k, v := range changed {
			if body[k] = v; v == nil {
				delete(body, k)
			}
		}
		return body
	}
	send := func(body map[string]any) *response { return a.request(http.MethodPost, path, token, body) }
	kept := func(res *response) api.ScreeningCallResult {
		t.Helper()
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var out api.ScreeningCallResult
		res.JSON(&out)
		return out
	}

	var first api.ScreeningCallResult
	for _, res := range atOnce(func() *response { return send(call(nil)) }) {
		out := kept(res)
		if first.Call.Id == "" {
			first = out
		}
		assert.Equal(t, first, out, "each is answered as the first was, the version it was typed over old by now or not")
	}
	assert.True(t, first.SalaryApplied)
	// Brought back after a reload, over the candidate as the first save left them: what it changed is not sent again.
	after := kept(send(call(map[string]any{"version": first.Candidate.Version, "nationality": nil, "compensation": nil})))
	assert.Equal(t, first, after)

	for name, changed := range map[string]map[string]any{
		"its words":       {"notes": "Keen, can start in April"},
		"more recorded":   {"transcript": "Hello Dana, and Arif"},
		"a profile field": {"noticePeriod": map[string]any{"value": 2, "unit": "month"}},
		"the salary":      {"compensation": salary("9100")},
	} {
		res := send(call(changed))
		require.Equal(t, http.StatusConflict, res.Status, "%s: %s", name, res.Body)
		assert.Equal(t, api.ErrorCodeCALLSAVEDALREADY, res.Error().Error.Code, name)
	}

	var calls api.ScreeningCallList
	a.request(http.MethodGet, path, token, nil).JSON(&calls)
	assert.Len(t, calls.Items, 1)
	assert.Len(t, a.candidateNotes(token, dana.Id).Items, 2, "its notes and the full call")

	kept(send(map[string]any{"version": first.Candidate.Version, "notes": "Called again", "saveKey": "a-second-call-0001"}))
	a.request(http.MethodGet, path, token, nil).JSON(&calls)
	assert.Len(t, calls.Items, 2, "another call is its own")
}

func TestAReferenceFileSentAgainIsKeptOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	fields := map[string]string{"refereeName": "Arif Rahman", "saveKey": oneCall}

	first := a.referenceNote(token, dana.Id, "Reference.pdf", minimalPDF, fields)
	again := a.referenceNote(token, dana.Id, "Reference.pdf", minimalPDF, fields)
	assert.Equal(t, first, again, "the same check, with its file")
	assert.Len(t, a.candidateNotes(token, dana.Id).Items, 1)
	assert.Len(t, a.candidateDocs(token, dana.Id, "?references=true"), 1)

	res := a.recordReference(token, dana.Id, "Another.pdf", minimalPDF, fields)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeCALLSAVEDALREADY, res.Error().Error.Code)
	assert.Equal(t, []string{"saveKey"}, fieldNames(t, a.recordReference(token, dana.Id, "Reference.pdf", minimalPDF, map[string]string{"saveKey": "no"}).Error()))
	assert.Len(t, a.candidateDocs(token, dana.Id, "?references=true"), 1)
}
