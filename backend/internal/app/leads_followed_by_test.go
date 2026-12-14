package app_test

import (
	"context"
	"database/sql"
	"net/url"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The lead_followed_by migration (1.196.4) on the leads being followed up
// before it: each is followed up by whoever last marked it contacted or
// following up or sent a follow-up (the audit log), else whoever saved it, while they are a user
// of the company; otherwise by nobody. A lead not being followed up waits
// until someone marks it contacted.
func TestLeadsFollowedUpBeforeAreFollowedByWhoLastContactedThem(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_followed"
	_, err := testutil.Current.Admin.Exec(ctx, "CREATE DATABASE "+name)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})
	u, err := url.Parse(testutil.Current.AdminURL)
	require.NoError(t, err)
	u.Path = "/" + name
	cfg, err := pgx.ParseConfig(u.String())
	require.NoError(t, err)
	sqlDB := stdlib.OpenDB(*cfg)
	defer func() { _ = sqlDB.Close() }()
	migrations, err := goose.NewProvider(goose.DialectPostgres, sqlDB, db.Migrations())
	require.NoError(t, err)
	version := migrationVersion(t, "lead_followed_by")
	_, err = migrations.UpTo(ctx, version-1)
	require.NoError(t, err)

	var tenant, other, aina, ben, stranger string
	require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO tenant (name) VALUES ('Agency') RETURNING id`).Scan(&tenant))
	require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO tenant (name) VALUES ('Another') RETURNING id`).Scan(&other))
	user := func(tenantID, email, name string) string {
		var id string
		require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO app_user (tenant_id, email, name, role) VALUES ($1, $2, $3, 'recruiter') RETURNING id`,
			tenantID, email, name).Scan(&id))
		return id
	}
	aina, ben, stranger = user(tenant, "aina@agency.example", "Aina"), user(tenant, "ben@agency.example", "Ben"), user(other, "sam@another.example", "Sam")
	lead := func(company, status, by string) string {
		var id string
		require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO job_lead (tenant_id, company_name, title, status, created_by)
			VALUES ($1, $2, 'Accountant', $3, $4) RETURNING id`, tenant, company, status, by).Scan(&id))
		return id
	}
	logged := func(leadID, actor, action, changes, ago string) {
		_, err := sqlDB.ExecContext(ctx, `INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, changes, created_at)
			VALUES ($1, $2, $3, 'job_lead', $4, $5::jsonb, now() - $6::interval)`, tenant, actor, action, leadID, changes, ago)
		require.NoError(t, err)
	}
	const contacted = `{"status": {"from": "new", "to": "contacted"}}`
	contactedByBen := lead("Maju Foods", "contacted", aina)
	logged(contactedByBen, ben, "job_lead.updated", contacted, "3 days")
	logged(contactedByBen, aina, "job_lead.updated", `{"notes": {"from": null, "to": "x"}}`, "1 day") // a note is not contacting
	followedUpByAina := lead("Sinar Kapital", "follow_up", ben)
	logged(followedUpByAina, ben, "job_lead.updated", contacted, "9 days")
	logged(followedUpByAina, aina, "job_lead.followed_up", `{"nudges": 1}`, "2 days")
	savedByAina := lead("Kenanga Bank", "contacted", aina)
	logged(savedByAina, "system", "job_lead.updated", contacted, "2 days")
	logged(savedByAina, stranger, "job_lead.updated", contacted, "1 day")
	fromAFeed := lead("Cahaya Retail", "contacted", "system")
	savedBySomeoneGone := lead("Tenaga Jaya", "follow_up", "usr_01jbz6w0m0k8q9x2r3s4t5v6w7")
	notContacted := lead("Bumi Hijau", "new", aina)
	setByBen := lead("Delima Labs", "follow_up", aina) // set to following up by hand
	logged(setByBen, ben, "job_lead.updated", `{"status": {"from": "to_contact", "to": "follow_up"}}`, "1 day")

	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	rows, err := sqlDB.QueryContext(ctx, `SELECT id, followed_by FROM job_lead`)
	require.NoError(t, err)
	defer func() { _ = rows.Close() }()
	followedBy := map[string]sql.NullString{}
	for rows.Next() {
		var id string
		var by sql.NullString
		require.NoError(t, rows.Scan(&id, &by))
		followedBy[id] = by
	}
	require.NoError(t, rows.Err())
	assert.Equal(t, sql.NullString{String: ben, Valid: true}, followedBy[contactedByBen], "who marked it contacted, not who saved it")
	assert.Equal(t, sql.NullString{String: aina, Valid: true}, followedBy[followedUpByAina], "who sent the last follow-up")
	assert.Equal(t, sql.NullString{String: ben, Valid: true}, followedBy[setByBen], "who set it to following up")
	assert.Equal(t, sql.NullString{String: aina, Valid: true}, followedBy[savedByAina], "the system or another company's user: who saved it")
	assert.False(t, followedBy[fromAFeed].Valid, "saved by the system, contacted by nobody known: nobody")
	assert.False(t, followedBy[savedBySomeoneGone].Valid, "someone no longer a user: nobody")
	assert.False(t, followedBy[notContacted].Valid, "not being followed up")
}
