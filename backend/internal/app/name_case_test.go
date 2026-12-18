package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/personname"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Names are saved in normal capitals (1.224.3): "DANA LIM" is kept as
// "Dana Lim", whoever typed or imported it, for candidates and contacts.
func TestNamesAreSavedInNormalCapitals(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token

	c := a.createCandidate(token, map[string]any{"firstName": "FARAH", "lastName": "D/O AZIZ"})
	assert.Equal(t, "Farah", c.FirstName)
	assert.Equal(t, "D/O Aziz", c.LastName)
	mixed := a.createCandidate(token, map[string]any{"firstName": "Cara", "lastName": "McDONALD O'BRIEN"})
	assert.Equal(t, "McDONALD O'Brien", mixed.LastName, "a word with a small letter is kept as typed")

	company := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	contact := a.createContact(token, map[string]any{"companyId": company.Id, "firstName": "ARIF", "lastName": "A/L RAHMAN"})
	assert.Equal(t, "Arif A/L Rahman", contact.FullName)
}

// The database's app_name_case (migration 00318, which tidied the names
// saved before) follows Go's rule word for word, on the shared examples.
func TestNameCaseInTheDatabaseMatchesGo(t *testing.T) {
	t.Parallel()
	raw, err := os.ReadFile("../platform/personname/testdata/examples.json")
	require.NoError(t, err)
	var ex struct {
		Names [][2]string `json:"names"`
		Parts [][4]string `json:"parts"`
	}
	require.NoError(t, json.Unmarshal(raw, &ex))
	require.NotEmpty(t, ex.Names)
	require.NotEmpty(t, ex.Parts)

	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AppURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close(ctx) })
	for _, n := range ex.Names {
		var got string
		require.NoError(t, conn.QueryRow(ctx, "SELECT app_name_case($1)", n[0]).Scan(&got))
		assert.Equal(t, n[1], got, "app_name_case(%q)", n[0])
		assert.Equal(t, personname.Tidy(n[0]), got, "Go and the database differ on %q", n[0])
	}
	for _, p := range ex.Parts {
		var first, last string
		whole := p[0] + " " + p[1]
		require.NoError(t, conn.QueryRow(ctx, "SELECT app_name_case($1, $3), app_name_case($2, $3)", p[0], p[1], whole).Scan(&first, &last))
		assert.Equal(t, [2]string{p[2], p[3]}, [2]string{first, last}, "app_name_case of %q", whole)
	}
}

// The migration's own statements tidy the names saved before, keep a pair of
// capitals in a name otherwise in normal capitals, and audit each change by
// the system, from and to. Run as the app, scoped to one tenant, they touch
// only that tenant's rows.
func TestNamesSavedBeforeAreTidiedAndAudited(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	token := tenant.Users[api.RoleOwner].Token
	caps := a.createCandidate(token, map[string]any{"firstName": "Farah", "lastName": "Aziz"})
	initials := a.createCandidate(token, map[string]any{"firstName": "CK", "lastName": "Tan"})
	company := a.createCompany(token, map[string]any{"name": "Bluewater Logistics"})
	contact := a.createContact(token, map[string]any{"companyId": company.Id, "firstName": "Arif", "lastName": "Rahman"})

	migration, err := os.ReadFile("../../db/migrations/00318_name_case.sql")
	require.NoError(t, err)
	backfill := string(migration)
	backfill = backfill[strings.Index(backfill, "-- Only rows with a word in capitals"):strings.Index(backfill, "-- +goose Down")]

	ctx := context.Background()
	owner := authz.NewPrincipal(tenant.ID, tenant.Users[api.RoleOwner].ID, "", "", api.RoleOwner)
	require.NoError(t, database.InTx(ctx, testutil.Current.App, owner, func(tx pgx.Tx) error {
		// As saved before 1.224.3, in capitals.
		if _, err := tx.Exec(ctx, "UPDATE candidate SET first_name = 'FARAH', last_name = 'D/O AZIZ' WHERE id = $1", caps.Id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "UPDATE contact SET first_name = 'ARIF', last_name = 'A/L RAHMAN' WHERE id = $1", contact.Id); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, backfill)
		return err
	}))

	got := a.request(http.MethodGet, "/v1/candidates/"+caps.Id, token, nil)
	var c api.Candidate
	got.JSON(&c)
	assert.Equal(t, [2]string{"Farah", "D/O Aziz"}, [2]string{c.FirstName, c.LastName})
	a.request(http.MethodGet, "/v1/candidates/"+initials.Id, token, nil).JSON(&c)
	assert.Equal(t, [2]string{"CK", "Tan"}, [2]string{c.FirstName, c.LastName}, "initials in a name in normal capitals are kept")
	var k api.Contact
	a.request(http.MethodGet, "/v1/contacts/"+contact.Id, token, nil).JSON(&k)
	assert.Equal(t, "Arif A/L Rahman", k.FullName)

	var actor string
	var changes map[string]map[string]string
	require.NoError(t, database.InTx(ctx, testutil.Current.App, owner, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT actor_id, changes FROM audit_log WHERE entity_type = 'candidate' AND entity_id = $1
			AND action = 'candidate.updated' ORDER BY created_at DESC LIMIT 1`, caps.Id).Scan(&actor, &changes)
	}))
	assert.Equal(t, "system", actor)
	assert.Equal(t, map[string]map[string]string{
		"firstName": {"from": "FARAH", "to": "Farah"}, "lastName": {"from": "D/O AZIZ", "to": "D/O Aziz"},
	}, changes)
	var audited int
	require.NoError(t, database.InTx(ctx, testutil.Current.App, owner, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE entity_id = $1 AND actor_id = 'system'`, initials.Id).Scan(&audited)
	}))
	assert.Zero(t, audited, "a name left as it was is not audited")
}
