package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestCompanionPageLocationsComeFromTheServerForEveryone(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	for _, role := range []api.Role{api.RoleRecruiter, api.RoleViewer} {
		res := a.request(http.MethodGet, "/v1/companion/page-locations", tenant.Users[role].Token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var got api.CompanionPageLocations
		res.JSON(&got)
		assert.GreaterOrEqual(t, got.Version, 1)
		assert.Equal(t, "h1", got.Find["profile.name"][0], "the server's file has the companion's places")
		assert.Contains(t, got.Find["job.about"][0], "{id}")
		assert.Empty(t, got.Off, "every action is on until an owner or admin turns one off")
	}
	assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodGet, "/v1/companion/page-locations", "", nil).Status)
}

func TestOwnersAndAdminsTurnACompanionActionOffForTheAgency(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	off := func(token string) []api.CompanionAction {
		var got api.CompanionPageLocations
		res := a.request(http.MethodGet, "/v1/companion/page-locations", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&got)
		return got.Off
	}

	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPut, "/v1/companion/actions/add_to_hyplug", recruiter, map[string]any{"off": true}).Status,
		"a recruiter may not turn an action off")
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/companion/actions", recruiter, nil).Status)
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/companion/actions/delete_everything", owner, map[string]any{"off": true}).Status)

	var actions api.CompanionActions
	res := a.request(http.MethodGet, "/v1/companion/actions", owner, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&actions)
	require.Len(t, actions.Actions, 5)
	assert.Equal(t, api.CompanionAction("connect"), actions.Actions[0].Action)
	assert.False(t, actions.Actions[0].Off)
	assert.GreaterOrEqual(t, actions.PageLocationsVersion, 1)

	for range 2 { // turned off twice: one audit entry
		res = a.request(http.MethodPut, "/v1/companion/actions/add_to_hyplug", owner, map[string]any{"off": true})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	res.JSON(&actions)
	assert.True(t, actions.Actions[1].Off)
	assert.True(t, actions.Actions[1].OffAt.IsSpecified() && !actions.Actions[1].OffAt.IsNull(), "when it was turned off")
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/companion/actions/save_job_ad", admin, map[string]any{"off": true}).Status)
	assert.Equal(t, []api.CompanionAction{"add_to_hyplug", "save_job_ad"}, off(recruiter), "the companion is told for everyone")

	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	assert.Empty(t, off(other.Users[api.RoleRecruiter].Token), "another agency's companion is not touched")

	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/companion/actions/add_to_hyplug", admin, map[string]any{"off": false}).Status)
	assert.Equal(t, []api.CompanionAction{"save_job_ad"}, off(recruiter), "on again")

	var audit []string
	rows, err := testutil.Current.Admin.Query(ctx, `SELECT action || ' ' || entity_id FROM audit_log WHERE tenant_id = $1 AND action LIKE 'companion_action.%' ORDER BY id`, tenant.ID)
	require.NoError(t, err)
	for rows.Next() {
		var s string
		require.NoError(t, rows.Scan(&s))
		audit = append(audit, s)
	}
	require.NoError(t, rows.Err())
	assert.Equal(t, []string{"companion_action.disabled add_to_hyplug", "companion_action.disabled save_job_ad", "companion_action.enabled add_to_hyplug"}, audit)
}

func TestCompanionReadsAreCountedByReadAndVersionWithTheFailedPagesOutline(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	report := func(token string, body map[string]any) *response {
		return a.request(http.MethodPost, "/v1/companion/reads", token, body)
	}
	outline := map[string]any{"read": "job_ad", "nodes": []map[string]any{
		{"tag": "main", "id": "workspace", "depth": 0}, {"tag": "div", "classes": []string{"jobs-details", "scaffold-layout"}, "depth": 1},
	}}
	res := report(recruiter, map[string]any{"companionVersion": "1.21.0", "reads": []map[string]any{
		{"read": "profile", "worked": 3, "failed": 0}, {"read": "job_ad", "worked": 1, "failed": 2}, {"read": "profile", "worked": 1, "failed": 0},
	}, "outline": outline})
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	require.Equal(t, http.StatusNoContent, report(owner, map[string]any{"companionVersion": "1.21.0",
		"reads": []map[string]any{{"read": "job_ad", "worked": 0, "failed": 1}}}).Status)
	require.Equal(t, http.StatusNoContent, report(recruiter, map[string]any{"companionVersion": "1.20.0",
		"reads": []map[string]any{{"read": "job_ad", "worked": 4, "failed": 0}}}).Status)

	var got api.CompanionActions
	a.request(http.MethodGet, "/v1/companion/actions", owner, nil).JSON(&got)
	require.Len(t, got.Reads, 3)
	first := got.Reads[0]
	assert.Equal(t, "job_ad", first.Read, "the most failed first")
	assert.Equal(t, "1.21.0", first.CompanionVersion)
	assert.Equal(t, [2]int{1, 3}, [2]int{first.Worked, first.Failed})
	assert.False(t, first.LastFailedAt.IsNull())
	nodes, err := first.Outline.Get()
	require.NoError(t, err)
	require.Len(t, nodes, 2)
	assert.Equal(t, "workspace", *nodes[0].Id)
	assert.Equal(t, []string{"jobs-details", "scaffold-layout"}, *nodes[1].Classes)
	byKey := map[string][2]int{}
	for _, r := range got.Reads {
		byKey[r.Read+" "+r.CompanionVersion] = [2]int{r.Worked, r.Failed}
	}
	assert.Equal(t, [2]int{4, 0}, byKey["profile 1.21.0"], "the same read in one report is added up")
	assert.Equal(t, [2]int{4, 0}, byKey["job_ad 1.20.0"], "each companion version on its own")

	other := testutil.Current.NewTenant(t, api.RoleOwner)
	var theirs api.CompanionActions
	a.request(http.MethodGet, "/v1/companion/actions", other.Users[api.RoleOwner].Token, nil).JSON(&theirs)
	assert.Empty(t, theirs.Reads, "agencies never see each other's counts")

	// Counts and an outline only: no text, links or anything else gets in.
	for name, body := range map[string]map[string]any{
		"text in an outline": {"companionVersion": "1.21.0", "reads": []any{}, "outline": map[string]any{"read": "job_ad",
			"nodes": []map[string]any{{"tag": "h1", "depth": 0, "text": "Mei Tan"}}}},
		"a link as a class": {"companionVersion": "1.21.0", "reads": []any{}, "outline": map[string]any{"read": "job_ad",
			"nodes": []map[string]any{{"tag": "a", "depth": 0, "classes": []string{"https://www.linkedin.com/in/someone"}}}}},
		"a name as a read":     {"companionVersion": "1.21.0", "reads": []map[string]any{{"read": "Mei Tan", "worked": 1, "failed": 0}}},
		"a made-up version":    {"companionVersion": "latest", "reads": []any{}},
		"something else in it": {"companionVersion": "1.21.0", "reads": []any{}, "page": "https://www.linkedin.com/in/someone"},
	} {
		assert.Equal(t, http.StatusBadRequest, report(recruiter, body).Status, name)
	}
}

