package app_test

import (
	"net/http"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// What Bola reads through HyPlug's own API: a refusal comes back as it was
// given, and what goes wrong otherwise is told without any of the answer,
// which may hold somebody's pay.
func TestBolaReadsHyPlugThroughItsOwnAPI(t *testing.T) {
	t.Parallel()
	var asked *http.Request
	answers := map[string]struct {
		status int
		body   string
	}{
		"/v1/offers":            {http.StatusOK, `{"items": [], "pay": "8250"}`},
		"/v1/tasks":             {http.StatusOK, `{"items": "MYR 8250 a month"}`},
		"/v1/contacts":          {http.StatusForbidden, `{"error": {"code": "FORBIDDEN", "message": "Your role does not allow this.", "requestId": "r", "details": {"permission": "contacts:read"}}}`},
		"/v1/jobs":              {http.StatusBadGateway, `<html>8250</html>`},
		"/v1/contacts/counts":   {http.StatusOK, `{"counts": [4, null]}`},
		"/v1/candidates/search": {http.StatusOK, `{"items": [{}, {}]}`},
	}
	door := app.AssistantDoorOn(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = r
		w.WriteHeader(answers[r.URL.Path].status)
		_, _ = w.Write([]byte(answers[r.URL.Path].body))
	}))
	p := authz.NewPrincipal("t", "u", "", "Farah Aziz", api.RoleRecruiter)
	get := func(path string, into any) error {
		return door.Get(t.Context(), p, path, url.Values{"q": {"Goh & Lim"}}, into)
	}

	var offers api.OfferList
	require.NoError(t, get("/v1/offers", &offers))
	assert.Equal(t, http.MethodGet, asked.Method)
	assert.Equal(t, "Goh & Lim", asked.URL.Query().Get("q"))

	refused, ok := apperr.As(get("/v1/contacts", &api.ContactPage{}))
	require.True(t, ok)
	assert.Equal(t, api.ErrorCodeFORBIDDEN, refused.Code)
	assert.Equal(t, "contacts:read", refused.Details["permission"])

	err := get("/v1/tasks", &api.TaskList{})
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "8250")
	assert.Contains(t, err.Error(), "TaskList")
	err = get("/v1/jobs", &api.JobOrderPage{})
	require.Error(t, err)
	assert.Equal(t, "assistant: a look-up was answered 502", err.Error())

	counts, err := door.Counts(t.Context(), p, "/v1/contacts/counts", map[string]any{"filters": []any{}})
	require.NoError(t, err)
	assert.Equal(t, []int{4, 0}, counts)
	assert.Equal(t, http.MethodPost, asked.Method)
	var found api.CandidateSearchPage
	require.NoError(t, door.Search(t.Context(), p, "/v1/candidates/search", api.CandidateSearch{}, &found))
	assert.Len(t, found.Items, 2)
	assert.Equal(t, http.MethodPost, asked.Method)
	asked = nil
	_, err = door.Counts(t.Context(), p, "/v1/contacts", map[string]any{"firstName": "Dana"})
	require.Error(t, err, "it only counts and searches: nothing is ever saved through it")
	require.Error(t, door.Search(t.Context(), p, "/v1/candidates", map[string]any{"firstName": "Dana"}, &found))
	assert.Nil(t, asked)
}

// An API key asks as nobody who can sign in: its question goes to the AI with
// nothing that can be looked up.
func TestAnAPIKeyLooksUpNothing(t *testing.T) {
	t.Parallel()
	c := newClientele(t, assistantOn)
	owner := c.tenant.Users[api.RoleOwner].Token
	res := c.a.request(http.MethodPost, "/v1/api-keys", owner, map[string]any{"name": "Sync", "role": "recruiter"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var key api.ApiKeyCreated
	res.JSON(&key)
	res = c.a.ask(key.Key, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "who are our contacts at northwind?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var answer api.AssistantAnswer
	res.JSON(&answer)
	asked := aiAnswers(t, c.a, aiConnFor(t), answer.Id, done("I cannot see."))
	assert.Nil(t, asked.LookUps)
	assert.Empty(t, section(asked, "What you can look up in HyPlug"))
	assert.Empty(t, lookedUp(asked))
}
