package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Whoever adds a company from Leads (Find HR's Add to HyPlug on a job lead)
// is told in the bell (1.172.0); a company added any other way is not, nobody
// else is, and those who turned the kind off are not. The audit log says where it came from.
func TestTheBellSaysWhenACompanyIsAddedFromLeads(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	token, other := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	bell := func(tok string) []api.Notification {
		var out api.NotificationList
		res := a.request(http.MethodGet, "/v1/notifications", tok, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&out)
		return kindsOf(out, api.NotificationKindCompanyCreated)
	}

	maju := a.createCompany(token, map[string]any{"name": "Maju Foods Bhd", "fromLeads": true})
	a.createCompany(token, map[string]any{"name": "Sinar Kapital"}) // added on Companies
	got := bell(token)
	require.Len(t, got, 1, "only the one added from Leads")
	assert.Equal(t, "Company added: Maju Foods Bhd", got[0].Title)
	assert.Equal(t, "From Leads", got[0].Detail)
	assert.Equal(t, "#/companies/"+maju.Id, got[0].Href)
	assert.Empty(t, bell(other), "only whoever added it")

	var made map[string]any
	for _, e := range a.auditLog(other, "?limit=200").Items {
		if e.Action == "company.created" && e.EntityId == maju.Id {
			made = e.Changes
		}
	}
	assert.Equal(t, map[string]any{"from": nil, "to": "lead"}, made["madeFrom"], "the audit log says it came from Leads")

	res := a.request(http.MethodPut, "/v1/notifications/settings", token, map[string]any{"morningEmail": false, "mutedKinds": []string{"company_created"}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Empty(t, bell(token), "turned off")
}