func TestACompanionReadThatKeepsFailingReachesTheAlertEmail(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	one := testutil.Current.NewTenant(t, api.RoleRecruiter)
	two := testutil.Current.NewTenant(t, api.RoleRecruiter)
	report := func(tenant testutil.Tenant, version string, worked, failed int) {
		res := a.request(http.MethodPost, "/v1/companion/reads", tenant.Users[api.RoleRecruiter].Token, map[string]any{
			"companionVersion": version, "reads": []map[string]any{{"read": "job_search", "worked": worked, "failed": failed}}})
		require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	}
	report(one, "7.7.701", 0, 3) // failing at two agencies: 6 failures, 1 worked
	report(two, "7.7.701", 1, 3)
	report(one, "7.7.702", 0, 2)  // failed twice: not yet
	report(two, "7.7.703", 10, 6) // works more often than it fails

	problems, err := a.modules.Companion.AlertProblems(context.Background())
	require.NoError(t, err)
	texts := map[string]string{}
	for _, p := range problems {
		texts[p.Key] = p.Text
	}
	require.Contains(t, texts, "companion-job_search-7.7.701")
	assert.Contains(t, texts["companion-job_search-7.7.701"], "7.7.701's job search read failed 6 times in the last day and worked 1 times (2 companies)")
	assert.NotContains(t, texts, "companion-job_search-7.7.702")
	assert.NotContains(t, texts, "companion-job_search-7.7.703")
	for _, text := range texts {
		assert.False(t, strings.Contains(text, one.ID) || strings.Contains(text, two.ID), "no company is named")
	}
}

func TestTheAlertEmailNamesTenFailingReadsAtMostThoseAtTheMostCompaniesFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	one := testutil.Current.NewTenant(t, api.RoleRecruiter)
	two := testutil.Current.NewTenant(t, api.RoleRecruiter)
	report := func(tenant testutil.Tenant, version string, failed int, reads ...string) {
		body := map[string]any{"companionVersion": version, "reads": []map[string]any{}}
		for _, read := range reads {
			body["reads"] = append(body["reads"].([]map[string]any), map[string]any{"read": read, "worked": 0, "failed": failed})
		}
		res := a.request(http.MethodPost, "/v1/companion/reads", tenant.Users[api.RoleRecruiter].Token, body)
		require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	}
	// One company's user tells HyPlug made-up counts: twelve reads that "keep failing".
	var madeUp []string
	for i := range 12 {
		madeUp = append(madeUp, "made_up_"+string(rune('a'+i)))
	}
	report(one, "8.8.801", 40, madeUp...)
	// A read failing at two companies, half as often each (and named after them in the alphabet).
	report(one, "8.8.802", 20, "people_search")
	report(two, "8.8.802", 20, "people_search")

	problems, err := a.modules.Companion.AlertProblems(context.Background())
	require.NoError(t, err)
	assert.Len(t, problems, 10, "ten at most")
	var keys []string
	for _, p := range problems {
		keys = append(keys, p.Key)
	}
	assert.Contains(t, keys, "companion-people_search-8.8.802", "the read failing at the most companies is named")
}

func TestCompanionReadCountsOverThirtyDaysOldAreForgottenAtEveryCompany(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	quiet := testutil.Current.NewTenant(t, api.RoleOwner) // its companions no longer tell HyPlug anything
	for day, read := range map[int]string{31: "experience", 30: "profile"} {
		_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO companion_read (tenant_id, day, read, companion_version, worked, failed)
			VALUES ($1, current_date - $2::integer, $3, '1.21.0', 1, 1)`, quiet.ID, day, read)
		require.NoError(t, err)
	}
	forgotten, err := a.modules.Companion.ForgetOldReads(ctx)
	require.NoError(t, err)
	assert.GreaterOrEqual(t, forgotten, 1)
	var left []string
	rows, err := testutil.Current.Admin.Query(ctx, `SELECT read FROM companion_read WHERE tenant_id = $1 ORDER BY read`, quiet.ID)
	require.NoError(t, err)
	for rows.Next() {
		var read string
		require.NoError(t, rows.Scan(&read))
		left = append(left, read)
	}
	require.NoError(t, rows.Err())
	assert.Equal(t, []string{"profile"}, left, "31 days old: forgotten; 30: kept")
}
