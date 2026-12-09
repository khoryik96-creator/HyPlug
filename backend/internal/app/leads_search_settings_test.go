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

func (a *testApp) searchSettings(token string) api.LeadSearchSettings {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/lead-search/settings", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.LeadSearchSettings
	res.JSON(&out)
	return out
}

// Owners and admins choose the company's search provider in Settings ›
// Integrations and save its key, sealed: it never comes back, nor is it in
// the audit or the log; everyone with leads sees whether search is on.
func TestCompaniesChooseAnInternetSearchProvider(t *testing.T) {
	t.Parallel()
	a, fake, logs := searchApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer)
	owner, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token

	st := a.searchSettings(sourcer)
	assert.Equal(t, api.LeadSearchProvider("off"), st.Provider, "off until someone chooses")
	assert.False(t, st.Internet)
	assert.Equal(t, 200, st.MonthlyCap)
	assert.Equal(t, 0, st.UsedThisMonth)
	assert.True(t, st.KeysSupported)

	res := a.request(http.MethodPut, "/v1/lead-search/settings", sourcer, map[string]any{"provider": "free", "monthlyCap": 50})
	assert.Equal(t, http.StatusForbidden, res.Status, "only those who manage integrations: %s", res.Body)
	res = a.request(http.MethodPut, "/v1/lead-search/settings", owner, map[string]any{"provider": "tavily", "monthlyCap": 50})
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeLEADSEARCHNOKEY, res.Error().Error.Code)
	res = a.request(http.MethodPut, "/v1/lead-search/settings", owner, map[string]any{"provider": "tavily", "monthlyCap": 50, "apiKey": "short"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)

	res = a.request(http.MethodPut, "/v1/lead-search/settings", owner, map[string]any{"provider": "tavily", "monthlyCap": 50, "apiKey": searchKey})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	mustNotHoldKey(t, "the answer", string(res.Body))
	res.JSON(&st)
	assert.Equal(t, api.LeadSearchProvider("tavily"), st.Provider)
	assert.True(t, st.Internet)
	require.Len(t, st.Keys, 1)
	assert.Equal(t, "…WXYZ", st.Keys[0].Hint, "only the last four characters")

	seen := a.searchSettings(sourcer)
	assert.True(t, seen.Internet)
	assert.Empty(t, seen.Keys, "only those who manage integrations see which keys are saved")

	var sealed string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT sealed_key FROM lead_search_key WHERE tenant_id = $1`, tenant.ID).Scan(&sealed))
	mustNotHoldKey(t, "the stored key", sealed)
	tx, err := testutil.Current.App.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	_, err = tx.Exec(ctx, `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true),
		set_config('app.permissions', 'leads:read,leads:manage', true)`, tenant.ID, tenant.Users[api.RoleSourcer].ID)
	require.NoError(t, err)
	var sourcerSees int
	require.NoError(t, tx.QueryRow(ctx, `SELECT count(*) FROM lead_search_key`).Scan(&sourcerSees))
	assert.Zero(t, sourcerSees, "row-level security keeps the key from those who may not manage integrations")
	require.NoError(t, tx.Rollback(ctx))

	t.Run("the test search uses the key and counts in the month", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/lead-search/settings/test", sourcer, nil)
		assert.Equal(t, http.StatusForbidden, res.Status)
		res = a.request(http.MethodPost, "/v1/lead-search/settings/test", owner, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var got api.LeadSearchTest
		res.JSON(&got)
		assert.True(t, got.Ok)
		assert.Equal(t, 5, got.Results)
		assert.Equal(t, 1, a.searchSettings(owner).UsedThisMonth)

		fake.failWith(http.StatusUnauthorized)
		defer fake.failWith(0)
		res = a.request(http.MethodPost, "/v1/lead-search/settings/test", owner, nil)
		require.Equal(t, http.StatusBadGateway, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeLEADSEARCHPROVIDERFAILED, res.Error().Error.Code)
		assert.Contains(t, res.Error().Error.Message, "Tavily refused the API key")
		mustNotHoldKey(t, "the failure", string(res.Body))
	})

	t.Run("the cap is kept", func(t *testing.T) {
		res := a.request(http.MethodPut, "/v1/lead-search/settings", owner, map[string]any{"provider": "tavily", "monthlyCap": 2})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res = a.request(http.MethodPost, "/v1/lead-search/settings/test", owner, nil)
		require.Equal(t, http.StatusTooManyRequests, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeLEADSEARCHLIMITREACHED, res.Error().Error.Code)
		assert.Equal(t, 2, a.searchSettings(owner).UsedThisMonth, "a search refused is not counted")
		res = a.request(http.MethodPost, "/v1/lead-searches", sourcer, map[string]any{"query": "Finance Manager"})
		require.Equal(t, http.StatusTooManyRequests, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeLEADSEARCHLIMITREACHED, res.Error().Error.Code)
	})

	t.Run("Free and Off search no API", func(t *testing.T) {
		res := a.request(http.MethodPut, "/v1/lead-search/settings", owner, map[string]any{"provider": "free", "monthlyCap": 200, "apiKey": searchKey})
		assert.Equal(t, http.StatusBadRequest, res.Status, "Free takes no key: %s", res.Body)
		res = a.request(http.MethodPut, "/v1/lead-search/settings", owner, map[string]any{"provider": "free", "monthlyCap": 200})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res = a.request(http.MethodPost, "/v1/lead-searches", sourcer, map[string]any{"query": "Finance Manager"})
		require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeLEADSEARCHNOTSETUP, res.Error().Error.Code)
		assert.Contains(t, res.Error().Error.Message, "Settings › Integrations")
	})

	t.Run("removing the key in use turns search off", func(t *testing.T) {
		a.turnOnSearch(owner, 200)
		res := a.request(http.MethodDelete, "/v1/lead-search/settings/keys/tavily", owner, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var st api.LeadSearchSettings
		res.JSON(&st)
		assert.Equal(t, api.LeadSearchProvider("off"), st.Provider)
		assert.Empty(t, st.Keys)
	})

	var audit string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT string_agg(action || changes::text, ' ') FROM audit_log WHERE tenant_id = $1 AND action LIKE 'lead_search.%'`, tenant.ID).Scan(&audit))
	assert.Contains(t, audit, "lead_search.settings_saved")
	assert.Contains(t, audit, "lead_search.tested")
	assert.Contains(t, audit, "lead_search.key_removed")
	mustNotHoldKey(t, "the audit", audit)
	mustNotHoldKey(t, "the audit", sealed)
	mustNotHoldKey(t, "the log", logs.String())
}

// A server without HP_AI_KEYS_SECRET cannot store a search key.
func TestSearchKeysNeedTheServersKeySecret(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	assert.False(t, a.searchSettings(owner).KeysSupported)
	res := a.request(http.MethodPut, "/v1/lead-search/settings", owner, map[string]any{"provider": "brave", "monthlyCap": 100, "apiKey": searchKey})
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeLEADSEARCHKEYSNOTSETUP, res.Error().Error.Code)
	mustNotHoldKey(t, "the answer", string(res.Body))
}
