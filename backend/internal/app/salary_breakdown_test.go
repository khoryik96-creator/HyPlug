package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A salary's breakdown comes written one way (1.129.0), whatever was typed:
// every amount with its currency, parts joined by +, months of bonus as a
// performance bonus, per month after a monthly figure. What was typed is kept.
func TestASalaryBreakdownIsWrittenOneWay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Aina"})
	typed := "9000, 400 allowance, 1 month bonus"
	res := a.request(http.MethodPut, "/v1/candidates/"+c.Id+"/compensation", token, map[string]any{"expectedVersion": 0,
		"currentSalary": map[string]any{"amount": "9400", "currency": "MYR", "period": "month", "description": typed}, "expectedSalary": nil})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	got := a.candidateNow(token, c.Id).Compensation.MustGet().CurrentSalary.MustGet()
	assert.Equal(t, typed, *got.Description, "as typed")
	require.NotNil(t, got.Breakdown)
	assert.Equal(t, "RM 9,000 + RM 400 fixed allowance + 1 month of performance bonus per month", *got.Breakdown)
}
