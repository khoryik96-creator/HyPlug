package app_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) forecastBoardResponse(token, month string) *response {
	a.t.Helper()
	path := "/v1/reports/forecast/candidates"
	if month != "" {
		path += "?month=" + month
	}
	res := a.request(http.MethodGet, path, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	return res
}

func (a *testApp) forecastBoard(token, month string) api.ForecastBoard {
	a.t.Helper()
	var b api.ForecastBoard
	a.forecastBoardResponse(token, month).JSON(&b)
	return b
}

// typeForecast types a forecast over app's, at the version it is at.
func typeForecast(a *testApp, token string, app api.Application, amount, currency string) *response {
	return typeForecastAt(a, token, app.Id, app.Version, amount, currency)
}

// typeForecastAt types a forecast for an application at version (the board's).
func typeForecastAt(a *testApp, token, applicationID string, version int, amount, currency string) *response {
	return a.request(http.MethodPut, "/v1/reports/forecast/candidates/"+applicationID, token,
		map[string]any{"amount": amount, "currency": currency, "version": version})
}

// boardRow finds a candidate's row on the board.
func boardRow(t *testing.T, b api.ForecastBoard, candidate string) api.ForecastBoardRow {
	t.Helper()
	for _, r := range b.Recruiters {
		for _, row := range r.Rows {
			if row.CandidateName == candidate {
				return row
			}
		}
	}
	require.Failf(t, "not on the board", "%s", candidate)
	return api.ForecastBoardRow{}
}

func TestForecastBoardPerRecruiterAndMonth(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	month := func(ahead int) string {
		now := time.Now().In(a.deps.Config.TimeZone)
		return time.Date(now.Year(), now.Month()+time.Month(ahead), 1, 0, 0, 0, 0, time.UTC).Format("2006-01")
	}

	// The client's rate: 20% of the annual salary.
	company := a.createCompany(owner.Token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/companies/"+company.Id+"/terms", owner.Token, map[string]any{
		"version": 0, "tiers": []any{rate(nil, nil, "20", 30, 90, nil)}, "salaryCurrency": "MYR", "signedOn": nil, "notes": nil,
	}).Status)
	budget := func(token, jobID, low, high string) {
		require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/jobs/"+jobID+"/salary", token, map[string]any{
			"expectedVersion": 0, "range": map[string]any{"min": low, "max": high, "currency": "MYR", "period": "month"},
		}).Status)
	}
	finance := a.createJob(owner.Token, map[string]any{"companyId": company.Id, "title": "Finance Manager"}) // the owner's: a fee of 14,400
	budget(owner.Token, finance.Id, "5000", "7000")
	logistics := a.createJob(recruiter.Token, map[string]any{"companyId": company.Id, "title": "Logistics Executive"}) // the recruiter's: 9,600
	budget(recruiter.Token, logistics.Id, "4000", "4000")
	clerk := a.createJob(recruiter.Token, map[string]any{"companyId": company.Id, "title": "Account Clerk"}) // no budget

	at := func(token, jobID, name string, moves ...map[string]any) api.Application {
		app := a.addToJob(token, jobID, a.createCandidate(token, map[string]any{"firstName": name}).Id)
		for _, m := range moves {
			res := a.move(token, app, m)
			require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
			res.JSON(&app)
		}
		return app
	}
	final := map[string]any{"stage": "interview", "step": "interview_final"}
	offer := func() map[string]any { return map[string]any{"stage": "offer"} }
	dana := at(owner.Token, finance.Id, "Dana", final)       // 30%: 4,320 next month
	arif := at(owner.Token, finance.Id, "Arif", offer())     // 70%: 10,080 this month
	bea := at(recruiter.Token, logistics.Id, "Bea", offer()) // 70%: 6,720 this month
	farah := at(recruiter.Token, clerk.Id, "Farah", final)   // no budget: next month, no value
	ali := at(recruiter.Token, logistics.Id, "Ali")          // applied: not in the forecast
	mei := at(recruiter.Token, logistics.Id, "Mei", offer()) // placed: its fee, 12,000, this month
	a.placement(http.MethodPost, "/v1/applications/"+mei.Id+"/placement", owner.Token, map[string]any{
		"startDate": time.Now().In(a.deps.Config.TimeZone).Format(time.DateOnly), "recruiterId": recruiter.ID,
		"money": map[string]any{"feeAmount": "12000", "feeCurrency": "MYR"},
	}, http.StatusCreated)

	other := testutil.Current.NewTenant(t, api.RoleOwner).Users[api.RoleOwner].Token
	b := a.forecastBoard(owner.Token, "")
	assert.Equal(t, month(0), b.Month)
	assert.Equal(t, []string{month(0), month(1)}, b.Months)
	assert.True(t, b.MoneyShown)
	assert.True(t, b.MayType)
	require.Len(t, b.Recruiters, 2, "the owner sees every recruiter")
	mine := b.Recruiters[0]
	assert.Equal(t, recruiter.ID, mine.RecruiterId.MustGet(), "the most forecast first")
	assert.Equal(t, "Test recruiter", mine.RecruiterName.MustGet())
	require.Len(t, mine.Rows, 2)
	assert.Equal(t, "Mei", mine.Rows[0].CandidateName, "placed first")
	assert.Equal(t, "Placed", mine.Rows[0].StageLabel)
	assert.Equal(t, "12000.00", mine.Rows[0].Value.MustGet())
	assert.Equal(t, api.ForecastBoardRowValueFromPlacement, mine.Rows[0].ValueFrom.MustGet())
	assert.Equal(t, "Bea", mine.Rows[1].CandidateName)
	assert.Equal(t, "Logistics Executive", mine.Rows[1].JobTitle)
	assert.Equal(t, "Northwind Trading Sdn Bhd", mine.Rows[1].CompanyName)
	assert.Equal(t, bea.CandidateId, mine.Rows[1].CandidateId)
	assert.Equal(t, "9600.00", mine.Rows[1].Value.MustGet())
	assert.Equal(t, "6720.00", mine.Rows[1].Forecast.MustGet())
	assert.False(t, mine.Rows[1].Typed)
	assert.Equal(t, []api.ForecastTotal{{Currency: "MYR", Expected: "18720.00", Full: "21600.00"}}, mine.Totals)
	assert.Equal(t, owner.ID, b.Recruiters[1].RecruiterId.MustGet())
	assert.Equal(t, "10080.00", b.Recruiters[1].Totals[0].Expected)

	next := a.forecastBoard(owner.Token, month(1))
	row := boardRow(t, next, "Dana")
	assert.Equal(t, "Final Interview", row.StageLabel, "the category the stage falls under")
	assert.Equal(t, "4320.00", row.Forecast.MustGet())
	gap := boardRow(t, next, "Farah")
	assert.True(t, gap.Value.IsNull())
	assert.True(t, gap.Forecast.IsNull())
	assert.Equal(t, api.ForecastGapReasonNoSalaryBudget, gap.Gap.MustGet())

	t.Run("a recruiter sees their own candidates", func(t *testing.T) {
		b := a.forecastBoard(recruiter.Token, "")
		require.Len(t, b.Recruiters, 1)
		assert.Equal(t, recruiter.ID, b.Recruiters[0].RecruiterId.MustGet())
		assert.Len(t, b.Recruiters[0].Rows, 2)
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/reports/forecast/candidates", tenant.Users[api.RoleSourcer].Token, nil).Status)
		assert.Equal(t, http.StatusBadRequest, a.request(http.MethodGet, "/v1/reports/forecast/candidates?month=december", owner.Token, nil).Status)
	})

	t.Run("a typed forecast is kept, counted and set back", func(t *testing.T) {
		require.Equal(t, http.StatusNoContent, typeForecast(a, recruiter.Token, bea, "8000", "MYR").Status)
		b := a.forecastBoard(recruiter.Token, "")
		row := boardRow(t, b, "Bea")
		assert.True(t, row.Typed)
		assert.Equal(t, "8000.00", row.Forecast.MustGet())
		assert.Equal(t, "6720.00", row.Worked.MustGet(), "the worked-out one is still shown")
		assert.Equal(t, "20000.00", b.Recruiters[0].Totals[0].Expected, "the totals follow")
		for _, m := range a.forecast(owner.Token).Months {
			if m.Month == month(0) {
				assert.Equal(t, "30080.00", m.Totals[0].Expected, "and the revenue forecast's: 10,080 + 8,000 + 12,000")
			}
		}

		// No value worked out: typed in any currency, and counted.
		require.Equal(t, http.StatusNoContent, typeForecast(a, recruiter.Token, farah, "5000", "MYR").Status)
		next := a.forecastBoard(recruiter.Token, month(1))
		assert.Equal(t, "5000.00", boardRow(t, next, "Farah").Forecast.MustGet())
		assert.Equal(t, "5000.00", next.Recruiters[0].Totals[0].Expected)
		assert.Equal(t, "0.00", next.Recruiters[0].Totals[0].Full, "no value to add")

		res := typeForecast(a, recruiter.Token, bea, "8000", "SGD")
		assert.Equal(t, http.StatusBadRequest, res.Status, "the fee's currency only")
		assert.Equal(t, []string{"currency"}, fieldNames(t, res.Error()))
		assert.Equal(t, http.StatusNotFound, typeForecast(a, recruiter.Token, arif, "1", "MYR").Status, "another recruiter's candidate: not in theirs")
		assert.Equal(t, http.StatusNotFound, typeForecast(a, recruiter.Token, ali, "1", "MYR").Status, "not in the forecast")
		assert.Equal(t, http.StatusBadRequest, typeForecast(a, recruiter.Token, bea, "-5", "MYR").Status)

		require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/reports/forecast/candidates/"+bea.Id, recruiter.Token, nil).Status)
		row = boardRow(t, a.forecastBoard(recruiter.Token, ""), "Bea")
		assert.False(t, row.Typed)
		assert.Equal(t, "6720.00", row.Forecast.MustGet(), "back to the worked-out one")

		// Kept until the candidate is moved: a move works it out again, and
		// moving back does not bring the old one back.
		require.Equal(t, http.StatusNoContent, typeForecast(a, owner.Token, dana, "9000", "MYR").Status, "the owner types anyone's")
		assert.Equal(t, "9000.00", boardRow(t, a.forecastBoard(owner.Token, month(1)), "Dana").Forecast.MustGet())
		res = a.move(owner.Token, dana, offer())
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&dana)
		row = boardRow(t, a.forecastBoard(owner.Token, ""), "Dana")
		assert.False(t, row.Typed)
		assert.Equal(t, "10080.00", row.Forecast.MustGet())
		res = a.move(owner.Token, dana, final)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		row = boardRow(t, a.forecastBoard(owner.Token, month(1)), "Dana")
		assert.False(t, row.Typed, "back at the stage it was typed at: still worked out")
		assert.Equal(t, "4320.00", row.Forecast.MustGet())

		var typed, reset, money int
		require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT
			count(*) FILTER (WHERE action = 'application.forecast_typed'), count(*) FILTER (WHERE action = 'application.forecast_reset'),
			count(*) FILTER (WHERE changes::text ~ '[0-9]{3}')
			FROM audit_log WHERE tenant_id = $1 AND action LIKE 'application.forecast_%'`, tenant.ID).Scan(&typed, &reset, &money))
		assert.Equal(t, 3, typed)
		assert.Equal(t, 1, reset)
		assert.Zero(t, money, "no amount in the audit log")
	})

	t.Run("no money without permission to see fees", func(t *testing.T) {
		require.Equal(t, http.StatusNoContent, typeForecast(a, recruiter.Token, bea, "8000", "MYR").Status)
		noFees := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesCompensationRead,
			api.PermissionCandidatesCompensationUpdate, api.PermissionPlacementsFeesRead, api.PermissionPlacementsFeesUpdate)
		a.setRole(owner.Token, "recruiter", map[string]any{"version": 0, "permissions": noFees, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
		res := a.forecastBoardResponse(recruiter.Token, "")
		var b api.ForecastBoard
		res.JSON(&b)
		assert.False(t, b.MoneyShown)
		assert.False(t, b.MayType)
		require.Len(t, b.Recruiters, 1)
		assert.Empty(t, b.Recruiters[0].Totals)
		require.Len(t, b.Recruiters[0].Rows, 2, "the candidates are still shown")
		for _, row := range b.Recruiters[0].Rows {
			assert.True(t, row.Value.IsNull())
			assert.True(t, row.Forecast.IsNull())
			assert.True(t, row.Worked.IsNull())
			assert.True(t, row.Currency.IsNull())
			assert.True(t, row.Gap.IsNull())
			assert.False(t, row.Typed)
		}
		for _, amount := range []string{"12000", "9600", "8000", "6720"} {
			assert.False(t, strings.Contains(withoutIDsAndTimes(string(res.Body)), amount), "no %s in the answer", amount)
		}
		assert.Equal(t, http.StatusForbidden, typeForecast(a, recruiter.Token, bea, "1", "MYR").Status)
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodDelete, "/v1/reports/forecast/candidates/"+bea.Id, recruiter.Token, nil).Status)
		assert.Equal(t, "8000.00", boardRow(t, a.forecastBoard(owner.Token, ""), "Bea").Forecast.MustGet(), "kept for those who see fees")
	})

	t.Run("another company sees nothing of this one", func(t *testing.T) {
		b := a.forecastBoard(other, "")
		assert.Empty(t, b.Recruiters)
		b = a.forecastBoard(other, month(1))
		assert.Empty(t, b.Recruiters)
		assert.Equal(t, http.StatusNotFound, typeForecast(a, other, bea, "1", "MYR").Status)
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete, "/v1/reports/forecast/candidates/"+bea.Id, other, nil).Status)
	})
}
