package app_test

// The list behind each performance number: as many as the number says, for
// every period and the total, for the same people; placements that stand by
// start date, with their fee only for those who may see fees.

import (
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) performanceItems(token, query string) api.PerformanceItems {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/reports/performance/items"+query, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var r api.PerformanceItems
	res.JSON(&r)
	return r
}

// perfCount is a performance row's number for a metric.
func perfCount(r api.PerformanceRow, metric string) int {
	switch metric {
	case "placements":
		return r.Placements
	case "calls":
		return r.Calls
	case "clientCalls":
		return r.ClientCalls
	case "clientMeetings":
		return r.ClientMeetings
	case "internalInterviews":
		return r.InternalInterviews
	case "cvsSent":
		return r.CvsSent
	}
	return r.Categories[strings.TrimPrefix(metric, "category:")]
}

func TestEveryPerformanceNumberOpensItsList(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter]
	token := recruiter.Token
	client := "hr." + tenant.ID + "@client.test"
	company := a.createCompany(token, map[string]any{"name": "Maju Logistik Sdn Bhd"})
	hr := a.createContact(token, map[string]any{"companyId": company.Id, "firstName": "Aisyah", "email": client})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "contactId": hr.Id, "title": "Hub Operations Manager"})
	other := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	move := func(token string, app api.Application, stages ...string) api.Application {
		for _, stage := range stages {
			res := a.move(token, app, map[string]any{"stage": stage})
			require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
			res.JSON(&app)
		}
		return app
	}
	exec := func(sql string, args ...any) {
		_, err := testutil.Current.Admin.Exec(t.Context(), sql, append([]any{tenant.ID}, args...)...)
		require.NoError(t, err)
	}

	// Calls: a screening call (its note is the call), a business development
	// call, a client meeting and an internal interview; the admin's update call.
	ali := a.createCandidate(token, map[string]any{"firstName": "Ali"})
	res := a.request(http.MethodPost, "/v1/candidates/"+ali.Id+"/screening-calls", token, map[string]any{"version": ali.Version, "notes": "Keen"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	for _, n := range []struct{ token, subjectType, subjectID, kind string }{
		{token, "contact", hr.Id, "bd_call"}, {token, "contact", hr.Id, "client_meeting"},
		{token, "candidate", ali.Id, "internal_interview"}, {admin.Token, "candidate", ali.Id, "update_call"},
	} {
		res := a.request(http.MethodPost, "/v1/notes", n.token, map[string]any{"subjectType": n.subjectType, "subjectId": n.subjectID, "kind": n.kind, "body": "Spoke today"})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	// A CV moved to Submitted and emailed the same day: once.
	farid := move(token, a.addToJob(token, job.Id, a.createCandidate(token, map[string]any{"firstName": "Farid"}).Id), "submitted")
	a.emailCV(token, farid, client)
	// Siti moved into 1st Interview eight days ago on one job and today on another: once in each week, once over the range.
	siti := a.createCandidate(token, map[string]any{"firstName": "Siti"})
	before := move(token, a.addToJob(token, job.Id, siti.Id), "submitted", "interview")
	exec(`UPDATE application_stage_change SET changed_at = changed_at - interval '8 days' WHERE tenant_id = $1 AND application_id = $2`, before.Id)
	move(token, a.addToJob(token, other.Id, siti.Id), "submitted", "interview")

	// Placements: one that stands with a fee, one cancelled, one that fell
	// through, one that started 20 days ago (the admin's), one credited to no one.
	today := time.Now().In(a.deps.Config.TimeZone)
	place := func(token, name, start string) api.Placement {
		app := a.addToJob(token, job.Id, a.createCandidate(token, map[string]any{"firstName": name}).Id)
		return a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", token, map[string]any{
			"startDate": start, "money": map[string]any{"feeAmount": "15000", "feeCurrency": "MYR"}}, http.StatusCreated)
	}
	place(token, "Wei", a.agencyToday())
	cancelled := place(token, "Cancelled", a.agencyToday())
	fell := place(token, "Fell", a.agencyToday())
	place(admin.Token, "Earlier", today.AddDate(0, 0, -20).Format(time.DateOnly))
	nobody := place(token, "Nobody", a.agencyToday())
	a.placement(http.MethodPatch, "/v1/placements/"+cancelled.Id, token, map[string]any{"version": cancelled.Version, "status": "cancelled"}, http.StatusOK)
	a.placement(http.MethodPatch, "/v1/placements/"+fell.Id, token, map[string]any{"version": fell.Version, "status": "fell_through", "leftOn": a.agencyToday()}, http.StatusOK)
	exec(`UPDATE placement SET recruiter_id = NULL WHERE tenant_id = $1 AND id = $2`, nobody.Id)

	from := "&from=" + today.AddDate(0, 0, -60).Format(time.DateOnly)
	for _, grain := range []string{"week", "month"} {
		for _, who := range []struct {
			name, token string
			users       []string
		}{
			{"the team", owner.Token, nil},
			{"the recruiter", owner.Token, []string{recruiter.ID}},
			{"the recruiter and the admin", owner.Token, []string{recruiter.ID, admin.ID}},
			{"the recruiter's own", token, nil},
		} {
			t.Run(grain+", "+who.name, func(t *testing.T) {
				users := ""
				for _, u := range who.users {
					users += "&user=" + u
				}
				p := a.performance(who.token, "?grain="+grain+from+users)
				metrics := []string{"placements", "calls", "clientCalls", "clientMeetings", "internalInterviews", "cvsSent"}
				for _, r := range append(append([]api.PerformanceRow{}, p.Rows...), p.Total) {
					for key := range r.Categories {
						if !slices.Contains(metrics, "category:"+key) {
							metrics = append(metrics, "category:"+key)
						}
					}
				}
				chosen := p.Users
				for _, r := range append(append([]api.PerformanceRow{}, p.Rows...), p.Total) {
					for _, m := range metrics {
						want := perfCount(r, m)
						list := a.performanceItems(who.token, "?from="+r.From.String()+"&to="+r.To.String()+"&metric="+url.QueryEscape(m)+users)
						assert.Equal(t, want, list.Total, "%s %s: %s", r.From, r.To, m)
						assert.Len(t, list.Items, want, "%s %s: %s", r.From, r.To, m)
						for _, it := range list.Items {
							if by, err := it.By.Get(); err == nil && len(chosen) > 0 {
								assert.Contains(t, chosen, by.Id, "%s: only the chosen people's", m)
							}
						}
					}
				}
				if grain == "week" && who.users == nil && who.token == owner.Token {
					sum := 0
					for _, r := range p.Rows {
						sum += r.Categories["interview"]
					}
					assert.Equal(t, 1, p.Total.Categories["interview"], "Siti once over the range")
					assert.Equal(t, 2, sum, "and once in each week")
				}
			})
		}
	}

	t.Run("the team's placements: those that stand, credited or not", func(t *testing.T) {
		list := a.performanceItems(owner.Token, "?metric=placements"+from)
		var apps []string
		uncredited := 0
		for _, it := range list.Items {
			apps = append(apps, it.Subject.MustGet().Name)
			if it.By.IsNull() {
				uncredited++
			}
			assert.Equal(t, api.MoneyTotal{Currency: "MYR", Amount: "15000.00"}, it.Fee.MustGet())
		}
		assert.ElementsMatch(t, []string{"Wei", "Earlier", "Nobody"}, apps, "cancelled and fallen through are not counted")
		assert.Equal(t, 1, uncredited)
		assert.Equal(t, "Earlier", apps[len(apps)-1], "the latest start first")
		assert.Equal(t, today.AddDate(0, 0, -20).Format(time.DateOnly), list.Items[len(list.Items)-1].StartDate.MustGet().String())
	})
}

