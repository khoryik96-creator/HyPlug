package app_test

// A typed forecast is for the stage the board showed: typed after the
// candidate was moved, it is refused; a client's answer taken back works it
// out again; and only those who see salary budgets (where the fee and its
// currency come from) may type one.

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// typedRows counts the typed forecasts kept for an application.
func typedRows(t *testing.T, applicationID string) int {
	t.Helper()
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(),
		`SELECT count(*) FROM forecast_typed WHERE application_id = $1`, applicationID).Scan(&n))
	return n
}

func TestATypedForecastIsForTheStageTheBoardShowed(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	month := func(ahead int) string {
		now := time.Now().In(a.deps.Config.TimeZone)
		return time.Date(now.Year(), now.Month()+time.Month(ahead), 1, 0, 0, 0, 0, time.UTC).Format("2006-01")
	}

	// The recruiter's job, its candidates sent to the client (submitted: 10%,
	// two months ahead). 20% of 60,000 a year: a fee of 12,000, 1,200 at 10%.
	sj := a.shortlistJob(recruiter.Token, tenant.ID, map[string]map[string]any{"Aina": {}, "Cara": {}, "Bea": {}})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/companies/"+sj.job.CompanyId+"/terms", owner.Token, map[string]any{
		"version": 0, "tiers": []any{rate(nil, nil, "20", 30, 90, nil)}, "salaryCurrency": "MYR", "signedOn": nil, "notes": nil,
	}).Status)
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/jobs/"+sj.job.Id+"/salary", recruiter.Token, map[string]any{
		"expectedVersion": 0, "range": map[string]any{"min": "5000", "max": "5000", "currency": "MYR", "period": "month"},
	}).Status)
	board := a.forecastBoard(recruiter.Token, month(2))
	require.Equal(t, "1200.00", boardRow(t, board, "Bea Tan").Forecast.MustGet())

	t.Run("typed after the candidate was moved: refused", func(t *testing.T) {
		loaded := boardRow(t, board, "Bea Tan")
		res := a.move(recruiter.Token, sj.apps["Bea"], map[string]any{"stage": "interview"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

		res = typeForecastAt(a, recruiter.Token, loaded.ApplicationId, loaded.Version, "1500", "MYR")
		require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeFORECASTSTALE, res.Error().Error.Code)
		assert.Zero(t, typedRows(t, loaded.ApplicationId), "nothing kept for the stage it is at now")
		row := boardRow(t, a.forecastBoard(recruiter.Token, month(1)), "Bea Tan")
		assert.False(t, row.Typed)
		assert.Equal(t, "3600.00", row.Forecast.MustGet(), "worked out at the interview's 30%")

		// Typed again from the board as it is now: kept.
		require.Equal(t, http.StatusNoContent, typeForecastAt(a, recruiter.Token, row.ApplicationId, row.Version, "4000", "MYR").Status)
		assert.True(t, boardRow(t, a.forecastBoard(recruiter.Token, month(1)), "Bea Tan").Typed)
	})

	t.Run("a client's answer taken back works it out again", func(t *testing.T) {
		row := boardRow(t, a.forecastBoard(recruiter.Token, month(2)), "Aina Tan")
		require.Equal(t, http.StatusNoContent, typeForecastAt(a, recruiter.Token, row.ApplicationId, row.Version, "2000", "MYR").Status)
		require.True(t, boardRow(t, a.forecastBoard(recruiter.Token, month(2)), "Aina Tan").Typed)

		created, token := a.makeShortlist(recruiter.Token, sj.job.Id, map[string]any{"candidates": []any{pick(sj, "Aina")}}, http.StatusCreated)
		item := created.Shortlist.Candidates[0].Id
		require.Equal(t, http.StatusOK, a.clientAnswer(token, item, map[string]any{"decision": "rejected"}).Status)
		require.Equal(t, api.StageRejected, a.appsOnJob(recruiter.Token, sj.job.Id)[sj.candidates["Aina"].Id].Stage)
		res := a.clientTakeBack(token, item)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		require.Equal(t, api.StageSubmitted, a.appsOnJob(recruiter.Token, sj.job.Id)[sj.candidates["Aina"].Id].Stage, "back where they were")

		b := a.forecastBoard(recruiter.Token, month(2))
		row = boardRow(t, b, "Aina Tan")
		assert.False(t, row.Typed, "moved since it was typed: worked out again")
		assert.Equal(t, "1200.00", row.Forecast.MustGet())
		assert.Equal(t, []api.ForecastTotal{{Currency: "MYR", Expected: "2400.00", Full: "24000.00"}}, b.Recruiters[0].Totals, "Aina and Cara, worked out")
	})

	t.Run("typing needs permission to see salary budgets", func(t *testing.T) {
		noBudgets := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionJobsSalaryRead, api.PermissionJobsSalaryUpdate)
		a.setRole(owner.Token, "recruiter", map[string]any{"version": 0, "permissions": noBudgets, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
		b := a.forecastBoard(recruiter.Token, month(2))
		assert.False(t, b.MayType)
		row := boardRow(t, b, "Cara Tan")
		assert.Equal(t, api.ForecastGapReasonNoSalaryBudget, row.Gap.MustGet(), "the budget is hidden from them")
		res := typeForecastAt(a, recruiter.Token, row.ApplicationId, row.Version, "900", "SGD")
		assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
		assert.Zero(t, typedRows(t, row.ApplicationId), "no forecast in another currency than the fee's")
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodDelete, "/v1/reports/forecast/candidates/"+row.ApplicationId, recruiter.Token, nil).Status)
	})
}
