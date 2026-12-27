package app_test

// Contacts and companies sorted by a column (the owner's ask, 24 Dec 2026):
// A to Z or Z to A, empty values last either way, page by page by position.
// Made-up names.

import (
	"net/http"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestContactsSortByAColumnPageByPosition(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	co := a.createCompany(token, map[string]any{"name": "Contoh Sort Sdn Bhd"})
	for _, c := range []map[string]any{
		{"firstName": "Zara", "lastName": "Tan", "role": "hr", "title": "HR Manager"},
		{"firstName": "Ali", "lastName": "Hassan", "role": "hiring_manager", "title": "Head of Finance"},
		{"firstName": "Mei", "lastName": "Lim"},
		{"firstName": "Éva", "lastName": "Bakar", "role": "hr", "title": "Talent Acquisition Lead"},
	} {
		c["companyId"] = co.Id
		a.createContact(token, c)
	}
	list := func(query string) api.ContactPage {
		t.Helper()
		res := a.request(http.MethodGet, "/v1/contacts?"+query, token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var page api.ContactPage
		res.JSON(&page)
		return page
	}
	names := func(p api.ContactPage) []string {
		out := make([]string, len(p.Items))
		for i, c := range p.Items {
			out[i] = c.FullName
		}
		return out
	}

	first := list("sort=name&limit=2")
	assert.Equal(t, []string{"Ali Hassan", "Éva Bakar"}, names(first), "A to Z, accents set aside")
	require.True(t, first.NextOffset.IsSpecified() && !first.NextOffset.IsNull())
	assert.Equal(t, 2, first.NextOffset.MustGet())
	assert.True(t, first.NextCursor.IsNull(), "a sorted list pages by position, not by cursor")
	second := list("sort=name&limit=2&offset=2")
	assert.Equal(t, []string{"Mei Lim", "Zara Tan"}, names(second))
	assert.False(t, second.NextOffset.IsSpecified() && !second.NextOffset.IsNull(), "the last page")

	assert.Equal(t, []string{"Zara Tan", "Mei Lim", "Éva Bakar", "Ali Hassan"}, names(list("sort=name_desc")))
	byRole := names(list("sort=role"))
	assert.Equal(t, "Ali Hassan", byRole[0], "hiring_manager before hr")
	assert.Equal(t, "Mei Lim", byRole[3], "no role last")
	byRoleDesc := names(list("sort=role_desc"))
	assert.ElementsMatch(t, []string{"Zara Tan", "Éva Bakar"}, byRoleDesc[:2])
	assert.Equal(t, "Mei Lim", byRoleDesc[3], "no role last Z to A too")
	assert.Equal(t, []string{"Ali Hassan", "Zara Tan", "Éva Bakar", "Mei Lim"}, names(list("sort=title")), "no title last")

	newest := list("limit=2")
	assert.False(t, newest.NextCursor.IsNull(), "newest first still pages by cursor")
	assert.Equal(t, []string{"Éva Bakar", "Mei Lim"}, names(newest))
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodGet, "/v1/contacts?sort=phone", token, nil).Status, "only the columns it sorts by")
}

func TestCompaniesSortByAColumnPageByPosition(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	for _, c := range []map[string]any{
		{"name": "Beta Logistik Sdn Bhd", "category": "signed_client", "city": "Shah Alam"},
		{"name": "alpha Retail", "category": "prospective_client"},
		{"name": "Gamma Foods", "city": "Penang"},
	} {
		a.createCompany(token, c)
	}
	list := func(query string) ([]string, api.CompanyPage) {
		t.Helper()
		res := a.request(http.MethodGet, "/v1/companies?"+query, token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var page api.CompanyPage
		res.JSON(&page)
		out := make([]string, len(page.Items))
		for i, c := range page.Items {
			out[i] = c.Name
		}
		return out, page
	}
	byName, page := list("sort=name&limit=2")
	assert.Equal(t, []string{"alpha Retail", "Beta Logistik Sdn Bhd"}, byName, "A to Z whatever the capitals")
	assert.Equal(t, 2, page.NextOffset.MustGet())
	rest, _ := list("sort=name&offset=2")
	assert.Equal(t, []string{"Gamma Foods"}, rest)
	byCategory, _ := list("sort=category")
	assert.Equal(t, []string{"alpha Retail", "Beta Logistik Sdn Bhd", "Gamma Foods"}, byCategory, "prospective, signed, then none")
	byCategoryDesc, _ := list("sort=category_desc")
	assert.Equal(t, []string{"Beta Logistik Sdn Bhd", "alpha Retail", "Gamma Foods"}, byCategoryDesc, "none last Z to A too")
	byCity, _ := list("sort=city&q=" + url.QueryEscape("a"))
	assert.Equal(t, "Gamma Foods", byCity[0], "Penang before Shah Alam")
	assert.Equal(t, "alpha Retail", byCity[len(byCity)-1], "no city last")
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodGet, "/v1/companies?sort=website", token, nil).Status)
}
