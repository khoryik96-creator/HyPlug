package app_test

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A candidate deleted for good leaves no personal data behind: the audit
// entries about them keep who did what and when, but lose the details, and the
// webhook deliveries that named them are gone. Others' records are untouched.
func TestACandidateDeletedForGoodLeavesNoTrail(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	db := testutil.Current.Admin
	ctx := context.Background()
	t.Cleanup(func() { _, _ = db.Exec(context.Background(), `DELETE FROM job WHERE tenant_id = $1`, tenant.ID) })

	_, srv := newReceiver(t)
	res := a.request(http.MethodPost, "/v1/webhooks", owner, map[string]any{"url": srv.URL + "/hooks", "events": []string{"candidate.created", "candidate.updated"}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	email := "nurul.hidayah." + tenant.ID + "@mail.test"
	gone := a.createCandidate(recruiter, map[string]any{"firstName": "Nurul", "lastName": "Hidayah", "email": email, "phone": "+60123456789"})
	keptEmail := "farid.kamal." + tenant.ID + "@mail.test"
	kept := a.createCandidate(recruiter, map[string]any{"firstName": "Farid", "lastName": "Kamal", "email": keptEmail})
	// Another person with the same name: a name is not theirs alone, so their
	// history must not be erased with someone else's.
	namesake := a.createCandidate(recruiter, map[string]any{"firstName": "Nurul", "lastName": "Hidayah", "email": "n.hidayah." + tenant.ID + "@mail.test"})
	company := a.createCompany(recruiter, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": "Accountant"})
	// A change records the old and new values, so the audit now names them.
	res = a.request(http.MethodPatch, "/v1/candidates/"+gone.Id, recruiter, map[string]any{"version": gone.Version, "phone": "+60198765432"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.request(http.MethodPatch, "/v1/candidates/"+kept.Id, recruiter, map[string]any{"version": kept.Version, "email": "farid.k." + tenant.ID + "@mail.test"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	keptEmail = "farid.k." + tenant.ID + "@mail.test"
	res = a.request(http.MethodPatch, "/v1/candidates/"+namesake.Id, recruiter, map[string]any{"version": namesake.Version, "currentCompany": "Nurul Hidayah Trading"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	app := a.addToJob(recruiter, job.Id, gone.Id)
	a.addToJob(recruiter, job.Id, kept.Id)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	naming := func(table, column, value string) int {
		t.Helper()
		var n int
		require.NoError(t, db.QueryRow(ctx, `SELECT count(*) FROM `+table+` WHERE tenant_id = $1 AND strpos(lower(`+column+`::text), lower($2)) > 0`,
			tenant.ID, value).Scan(&n))
		return n
	}
	require.Positive(t, naming("audit_log", "changes", "+60198765432"), "the audit names them before")
	require.Positive(t, naming("webhook_delivery", "payload", "+60198765432"), "a delivery names them before")
	require.Positive(t, naming("webhook_delivery", "payload", keptEmail))
	var entries int
	require.NoError(t, db.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND entity_id = ANY ($2)`,
		tenant.ID, []string{gone.Id, app.Id}).Scan(&entries))
	require.Positive(t, entries)

	res = a.bin(admin, map[string]any{"kind": "candidate", "id": gone.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	purgeNow(t, a, tenant.ID)

	assert.Zero(t, naming("audit_log", "changes", "+60198765432"), "no audit entry names them")
	assert.Zero(t, naming("audit_log", "changes", "+60123456789"))
	assert.Zero(t, naming("audit_log", "changes", email))
	assert.Zero(t, naming("webhook_delivery", "payload", "+60198765432"), "no delivery names them")
	var erased, total, deleted int
	require.NoError(t, db.QueryRow(ctx, `SELECT count(*) FILTER (WHERE changes = '{"erased": true}'),
		count(*) FILTER (WHERE action <> 'candidate.deleted'), count(*) FILTER (WHERE action = 'candidate.deleted')
		FROM audit_log WHERE tenant_id = $1 AND entity_id = ANY ($2)`, tenant.ID, []string{gone.Id, app.Id}).Scan(&erased, &total, &deleted))
	assert.GreaterOrEqual(t, total, entries, "who did what, and when, is kept")
	assert.Equal(t, total, erased, "but not the details")
	assert.Equal(t, 1, deleted, "and the deletion itself is recorded (who binned them and when)")

	assert.Positive(t, naming("audit_log", "changes", keptEmail), "others' entries are untouched")
	var namesakeErased int
	require.NoError(t, db.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND entity_id = $2 AND changes = '{"erased": true}'`,
		tenant.ID, namesake.Id).Scan(&namesakeErased))
	assert.Zero(t, namesakeErased, "someone with the same name keeps their history")
	assert.Positive(t, naming("audit_log", "changes", "Nurul Hidayah Trading"), "and its details")
	assert.Positive(t, naming("webhook_delivery", "payload", keptEmail), "others' deliveries are kept")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/candidates/"+kept.Id, recruiter, nil).Status)
}

// Only a candidate already in the Bin can have their trail erased, so the app
// can never use it to rewrite the history of someone still on file.
func TestTheTrailOfACandidateOnFileCannotBeErased(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner]
	recruiter := owner.Token
	email := "aminah." + tenant.ID + "@mail.test"
	aminah := a.createCandidate(recruiter, map[string]any{"firstName": "Aminah", "email": "aminah.old." + tenant.ID + "@mail.test"})
	res := a.request(http.MethodPatch, "/v1/candidates/"+aminah.Id, recruiter, map[string]any{"version": aminah.Version, "email": email})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	p := authz.NewPrincipal(tenant.ID, owner.ID, "", "", api.RoleOwner)
	err := database.InTx(context.Background(), a.deps.Pool, p, func(tx pgx.Tx) error {
		_, err := tx.Exec(context.Background(), `SELECT app_erase_candidate_trail($1)`, aminah.Id)
		return err
	})
	var pgErr *pgconn.PgError
	require.True(t, errors.As(err, &pgErr), "%v", err)
	assert.Equal(t, "42501", pgErr.Code)

	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND strpos(changes::text, $2) > 0`, tenant.ID, email).Scan(&n))
	assert.Positive(t, n, "their history is untouched")
}
