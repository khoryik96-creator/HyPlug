package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// More calls in a period than one read takes are not counted in part: the
// reports ask for a shorter period. Calls are read only for the people
// chosen, so one person's report still works.
func TestReportsAskForAShorterPeriodRatherThanCountSomeCalls(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	_, err := testutil.Current.Admin.Exec(context.Background(), `INSERT INTO note (tenant_id, subject_type, subject_id, kind, body, author_id, author_name)
		SELECT $1, 'contact', 'cont_' || n, 'call', 'Spoke about the roles', $2, 'Owner' FROM generate_series(1, 50000) n`, tenant.ID, owner.ID)
	require.NoError(t, err)
	ali := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Ali"})
	res := a.request(http.MethodPost, "/v1/notes", recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": ali.Id, "kind": "update_call", "body": "Still keen"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	for _, path := range []string{"/v1/reports/performance", "/v1/reports/activity", "/v1/reports/activity/items?activity=clientCalls"} {
		res := a.request(http.MethodGet, path, owner.Token, nil)
		assert.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", path, res.Body)
		assert.Contains(t, string(res.Body), "choose a shorter one", path)
	}

	theirs := a.performance(owner.Token, "?user="+recruiter.ID)
	assert.Equal(t, 1, theirs.Total.Calls, "only the recruiter's calls are read")
	mine := a.activity(recruiter.Token, "")
	assert.Equal(t, 1, mine.Rows[0].Done.Calls, "a recruiter's own activity reads only theirs")
}
