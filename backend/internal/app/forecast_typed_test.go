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

// A forecast typed over a placed candidate before their placement was
// recorded stops counting once it is: the fee agreed on the placement counts
// (recording it does not move the candidate, so their version stays).
func TestAForecastTypedBeforeThePlacementGivesWayToItsRecordedFee(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner]
	month := func(ahead int) string {
		now := time.Now().In(a.deps.Config.TimeZone)
		return time.Date(now.Year(), now.Month()+time.Month(ahead), 1, 0, 0, 0, 0, time.UTC).Format("2006-01")
	}
	// 20% of RM 5,000 to 7,000 a month: a fee of 14,400 from the client's terms.
	company := a.createCompany(owner.Token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/companies/"+company.Id+"/terms", owner.Token, map[string]any{
		"version": 0, "tiers": []any{rate(nil, nil, "20", 30, 90, nil)}, "salaryCurrency": "MYR", "signedOn": nil, "notes": nil,
	}).Status)
	job := a.createJob(owner.Token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/jobs/"+job.Id+"/salary", owner.Token, map[string]any{
		"expectedVersion": 0, "range": map[string]any{"min": "5000", "max": "7000", "currency": "MYR", "period": "month"},
	}).Status)
	app := a.addToJob(owner.Token, job.Id, a.createCandidate(owner.Token, map[string]any{"firstName": "Arif", "lastName": "Rahman"}).Id)
	res := a.move(owner.Token, app, map[string]any{"stage": "placed"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&app)

	// Placed with no placement: 18,000 typed over the 14,400 worked out.
	row := boardRow(t, a.forecastBoard(owner.Token, month(0)), "Arif Rahman")
	require.Equal(t, "14400.00", row.Value.MustGet())
	require.Equal(t, http.StatusNoContent, typeForecastAt(a, owner.Token, row.ApplicationId, row.Version, "18000", "MYR").Status)
	require.True(t, boardRow(t, a.forecastBoard(owner.Token, month(0)), "Arif Rahman").Typed)

	// The placement is recorded with the fee agreed, 12,000, starting next month.
	start := time.Now().In(a.deps.Config.TimeZone).AddDate(0, 1, 0)
	a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", owner.Token, map[string]any{
		"startDate": start.Format(time.DateOnly), "money": map[string]any{"feeAmount": "12000", "feeCurrency": "MYR"},
	}, http.StatusCreated)
	b := a.forecastBoard(owner.Token, month(1))
	row = boardRow(t, b, "Arif Rahman")
	assert.Equal(t, api.ForecastBoardRowValueFromPlacement, row.ValueFrom.MustGet())
	assert.Equal(t, "12000.00", row.Value.MustGet())
	assert.False(t, row.Typed, "typed before the placement: the recorded fee counts")
	assert.Equal(t, "12000.00", row.Forecast.MustGet())
	assert.Equal(t, []api.ForecastTotal{{Currency: "MYR", Expected: "12000.00", Full: "12000.00"}}, b.Recruiters[0].Totals)
	for _, l := range a.forecast(owner.Token).Lines {
		if l.CandidateName == "Arif Rahman" {
			assert.Equal(t, "12000.00", l.Expected, "the forecast's totals too")
			assert.False(t, l.Typed)
		}
	}

	// Typed again now, over the placement's fee: it counts.
	require.Equal(t, http.StatusNoContent, typeForecastAt(a, owner.Token, row.ApplicationId, row.Version, "11000", "MYR").Status)
	row = boardRow(t, a.forecastBoard(owner.Token, month(1)), "Arif Rahman")
	assert.True(t, row.Typed)
	assert.Equal(t, "11000.00", row.Forecast.MustGet())
}

// A fee set on a placement after a forecast was typed over it counts, as
// one recorded with the placement does.
func TestAForecastTypedBeforeAPlacementsFeeWasSetGivesWayToIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	owner := testutil.Current.NewTenant(t, api.RoleOwner).Users[api.RoleOwner]
	next := time.Now().In(a.deps.Config.TimeZone)
	month := time.Date(next.Year(), next.Month()+1, 1, 0, 0, 0, 0, time.UTC).Format("2006-01")
	company := a.createCompany(owner.Token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/companies/"+company.Id+"/terms", owner.Token, map[string]any{
		"version": 0, "tiers": []any{rate(nil, nil, "20", 30, 90, nil)}, "salaryCurrency": "MYR", "signedOn": nil, "notes": nil,
	}).Status)
	job := a.createJob(owner.Token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/jobs/"+job.Id+"/salary", owner.Token, map[string]any{
		"expectedVersion": 0, "range": map[string]any{"min": "5000", "max": "7000", "currency": "MYR", "period": "month"},
	}).Status)
	app := a.addToJob(owner.Token, job.Id, a.createCandidate(owner.Token, map[string]any{"firstName": "Arif", "lastName": "Rahman"}).Id)

	// Placed with no fee recorded: 18,000 typed over the 14,400 from the client's terms.
	p := a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", owner.Token, map[string]any{
		"startDate": next.AddDate(0, 1, 0).Format(time.DateOnly)}, http.StatusCreated)
	row := boardRow(t, a.forecastBoard(owner.Token, month), "Arif Rahman")
	require.Equal(t, api.ForecastBoardRowValueFromTerms, row.ValueFrom.MustGet())
	require.Equal(t, http.StatusNoContent, typeForecastAt(a, owner.Token, row.ApplicationId, row.Version, "18000", "MYR").Status)
	require.True(t, boardRow(t, a.forecastBoard(owner.Token, month), "Arif Rahman").Typed)

	// The fee agreed, 12,000, set on the placement afterwards: it counts.
	p = a.placement(http.MethodPatch, "/v1/placements/"+p.Id, owner.Token, map[string]any{"version": p.Version,
		"money": map[string]any{"feeAmount": "12000", "feeCurrency": "MYR"}}, http.StatusOK)
	row = boardRow(t, a.forecastBoard(owner.Token, month), "Arif Rahman")
	assert.Equal(t, api.ForecastBoardRowValueFromPlacement, row.ValueFrom.MustGet())
	assert.Equal(t, "12000.00", row.Value.MustGet())
	assert.False(t, row.Typed, "typed before the fee was set")
	assert.Equal(t, "12000.00", row.Forecast.MustGet())

	// Typed again over it, then the placement saved with the same money: the typed forecast stays.
	require.Equal(t, http.StatusNoContent, typeForecastAt(a, owner.Token, row.ApplicationId, row.Version, "11000", "MYR").Status)
	a.placement(http.MethodPatch, "/v1/placements/"+p.Id, owner.Token, map[string]any{"version": p.Version,
		"money": map[string]any{"feeAmount": "12000", "feeCurrency": "MYR"}}, http.StatusOK)
	row = boardRow(t, a.forecastBoard(owner.Token, month), "Arif Rahman")
	assert.True(t, row.Typed, "the fee did not change")
	assert.Equal(t, "11000.00", row.Forecast.MustGet())
}
