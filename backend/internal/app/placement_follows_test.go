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

// A candidate placed (the placement report saved) is shown as placed, their
// current salary becomes the one they were placed at (the report's agreed
// salary, or without one the salary offered) and their expected salary goes,
// until a screening call sets both again.
func TestAPlacedCandidateIsPlacedAtTheirNewSalary(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Accountant"})
	candidate := func(first string) string {
		c := a.createCandidate(token, map[string]any{"firstName": first, "lastName": "Tan", "availability": "looking"})
		res := a.request(http.MethodPut, "/v1/candidates/"+c.Id+"/compensation", token, map[string]any{
			"expectedVersion": 0,
			"currentSalary":   map[string]any{"amount": "6000.00", "currency": "MYR", "period": "month"},
			"expectedSalary":  map[string]any{"min": "7500.00", "currency": "MYR", "period": "month"},
		})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		return c.Id
	}
	after := func(id string) (api.CandidateAvailability, api.Compensation) {
		var c api.Candidate
		a.request(http.MethodGet, "/v1/candidates/"+id, token, nil).JSON(&c)
		comp, err := c.Compensation.Get()
		require.NoError(t, err)
		status, err := c.Availability.Get()
		require.NoError(t, err)
		return status, comp
	}

	t.Run("at the agreed salary on the report", func(t *testing.T) {
		id := candidate("Aina")
		app := a.addToJob(token, job.Id, id)
		a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", token, map[string]any{
			"startDate": "2026-12-01",
			"money":     map[string]any{"salary": map[string]any{"amount": "8500.00", "currency": "MYR", "period": "month"}, "feePercent": "20"},
		}, http.StatusCreated)
		status, comp := after(id)
		assert.Equal(t, api.CandidateAvailabilityPlaced, status)
		require.NotNil(t, comp.CurrentSalary)
		current := comp.CurrentSalary.MustGet()
		assert.Equal(t, "8500.00", string(current.Amount))
		assert.Equal(t, api.PayPeriodMonth, current.Period)
		assert.True(t, comp.ExpectedSalary.IsNull(), "no longer looking: the expected salary goes")

		var changes string
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT changes::text FROM audit_log WHERE entity_id = $1 AND action = 'candidate.placed'`, id).Scan(&changes))
		assert.Contains(t, changes, "placed")
		assertNoAmount(t, changes, "8500")
	})

	t.Run("at the salary offered when the report has none", func(t *testing.T) {
		id := candidate("Ben")
		app := a.addToJob(token, job.Id, id)
		a.offer(http.MethodPost, "/v1/applications/"+app.Id+"/offers", token, map[string]any{
			"salary": map[string]any{"amount": "9100.00", "currency": "MYR", "period": "month"}, "startDate": "2026-12-01",
		}, http.StatusCreated)
		a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", token, map[string]any{"startDate": "2026-12-01"}, http.StatusCreated)
		status, comp := after(id)
		assert.Equal(t, api.CandidateAvailabilityPlaced, status)
		assert.Equal(t, "9100.00", string(comp.CurrentSalary.MustGet().Amount))
		assert.True(t, comp.ExpectedSalary.IsNull())
	})

	t.Run("without a salary agreed or offered it stays", func(t *testing.T) {
		id := candidate("Chris")
		app := a.addToJob(token, job.Id, id)
		a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", token, map[string]any{"startDate": "2026-12-01"}, http.StatusCreated)
		status, comp := after(id)
		assert.Equal(t, api.CandidateAvailabilityPlaced, status)
		assert.Equal(t, "6000.00", string(comp.CurrentSalary.MustGet().Amount))
		assert.True(t, comp.ExpectedSalary.IsNull(), "the expected salary goes all the same")

		// A screening call later sets both again.
		var c api.Candidate
		a.request(http.MethodGet, "/v1/candidates/"+id, token, nil).JSON(&c)
		res := a.request(http.MethodPost, "/v1/candidates/"+id+"/screening-calls", token, map[string]any{
			"version": c.Version, "notes": "Wants to move on after the contract.",
			"compensation": map[string]any{"expectedVersion": comp.Version,
				"currentSalary":  map[string]any{"amount": "6500.00", "currency": "MYR", "period": "month"},
				"expectedSalary": map[string]any{"min": "8000.00", "currency": "MYR", "period": "month"}},
		})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		_, comp = after(id)
		assert.Equal(t, "6500.00", string(comp.CurrentSalary.MustGet().Amount))
		assert.Equal(t, "8000.00", string(comp.ExpectedSalary.MustGet().Min))
	})
}
