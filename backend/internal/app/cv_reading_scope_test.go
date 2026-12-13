package app_test

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// What is kept about a candidate's CV reading (who set each field and what
// a CV says instead, the AI's answers, the corrections, a re-check's
// reading) is seen, whatever the query, only by those who may see the
// candidate, as everything else about them (review of 1.183.0).
func TestWhatIsKeptOfACVReadingIsSeenOnlyWithItsCandidate(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	c, doc := recordTwoPhonesCorrections(t, a, tenant.Users[api.RoleOwner].Token) // the owner's candidate
	_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO document_recheck (batch_id, document_id, tenant_id) VALUES ('ScopeBatch01', $1, $2)`, doc.Id, tenant.ID)
	require.NoError(t, err)

	counts := func(scope authz.Scope) [4]int {
		t.Helper()
		recruiter := tenant.Users[api.RoleRecruiter]
		p := authz.NewPrincipalWithAccess(tenant.ID, recruiter.ID, "", "", api.RoleRecruiter, authz.PermissionsForRole(api.RoleRecruiter), scope)
		var n [4]int
		require.NoError(t, database.InTx(ctx, testutil.Current.App, p, func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM candidate_field_source WHERE candidate_id = $1),
				(SELECT count(*) FROM document_reading WHERE document_id = $2),
				(SELECT count(*) FROM cv_reading_correction WHERE document_id = $2),
				(SELECT count(*) FROM document_recheck WHERE document_id = $2)`, c.Id, doc.Id).Scan(&n[0], &n[1], &n[2], &n[3])
		}))
		return n
	}
	all := counts(authz.Scope{})
	for i, n := range all {
		assert.Positive(t, n, "table %d: seen by one who sees every candidate", i)
	}
	assert.Equal(t, [4]int{}, counts(authz.Scope{Users: []string{tenant.Users[api.RoleRecruiter].ID}}), "not the owner's candidate")
}
