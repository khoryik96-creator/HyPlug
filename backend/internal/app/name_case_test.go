package app_test

import (
	"context"
	"encoding/json"
	"os"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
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
	var examples [][2]string
	require.NoError(t, json.Unmarshal(raw, &examples))
	require.NotEmpty(t, examples)

	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AppURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close(ctx) })
	for _, ex := range examples {
		var got string
		require.NoError(t, conn.QueryRow(ctx, "SELECT app_name_case($1)", ex[0]).Scan(&got))
		assert.Equal(t, ex[1], got, "app_name_case(%q)", ex[0])
		assert.Equal(t, personname.Tidy(ex[0]), got, "Go and the database differ on %q", ex[0])
	}
}