func TestPerformanceListsAreYourOwnWithoutTeam(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin, recruiter := tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter]
	for _, u := range []testutil.User{admin, recruiter} {
		c := a.createCandidate(u.Token, map[string]any{"firstName": u.ID})
		res := a.request(http.MethodPost, "/v1/notes", u.Token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "call", "body": "Called"})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	assert.Equal(t, 2, a.performanceItems(admin.Token, "?metric=calls").Total, "the team's")

	res := a.request(http.MethodGet, "/v1/reports/performance/items?metric=calls&user="+admin.ID, recruiter.Token, nil)
	assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	for _, q := range []string{"?metric=calls", "?metric=calls&user=" + recruiter.ID} {
		list := a.performanceItems(recruiter.Token, q)
		require.Len(t, list.Items, 1, q)
		assert.Equal(t, recruiter.ID, list.Items[0].By.MustGet().Id)
		assert.Equal(t, []string{recruiter.ID}, list.Users)
	}
	for _, bad := range []string{"?metric=interviews", "?metric=" + url.QueryEscape("category:nope"), "?metric=calls&from=2026-03-02&to=2026-03-01"} {
		res := a.request(http.MethodGet, "/v1/reports/performance/items"+bad, admin.Token, nil)
		assert.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", bad, res.Body)
	}
}

func TestPerformancePlacementListHidesFeesWithoutThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(owner, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": "Accountant"})
	app := a.addToJob(recruiter, job.Id, a.createCandidate(recruiter, map[string]any{"firstName": "Siti"}).Id)
	a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", recruiter, map[string]any{
		"startDate": a.agencyToday(), "money": map[string]any{"feeAmount": "15000", "feeCurrency": "MYR"}}, http.StatusCreated)
	fee := api.MoneyTotal{Currency: "MYR", Amount: "15000.00"}
	mine := a.performanceItems(recruiter, "?metric=placements")
	require.Len(t, mine.Items, 1)
	assert.Equal(t, fee, mine.Items[0].Fee.MustGet(), "with placements.fees:read")

	perms := slices.DeleteFunc(authz.PermissionsForRole(api.RoleRecruiter), func(p api.Permission) bool {
		return p == api.PermissionPlacementsFeesRead || p == api.PermissionPlacementsFeesUpdate
	})
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	hidden := a.performanceItems(recruiter, "?metric=placements")
	require.Len(t, hidden.Items, 1, "still listed")
	assert.True(t, hidden.Items[0].Fee.IsNull(), "but without its fee")
	assert.Equal(t, fee, a.performanceItems(owner, "?metric=placements").Items[0].Fee.MustGet(), "the owner sees the recruiter's fee")
}
