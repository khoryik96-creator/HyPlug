package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// useOutcomeModel keeps a model that suggests (learned from enough calls,
// better than the baseline) for the whole server until the test ends.
func useOutcomeModel(t *testing.T) {
	t.Helper()
	ctx := context.Background()
	weights := make([]float32, 2*notes.Dimensions)
	weights[0], weights[notes.Dimensions+1] = 1, 1
	_, err := testutil.Current.Admin.Exec(ctx, `SELECT call_outcome_gathered(400, true)`)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `SELECT call_outcome_model_save('all-MiniLM-L6-v2@1110a243',
		ARRAY['interested', 'call_back'], $1::real[], ARRAY[0, 0]::real[], 400, 80, 0.85, 0.5, true)`, weights)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, err := testutil.Current.Admin.Exec(context.Background(), `DELETE FROM call_outcome_model`)
		assert.NoError(t, err)
	})
}

// Suggestions are read by the meaning model on the AI worker's own slot,
// ahead of reading candidates: one person (a script) asking without end
// gets nothing read past SuggestPerMinute, and no job queued for it, while
// a teammate still does. Not parallel: the model is one for the whole server.
func TestOutcomeSuggestionsAreLimitedPerPerson(t *testing.T) {
	a := newTestApp(t)
	useOutcomeModel(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	token, teammate := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token

	for i := range notes.SuggestPerMinute {
		s := a.suggestOutcome(token, "call", "Keen on the finance manager role, send the job description")
		require.Equal(t, api.CallOutcomeSuggestionStatusReading, s.Status, "ask %d", i+1)
		require.NotNil(t, s.Id)
	}
	over := a.suggestOutcome(token, "call", "Keen on the finance manager role, send the job description")
	assert.Equal(t, api.CallOutcomeSuggestionStatusNone, over.Status, "asked too often: nothing read")
	assert.Nil(t, over.Id)
	var queued int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = 'call_outcome.suggest'`, tenant.ID).Scan(&queued))
	assert.Equal(t, notes.SuggestPerMinute, queued, "no job for the one refused")

	assert.Equal(t, api.CallOutcomeSuggestionStatusReading,
		a.suggestOutcome(teammate, "call", "Busy in a meeting, ring again after lunch").Status, "each person has their own limit")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/notes/outcome-suggestions/"+*a.suggestOutcome(teammate, "call",
		"Busy in a meeting, ring again after lunch tomorrow").Id, teammate, nil).Status)
}

// A suggestion is kept an hour, also at a company where no one asks for
// another (asking deletes the company's old ones): the worker's upkeep
// forgets it there too.
func TestOldOutcomeSuggestionsAreForgottenEverywhere(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	add := func(age string) string {
		var id string
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `INSERT INTO call_outcome_suggestion (tenant_id, created_by, status, created_at)
			VALUES ($1, $2, 'none', now() - $3::interval) RETURNING id`, tenant.ID, tenant.Users[api.RoleRecruiter].ID, age).Scan(&id))
		return id
	}
	old, recent := add("2 hours"), add("5 minutes")
	require.NoError(t, a.modules.Notes.ForgetOldSuggestions(ctx))
	var left []string
	rows, err := testutil.Current.Admin.Query(ctx, `SELECT id FROM call_outcome_suggestion WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	for rows.Next() {
		var id string
		require.NoError(t, rows.Scan(&id))
		left = append(left, id)
	}
	require.NoError(t, rows.Err())
	assert.Equal(t, []string{recent}, left, "the one over an hour old (%s) is gone", old)
}
