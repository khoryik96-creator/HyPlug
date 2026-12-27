package app_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) savedViews(token, kind string) []string {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/saved-views?kind="+kind, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.SavedViewList
	res.JSON(&list)
	out := []string{}
	for _, v := range list.Items {
		out = append(out, fmt.Sprintf("%s %v", v.Name, v.Query))
	}
	return out
}

func (a *testApp) saveView(token, kind, name string, query map[string]any) api.SavedView {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/saved-views", token, map[string]any{"kind": kind, "name": name, "query": query})
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var v api.SavedView
	res.JSON(&v)
	return v
}

// A view is saved, renamed, saved anew and deleted by the one it belongs to;
// each list has its own, and nobody else sees them.
func TestViewsOfTheListsAreEachPersonsOwn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer, api.RoleOwner)
	mine, theirs := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleViewer].Token
	sap := a.saveView(mine, "candidate", "  SAP   in KL ", map[string]any{"location": "KL"})
	a.saveView(mine, "candidate", "Buyers", map[string]any{"q": "buyer"})
	a.saveView(mine, "company", "SAP in KL", map[string]any{})
	assert.Equal(t, []string{"SAP in KL map[location:KL]", "Buyers map[q:buyer]"}, a.savedViews(mine, "candidate"), "in the order they were made")
	assert.Equal(t, []string{"SAP in KL map[]"}, a.savedViews(mine, "company"))
	assert.Empty(t, a.savedViews(mine, "contact"))
	for _, other := range []string{theirs, tenant.Users[api.RoleOwner].Token, testutil.Current.NewTenant(t, api.RoleOwner).Users[api.RoleOwner].Token} {
		assert.Empty(t, a.savedViews(other, "candidate"))
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodPatch, "/v1/saved-views/"+sap.Id, other, map[string]any{"name": "Mine"}).Status)
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete, "/v1/saved-views/"+sap.Id, other, nil).Status)
	}
	a.saveView(theirs, "candidate", "SAP in KL", map[string]any{}) // the same name, theirs

	change := func(body map[string]any, status int) string {
		t.Helper()
		res := a.request(http.MethodPatch, "/v1/saved-views/"+sap.Id, mine, body)
		require.Equal(t, status, res.Status, "%s", res.Body)
		return string(res.Body)
	}
	change(map[string]any{"name": "SAP people"}, http.StatusOK)
	change(map[string]any{"query": map[string]any{"location": "Penang"}}, http.StatusOK)
	assert.Equal(t, "SAP people map[location:Penang]", a.savedViews(mine, "candidate")[0])
	assert.Contains(t, change(map[string]any{"name": "buyers"}, http.StatusBadRequest), "a view with this name already")
	change(map[string]any{"name": "  "}, http.StatusBadRequest)
	change(map[string]any{}, http.StatusBadRequest)

	// The audit log says a view was saved, not what it looks for.
	var entries, telling int
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT count(*), count(*) FILTER (WHERE a::text ILIKE '%penang%' OR a::text ILIKE '%sap%')
		FROM audit_log a WHERE entity_type = 'saved_view' AND entity_id = $1`, sap.Id).Scan(&entries, &telling))
	assert.Equal(t, 3, entries)
	assert.Zero(t, telling)

	assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/saved-views/"+sap.Id, mine, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete, "/v1/saved-views/"+sap.Id, mine, nil).Status)
	assert.Equal(t, []string{"Buyers map[q:buyer]"}, a.savedViews(mine, "candidate"))
}

func TestAPersonKeepsAtMostFiftyViewsOfAList(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	for i := range 50 {
		a.saveView(token, "contact", fmt.Sprintf("View %d", i), map[string]any{})
	}
	one := func(kind, name string) *response {
		return a.request(http.MethodPost, "/v1/saved-views", token, map[string]any{"kind": kind, "name": name, "query": map[string]any{}})
	}
	res := one("contact", "One more")
	assert.Equal(t, http.StatusBadRequest, res.Status)
	assert.Contains(t, string(res.Body), "delete one first")
	assert.Equal(t, http.StatusCreated, one("company", "One more").Status, "each list has its own")
}

func TestAViewLongerThanTheDatabaseTakesIsRefusedInWords(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	numbers := make([]int, 3900) // 2 characters each as sent, 3 as the database writes them
	long := map[string]any{"filters": numbers}
	res := a.request(http.MethodPost, "/v1/saved-views", token, map[string]any{"kind": "contact", "name": "Long", "query": long})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "too long to keep")
	short := a.saveView(token, "contact", "Short", map[string]any{})
	res = a.request(http.MethodPatch, "/v1/saved-views/"+short.Id, token, map[string]any{"query": long})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
}
